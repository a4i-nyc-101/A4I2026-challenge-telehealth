import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

/**
 * Fetch secret directly from Google Cloud Secret Manager via gcloud CLI.
 */
function fetchSecretFromGcloud(secretName, projectId = '') {
  const proj = projectId || process.env.GCP_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '';
  const candidates = [process.env.GCLOUD_BIN, 'gcloud', '/usr/bin/gcloud', '/usr/local/bin/gcloud'].filter(Boolean);
  for (const bin of candidates) {
    try {
      const args = ['secrets', 'versions', 'access', 'latest', `--secret=${secretName}`, '--quiet'];
      if (proj) args.push(`--project=${proj}`);
      const out = execFileSync(bin, args, { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
      const key = out.trim();
      if (key) return key;
    } catch {
      // ignore and try next candidate or fallback
    }
  }
  return '';
}

/**
 * Fetch dedicated Maps JS key if present in the project.
 */
function fetchDedicatedMapsJsKeyFromGcloud() {
  const candidates = [process.env.GCLOUD_BIN, 'gcloud', '/usr/bin/gcloud', '/usr/local/bin/gcloud'].filter(Boolean);
  for (const bin of candidates) {
    try {
      const proj = process.env.GCP_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '';
      const listArgs = ['services', 'api-keys', 'list', '--filter=displayName=a4i-telehealth-viz-maps-js', '--format=value(name)', '--quiet'];
      if (proj) listArgs.push(`--project=${proj}`);
      const keyName = execFileSync(
        bin,
        listArgs,
        { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }
      ).trim().split('\n')[0];
      if (keyName) {
        const getArgs = ['services', 'api-keys', 'get-key-string', keyName, '--format=value(keyString)', '--quiet'];
        if (proj) getArgs.push(`--project=${proj}`);
        const keyString = execFileSync(
          bin,
          getArgs,
          { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }
        ).trim();
        if (keyString) return keyString;
      }
    } catch {
      // ignore
    }
  }
  return '';
}

/**
 * Auto-load .env from web/ or repo root into process.env if present.
 */
function loadDotEnvFallback() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '../.env'),
    path.resolve(here, '../../.env'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        const text = fs.readFileSync(p, 'utf8');
        for (const line of text.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
          const [key, ...rest] = trimmed.split('=');
          const val = rest.join('=').trim().replace(/^["']|["']$/g, '');
          const cleanKey = key.trim();
          if (cleanKey && !process.env[cleanKey]) {
            process.env[cleanKey] = val;
          }
        }
      } catch {
        // ignore read error
      }
    }
  }
}
loadDotEnvFallback();

/**
 * Application and multi-state dataset registry configuration.
 *
 * Defaults to a single primary state (MS) while supporting seamless expansion
 * to any state loaded into BigQuery under `<DATASET_PREFIX>_<state_code>`
 * (e.g., `a4i_telehealth_al`, `a4i_telehealth_ny`, etc.).
 */

export const CONFIG = {
  port: Number.parseInt(process.env.PORT || '8080', 10),
  host: process.env.HOST || '0.0.0.0',
  projectId: process.env.GCP_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '',
  bqLocation: process.env.A4I_LOCATION || 'US',
  datasetPrefix: process.env.A4I_DATASET_PREFIX || 'a4i_telehealth',
  defaultState: (process.env.DEFAULT_STATE || 'MS').trim().toUpperCase(),
  // Maps JavaScript API key (for frontend browser map rendering)
  mapJsApiKey: (
    process.env.MAP_JS_API_KEY ||
    process.env.MAPS_JS_API_KEY ||
    fetchSecretFromGcloud('MAP_JS_API_KEY') ||
    fetchDedicatedMapsJsKeyFromGcloud() ||
    process.env.GOOGLE_MAPS_API_KEY ||
    fetchSecretFromGcloud('GOOGLE_MAPS_API_KEY') ||
    ''
  ).trim(),
  // Routes API key (for server-side driving duration, road polyline & Agent routing)
  routesApiKey: (
    process.env.ROUTES_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    fetchSecretFromGcloud('GOOGLE_MAPS_API_KEY') ||
    fetchSecretFromGcloud('MAP_JS_API_KEY') ||
    ''
  ).trim(),
  // Backwards-compatible alias:
  googleMapsApiKey: (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.ROUTES_API_KEY ||
    fetchSecretFromGcloud('GOOGLE_MAPS_API_KEY') ||
    ''
  ).trim(),
  agentApiUrl: (process.env.AGENT_API_URL || '').trim(),
  agentAppName: (process.env.AGENT_APP_NAME || 'agent').trim(),
  // Optional comma-separated allowlist (e.g. "MS" to lock to one state, or "MS,NY,CA").
  // When empty, all discovered `a4i_telehealth_<xx>` datasets in BigQuery are available.
  enabledStates: (process.env.ENABLED_STATES || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean),
  cacheTtlMs: Number.parseInt(process.env.CACHE_TTL_MS || String(5 * 60 * 1000), 10),
  // Mobile & cross-origin API settings
  apiVersion: '1.0',
  corsOrigin: (process.env.CORS_ORIGIN || '*').trim(),
  // Guard `?refresh=1` against unauthenticated BigQuery cost amplification in production.
  // Defaults to true for local development; set ALLOW_PUBLIC_REFRESH=false + REFRESH_TOKEN in production.
  allowPublicRefresh: (process.env.ALLOW_PUBLIC_REFRESH || 'true').trim().toLowerCase() !== 'false',
  refreshToken: (process.env.REFRESH_TOKEN || '').trim(),
};

/**
 * Known metadata for the 6 A4I starter states.
 * Any additional `a4i_telehealth_<xx>` dataset added to BigQuery is also
 * auto-discovered dynamically even if not listed here.
 */
export const STATE_CATALOG = {
  MS: {
    code: 'MS',
    name: 'Mississippi',
    fips: '28',
    dataset: 'a4i_telehealth_ms',
    focusArea: 'Mississippi Delta (5 rural counties) + Hinds County urban comparator',
    highlight: '18 documented 10-year facility closures — richest post-closure triage signal',
    center: [-90.45, 33.4],
    zoom: 7.2,
  },
  AL: {
    code: 'AL',
    name: 'Alabama',
    fips: '01',
    dataset: 'a4i_telehealth_al',
    focusArea: 'Black Belt (Dallas, Wilcox, Perry, Lowndes, Sumter) + Jefferson County',
    highlight: 'Leading-zero FIPS (01) with steep rural clinic travel distances',
    center: [-87.3, 32.65],
    zoom: 7.4,
  },
  GA: {
    code: 'GA',
    name: 'Georgia',
    fips: '13',
    dataset: 'a4i_telehealth_ga',
    focusArea: 'South Georgia (Dougherty, Terrell, Crisp, Ware, Emanuel) + Fulton County',
    highlight: 'High unserved broadband share (20.6%) across rural counties',
    center: [-83.7, 32.3],
    zoom: 6.9,
  },
  TX: {
    code: 'TX',
    name: 'Texas',
    fips: '48',
    dataset: 'a4i_telehealth_tx',
    focusArea: 'Rio Grande Valley & East TX (Hidalgo, Starr, Zavala, Cherokee, Nacogdoches) + Dallas',
    highlight: '72 tracts spanning high uninsurance and rural broadband gaps',
    center: [-97.8, 29.5],
    zoom: 5.8,
  },
  CA: {
    code: 'CA',
    name: 'California',
    fips: '06',
    dataset: 'a4i_telehealth_ca',
    focusArea: 'Central Valley, Imperial & Shasta + Santa Clara urban comparator',
    highlight: 'Largest pack (101 tracts) with 17.3 pt checkup-gap spread and leading-zero FIPS (06)',
    center: [-119.5, 36.8],
    zoom: 5.5,
  },
  NY: {
    code: 'NY',
    name: 'New York',
    fips: '36',
    dataset: 'a4i_telehealth_ny',
    focusArea: 'North Country, Western & Catskills (Niagara, Chautauqua, St. Lawrence, Franklin, Delaware) + Bronx',
    highlight: '90 tracts contrasting remote rural counties against Bronx urban comparator',
    center: [-75.9, 42.9],
    zoom: 6.3,
  },
};

export function validateStateCode(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) {
    return null;
  }
  return code;
}

export function datasetNameForState(stateCode) {
  const known = STATE_CATALOG[stateCode];
  if (known?.dataset) return known.dataset;
  return `${CONFIG.datasetPrefix}_${stateCode.toLowerCase()}`;
}
