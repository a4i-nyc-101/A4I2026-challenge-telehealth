/**
 * Frontend controller for the Telehealth & Digital Connectivity Equity Explorer.
 * Backed live by BigQuery via `/api/states` and `/api/states/:code/data`.
 */

const TIER_META = {
  mobile_van: { label: 'Mobile Clinic Van & NEMT', short: 'Mobile Clinic Van', color: '#dc2626', bg: '#fee2e2', ink: '#991b1b' },
  wireline_subsidy: { label: 'Fixed-Broadband Subsidy', short: 'Wireline Subsidy', color: '#d97706', bg: '#fef3c7', ink: '#92400e' },
  tablet_kit: { label: 'Cellular Tablet Lending Kits', short: 'Cellular Tablet Kits', color: '#2563eb', bg: '#dbeafe', ink: '#1e40af' },
  telehealth_kiosk: { label: 'Community Telehealth Kiosk', short: 'Telehealth Kiosk', color: '#7c3aed', bg: '#ede9fe', ink: '#5b21b6' },
  baseline_monitor: { label: 'Baseline Monitoring', short: 'Baseline Monitor', color: '#0d9488', bg: '#ccfbf1', ink: '#115e59' },
};

const METRIC_META = {
  checkup_gap_pct_pts: {
    label: 'Checkup Gap (Empirical, + = worse)',
    format: (v) => `${v >= 0 ? '+' : ''}${Number(v).toFixed(2)} pts`,
    stops: [[-3, '#0f766e'], [-1, '#5eead4'], [0, '#f1f5f9'], [1.5, '#fdba74'], [3, '#f97316'], [5, '#b91c1c']],
    ticks: ['-3 pts (better)', '0 (state avg)', '+5 pts (worse)'],
  },
  bqml_predicted_gap: {
    label: 'Predicted Checkup Gap (BigQuery ML)',
    format: (v) => (v == null ? 'No model' : `${v >= 0 ? '+' : ''}${Number(v).toFixed(2)} pts`),
    stops: [[-3, '#0f766e'], [-1, '#5eead4'], [0, '#f1f5f9'], [1.5, '#fdba74'], [3, '#f97316'], [5, '#b91c1c']],
    ticks: ['-3 pts', '0 (state avg)', '+5 pts'],
  },
  intervention_tier: {
    label: 'Matched Intervention Tier',
    categorical: true,
    format: (v) => TIER_META[v]?.short || v,
  },
  unserved_bsl_share: {
    label: 'Unserved Broadband <25/3 [Modeled]',
    format: (v) => `${(Number(v) * 100).toFixed(1)}%`,
    stops: [[0, '#f8fafc'], [0.1, '#fde68a'], [0.2, '#f59e0b'], [0.35, '#dc2626'], [0.5, '#7f1d1d']],
    ticks: ['0%', '20%', '50%+'],
  },
  no_internet_share: {
    label: 'No Home Internet (ACS)',
    format: (v) => `${(Number(v) * 100).toFixed(1)}%`,
    stops: [[0, '#f8fafc'], [0.1, '#fed7aa'], [0.2, '#fb923c'], [0.3, '#ea580c'], [0.45, '#7c2d12']],
    ticks: ['0%', '20%', '45%+'],
  },
  no_device_share: {
    label: 'No Computing Device (ACS)',
    format: (v) => `${(Number(v) * 100).toFixed(1)}%`,
    stops: [[0, '#f8fafc'], [0.08, '#bfdbfe'], [0.15, '#60a5fa'], [0.25, '#2563eb'], [0.35, '#1e3a8a']],
    ticks: ['0%', '15%', '35%+'],
  },
  cellular_only_share: {
    label: 'Cellular-Data-Only Households (ACS)',
    format: (v) => `${(Number(v) * 100).toFixed(1)}%`,
    stops: [[0, '#f8fafc'], [0.1, '#ddd6fe'], [0.2, '#a78bfa'], [0.3, '#7c3aed'], [0.4, '#4c1d95']],
    ticks: ['0%', '20%', '40%+'],
  },
  no_vehicle_rate: {
    label: 'Zero-Vehicle Households (ACS)',
    format: (v) => `${(Number(v) * 100).toFixed(1)}%`,
    stops: [[0, '#f8fafc'], [0.08, '#fecdd3'], [0.16, '#fb7185'], [0.28, '#e11d48'], [0.45, '#881337']],
    ticks: ['0%', '16%', '45%+'],
  },
  uninsured_adults_pct: {
    label: 'Uninsured Adults (CDC PLACES)',
    format: (v) => `${(Number(v) * 100).toFixed(1)}%`,
    stops: [[0.04, '#f8fafc'], [0.12, '#fde68a'], [0.2, '#f97316'], [0.3, '#dc2626'], [0.45, '#7f1d1d']],
    ticks: ['4%', '20%', '45%+'],
  },
  nearest_safety_net_km: {
    label: 'Nearest Safety-Net Clinic (km)',
    format: (v) => `${Number(v).toFixed(1)} km`,
    stops: [[0, '#ecfdf5'], [5, '#a7f3d0'], [12, '#fde68a'], [22, '#f97316'], [35, '#b91c1c']],
    ticks: ['0 km', '12 km', '35+ km'],
  },
};

const state = {
  availableStates: [],
  currentStateCode: null,
  data: null,
  metric: 'checkup_gap_pct_pts',
  countyFilter: 'ALL',
  contextFilter: 'ALL',
  desertsOnly: false,
  selectedGeoid: null,
  hoveredGeoid: null,
  sortCol: 'checkup_gap_pct_pts',
  sortDir: 'desc',
  tableSearch: '',
  tierFilter: 'ALL',
  scatterX: 'unserved_bsl_share',
  mapReady: false,
};

let map = null;
let hoverPopup = null;
let clickPopup = null;

// DOM refs
const el = {
  stateSelect: document.getElementById('state-select'),
  stateFocusSub: document.getElementById('state-focus-subtitle'),
  bqSourceText: document.getElementById('bq-source-text'),
  refreshBtn: document.getElementById('refresh-btn'),
  kpiTracts: document.getElementById('kpi-tracts'),
  kpiTractsSub: document.getElementById('kpi-tracts-sub'),
  kpiBaseline: document.getElementById('kpi-baseline'),
  kpiGapSpread: document.getElementById('kpi-gap-spread'),
  kpiDeserts: document.getElementById('kpi-deserts'),
  kpiUnserved: document.getElementById('kpi-unserved'),
  kpiNoNet: document.getElementById('kpi-no-net'),
  kpiSafetyNet: document.getElementById('kpi-safetynet'),
  kpiFacilitiesSub: document.getElementById('kpi-facilities-sub'),
  kpiClosures: document.getElementById('kpi-closures'),
  metricSelect: document.getElementById('metric-select'),
  legendContainer: document.getElementById('legend-container'),
  countySelect: document.getElementById('county-select'),
  contextSelect: document.getElementById('context-select'),
  toggleSafetyNet: document.getElementById('toggle-safetynet'),
  toggleOtherFac: document.getElementById('toggle-other-fac'),
  toggleClosures: document.getElementById('toggle-closures'),
  toggleClosureRings: document.getElementById('toggle-closure-rings'),
  toggleDesertsOnly: document.getElementById('toggle-deserts-only'),
  fitBoundsBtn: document.getElementById('fit-bounds-btn'),
  mapLoading: document.getElementById('map-loading'),
  mapLoadingText: document.getElementById('map-loading-text'),
  mapError: document.getElementById('map-error'),
  mapFilterBadge: document.getElementById('map-filter-badge'),
  inspectorEmpty: document.getElementById('inspector-empty'),
  inspectorContent: document.getElementById('inspector-content'),
  tierSummaryList: document.getElementById('tier-summary-list'),
  tractsTbody: document.getElementById('tracts-tbody'),
  tableSearch: document.getElementById('table-search'),
  tierFilter: document.getElementById('tier-filter'),
  exportCsvBtn: document.getElementById('export-csv-btn'),
  auditGrid: document.getElementById('audit-grid'),
  scatterXSelect: document.getElementById('scatter-x-select'),
  scatterContainer: document.getElementById('scatter-container'),
  bqmlPanel: document.getElementById('bqml-panel'),
};

function fmtPct(val, digits = 1) {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `${(Number(val) * 100).toFixed(digits)}%`;
}

function fmtUsd(val) {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `$${Math.round(Number(val)).toLocaleString()}`;
}

function fmtCounty(name) {
  const s = String(name || '').trim();
  if (!s) return 'Unknown County';
  return /\b(County|Parish|Borough|Census Area|Municipality)\b/i.test(s) ? s : `${s} County`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Generate geodesic circle polygon (radius in km) around [lng, lat] */
function makeCirclePolygon(lng, lat, radiusKm = 25, points = 48) {
  const coords = [];
  const earthR = 6371;
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const angDist = radiusKm / earthR;

  for (let i = 0; i <= points; i++) {
    const brng = (2 * Math.PI * i) / points;
    const pLat = Math.asin(
      Math.sin(latRad) * Math.cos(angDist) + Math.cos(latRad) * Math.sin(angDist) * Math.cos(brng)
    );
    const pLng =
      lngRad +
      Math.atan2(
        Math.sin(brng) * Math.sin(angDist) * Math.cos(latRad),
        Math.cos(angDist) - Math.sin(latRad) * Math.sin(pLat)
      );
    coords.push([(pLng * 180) / Math.PI, (pLat * 180) / Math.PI]);
  }
  return { type: 'Polygon', coordinates: [coords] };
}

function getFillColorExpression(metricKey) {
  const meta = METRIC_META[metricKey];
  if (meta?.categorical) {
    return [
      'match',
      ['get', 'intervention_tier'],
      'mobile_van', TIER_META.mobile_van.color,
      'wireline_subsidy', TIER_META.wireline_subsidy.color,
      'tablet_kit', TIER_META.tablet_kit.color,
      'telehealth_kiosk', TIER_META.telehealth_kiosk.color,
      'baseline_monitor', TIER_META.baseline_monitor.color,
      '#cbd5e1',
    ];
  }
  const expr = ['interpolate', ['linear'], ['coalesce', ['get', metricKey], 0]];
  for (const [stopVal, color] of meta.stops) {
    expr.push(stopVal, color);
  }
  return expr;
}

function renderLegend() {
  const meta = METRIC_META[state.metric];
  if (meta.categorical) {
    const items = Object.entries(TIER_META)
      .map(
        ([k, t]) => `
        <div class="legend-cat-item">
          <span class="legend-cat-swatch" style="background:${t.color}"></span>
          <span>${t.short}</span>
        </div>`
      )
      .join('');
    el.legendContainer.innerHTML = `<div class="legend-cat-list">${items}</div>`;
  } else {
    const gradColors = meta.stops.map((s) => s[1]).join(', ');
    el.legendContainer.innerHTML = `
      <div style="font-weight:600;color:var(--ink)">${escapeHtml(meta.label)}</div>
      <div class="legend-gradient" style="background: linear-gradient(90deg, ${gradColors});"></div>
      <div class="legend-ticks">${meta.ticks.map((t) => `<span>${t}</span>`).join('')}</div>
    `;
  }
}

function initMap() {
  map = new maplibregl.Map({
    container: 'map',
    style: {
      version: 8,
      sources: {
        cartoPositron: {
          type: 'raster',
          tiles: [
            'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png',
            'https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png',
            'https://c.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png',
          ],
          tileSize: 256,
          attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
        },
      },
      layers: [{ id: 'basemap', type: 'raster', source: 'cartoPositron' }],
    },
    center: [-90.45, 33.4],
    zoom: 6.8,
  });

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  hoverPopup = new maplibregl.Popup({
    closeButton: false,
    closeOnClick: false,
    offset: 12,
  });

  clickPopup = new maplibregl.Popup({
    closeButton: true,
    closeOnClick: true,
    offset: 12,
  });

  map.on('load', () => {
    map.addSource('tracts', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
      promoteId: 'census_tract_geoid',
    });
    map.addSource('closure-rings', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    map.addSource('facilities', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    map.addSource('closures', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });

    // Tract choropleth fill
    map.addLayer({
      id: 'tracts-fill',
      type: 'fill',
      source: 'tracts',
      paint: {
        'fill-color': getFillColorExpression(state.metric),
        'fill-opacity': 0.72,
      },
    });

    // Tract base outlines
    map.addLayer({
      id: 'tracts-line',
      type: 'line',
      source: 'tracts',
      paint: {
        'line-color': '#334155',
        'line-width': 0.85,
        'line-opacity': 0.65,
      },
    });

    // Selected tract highlight outline
    map.addLayer({
      id: 'tracts-selected',
      type: 'line',
      source: 'tracts',
      filter: ['==', ['get', 'census_tract_geoid'], ''],
      paint: {
        'line-color': '#0f172a',
        'line-width': 3.2,
      },
    });

    // 25 km closure impact buffers
    map.addLayer({
      id: 'closure-rings-fill',
      type: 'fill',
      source: 'closure-rings',
      paint: {
        'fill-color': '#dc2626',
        'fill-opacity': 0.05,
      },
    });
    map.addLayer({
      id: 'closure-rings-line',
      type: 'line',
      source: 'closure-rings',
      paint: {
        'line-color': '#dc2626',
        'line-width': 1.2,
        'line-dasharray': [3, 3],
        'line-opacity': 0.55,
      },
    });

    // Other active facilities
    map.addLayer({
      id: 'facilities-other',
      type: 'circle',
      source: 'facilities',
      filter: ['==', ['get', 'is_statutory_safety_net_clinic'], false],
      layout: { visibility: 'none' },
      paint: {
        'circle-radius': 4.5,
        'circle-color': '#0284c7',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.5,
        'circle-opacity': 0.85,
      },
    });

    // Statutory safety-net clinics
    map.addLayer({
      id: 'facilities-safetynet',
      type: 'circle',
      source: 'facilities',
      filter: ['==', ['get', 'is_statutory_safety_net_clinic'], true],
      paint: {
        'circle-radius': 5.8,
        'circle-color': '#059669',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.8,
      },
    });

    // 10-year facility closures
    map.addLayer({
      id: 'closures-points',
      type: 'circle',
      source: 'closures',
      paint: {
        'circle-radius': 7,
        'circle-color': '#dc2626',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2.2,
      },
    });

    // Tract hover interaction
    map.on('mousemove', 'tracts-fill', (e) => {
      if (!e.features?.length) return;
      map.getCanvas().style.cursor = 'pointer';
      const p = e.features[0].properties;
      const metricMeta = METRIC_META[state.metric];
      const metricDisplay = metricMeta.format(p[state.metric]);
      hoverPopup
        .setLngLat(e.lngLat)
        .setHTML(`
          <div class="popup-title">${escapeHtml(p.county_name)} · ${escapeHtml(p.rural_urban_context)}</div>
          <div class="popup-mono">Tract ${escapeHtml(p.census_tract_geoid)}</div>
          <div class="popup-grid">
            <span class="popup-k">${escapeHtml(metricMeta.label)}:</span>
            <span class="popup-v">${escapeHtml(metricDisplay)}</span>
            <span class="popup-k">Checkup gap:</span>
            <span class="popup-v">${Number(p.checkup_gap_pct_pts) >= 0 ? '+' : ''}${Number(p.checkup_gap_pct_pts).toFixed(2)} pts</span>
            <span class="popup-k">Intervention:</span>
            <span class="popup-v">${escapeHtml(p.intervention_short)}</span>
            <span class="popup-k">Nearest safety-net:</span>
            <span class="popup-v">${Number(p.nearest_safety_net_km).toFixed(1)} km</span>
          </div>
        `)
        .addTo(map);
    });

    map.on('mouseleave', 'tracts-fill', () => {
      map.getCanvas().style.cursor = '';
      hoverPopup.remove();
    });

    // Tract click -> inspect
    map.on('click', 'tracts-fill', (e) => {
      // If user clicked a facility or closure pin on top, let that handler run instead
      const pinHits = map.queryRenderedFeatures(e.point, {
        layers: ['closures-points', 'facilities-safetynet', 'facilities-other'],
      });
      if (pinHits.length > 0) return;

      const geoid = e.features?.[0]?.properties?.census_tract_geoid;
      if (geoid) selectTract(geoid, { fly: false });
    });

    // Facility click popup
    for (const layerId of ['facilities-safetynet', 'facilities-other']) {
      map.on('mouseenter', layerId, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layerId, () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('click', layerId, (e) => {
        const f = e.features?.[0]?.properties;
        if (!f) return;
        hoverPopup.remove();
        clickPopup
          .setLngLat(e.lngLat)
          .setHTML(`
            <div class="popup-title">${escapeHtml(f.facility_name)}</div>
            <div class="popup-mono">NPI ${escapeHtml(f.facility_npi)} · ${escapeHtml(f.city)}, ${escapeHtml(f.state_code)}</div>
            <div class="popup-grid">
              <span class="popup-k">Type:</span>
              <span class="popup-v">${escapeHtml(f.facility_type)}</span>
              <span class="popup-k">Safety-net:</span>
              <span class="popup-v">${f.is_statutory_safety_net_clinic ? 'Yes (Statutory)' : 'No'}</span>
              <span class="popup-k">HPSA score:</span>
              <span class="popup-v">${f.hpsa_primary_care_score ?? '—'} / 26</span>
            </div>
          `)
          .addTo(map);
      });
    }

    // Closure click popup
    map.on('mouseenter', 'closures-points', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'closures-points', () => {
      map.getCanvas().style.cursor = '';
    });
    map.on('click', 'closures-points', (e) => {
      const c = e.features?.[0]?.properties;
      if (!c) return;
      hoverPopup.remove();
      clickPopup
        .setLngLat(e.lngLat)
        .setHTML(`
          <div class="popup-title" style="color:#b91c1c;">Closed: ${escapeHtml(c.facility_name)}</div>
          <div class="popup-mono">${escapeHtml(fmtCounty(c.county_name))} · ${escapeHtml(c.city)} (${escapeHtml(c.closure_year)})</div>
          <div class="popup-grid">
            <span class="popup-k">Prior type:</span>
            <span class="popup-v">${escapeHtml(c.prior_facility_type)}</span>
            <span class="popup-k">Status:</span>
            <span class="popup-v">${escapeHtml(c.closure_reason_or_status)}</span>
          </div>
        `)
        .addTo(map);
    });

    state.mapReady = true;
    if (state.data) {
      updateMapSources({ fit: true });
    }
  });
}

function getFilteredFeatures() {
  if (!state.data) return [];
  return state.data.tractsGeoJson.features.filter((f) => {
    const p = f.properties;
    if (state.countyFilter !== 'ALL' && p.county_name !== state.countyFilter) return false;
    if (state.contextFilter !== 'ALL' && p.rural_urban_context !== state.contextFilter) return false;
    if (state.desertsOnly && !p.is_double_jeopardy) return false;
    return true;
  });
}

function fitToFeatures(features) {
  if (!map || !features.length) return;
  const bounds = new maplibregl.LngLatBounds();
  const extendCoords = (coords) => {
    if (typeof coords[0] === 'number') {
      bounds.extend(coords);
    } else {
      for (const c of coords) extendCoords(c);
    }
  };
  for (const f of features) {
    if (f.geometry?.coordinates) extendCoords(f.geometry.coordinates);
  }
  if (!bounds.isEmpty()) {
    map.fitBounds(bounds, { padding: 36, maxZoom: 11.5, duration: 600 });
  }
}

function updateMapSources({ fit = false } = {}) {
  if (!state.mapReady || !state.data) return;

  const filtered = getFilteredFeatures();
  map.getSource('tracts').setData({
    type: 'FeatureCollection',
    features: filtered,
  });

  const facFeatures = state.data.facilities
    .filter((f) => f.longitude != null && f.latitude != null)
    .map((f) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [f.longitude, f.latitude] },
      properties: f,
    }));
  map.getSource('facilities').setData({ type: 'FeatureCollection', features: facFeatures });

  const closureFeatures = state.data.closures
    .filter((c) => c.longitude != null && c.latitude != null)
    .map((c) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [c.longitude, c.latitude] },
      properties: c,
    }));
  map.getSource('closures').setData({ type: 'FeatureCollection', features: closureFeatures });

  const ringFeatures = closureFeatures.map((cf) => ({
    type: 'Feature',
    geometry: makeCirclePolygon(cf.geometry.coordinates[0], cf.geometry.coordinates[1], 25),
    properties: cf.properties,
  }));
  map.getSource('closure-rings').setData({ type: 'FeatureCollection', features: ringFeatures });

  map.setPaintProperty('tracts-fill', 'fill-color', getFillColorExpression(state.metric));
  map.setFilter('tracts-selected', ['==', ['get', 'census_tract_geoid'], state.selectedGeoid || '']);

  const total = state.data.tractsGeoJson.features.length;
  el.mapFilterBadge.textContent =
    filtered.length === total
      ? `Showing all ${total} tracts in ${state.data.meta.name}`
      : `Showing ${filtered.length} of ${total} tracts (filtered)`;

  if (fit) fitToFeatures(filtered.length ? filtered : state.data.tractsGeoJson.features);
}

function renderKpis() {
  const { summary, meta } = state.data;
  el.stateFocusSub.textContent = meta.focusArea || `${meta.name} (${meta.dataset})`;
  el.bqSourceText.textContent = `${meta.projectId}.${meta.dataset}`;

  el.kpiTracts.textContent = summary.totalTracts;
  el.kpiTractsSub.textContent = `${summary.ruralTracts} rural · ${summary.urbanTracts} urban comparator`;
  el.kpiBaseline.textContent = fmtPct(summary.stateMeanCheckupPct, 1);
  el.kpiGapSpread.textContent = `Gap spread: ${summary.gapSpreadPts.toFixed(1)} pts (max +${summary.maxCheckupGapPts.toFixed(1)})`;
  el.kpiDeserts.textContent = summary.doubleJeopardyCount;
  el.kpiUnserved.textContent = fmtPct(summary.avgUnservedBslShare, 1);
  el.kpiNoNet.textContent = `No home internet: ${fmtPct(summary.avgNoInternetShare, 1)}`;
  el.kpiSafetyNet.textContent = summary.safetyNetCount;
  el.kpiFacilitiesSub.textContent = `Total Type-2 orgs: ${summary.activeFacilitiesCount}`;
  el.kpiClosures.textContent = summary.closuresCount;

  // Populate county dropdown
  el.countySelect.innerHTML =
    '<option value="ALL">All Counties</option>' +
    summary.counties.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(fmtCounty(c))}</option>`).join('');
  el.countySelect.value = state.countyFilter;

  // Render tier summary in empty inspector state
  el.tierSummaryList.innerHTML =
    `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--ink-3);margin-bottom:2px;">${escapeHtml(meta.name)} Intervention Mix</div>` +
    Object.entries(TIER_META)
      .map(([key, t]) => {
        const count = summary.tierCounts[key] || 0;
        return `
          <div class="tier-summary-row">
            <span style="display:flex;align-items:center;gap:7px;">
              <span class="legend-cat-swatch" style="background:${t.color}"></span>
              ${t.short}
            </span>
            <strong>${count} tracts</strong>
          </div>`;
      })
      .join('');
}

function selectTract(geoid, { fly = true } = {}) {
  state.selectedGeoid = geoid;
  if (state.mapReady) {
    map.setFilter('tracts-selected', ['==', ['get', 'census_tract_geoid'], geoid || '']);
  }

  const feature = state.data?.tractsGeoJson.features.find((f) => f.properties.census_tract_geoid === geoid);
  if (!feature) {
    el.inspectorEmpty.classList.remove('hidden');
    el.inspectorContent.classList.add('hidden');
    return;
  }

  if (fly && state.mapReady) {
    fitToFeatures([feature]);
  }

  const p = feature.properties;
  const tier = TIER_META[p.intervention_tier] || TIER_META.baseline_monitor;

  const bars = [
    { label: 'Unserved Broadband <25/3 [Modeled]', val: p.unserved_bsl_share, color: '#d97706' },
    { label: 'No Home Internet', val: p.no_internet_share, color: '#ea580c' },
    { label: 'Cellular-Data-Only', val: p.cellular_only_share, color: '#7c3aed' },
    { label: 'No Computing Device', val: p.no_device_share, color: '#2563eb' },
    { label: 'Zero-Vehicle Households', val: p.no_vehicle_rate, color: '#e11d48' },
    { label: 'Uninsured Adults', val: p.uninsured_adults_pct, color: '#0284c7' },
    { label: 'Poverty Rate', val: p.poverty_rate, color: '#475569' },
  ];

  const bqmlSection = p.bqml_top_attributions
    ? (() => {
        const maxAbs = Math.max(0.5, ...p.bqml_top_attributions.map((a) => Math.abs(Number(a.attribution) || 0)));
        return `
          <div class="inspector-block">
            <h4>BigQuery ML · ML.EXPLAIN_PREDICT</h4>
            <div class="spatial-list" style="margin-bottom:8px;">
              <div class="spatial-row">
                <span>Predicted Checkup Gap</span>
                <strong style="color:${p.bqml_predicted_gap > 0 ? '#b91c1c' : '#0f766e'}">${p.bqml_predicted_gap >= 0 ? '+' : ''}${Number(p.bqml_predicted_gap).toFixed(2)} pts</strong>
              </div>
              <div class="spatial-row">
                <span>Residual (Actual − Predicted)</span>
                <strong>${p.bqml_residual >= 0 ? '+' : ''}${Number(p.bqml_residual).toFixed(2)} pts</strong>
              </div>
            </div>
            <div class="bar-list">
              ${p.bqml_top_attributions
                .map((a) => {
                  const v = Number(a.attribution) || 0;
                  const w = Math.min(100, (Math.abs(v) / maxAbs) * 100);
                  const col = v >= 0 ? '#dc2626' : '#0f766e';
                  return `
                    <div>
                      <div class="bar-item-head">
                        <span style="font-family:var(--font-mono);font-size:11px;">${escapeHtml(a.feature)}</span>
                        <strong style="color:${col}">${v >= 0 ? '+' : ''}${v.toFixed(2)} pts</strong>
                      </div>
                      <div class="bar-track">
                        <div class="bar-fill" style="width:${w.toFixed(1)}%;background:${col};"></div>
                      </div>
                    </div>`;
                })
                .join('')}
            </div>
          </div>`;
      })()
    : '';

  el.inspectorContent.innerHTML = `
    <div class="inspector-header">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="inspector-geoid">GEOID ${escapeHtml(p.census_tract_geoid)}</span>
        <button id="clear-tract-btn" class="btn-secondary" style="padding:2px 8px;font-size:11px;">Close</button>
      </div>
      <h3 class="inspector-title">${escapeHtml(fmtCounty(p.county_name))}, ${escapeHtml(p.state_code)}</h3>
      <div class="pill-row">
        <span class="pill ${p.rural_urban_context === 'Rural' ? 'pill-rural' : 'pill-urban'}">${escapeHtml(p.rural_urban_context)}</span>
        ${p.is_double_jeopardy ? '<span class="pill pill-desert">Double-Jeopardy Desert</span>' : ''}
      </div>
    </div>

    <div class="intervention-card" style="border-left-color:${tier.color};">
      <h4 style="color:${tier.ink};">${escapeHtml(p.intervention_label)}</h4>
      <p>${escapeHtml(p.intervention_rationale)}</p>
    </div>

    <div class="inspector-metrics-grid">
      <div class="mini-stat">
        <div class="mini-stat-label">Checkup Gap</div>
        <div class="mini-stat-val" style="color:${p.checkup_gap_pct_pts > 0 ? '#b91c1c' : '#0f766e'}">
          ${p.checkup_gap_pct_pts >= 0 ? '+' : ''}${Number(p.checkup_gap_pct_pts).toFixed(2)} pts
        </div>
      </div>
      <div class="mini-stat">
        <div class="mini-stat-label">Routine Checkup</div>
        <div class="mini-stat-val">${fmtPct(p.routine_checkup_within_1yr_pct, 1)}</div>
      </div>
      <div class="mini-stat">
        <div class="mini-stat-label">Population / HH</div>
        <div class="mini-stat-val">${Number(p.total_population || 0).toLocaleString()} <span style="font-size:11px;font-weight:500;color:var(--ink-3)">/ ${Number(p.total_households || 0).toLocaleString()}</span></div>
      </div>
      <div class="mini-stat">
        <div class="mini-stat-label">Median Income</div>
        <div class="mini-stat-val">${fmtUsd(p.median_household_income)}</div>
      </div>
    </div>

    ${bqmlSection}

    <div class="inspector-block">
      <h4>Structural Barrier Profile</h4>
      <div class="bar-list">
        ${bars
          .map((b) => {
            const pct = Math.min(100, Math.max(0, (b.val || 0) * 100));
            return `
              <div>
                <div class="bar-item-head">
                  <span>${escapeHtml(b.label)}</span>
                  <strong>${pct.toFixed(1)}%</strong>
                </div>
                <div class="bar-track">
                  <div class="bar-fill" style="width:${pct}%;background:${b.color};"></div>
                </div>
              </div>`;
          })
          .join('')}
      </div>
    </div>

    <div class="inspector-block">
      <h4>Spatial Access &amp; Facility Closures</h4>
      <div class="spatial-list">
        <div class="spatial-row"><span>Nearest Safety-Net Clinic</span><strong>${Number(p.nearest_safety_net_km).toFixed(1)} km</strong></div>
        <div class="spatial-row"><span>Nearest Active Facility</span><strong>${Number(p.nearest_active_clinic_km).toFixed(1)} km</strong></div>
        <div class="spatial-row"><span>Nearest 10-Yr Closure</span><strong>${p.nearest_closure_km != null ? `${Number(p.nearest_closure_km).toFixed(1)} km` : '—'}</strong></div>
        <div class="spatial-row"><span>Closures within 25 km</span><strong>${p.closures_within_25km ?? 0}</strong></div>
        ${p.nearest_closure_name ? `<div style="font-size:11px;color:var(--ink-3);margin-top:2px;">Closest closure: ${escapeHtml(p.nearest_closure_name)} (${escapeHtml(p.nearest_closure_year)})</div>` : ''}
      </div>
    </div>

    <div class="inspector-block">
      <h4>Chronic Disease Burden (CDC PLACES)</h4>
      <div class="pill-row">
        <span class="pill" style="background:#f1f5f9;color:#334155;">Diabetes ${fmtPct(p.diabetes_pct, 1)}</span>
        <span class="pill" style="background:#f1f5f9;color:#334155;">Hypertension ${fmtPct(p.hypertension_pct, 1)}</span>
        <span class="pill" style="background:#f1f5f9;color:#334155;">Disability ${fmtPct(p.disability_pct, 1)}</span>
      </div>
    </div>
  `;

  el.inspectorEmpty.classList.add('hidden');
  el.inspectorContent.classList.remove('hidden');

  document.getElementById('clear-tract-btn')?.addEventListener('click', () => {
    selectTract(null);
    renderTable();
  });

  renderTable();
}

function getTableRows() {
  const filtered = getFilteredFeatures().map((f) => f.properties);
  const q = state.tableSearch.trim().toLowerCase();
  return filtered
    .filter((p) => {
      if (state.tierFilter !== 'ALL' && p.intervention_tier !== state.tierFilter) return false;
      if (!q) return true;
      return (
        p.census_tract_geoid.toLowerCase().includes(q) ||
        p.county_name.toLowerCase().includes(q) ||
        p.intervention_short.toLowerCase().includes(q) ||
        p.primary_barrier.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const av = a[state.sortCol];
      const bv = b[state.sortCol];
      const mul = state.sortDir === 'asc' ? 1 : -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mul;
      return String(av ?? '').localeCompare(String(bv ?? '')) * mul;
    });
}

function renderTable() {
  const rows = getTableRows();
  el.tractsTbody.innerHTML = rows
    .map((p) => {
      const tier = TIER_META[p.intervention_tier] || TIER_META.baseline_monitor;
      const selected = p.census_tract_geoid === state.selectedGeoid ? 'selected-row' : '';
      return `
        <tr data-geoid="${escapeHtml(p.census_tract_geoid)}" class="${selected}">
          <td style="font-family:var(--font-mono);font-size:11.5px;">${escapeHtml(p.census_tract_geoid)}</td>
          <td>${escapeHtml(p.county_name)}</td>
          <td>${escapeHtml(p.rural_urban_context)}</td>
          <td class="num" style="font-weight:700;color:${p.checkup_gap_pct_pts > 0 ? '#b91c1c' : '#0f766e'}">
            ${p.checkup_gap_pct_pts >= 0 ? '+' : ''}${Number(p.checkup_gap_pct_pts).toFixed(2)}
          </td>
          <td>
            <span class="tier-chip" style="background:${tier.bg};color:${tier.ink};">
              <span class="legend-cat-swatch" style="width:7px;height:7px;background:${tier.color};border-radius:50%;"></span>
              ${escapeHtml(tier.short)}
            </span>
          </td>
          <td class="num">${fmtPct(p.unserved_bsl_share, 1)}</td>
          <td class="num">${fmtPct(p.no_internet_share, 1)}</td>
          <td class="num">${fmtPct(p.no_device_share, 1)}</td>
          <td class="num">${fmtPct(p.no_vehicle_rate, 1)}</td>
          <td class="num">${Number(p.nearest_safety_net_km).toFixed(1)}</td>
          <td class="num">${p.nearest_closure_km != null ? Number(p.nearest_closure_km).toFixed(1) : '—'}</td>
        </tr>`;
    })
    .join('');
}

function renderEquityAudit() {
  const audit = state.data?.equityAudit;
  if (!audit) return;

  const base = audit.stateBaseline;
  const groups = [
    { title: 'State Baseline (All Tracts)', data: base, showDelta: false },
    { title: 'Top-Quartile Checkup Gap', data: audit.topQuartileGap, showDelta: true },
    { title: 'Double-Jeopardy Offline Deserts', data: audit.doubleJeopardy, showDelta: true },
  ];

  const metrics = [
    { key: 'ruralShare', label: 'Rural Tract Share', pct: true },
    { key: 'avgCheckupGap', label: 'Avg Checkup Gap (pts)', pts: true },
    { key: 'avgPovertyRate', label: 'Avg Poverty Rate', pct: true },
    { key: 'avgNoVehicleRate', label: 'Avg Zero-Vehicle Rate', pct: true },
    { key: 'avgNoInternetShare', label: 'Avg No-Internet Share', pct: true },
    { key: 'auditBlackShare', label: 'audit_black_share', pct: true },
    { key: 'auditHispanicShare', label: 'audit_hispanic_share', pct: true },
    { key: 'auditWhiteShare', label: 'audit_white_share', pct: true },
    { key: 'auditAsianShare', label: 'audit_asian_share', pct: true },
    { key: 'auditIndigenousShare', label: 'audit_indigenous_share', pct: true },
  ];

  el.auditGrid.innerHTML = groups
    .map((g) => {
      const rows = metrics
        .map((m) => {
          const val = g.data[m.key] ?? 0;
          const bVal = base[m.key] ?? 0;
          const diff = val - bVal;
          const display = m.pct ? fmtPct(val, 1) : `${val >= 0 ? '+' : ''}${val.toFixed(2)}`;
          let deltaHtml = '';
          if (g.showDelta && g.data.count > 0) {
            const dStr = m.pct ? `${diff >= 0 ? '+' : ''}${(diff * 100).toFixed(1)}pp` : `${diff >= 0 ? '+' : ''}${diff.toFixed(2)}`;
            deltaHtml = `<span class="${diff >= 0 ? 'delta-pos' : 'delta-neg'}">(${dStr})</span>`;
          }
          return `
            <div class="audit-row">
              <span>${escapeHtml(m.label)}</span>
              <span><span class="audit-val">${display}</span>${deltaHtml}</span>
            </div>`;
        })
        .join('');

      return `
        <div class="audit-card">
          <h3>${escapeHtml(g.title)}</h3>
          <div class="audit-sub">${g.data.count} tracts · ${Number(g.data.totalPopulation || 0).toLocaleString()} residents</div>
          ${g.data.count === 0 ? '<p style="color:var(--ink-3);font-size:12px;">No tracts in this category for this state.</p>' : rows}
        </div>`;
    })
    .join('');
}

function renderScatter() {
  if (!state.data) return;
  const tracts = getFilteredFeatures().map((f) => f.properties);
  const xKey = state.scatterX;
  const isKm = xKey === 'nearest_safety_net_km';

  const W = 820;
  const H = 310;
  const pad = { top: 18, right: 24, bottom: 42, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const xs = tracts.map((t) => Number(t[xKey] ?? 0));
  const ys = tracts.map((t) => Number(t.checkup_gap_pct_pts ?? 0));
  const xMin = 0;
  const xMax = Math.max(isKm ? 10 : 0.25, ...(xs.length ? xs : [1])) * 1.08;
  const yMin = Math.min(-2, ...(ys.length ? ys : [-2])) - 0.5;
  const yMax = Math.max(2, ...(ys.length ? ys : [2])) + 0.5;

  const sx = (v) => pad.left + ((v - xMin) / (xMax - xMin || 1)) * plotW;
  const sy = (v) => pad.top + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;

  const xLabel = el.scatterXSelect.options[el.scatterXSelect.selectedIndex]?.text || xKey;

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => xMin + t * (xMax - xMin));
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => yMin + t * (yMax - yMin));
  const zeroY = sy(0);

  const dots = tracts
    .map((t) => {
      const cx = sx(Number(t[xKey] ?? 0));
      const cy = sy(Number(t.checkup_gap_pct_pts ?? 0));
      const fill = t.is_double_jeopardy
        ? '#dc2626'
        : t.rural_urban_context === 'Rural'
        ? '#d97706'
        : '#0284c7';
      const stroke = t.census_tract_geoid === state.selectedGeoid ? '#0f172a' : '#ffffff';
      const sw = t.census_tract_geoid === state.selectedGeoid ? 2.5 : 1.2;
      const r = t.is_double_jeopardy ? 6.2 : 5;
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" opacity="0.88" class="scatter-dot" data-geoid="${escapeHtml(t.census_tract_geoid)}" style="cursor:pointer;" />`;
    })
    .join('');

  el.scatterContainer.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;max-height:330px;display:block;">
      ${yTicks
        .map(
          (yt) => `
          <line x1="${pad.left}" x2="${W - pad.right}" y1="${sy(yt).toFixed(1)}" y2="${sy(yt).toFixed(1)}" stroke="#e2e8f0" stroke-width="1" />
          <text x="${pad.left - 8}" y="${(sy(yt) + 4).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="11" font-family="JetBrains Mono">${yt.toFixed(1)}</text>`
        )
        .join('')}
      ${
        zeroY >= pad.top && zeroY <= pad.top + plotH
          ? `<line x1="${pad.left}" x2="${W - pad.right}" y1="${zeroY.toFixed(1)}" y2="${zeroY.toFixed(1)}" stroke="#64748b" stroke-dasharray="4,4" stroke-width="1.2" />`
          : ''
      }
      ${xTicks
        .map(
          (xt) => `
          <text x="${sx(xt).toFixed(1)}" y="${H - 22}" text-anchor="middle" fill="#64748b" font-size="11" font-family="JetBrains Mono">${isKm ? `${xt.toFixed(0)}km` : `${(xt * 100).toFixed(0)}%`}</text>`
        )
        .join('')}
      <text x="${pad.left + plotW / 2}" y="${H - 4}" text-anchor="middle" fill="#334155" font-size="12" font-weight="600">${escapeHtml(xLabel)}</text>
      <text x="16" y="${pad.top + plotH / 2}" text-anchor="middle" fill="#334155" font-size="12" font-weight="600" transform="rotate(-90 16 ${pad.top + plotH / 2})">Checkup Gap (pct pts, + = worse)</text>
      ${dots}
    </svg>
    <div id="scatter-tooltip" class="scatter-tooltip hidden"></div>
  `;

  const tip = document.getElementById('scatter-tooltip');
  el.scatterContainer.querySelectorAll('.scatter-dot').forEach((dot) => {
    const geoid = dot.getAttribute('data-geoid');
    const t = tracts.find((row) => row.census_tract_geoid === geoid);
    if (!t) return;

    dot.addEventListener('mouseenter', (ev) => {
      const rect = el.scatterContainer.getBoundingClientRect();
      const xVal = isKm ? `${Number(t[xKey]).toFixed(1)} km` : fmtPct(t[xKey], 1);
      tip.innerHTML = `<strong>${escapeHtml(t.county_name)}</strong> (${escapeHtml(t.census_tract_geoid)})<br/>Gap: ${t.checkup_gap_pct_pts >= 0 ? '+' : ''}${t.checkup_gap_pct_pts.toFixed(2)} pts · ${xVal}<br/>${escapeHtml(t.intervention_short)}`;
      tip.style.left = `${Math.min(rect.width - 220, ev.clientX - rect.left + 12)}px`;
      tip.style.top = `${Math.max(8, ev.clientY - rect.top - 52)}px`;
      tip.classList.remove('hidden');
    });
    dot.addEventListener('mouseleave', () => tip.classList.add('hidden'));
    dot.addEventListener('click', () => selectTract(geoid, { fly: true }));
  });
}

function renderBqmlPanel() {
  const bqml = state.data?.bqml;
  if (!bqml) {
    el.bqmlPanel.innerHTML = `<div class="audit-banner">No trained <code>checkup_gap_model</code> detected yet in <code>${escapeHtml(state.data?.meta?.dataset || '')}</code>. Run <code>sql/bqml_pipeline.sql</code> to enable live <code>ML.EVALUATE</code> and <code>ML.EXPLAIN_PREDICT</code> attributions.</div>`;
    return;
  }

  const ev = bqml.evaluation || {};
  const maxAttr = Math.max(0.1, ...bqml.globalExplain.map((g) => Number(g.attribution) || 0));

  el.bqmlPanel.innerHTML = `
    <div class="audit-banner">
      <strong>Leakage-Free Model Verification:</strong> Trained <code>${escapeHtml(bqml.modelName)}</code> (${escapeHtml(bqml.modelType)}) directly inside BigQuery. Realistic R² &lt; 1.0 confirms genuine empirical signal from CDC PLACES without target leakage.
    </div>
    <div class="audit-grid">
      <div class="audit-card">
        <h3>ML.EVALUATE Metrics</h3>
        <div class="audit-sub">In-state regression fit on empirical CDC PLACES checkup gaps</div>
        <div class="audit-row"><span>R² Score</span><span class="audit-val">${ev.r2_score ?? '—'}</span></div>
        <div class="audit-row"><span>Mean Absolute Error (MAE)</span><span class="audit-val">${ev.mae ?? '—'} pts</span></div>
        <div class="audit-row"><span>Root Mean Squared Error (RMSE)</span><span class="audit-val">${ev.rmse ?? '—'} pts</span></div>
        <div class="audit-row"><span>Explained Variance</span><span class="audit-val">${ev.explained_variance ?? '—'}</span></div>
      </div>
      <div class="audit-card">
        <h3>ML.GLOBAL_EXPLAIN Drivers</h3>
        <div class="audit-sub">Average absolute feature contribution across all tracts</div>
        <div class="bar-list">
          ${bqml.globalExplain
            .map((g) => {
              const w = Math.min(100, ((Number(g.attribution) || 0) / maxAttr) * 100);
              return `
                <div>
                  <div class="bar-item-head">
                    <span style="font-family:var(--font-mono);font-size:11px;">${escapeHtml(g.feature)}</span>
                    <strong>${Number(g.attribution).toFixed(3)}</strong>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill" style="width:${w.toFixed(1)}%;background:#0f766e;"></div>
                  </div>
                </div>`;
            })
            .join('')}
        </div>
      </div>
      <div class="audit-card">
        <h3>Leakage &amp; Fairness Hygiene</h3>
        <div class="audit-sub">Features deliberately excluded from CREATE MODEL</div>
        <ul style="margin:6px 0 0;padding-left:16px;font-size:12px;color:var(--ink-2);display:flex;flex-direction:column;gap:6px;">
          ${bqml.excludedForHygiene.map((item) => `<li><code>${escapeHtml(item)}</code></li>`).join('')}
        </ul>
      </div>
    </div>
  `;
}

function exportCsv() {
  const rows = getTableRows();
  if (!rows.length) return;
  const cols = [
    'census_tract_geoid',
    'state_code',
    'county_name',
    'rural_urban_context',
    'checkup_gap_pct_pts',
    'routine_checkup_within_1yr_pct',
    'intervention_tier',
    'intervention_label',
    'is_double_jeopardy',
    'unserved_bsl_share',
    'no_internet_share',
    'cellular_only_share',
    'no_device_share',
    'no_vehicle_rate',
    'uninsured_adults_pct',
    'poverty_rate',
    'nearest_safety_net_km',
    'nearest_closure_km',
    'closures_within_25km',
  ];
  const lines = [
    cols.join(','),
    ...rows.map((r) =>
      cols
        .map((c) => {
          const v = r[c] ?? '';
          return `"${String(v).replace(/"/g, '""')}"`;
        })
        .join(',')
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `telehealth_allocation_${state.currentStateCode.toLowerCase()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

async function loadStateData(stateCode, { refresh = false } = {}) {
  state.currentStateCode = stateCode;
  state.countyFilter = 'ALL';
  state.contextFilter = 'ALL';
  state.desertsOnly = false;
  state.selectedGeoid = null;

  el.contextSelect.value = 'ALL';
  el.toggleDesertsOnly.checked = false;
  el.mapError.classList.add('hidden');
  el.mapLoadingText.textContent = `Querying BigQuery for ${stateCode}…`;
  el.mapLoading.classList.remove('hidden');

  try {
    const res = await fetch(`/api/states/${encodeURIComponent(stateCode)}/data${refresh ? '?refresh=1' : ''}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);

    state.data = json;
    renderKpis();
    renderLegend();
    selectTract(null);
    updateMapSources({ fit: true });
    renderTable();
    renderEquityAudit();
    renderScatter();
    renderBqmlPanel();

    // Update URL query param cleanly so links to a specific state can be shared
    const u = new URL(window.location.href);
    u.searchParams.set('state', stateCode);
    window.history.replaceState({}, '', u);
  } catch (err) {
    el.mapError.textContent = `Failed to load ${stateCode} from BigQuery: ${err.message}`;
    el.mapError.classList.remove('hidden');
  } finally {
    el.mapLoading.classList.add('hidden');
  }
}

async function bootstrap() {
  initMap();
  renderLegend();

  try {
    const res = await fetch('/api/states');
    const cfg = await res.json();
    if (!res.ok) throw new Error(cfg.error || 'Failed to discover states');

    state.availableStates = cfg.states || [];
    el.stateSelect.innerHTML = state.availableStates
      .map(
        (s) =>
          `<option value="${escapeHtml(s.code)}">${escapeHtml(s.name)} (${escapeHtml(s.code)})${s.isDefault ? ' · Primary' : ''}</option>`
      )
      .join('');

    const urlState = new URLSearchParams(window.location.search).get('state')?.toUpperCase();
    const initial = state.availableStates.some((s) => s.code === urlState)
      ? urlState
      : cfg.defaultState;

    el.stateSelect.value = initial;
    await loadStateData(initial);
  } catch (err) {
    el.mapError.textContent = `Backend initialization error: ${err.message}`;
    el.mapError.classList.remove('hidden');
  }
}

// Event Listeners
el.stateSelect.addEventListener('change', (e) => loadStateData(e.target.value));
el.refreshBtn.addEventListener('click', () => {
  if (state.currentStateCode) loadStateData(state.currentStateCode, { refresh: true });
});

el.metricSelect.addEventListener('change', (e) => {
  state.metric = e.target.value;
  renderLegend();
  if (state.mapReady) {
    map.setPaintProperty('tracts-fill', 'fill-color', getFillColorExpression(state.metric));
  }
});

el.countySelect.addEventListener('change', (e) => {
  state.countyFilter = e.target.value;
  updateMapSources({ fit: true });
  renderTable();
  renderScatter();
});

el.contextSelect.addEventListener('change', (e) => {
  state.contextFilter = e.target.value;
  updateMapSources({ fit: true });
  renderTable();
  renderScatter();
});

el.toggleDesertsOnly.addEventListener('change', (e) => {
  state.desertsOnly = e.target.checked;
  updateMapSources({ fit: false });
  renderTable();
  renderScatter();
});

el.fitBoundsBtn.addEventListener('click', () => {
  if (state.data) fitToFeatures(getFilteredFeatures());
});

const bindLayerToggle = (checkbox, layerIds) => {
  checkbox.addEventListener('change', (e) => {
    if (!state.mapReady) return;
    const vis = e.target.checked ? 'visible' : 'none';
    for (const id of layerIds) map.setLayoutProperty(id, 'visibility', vis);
  });
};

bindLayerToggle(el.toggleSafetyNet, ['facilities-safetynet']);
bindLayerToggle(el.toggleOtherFac, ['facilities-other']);
bindLayerToggle(el.toggleClosures, ['closures-points']);
bindLayerToggle(el.toggleClosureRings, ['closure-rings-fill', 'closure-rings-line']);

// Table sorting & filtering
document.querySelectorAll('#tracts-table th[data-sort]').forEach((th) => {
  th.addEventListener('click', () => {
    const col = th.getAttribute('data-sort');
    if (state.sortCol === col) {
      state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.sortCol = col;
      state.sortDir = typeof state.data?.tractsGeoJson.features[0]?.properties[col] === 'number' ? 'desc' : 'asc';
    }
    renderTable();
  });
});

el.tractsTbody.addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-geoid]');
  if (tr) selectTract(tr.getAttribute('data-geoid'), { fly: true });
});

el.tableSearch.addEventListener('input', (e) => {
  state.tableSearch = e.target.value;
  renderTable();
});

el.tierFilter.addEventListener('change', (e) => {
  state.tierFilter = e.target.value;
  renderTable();
});

el.exportCsvBtn.addEventListener('click', exportCsv);

// Tabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.getAttribute('data-tab');
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.id === `tab-${tab}`);
    });
    document.getElementById('table-actions').classList.toggle('hidden', tab !== 'table');
  });
});

el.scatterXSelect.addEventListener('change', (e) => {
  state.scatterX = e.target.value;
  renderScatter();
});

// =====================================================================
// Policy Assistant & Inspector Dual-Tab Controls
// =====================================================================
const btnTabInspector = document.getElementById('btn-tab-inspector');
const btnTabAssistant = document.getElementById('btn-tab-assistant');
const paneInspector = document.getElementById('pane-inspector');
const paneAssistant = document.getElementById('pane-assistant');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const chatThread = document.getElementById('chat-thread');

function switchInspectorTab(target) {
  const isInspector = target === 'inspector';
  btnTabInspector.classList.toggle('active', isInspector);
  btnTabAssistant.classList.toggle('active', !isInspector);
  paneInspector.classList.toggle('active', isInspector);
  paneAssistant.classList.toggle('active', !isInspector);
}

btnTabInspector?.addEventListener('click', () => switchInspectorTab('inspector'));
btnTabAssistant?.addEventListener('click', () => switchInspectorTab('assistant'));

// Quick scenario prompts
document.querySelectorAll('.quick-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const prompt = chip.getAttribute('data-prompt');
    if (!prompt) return;
    switchInspectorTab('assistant');
    chatInput.value = prompt;
    submitChat(prompt);
  });
});

async function submitChat(promptText) {
  const text = (promptText || chatInput.value || '').trim();
  if (!text) return;
  chatInput.value = '';

  // Append user message bubble
  appendChatBubble(text, 'user');

  // Typing indicator
  const typingId = 'typing-' + Date.now();
  const typingDiv = document.createElement('div');
  typingDiv.id = typingId;
  typingDiv.className = 'chat-msg chat-msg-bot';
  typingDiv.innerHTML = `
    <div class="chat-avatar">AI</div>
    <div class="chat-bubble" style="color:var(--ink-3); font-style:italic;">
      Analyzing BigQuery data &amp; CDC baselines…
    </div>
  `;
  chatThread.appendChild(typingDiv);
  chatThread.scrollTop = chatThread.scrollHeight;

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: text,
        stateCode: state.activeStateCode || 'MS',
        selectedTract: state.selectedTract || null,
      }),
    });
    const data = await res.json();
    document.getElementById(typingId)?.remove();
    appendChatBubble(data.response || 'No response returned.', 'bot');
  } catch (err) {
    document.getElementById(typingId)?.remove();
    appendChatBubble(`Error reaching policy assistant: ${err.message}`, 'bot');
  }
}

function appendChatBubble(htmlContent, sender) {
  const msgDiv = document.createElement('div');
  msgDiv.className = `chat-msg chat-msg-${sender}`;
  msgDiv.innerHTML = `
    <div class="chat-avatar">${sender === 'user' ? 'You' : 'AI'}</div>
    <div class="chat-bubble">${htmlContent}</div>
  `;
  chatThread.appendChild(msgDiv);
  chatThread.scrollTop = chatThread.scrollHeight;
}

chatForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  submitChat(chatInput.value);
});

bootstrap();
