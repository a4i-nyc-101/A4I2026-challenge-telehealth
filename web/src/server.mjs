/**
 * Cloud Run-ready HTTP server for the Digital Connectivity & Telehealth Access Equity explorer.
 * Serves the static web frontend + live BigQuery-backed JSON APIs (Web, iOS, Android)
 * with gzip compression, ETag / HTTP caching, CORS, and 5-minute TTL caching.
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { CONFIG, STATE_CATALOG, datasetNameForState, validateStateCode } from './config.mjs';
import { listDatasets } from './bigquery.mjs';
import { fetchStateOverview } from './queries.mjs';
import { generateAssistantResponse } from './assistant.mjs';
import { TIER_CATALOG, FEATURE_LABELS, computeBudgetAllocation } from './allocation.mjs';
import { computeRouteMetrics } from './routes.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const OPENAPI_PATH = path.resolve(__dirname, '../openapi.yaml');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.yaml': 'application/yaml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function buildCorsHeaders() {
  return {
    'Access-Control-Allow-Origin': CONFIG.corsOrigin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, If-None-Match, X-Refresh-Token, X-Client-Platform',
    'Access-Control-Expose-Headers': 'ETag, X-Cache, X-API-Version',
  };
}

function isRefreshAuthorized(req, searchParams) {
  if (searchParams.get('refresh') !== '1') return false;
  if (CONFIG.allowPublicRefresh) return true;
  if (CONFIG.refreshToken && req.headers['x-refresh-token'] === CONFIG.refreshToken) {
    return true;
  }
  return false;
}

function normalizeApiPath(pathname) {
  // Support both `/api/...` (legacy web) and `/api/v1/...` (versioned mobile/public clients)
  if (pathname === '/api/v1' || pathname.startsWith('/api/v1/')) {
    return `/api${pathname.slice('/api/v1'.length)}`;
  }
  return pathname;
}

async function readJsonBody(req, maxBytes = 64 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Request payload too large');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf-8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const err = new Error('Invalid JSON request body');
    err.status = 400;
    throw err;
  }
}

function htmlToPlainText(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<td[^>]*>/gi, ' | ')
    .replace(/<th[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&ge;/g, '≥')
    .replace(/&le;/g, '≤')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtmlText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function callAdkAgent({
  baseUrl,
  appName = CONFIG.agentAppName || 'agent',
  userId = 'telehealth-user',
  sessionId = 'web-session',
  message,
  timeoutMs = Number.parseInt(process.env.AGENT_TIMEOUT_MS || '55000', 10),
}) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Support custom `/chat` endpoints as well as native Google ADK `api_server` (`/run`)
    if (/\/chat$/i.test(cleanBase)) {
      const resp = await fetch(cleanBase, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error(`Agent HTTP ${resp.status}`);
      const json = await resp.json();
      const text = json.responseText || json.response || json.text || json.reply || JSON.stringify(json);
      return { text: String(text), source: 'adk-mcp' };
    }

    // Native ADK `api_server` session bootstrap + /run
    const sessionUrl = `${cleanBase}/apps/${encodeURIComponent(appName)}/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}`;
    await fetch(sessionUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      signal: controller.signal,
    }).catch(() => null);

    const runResp = await fetch(`${cleanBase}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app_name: appName,
        user_id: userId,
        session_id: sessionId,
        new_message: {
          role: 'user',
          parts: [{ text: message }],
        },
      }),
      signal: controller.signal,
    });
    if (!runResp.ok) throw new Error(`ADK /run HTTP ${runResp.status}`);
    const events = await runResp.json();
    const parts = [];
    if (Array.isArray(events)) {
      for (const ev of events) {
        const contentParts = ev?.content?.parts || [];
        for (const part of contentParts) {
          if (part?.text) parts.push(part.text);
        }
      }
    }
    const text = parts.join('\n\n').trim();
    if (!text) throw new Error('ADK returned empty text response');
    return { text, source: 'adk-mcp' };
  } finally {
    clearTimeout(timer);
  }
}

function sendJson(req, res, statusCode, payload, { extraHeaders = {}, cacheSeconds = 0, enableEtag = false } = {}) {
  const body = Buffer.from(JSON.stringify(payload), 'utf-8');
  const acceptEncoding = req.headers['accept-encoding'] || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheSeconds > 0 ? `public, max-age=${cacheSeconds}, stale-while-revalidate=${cacheSeconds}` : 'no-cache',
    'X-API-Version': CONFIG.apiVersion,
    ...buildCorsHeaders(),
    ...extraHeaders,
  };

  if (enableEtag && statusCode === 200) {
    const hash = crypto.createHash('sha256').update(body).digest('base64url').slice(0, 16);
    const etag = `W/"${hash}"`;
    headers.ETag = etag;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
  }

  if (acceptEncoding.includes('gzip') && body.length > 1024) {
    const zipped = zlib.gzipSync(body);
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = zipped.length;
    res.writeHead(statusCode, headers);
    res.end(zipped);
  } else {
    headers['Content-Length'] = body.length;
    res.writeHead(statusCode, headers);
    res.end(body);
  }
}

async function serveStatic(req, res, pathname) {
  let relPath = pathname;
  if (relPath === '/' || relPath === '/explorer' || relPath === '/explorer/') {
    relPath = '/index.html';
  } else if (relPath === '/agent' || relPath === '/agent/') {
    relPath = '/agent.html';
  }
  relPath = decodeURIComponent(relPath);
  const resolved = path.resolve(PUBLIC_DIR, `.${relPath}`);

  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const content = await fs.readFile(resolved);
    const acceptEncoding = req.headers['accept-encoding'] || '';
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || ext === '.css' || ext === '.js' ? 'no-cache' : 'public, max-age=300',
    };

    if (acceptEncoding.includes('gzip') && content.length > 1024) {
      const zipped = zlib.gzipSync(content);
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = zipped.length;
      res.writeHead(200, headers);
      res.end(zipped);
    } else {
      headers['Content-Length'] = content.length;
      res.writeHead(200, headers);
      res.end(content);
    }
  } catch (err) {
    if (err.code === 'ENOENT') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    } else {
      console.error('[static]', err);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal server error');
    }
  }
}

/**
 * Factory creating the HTTP server with injectable data providers (for unit testing).
 */
export function createAppServer({
  listDatasetsFn = listDatasets,
  fetchStateOverviewFn = fetchStateOverview,
  computeRouteFn = computeRouteMetrics,
} = {}) {
  const stateDataCache = new Map();
  let discoveredStatesCache = { expiresAt: 0, states: null };

  async function discoverAvailableStates({ forceRefresh = false } = {}) {
    if (!forceRefresh && discoveredStatesCache.states && Date.now() < discoveredStatesCache.expiresAt) {
      return discoveredStatesCache.states;
    }

    const prefix = `${CONFIG.datasetPrefix}_`;
    const bqDatasetIds = new Set();

    try {
      const datasets = await listDatasetsFn({ projectId: CONFIG.projectId });
      for (const ds of datasets) {
        if (ds.datasetId) bqDatasetIds.add(ds.datasetId);
      }
    } catch (err) {
      console.warn('[states] Could not list BigQuery datasets; falling back to catalog:', err.message);
    }

    const discoveredCodes = new Set();
    for (const dsId of bqDatasetIds) {
      if (dsId.startsWith(prefix)) {
        const suffix = dsId.slice(prefix.length).toUpperCase();
        if (/^[A-Z]{2}$/.test(suffix)) {
          discoveredCodes.add(suffix);
        }
      }
    }

    const allCodes = new Set([...Object.keys(STATE_CATALOG), ...discoveredCodes]);

    const states = [...allCodes]
      .filter((code) => CONFIG.enabledStates.length === 0 || CONFIG.enabledStates.includes(code))
      .map((code) => {
        const dsName = datasetNameForState(code);
        const catalog = STATE_CATALOG[code];
        const loaded = bqDatasetIds.size === 0 ? Boolean(catalog) : bqDatasetIds.has(dsName);
        return {
          code,
          name: catalog?.name || code,
          fips: catalog?.fips || '',
          dataset: dsName,
          focusArea: catalog?.focusArea || `BigQuery dataset ${dsName}`,
          highlight: catalog?.highlight || 'Loaded state dataset',
          center: catalog?.center || null,
          zoom: catalog?.zoom || null,
          loaded,
          isDefault: code === CONFIG.defaultState,
        };
      })
      .filter((s) => s.loaded)
      .sort((a, b) => {
        if (a.isDefault) return -1;
        if (b.isDefault) return 1;
        return a.name.localeCompare(b.name);
      });

    discoveredStatesCache = {
      states,
      expiresAt: Date.now() + CONFIG.cacheTtlMs,
    };
    return states;
  }

  async function getCachedStateData(stateCode, { includeGeometry = true, simplifyMeters = 0, refresh = false } = {}) {
    const cacheKey = `${stateCode}:geom=${includeGeometry ? 1 : 0}:simp=${simplifyMeters}`;
    const cached = stateDataCache.get(cacheKey);
    if (!refresh && cached && Date.now() < cached.expiresAt) {
      return { data: cached.data, cacheStatus: 'HIT' };
    }

    // If caller wants summary without geometry and full data is already warm in cache, project cheaply!
    if (!refresh && !includeGeometry) {
      const fullCached = stateDataCache.get(`${stateCode}:geom=1:simp=0`);
      if (fullCached && Date.now() < fullCached.expiresAt) {
        const projected = { ...fullCached.data, tractsGeoJson: null };
        return { data: projected, cacheStatus: 'HIT' };
      }
    }

    const data = await fetchStateOverviewFn(stateCode, { includeGeometry, simplifyMeters });
    stateDataCache.set(cacheKey, {
      data,
      expiresAt: Date.now() + CONFIG.cacheTtlMs,
    });
    return { data, cacheStatus: 'MISS' };
  }

  const cacheSeconds = Math.max(0, Math.floor(CONFIG.cacheTtlMs / 1000));

  return http.createServer(async (req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const rawPathname = urlObj.pathname;
    const pathname = normalizeApiPath(rawPathname);
    const { searchParams } = urlObj;

    // Handle CORS preflight requests for hybrid/web clients
    if (req.method === 'OPTIONS' && rawPathname.startsWith('/api')) {
      res.writeHead(204, buildCorsHeaders());
      res.end();
      return;
    }

    try {
      // Cloud Run & local health check (/healthz is reserved by Google Frontend on Cloud Run)
      if (pathname === '/api/health' || rawPathname === '/healthz') {
        return sendJson(req, res, 200, {
          status: 'ok',
          apiVersion: CONFIG.apiVersion,
          projectId: CONFIG.projectId,
          defaultState: CONFIG.defaultState,
        });
      }

      // OpenAPI contract endpoint for mobile SDK / client tooling
      if (pathname === '/api/openapi.yaml' && req.method === 'GET') {
        const yaml = await fs.readFile(OPENAPI_PATH);
        res.writeHead(200, {
          'Content-Type': 'application/yaml; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
          ...buildCorsHeaders(),
        });
        res.end(yaml);
        return;
      }

      // App configuration, shared tier/feature metadata, & dynamically discovered BigQuery states
      if (pathname === '/api/states' && req.method === 'GET') {
        const refresh = isRefreshAuthorized(req, searchParams);
        const states = await discoverAvailableStates({ forceRefresh: refresh });
        const platform = (searchParams.get('platform') || req.headers['x-client-platform'] || 'web')
          .toString()
          .toLowerCase();
        const isNativeMobile = platform === 'ios' || platform === 'android';

        return sendJson(
          req,
          res,
          200,
          {
            apiVersion: CONFIG.apiVersion,
            projectId: CONFIG.projectId,
            bqLocation: CONFIG.bqLocation,
            datasetPrefix: CONFIG.datasetPrefix,
            // Native mobile apps must use platform-restricted keys (Bundle ID / SHA-1) or MapKit/MapLibre
            googleMapsApiKey: isNativeMobile ? '' : (CONFIG.mapJsApiKey || CONFIG.googleMapsApiKey),
            agentApiUrl: CONFIG.agentApiUrl,
            defaultState: states.some((s) => s.code === CONFIG.defaultState)
              ? CONFIG.defaultState
              : states[0]?.code || CONFIG.defaultState,
            tierCatalog: TIER_CATALOG,
            featureLabels: FEATURE_LABELS,
            states,
          },
          { cacheSeconds, enableEtag: true }
        );
      }

      // Live BigQuery state dataset overview (supports ?includeGeometry=0 and ?simplify=1 for mobile)
      const stateDataMatch = pathname.match(/^\/api\/states\/([a-zA-Z]{2})\/(data|summary)$/);
      if (stateDataMatch && req.method === 'GET') {
        const stateCode = validateStateCode(stateDataMatch[1]);
        const routeKind = stateDataMatch[2];
        if (!stateCode) {
          return sendJson(req, res, 400, { error: 'Invalid 2-letter state code' });
        }
        if (CONFIG.enabledStates.length > 0 && !CONFIG.enabledStates.includes(stateCode)) {
          return sendJson(req, res, 403, { error: `State ${stateCode} is not enabled on this deployment` });
        }

        const includeGeometry =
          routeKind === 'summary' ? false : searchParams.get('includeGeometry') !== '0';
        const simplifyMeters =
          searchParams.get('simplify') === '1'
            ? 150
            : Number.parseInt(searchParams.get('simplifyMeters') || '0', 10) || 0;
        const refresh = isRefreshAuthorized(req, searchParams);

        const { data, cacheStatus } = await getCachedStateData(stateCode, {
          includeGeometry,
          simplifyMeters,
          refresh,
        });
        return sendJson(req, res, 200, data, {
          extraHeaders: { 'X-Cache': cacheStatus },
          cacheSeconds,
          enableEtag: true,
        });
      }

      // Single census tract detail lookup (lightweight for mobile deep-links / detail screens)
      const tractMatch = pathname.match(/^\/api\/states\/([a-zA-Z]{2})\/tracts\/([0-9]{11})$/);
      if (tractMatch && req.method === 'GET') {
        const stateCode = validateStateCode(tractMatch[1]);
        const geoid = tractMatch[2];
        if (!stateCode) {
          return sendJson(req, res, 400, { error: 'Invalid 2-letter state code' });
        }
        if (CONFIG.enabledStates.length > 0 && !CONFIG.enabledStates.includes(stateCode)) {
          return sendJson(req, res, 403, { error: `State ${stateCode} is not enabled on this deployment` });
        }
        const { data, cacheStatus } = await getCachedStateData(stateCode, { includeGeometry: false });
        const tracts = data.tracts || (data.tractsGeoJson?.features || []).map((f) => f.properties);
        const tract = tracts.find((t) => t.census_tract_geoid === geoid);
        if (!tract) {
          return sendJson(req, res, 404, { error: `Census tract ${geoid} not found in ${stateCode}` });
        }
        return sendJson(
          req,
          res,
          200,
          { stateCode, meta: data.meta, tract },
          { extraHeaders: { 'X-Cache': cacheStatus }, cacheSeconds, enableEtag: true }
        );
      }

      // Shared budget-constrained intervention allocator + grant board memo (Web, iOS, Android)
      const allocateMatch = pathname.match(/^\/api\/states\/([a-zA-Z]{2})\/allocate$/);
      if (allocateMatch && req.method === 'POST') {
        const stateCode = validateStateCode(allocateMatch[1]);
        if (!stateCode) {
          return sendJson(req, res, 400, { error: 'Invalid 2-letter state code' });
        }
        if (CONFIG.enabledStates.length > 0 && !CONFIG.enabledStates.includes(stateCode)) {
          return sendJson(req, res, 403, { error: `State ${stateCode} is not enabled on this deployment` });
        }
        const body = await readJsonBody(req);
        const { data } = await getCachedStateData(stateCode, { includeGeometry: false });
        const plan = computeBudgetAllocation(data, body);
        return sendJson(req, res, 200, plan);
      }

      // Policy Assistant & Budget/Equity Agent endpoint (proxies to live ADK + MCP agent when AGENT_API_URL is set, else grounded BigQuery engine)
      if (pathname === '/api/chat' && req.method === 'POST') {
        const payload = await readJsonBody(req);
        const requestedState = validateStateCode(payload.stateCode) || CONFIG.defaultState;
        const promptText = String(payload.prompt || payload.message || '').trim();
        const budgetContext =
          payload.budgetUsd != null
            ? ` (active budget: $${Math.round(Number(payload.budgetUsd)).toLocaleString('en-US')}${payload.ruralOnly ? ', rural tracts only' : ''})`
            : '';

        // 1. Optional live ADK + MCP agent proxy (configured via AGENT_API_URL)
        if (CONFIG.agentApiUrl && promptText) {
          try {
            const contextualPrompt =
              `[Context: state=${requestedState}${budgetContext}` +
              `${payload.selectedGeoid ? `, selected_geoid=${payload.selectedGeoid}` : ''}` +
              `${payload.countyFilter && payload.countyFilter !== 'ALL' ? `, county=${payload.countyFilter}` : ''}]\n` +
              promptText;
            const adkReply = await callAdkAgent({
              baseUrl: CONFIG.agentApiUrl,
              appName: CONFIG.agentAppName,
              sessionId: String(payload.sessionId || `state-${requestedState.toLowerCase()}`),
              message: contextualPrompt,
            });
            return sendJson(req, res, 200, {
              response: `<div style="white-space:pre-wrap; line-height:1.5;">${escapeHtmlText(adkReply.text)}</div>`,
              responseText: adkReply.text,
              agentSource: adkReply.source,
              memoMarkdown: null,
              stateCode: requestedState,
              grounded: true,
              ok: true,
            });
          } catch (err) {
            console.warn(`[chat] ADK agent (${CONFIG.agentApiUrl}) unavailable, falling back to BigQuery engine:`, err.message);
          }
        }

        // 2. Live BigQuery-grounded deterministic policy engine (always available across Web, iOS, Android)
        let stateData = null;
        try {
          const cached = await getCachedStateData(requestedState, { includeGeometry: false });
          stateData = cached.data;
        } catch (err) {
          console.warn(`[chat] Could not load live state data for ${requestedState}:`, err.message);
        }

        const result = generateAssistantResponse({
          prompt: promptText,
          stateCode: requestedState,
          selectedTract: payload.selectedTract || null,
          selectedGeoid: payload.selectedGeoid || null,
          countyFilter: payload.countyFilter || null,
          stateData,
          allocateFn: computeBudgetAllocation,
        });
        return sendJson(req, res, 200, {
          response: result.html,
          responseText: result.memoMarkdown || htmlToPlainText(result.html),
          agentSource: 'bigquery-grounded',
          memoMarkdown: result.memoMarkdown || null,
          stateCode: requestedState,
          grounded: Boolean(stateData),
          ok: true,
        });
      }

      // Two-object route calculation via Google Maps Routes API v2 (with rural detour fallback)
      if (pathname === '/api/route' && req.method === 'POST') {
        const payload = await readJsonBody(req);
        const routeResult = await computeRouteFn({
          origin: payload.origin,
          destination: payload.destination,
          noVehicleShare: payload.noVehicleShare ?? 0,
          forceStub: Boolean(payload.forceStub),
        });
        return sendJson(req, res, 200, routeResult);
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(req, res, 404, { error: `Unknown API route: ${rawPathname}` });
      }

      return await serveStatic(req, res, rawPathname);
    } catch (err) {
      console.error(`[error] ${req.method} ${rawPathname}:`, err);
      return sendJson(req, res, err.status || 500, {
        error: err.message || 'Internal server error',
      });
    }
  });
}

// Only auto-start listener when executed directly as the entrypoint (not when imported in tests)
const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const server = createAppServer();
  server.listen(CONFIG.port, CONFIG.host, () => {
    console.log(
      `[telehealth-web] Listening on http://${CONFIG.host}:${CONFIG.port} (project=${CONFIG.projectId}, defaultState=${CONFIG.defaultState})`
    );
  });
}
