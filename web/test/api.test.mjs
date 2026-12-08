import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/server.mjs';
import { computeBudgetAllocation, TIER_CATALOG } from '../src/allocation.mjs';
import { computeRouteMetrics } from '../src/routes.mjs';

const SAMPLE_STATE_DATA = {
  meta: {
    code: 'MS',
    name: 'Mississippi',
    fips: '28',
    dataset: 'a4i_telehealth_ms',
    hasBqmlModel: true,
    fetchedAt: '2026-12-08T16:00:00.000Z',
  },
  bqml: {
    modelName: 'a4i_telehealth_ms.checkup_gap_model',
    modelType: 'LINEAR_REG (L2=0.1, ENABLE_GLOBAL_EXPLAIN=TRUE)',
    evaluation: { mae: 1.12, rmse: 1.45, r2_score: 0.42, explained_variance: 0.43 },
    globalExplain: [{ feature: 'poverty_rate', attribution: 0.85 }],
    trainedFeatures: ['poverty_rate', 'unserved_bsl_share'],
    zeroAuditColumnsVerified: true,
    zeroLeakageColumnsVerified: true,
  },
  summary: { totalTracts: 2, ruralTracts: 1, urbanTracts: 1, counties: ['Leflore County', 'Hinds County'] },
  tracts: [
    {
      census_tract_geoid: '28083950100',
      county_fips: '28083',
      county_name: 'Leflore County',
      rural_urban_context: 'Rural',
      total_population: 3200,
      checkup_gap_pct_pts: 3.4,
      bqml_predicted_gap: 3.1,
      intervention_tier: 'mobile_van',
      intervention_label: 'Mobile Clinic Van & NEMT',
      is_double_jeopardy: true,
      primary_barrier: 'Unserved Broadband (<25/3 Mbps)',
      bqml_top_attributions: [{ feature: 'unserved_bsl_share', attribution: 1.12 }],
    },
    {
      census_tract_geoid: '28049001500',
      county_fips: '28049',
      county_name: 'Hinds County',
      rural_urban_context: 'Urban Comparator',
      total_population: 2948,
      checkup_gap_pct_pts: 2.1,
      bqml_predicted_gap: 1.8,
      intervention_tier: 'tablet_kit',
      intervention_label: 'Cellular-Enabled Tablet Lending Kits',
      is_double_jeopardy: false,
      primary_barrier: 'No Home Computing Device',
      bqml_top_attributions: [{ feature: 'no_device_share', attribution: 0.65 }],
    },
  ],
  tractsGeoJson: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: '28083950100',
        geometry: { type: 'Polygon', coordinates: [[[-90.2, 33.5], [-90.1, 33.5], [-90.1, 33.6], [-90.2, 33.5]]] },
        properties: { census_tract_geoid: '28083950100' },
      },
    ],
  },
  facilities: [],
  closures: [],
};

describe('Mobile-ready Cloud Run API', () => {
  let server;
  let baseUrl;
  let fetchCalls = [];

  before(async () => {
    server = createAppServer({
      listDatasetsFn: async () => [{ datasetId: 'a4i_telehealth_ms' }, { datasetId: 'a4i_telehealth_ca' }],
      fetchStateOverviewFn: async (code, opts) => {
        fetchCalls.push({ code, opts });
        return {
          ...SAMPLE_STATE_DATA,
          meta: { ...SAMPLE_STATE_DATA.meta, code },
          tractsGeoJson: opts.includeGeometry ? SAMPLE_STATE_DATA.tractsGeoJson : null,
        };
      },
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves /api/v1/health with CORS headers', async () => {
    const res = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    const json = await res.json();
    assert.equal(json.status, 'ok');
    assert.equal(json.apiVersion, '1.0');
  });

  it('handles OPTIONS CORS preflight', async () => {
    const res = await fetch(`${baseUrl}/api/v1/states`, { method: 'OPTIONS' });
    assert.equal(res.status, 204);
    assert.match(res.headers.get('access-control-allow-methods') || '', /POST/);
  });

  it('returns tierCatalog, featureLabels, and omits browser Maps key for native mobile', async () => {
    const res = await fetch(`${baseUrl}/api/v1/states?platform=ios`);
    assert.equal(res.status, 200);
    const etag = res.headers.get('etag');
    assert.ok(etag, 'ETag header should be present');
    const body = await res.json();
    assert.equal(body.googleMapsApiKey, '');
    assert.equal(body.tierCatalog.mobile_van.unitCostUsd, TIER_CATALOG.mobile_van.unitCostUsd);
    assert.ok(body.states.some((s) => s.code === 'CA' && s.fips === '06'));

    // Verify 304 Not Modified on ETag match
    const res304 = await fetch(`${baseUrl}/api/v1/states?platform=ios`, {
      headers: { 'If-None-Match': etag },
    });
    assert.equal(res304.status, 304);
  });

  it('supports lightweight /summary without GeoJSON and ?simplify=1', async () => {
    fetchCalls = [];
    const summaryRes = await fetch(`${baseUrl}/api/v1/states/MS/summary`);
    assert.equal(summaryRes.status, 200);
    const summary = await summaryRes.json();
    assert.equal(summary.tractsGeoJson, null);
    assert.equal(summary.tracts.length, 2);
    assert.equal(fetchCalls[0].opts.includeGeometry, false);

    const simpRes = await fetch(`${baseUrl}/api/v1/states/MS/data?simplify=1`);
    assert.equal(simpRes.status, 200);
    assert.equal(fetchCalls[1].opts.simplifyMeters, 150);
  });

  it('supports single-tract lookup preserving leading-zero string GEOIDs', async () => {
    const res = await fetch(`${baseUrl}/api/v1/states/MS/tracts/28083950100`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.tract.census_tract_geoid, '28083950100');
    assert.equal(json.tract.intervention_tier, 'mobile_van');
  });

  it('computes budget allocation and grant memo via POST /api/v1/states/:code/allocate', async () => {
    const res = await fetch(`${baseUrl}/api/v1/states/MS/allocate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ budgetUsd: 200000, ruralOnly: false }),
    });
    assert.equal(res.status, 200);
    const plan = await res.json();
    assert.equal(plan.fundedTractCount, 1); // mobile_van ($165k) fits; tablet_kit ($65k) exceeds $200k
    assert.equal(plan.spentUsd, 165000);
    assert.equal(plan.remainingUsd, 35000);
    assert.match(plan.memoMarkdown, /28083950100/);

    const ruralPlan = computeBudgetAllocation(SAMPLE_STATE_DATA, { budgetUsd: 500000, ruralOnly: true });
    assert.equal(ruralPlan.fundedTractCount, 1);
    assert.equal(ruralPlan.fundedRuralPct, 100);

    const cappedPlan = computeBudgetAllocation(SAMPLE_STATE_DATA, {
      budgetUsd: 500000,
      tierCaps: { mobile_van: 0 },
    });
    assert.equal(cappedPlan.fundedTractCount, 1);
    assert.equal(cappedPlan.fundedTracts[0].intervention_tier, 'tablet_kit');
  });

  it('serves OpenAPI spec at /api/openapi.yaml', async () => {
    const res = await fetch(`${baseUrl}/api/openapi.yaml`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /openapi: 3\.1\.0/);
  });

  it('serves both UI entry points: / (Data Explorer) and /agent (Budget & Equity with Google Maps)', async () => {
    const explorerRes = await fetch(`${baseUrl}/`);
    assert.equal(explorerRes.status, 200);
    const explorerHtml = await explorerRes.text();
    assert.match(explorerHtml, /href="\/agent"/);
    assert.match(explorerHtml, /Budget &amp; Equity/);
    assert.match(explorerHtml, /href="\/topbar\.css"/);
    assert.match(explorerHtml, /class="app-topbar"/);
    assert.doesNotMatch(explorerHtml, /href="\/console"/);

    const explorerAliasRes = await fetch(`${baseUrl}/explorer`);
    assert.equal(explorerAliasRes.status, 200);

    const consoleRes = await fetch(`${baseUrl}/console`);
    assert.equal(consoleRes.status, 404);

    const agentRes = await fetch(`${baseUrl}/agent`);
    assert.equal(agentRes.status, 200);
    const agentHtml = await agentRes.text();
    assert.match(agentHtml, /Telehealth Agent/);
    assert.match(agentHtml, /Budget &amp; Equity/);
    assert.match(agentHtml, /Post-Output Equity Audit/);
    assert.match(agentHtml, /id="budgetSlider"/);
    assert.match(agentHtml, /src="\/agent\.js"/);
    assert.match(agentHtml, /href="\/topbar\.css"/);
    assert.match(agentHtml, /class="app-topbar"/);
    assert.doesNotMatch(agentHtml, /leaflet/i);
    assert.doesNotMatch(agentHtml, /href="\/console"/);
    assert.match(agentHtml, /href="\/"/);
    // Verify 3-vertical-column order: Map (left) -> Priority Tracts / Budget & Equity (middle) -> Policy Agent Chat (right)
    const mapIdx = agentHtml.indexOf('id="map"');
    const budgetIdx = agentHtml.indexOf('id="budgetPane"');
    const chatIdx = agentHtml.indexOf('id="chatMessages"');
    assert.ok(mapIdx > 0 && budgetIdx > mapIdx && chatIdx > budgetIdx, 'Expected 3-column order: map -> budget/tracts -> chat');

    const topbarCssRes = await fetch(`${baseUrl}/topbar.css`);
    assert.equal(topbarCssRes.status, 200);
    assert.match(topbarCssRes.headers.get('content-type') || '', /text\/css/);

    const agentSlashRes = await fetch(`${baseUrl}/agent/`);
    assert.equal(agentSlashRes.status, 200);

    const agentJsRes = await fetch(`${baseUrl}/agent.js`);
    assert.equal(agentJsRes.status, 200);
    assert.match(agentJsRes.headers.get('content-type') || '', /javascript/);
    const agentJs = await agentJsRes.text();
    // Chat must always route through same-origin /api/chat proxy (never browser-direct fetch to AGENT_API_URL)
    assert.match(agentJs, /fetch\(['"]\/api\/chat['"]/);
    assert.doesNotMatch(agentJs, /fetch\(appState\.agentEndpoint/);
    assert.doesNotMatch(agentJs, /Live endpoint unreachable/);
  });

  it('serves live BigQuery-grounded policy responses via POST /api/v1/chat', async () => {
    const djRes = await fetch(`${baseUrl}/api/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Which tracts are double-jeopardy offline deserts?', stateCode: 'MS' }),
    });
    assert.equal(djRes.status, 200);
    const djJson = await djRes.json();
    assert.equal(djJson.ok, true);
    assert.equal(djJson.grounded, true);
    assert.equal(djJson.agentSource, 'bigquery-grounded');
    assert.match(djJson.response, /28083950100/);
    assert.match(djJson.responseText || '', /28083950100/);

    const memoRes = await fetch(`${baseUrl}/api/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Draft a $200,000 grant allocation memo', stateCode: 'MS' }),
    });
    assert.equal(memoRes.status, 200);
    const memoJson = await memoRes.json();
    assert.equal(memoJson.ok, true);
    assert.match(memoJson.memoMarkdown || '', /28083950100/);
    assert.match(memoJson.response, /\$165,000/);

    const tractRes = await fetch(`${baseUrl}/api/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Audit tract 28083950100', stateCode: 'MS' }),
    });
    assert.equal(tractRes.status, 200);
    const tractJson = await tractRes.json();
    assert.match(tractJson.response, /Tract Audit: 28083950100/);
    assert.match(tractJson.response, /ML\.EXPLAIN_PREDICT/);
  });

  it('computes two-object routes via POST /api/v1/route and handles live/stub Routes API responses', async () => {
    const explorerRes = await fetch(`${baseUrl}/`);
    const explorerHtml = await explorerRes.text();
    assert.match(explorerHtml, /id="route-mode-btn"/);

    // Stub fallback route via HTTP endpoint
    const stubRes = await fetch(`${baseUrl}/api/v1/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: { kind: 'tract', id: '28083950100', label: 'Tract 28083950100', lat: 33.565, lng: -90.551 },
        destination: { kind: 'facility', id: '1234567890', label: 'Delta FQHC', lat: 33.743, lng: -90.724 },
        noVehicleShare: 0.18,
        forceStub: true,
      }),
    });
    assert.equal(stubRes.status, 200);
    const stubJson = await stubRes.json();
    assert.equal(stubJson.isStub, true);
    assert.ok(stubJson.straightLineKm > 0);
    assert.ok(stubJson.roadDistanceKm > stubJson.straightLineKm);
    assert.equal(stubJson.transitSeverity, 'CRITICAL_ISOLATION');

    // Invalid coordinates return 400
    const badRes = await fetch(`${baseUrl}/api/v1/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: { lat: 'bad', lng: -90 }, destination: { lat: 33.7, lng: -90.7 } }),
    });
    assert.equal(badRes.status, 400);

    // Mocked live Google Maps Routes API response with encodedPolyline
    const liveJson = await computeRouteMetrics({
      origin: { lat: 33.565, lng: -90.551, label: 'Tract A' },
      destination: { lat: 33.743, lng: -90.724, label: 'Clinic B' },
      noVehicleShare: 0.05,
      apiKey: 'test-key',
      fetchFn: async () => ({
        ok: true,
        json: async () => ({
          routes: [
            {
              distanceMeters: 42000,
              duration: '2400s',
              description: 'US-82 W',
              polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' },
            },
          ],
        }),
      }),
    });
    assert.equal(liveJson.isStub, false);
    assert.equal(liveJson.roadDistanceKm, 42);
    assert.equal(liveJson.driveTimeMinutes, 40);
    assert.equal(liveJson.encodedPolyline, '_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    assert.equal(liveJson.isTerrainBottleneck, true);
  });
});
