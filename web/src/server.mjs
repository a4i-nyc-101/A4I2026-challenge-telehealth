/**
 * Cloud Run-ready HTTP server for the Digital Connectivity & Telehealth Access Equity explorer.
 * Serves the static frontend + live BigQuery-backed JSON APIs with gzip compression and TTL caching.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { CONFIG, STATE_CATALOG, datasetNameForState, validateStateCode } from './config.mjs';
import { listDatasets } from './bigquery.mjs';
import { fetchStateOverview } from './queries.mjs';
import { generateAssistantResponse } from './assistant.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// In-memory TTL caches
const stateDataCache = new Map();
let discoveredStatesCache = { expiresAt: 0, states: null };

async function discoverAvailableStates({ forceRefresh = false } = {}) {
  if (!forceRefresh && discoveredStatesCache.states && Date.now() < discoveredStatesCache.expiresAt) {
    return discoveredStatesCache.states;
  }

  const prefix = `${CONFIG.datasetPrefix}_`;
  let bqDatasetIds = new Set();

  try {
    const datasets = await listDatasets({ projectId: CONFIG.projectId });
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

  // Always include catalog states (marked with loaded=true/false) so users can see
  // both active states and expansion readiness.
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

function sendJson(req, res, statusCode, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), 'utf-8');
  const acceptEncoding = req.headers['accept-encoding'] || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
    ...extraHeaders,
  };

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
  let relPath = pathname === '/' ? '/index.html' : pathname;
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
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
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

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname, searchParams } = urlObj;

  try {
    // Cloud Run & local health check (/healthz is reserved by Google Frontend on Cloud Run)
    if (pathname === '/api/health' || pathname === '/healthz') {
      return sendJson(req, res, 200, {
        status: 'ok',
        projectId: CONFIG.projectId,
        defaultState: CONFIG.defaultState,
      });
    }

    // App configuration & dynamically discovered BigQuery states
    if (pathname === '/api/states' && req.method === 'GET') {
      const refresh = searchParams.get('refresh') === '1';
      const states = await discoverAvailableStates({ forceRefresh: refresh });
      return sendJson(req, res, 200, {
        projectId: CONFIG.projectId,
        bqLocation: CONFIG.bqLocation,
        datasetPrefix: CONFIG.datasetPrefix,
        defaultState: states.some((s) => s.code === CONFIG.defaultState)
          ? CONFIG.defaultState
          : states[0]?.code || CONFIG.defaultState,
        states,
      });
    }

    // Live BigQuery state dataset overview
    const stateMatch = pathname.match(/^\/api\/states\/([a-zA-Z]{2})\/data$/);
    if (stateMatch && req.method === 'GET') {
      const stateCode = validateStateCode(stateMatch[1]);
      if (!stateCode) {
        return sendJson(req, res, 400, { error: 'Invalid 2-letter state code' });
      }
      if (CONFIG.enabledStates.length > 0 && !CONFIG.enabledStates.includes(stateCode)) {
        return sendJson(req, res, 403, { error: `State ${stateCode} is not enabled on this deployment` });
      }

      const refresh = searchParams.get('refresh') === '1';
      const cached = stateDataCache.get(stateCode);
      if (!refresh && cached && Date.now() < cached.expiresAt) {
        return sendJson(req, res, 200, cached.data, { 'X-Cache': 'HIT' });
      }

      const data = await fetchStateOverview(stateCode);
      stateDataCache.set(stateCode, {
        data,
        expiresAt: Date.now() + CONFIG.cacheTtlMs,
      });
      return sendJson(req, res, 200, data, { 'X-Cache': 'MISS' });
    }

    // Policy Assistant conversational endpoint
    if (pathname === '/api/chat' && req.method === 'POST') {
      let bodyStr = '';
      for await (const chunk of req) {
        bodyStr += chunk;
      }
      try {
        const payload = JSON.parse(bodyStr || '{}');
        const replyHtml = generateAssistantResponse({
          prompt: payload.prompt || payload.message || '',
          stateCode: payload.stateCode || CONFIG.defaultState,
          selectedTract: payload.selectedTract || null,
        });
        return sendJson(req, res, 200, { response: replyHtml, ok: true });
      } catch (err) {
        return sendJson(req, res, 400, { error: 'Invalid JSON request payload' });
      }
    }

    if (pathname.startsWith('/api/')) {
      return sendJson(req, res, 404, { error: `Unknown API route: ${pathname}` });
    }

    return await serveStatic(req, res, pathname);
  } catch (err) {
    console.error(`[error] ${req.method} ${pathname}:`, err);
    return sendJson(req, res, err.status || 500, {
      error: err.message || 'Internal server error',
    });
  }
});

server.listen(CONFIG.port, CONFIG.host, () => {
  console.log(
    `[telehealth-web] Listening on http://${CONFIG.host}:${CONFIG.port} (project=${CONFIG.projectId}, defaultState=${CONFIG.defaultState})`
  );
});
