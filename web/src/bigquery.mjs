/**
 * Lightweight BigQuery REST API client with zero npm dependencies.
 *
 * Authentication priority:
 *  1. GCP_ACCESS_TOKEN env var (useful for CI/testing)
 *  2. GCE / Cloud Run Metadata Server (automatic on Google Cloud Run)
 *  3. Local `gcloud auth print-access-token` CLI fallback (for local development)
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CONFIG } from './config.mjs';

const execFileAsync = promisify(execFile);

const BQ_BASE = 'https://bigquery.googleapis.com/bigquery/v2';
const METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

const GCLOUD_CANDIDATES = [
  process.env.GCLOUD_BIN,
  'gcloud',
  '/Users/yi/soft/google-cloud-sdk/bin/gcloud',
  '/opt/homebrew/share/google-cloud-sdk/bin/gcloud',
  '/usr/local/bin/gcloud',
].filter(Boolean);

let cachedToken = null;
let tokenExpiresAt = 0;

async function fetchMetadataToken() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 500);
  try {
    const res = await fetch(METADATA_TOKEN_URL, {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.access_token) return null;
    const expiresInMs = Math.max(60, (data.expires_in || 1800) - 120) * 1000;
    return { token: data.access_token, expiresAt: Date.now() + expiresInMs };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGcloudCliToken() {
  let lastErr = null;
  for (const bin of GCLOUD_CANDIDATES) {
    try {
      const { stdout } = await execFileAsync(bin, ['auth', 'print-access-token'], {
        timeout: 15000,
      });
      const token = stdout.trim();
      if (token) {
        return { token, expiresAt: Date.now() + 45 * 60 * 1000 };
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Could not acquire GCP access token via Metadata Server or gcloud CLI: ${lastErr?.message || 'gcloud not found'}`
  );
}

export async function getAccessToken({ forceRefresh = false } = {}) {
  if (process.env.GCP_ACCESS_TOKEN) {
    return process.env.GCP_ACCESS_TOKEN.trim();
  }
  if (!forceRefresh && cachedToken && Date.now() < tokenExpiresAt) {
    return cachedToken;
  }

  const fromMeta = await fetchMetadataToken();
  const acquired = fromMeta || (await fetchGcloudCliToken());
  cachedToken = acquired.token;
  tokenExpiresAt = acquired.expiresAt;
  return cachedToken;
}

async function bqFetch(url, options = {}, retried = false) {
  const token = await getAccessToken({ forceRefresh: retried });
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (res.status === 401 && !retried) {
    return bqFetch(url, options, true);
  }

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const msg = json?.error?.message || `BigQuery API HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.details = json;
    throw err;
  }

  return json;
}

function parseFieldValue(val, field) {
  if (val === null || val === undefined) return null;
  if (field.mode === 'REPEATED') {
    return Array.isArray(val)
      ? val.map((item) => parseFieldValue(item.v, { ...field, mode: 'NULLABLE' }))
      : [];
  }
  if (field.type === 'RECORD' || field.type === 'STRUCT') {
    const obj = {};
    const cells = val.f || [];
    (field.fields || []).forEach((subField, idx) => {
      obj[subField.name] = parseFieldValue(cells[idx]?.v, subField);
    });
    return obj;
  }
  switch (field.type) {
    case 'INTEGER':
    case 'INT64':
      return Number.parseInt(val, 10);
    case 'FLOAT':
    case 'FLOAT64':
    case 'NUMERIC':
    case 'BIGNUMERIC':
      return Number.parseFloat(val);
    case 'BOOLEAN':
    case 'BOOL':
      return val === true || val === 'true';
    default:
      return val;
  }
}

function parseRows(schemaFields, rawRows) {
  if (!rawRows || rawRows.length === 0) return [];
  return rawRows.map((row) => {
    const obj = {};
    const cells = row.f || [];
    for (let i = 0; i < schemaFields.length; i++) {
      const field = schemaFields[i];
      obj[field.name] = parseFieldValue(cells[i]?.v, field);
    }
    return obj;
  });
}

/**
 * Runs a Standard SQL query against BigQuery and returns an array of typed row objects.
 */
export async function runQuery(sql, { projectId = CONFIG.projectId, location = CONFIG.bqLocation } = {}) {
  const url = `${BQ_BASE}/projects/${encodeURIComponent(projectId)}/queries`;
  let response = await bqFetch(url, {
    method: 'POST',
    body: JSON.stringify({
      query: sql,
      useLegacySql: false,
      location,
      timeoutMs: 30000,
      maxResults: 5000,
    }),
  });

  const jobId = response.jobReference?.jobId;
  let attempts = 0;
  while (!response.jobComplete && jobId && attempts < 20) {
    attempts += 1;
    const pollUrl = `${BQ_BASE}/projects/${encodeURIComponent(projectId)}/queries/${encodeURIComponent(jobId)}?location=${encodeURIComponent(location)}&timeoutMs=10000&maxResults=5000`;
    response = await bqFetch(pollUrl, { method: 'GET' });
  }

  if (!response.jobComplete) {
    throw new Error('BigQuery query timed out before completion');
  }

  const fields = response.schema?.fields || [];
  const allRows = parseRows(fields, response.rows);
  let pageToken = response.pageToken;

  while (pageToken && jobId) {
    const pageUrl = `${BQ_BASE}/projects/${encodeURIComponent(projectId)}/queries/${encodeURIComponent(jobId)}?location=${encodeURIComponent(location)}&maxResults=5000&pageToken=${encodeURIComponent(pageToken)}`;
    const pageResp = await bqFetch(pageUrl, { method: 'GET' });
    allRows.push(...parseRows(fields, pageResp.rows));
    pageToken = pageResp.pageToken;
  }

  return {
    rows: allRows,
    totalBytesProcessed: Number(response.totalBytesProcessed || 0),
    cacheHit: Boolean(response.cacheHit),
    jobId,
  };
}

/**
 * Lists all datasets in the configured BigQuery project to dynamically discover
 * which `a4i_telehealth_<state>` datasets exist.
 */
export async function listDatasets({ projectId = CONFIG.projectId } = {}) {
  const url = `${BQ_BASE}/projects/${encodeURIComponent(projectId)}/datasets?maxResults=200`;
  const data = await bqFetch(url, { method: 'GET' });
  return (data.datasets || []).map((ds) => ({
    datasetId: ds.datasetReference?.datasetId,
    location: ds.location,
  }));
}
