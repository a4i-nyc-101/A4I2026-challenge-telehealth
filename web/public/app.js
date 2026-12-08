/**
 * Frontend controller for the Telehealth & Digital Connectivity Equity Planner.
 * Powered by Google Maps JavaScript API + Live BigQuery ML (`CREATE MODEL` + `ML.EXPLAIN_PREDICT`).
 */

const TIER_META = {
  mobile_van: { label: 'Mobile Clinic Van & NEMT', short: 'Mobile Clinic Van', color: '#dc2626', bg: '#fee2e2', ink: '#991b1b', unitCost: 165000 },
  wireline_subsidy: { label: 'Fixed-Broadband Subsidy', short: 'Wireline Subsidy', color: '#d97706', bg: '#fef3c7', ink: '#92400e', unitCost: 140000 },
  tablet_kit: { label: 'Cellular Tablet Lending Kits', short: 'Cellular Tablet Kits', color: '#2563eb', bg: '#dbeafe', ink: '#1e40af', unitCost: 65000 },
  telehealth_kiosk: { label: 'Community Telehealth Kiosk', short: 'Telehealth Kiosk', color: '#7c3aed', bg: '#ede9fe', ink: '#5b21b6', unitCost: 85000 },
  baseline_monitor: { label: 'Baseline Monitoring', short: 'Baseline Monitor', color: '#0d9488', bg: '#ccfbf1', ink: '#115e59', unitCost: 25000 },
};

const FEATURE_LABELS = {
  poverty_rate: 'Household poverty rate',
  rural_urban_context: 'Rural vs. urban context',
  unserved_bsl_share: 'Unserved broadband (<25/3 Mbps)',
  uninsured_adults_pct: 'Uninsured adult share',
  no_vehicle_share: 'Zero-vehicle isolation',
  no_device_share: 'No home computing device',
  cellular_only_share: 'Cellular-data-only households',
  nearest_safety_net_km: 'Distance to safety-net clinic',
  no_internet_share: 'No home internet subscription',
};

const TRACK_PALETTES = {
  track1_choice: {
    label: '🏥 Track 1: Post-Closure Triage',
    options: {
      A: { label: 'Option A: Virtual Care Absorption', color: '#2563eb' },
      B: { label: 'Option B: Post-Closure Physical Triage', color: '#dc2626' },
    },
  },
  track2_choice: {
    label: '📶 Track 2: Wireline vs. Cellular Devices',
    options: {
      A: { label: 'Option A: Broadband Wireline Buildout', color: '#d97706' },
      B: { label: 'Option B: Cellular Tablet Loaner Kits', color: '#2563eb' },
    },
  },
  track3_choice: {
    label: '🚐 Track 3: Telehealth Kiosks vs. Mobile Van',
    options: {
      A: { label: 'Option A: Library / FQHC Telehealth Kiosk', color: '#7c3aed' },
      B: { label: 'Option B: Weekly Mobile Van ("Wheels")', color: '#dc2626' },
    },
  },
};

const METRIC_META = {
  bqml_predicted_gap: {
    label: 'Predicted Checkup Gap (BigQuery ML)',
    format: (v) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${Number(v).toFixed(2)} pts`),
    stops: [[-2.5, '#0f766e'], [-0.8, '#5eead4'], [0, '#f1f5f9'], [1.0, '#fdba74'], [2.2, '#f97316'], [3.8, '#b91c1c']],
    ticks: ['-2.5 pts', '0 (state avg)', '+3.8 pts'],
  },
  checkup_gap_pct_pts: {
    label: 'Empirical Checkup Gap (CDC PLACES)',
    format: (v) => `${v >= 0 ? '+' : ''}${Number(v).toFixed(2)} pts`,
    stops: [[-3, '#0f766e'], [-1, '#5eead4'], [0, '#f1f5f9'], [1.5, '#fdba74'], [3, '#f97316'], [5, '#b91c1c']],
    ticks: ['-3 pts (better)', '0 (state avg)', '+5 pts (worse)'],
  },
  intervention_tier: {
    label: 'Intervention Allocation Plan (5 Tiers)',
    categorical: 'tier',
    format: (v) => TIER_META[v]?.short || v,
  },
  track1_choice: {
    label: TRACK_PALETTES.track1_choice.label,
    categorical: 'track',
    format: (v, p) => (p ? `${p.track1_label} (${p.track1_conf}%)` : `Option ${v}`),
  },
  track2_choice: {
    label: TRACK_PALETTES.track2_choice.label,
    categorical: 'track',
    format: (v, p) => (p ? `${p.track2_label} (${p.track2_conf}%)` : `Option ${v}`),
  },
  track3_choice: {
    label: TRACK_PALETTES.track3_choice.label,
    categorical: 'track',
    format: (v, p) => (p ? `${p.track3_label} (${p.track3_conf}%)` : `Option ${v}`),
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

// Clean subtle dark Google Maps base styling matching slate dark theme
const CLEAN_GMAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#1e293b' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0f172a' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#94a3b8' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#cbd5e1' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#334155' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#1e293b' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#475569' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0b1326' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#64748b' }] },
];

const state = {
  availableStates: [],
  currentStateCode: null,
  data: null,
  metric: 'bqml_predicted_gap',
  countyFilter: 'ALL',
  contextFilter: 'ALL',
  desertsOnly: false,
  selectedGeoid: null,
  hoveredGeoid: null,
  sortCol: 'bqml_predicted_gap',
  sortDir: 'desc',
  tableSearch: '',
  tierFilter: 'ALL',
  countyTrack: 'track1',
  budgetUsd: 1800000,
  budgetRuralOnly: false,
  scatterX: 'unserved_bsl_share',
  mapReady: false,
  clusteringEnabled: true,
  currentZoom: 7,
  lastProposalMarkdown: '',
  routeMode: false,
  routePointA: null,
  routePointB: null,
  routeResult: null,
};

let gmap = null;
let infoWindow = null;
let facilityClusterer = null;
let safetyNetMarkers = [];
let otherFacMarkers = [];
let closureMarkers = [];
let closureCircles = [];
let routeMarkerA = null;
let routeMarkerB = null;
let routeRoadPolyline = null;
let routeStraightPolyline = null;
const tractPropsByGeoid = new Map();

const customClusterRenderer = {
  render({ count, position }) {
    let bg = '#2563eb';
    let border = '#93c5fd';
    let size = 36;
    if (count >= 100) {
      bg = '#7c3aed';
      border = '#c084fc';
      size = 46;
    } else if (count >= 30) {
      bg = '#0284c7';
      border = '#38bdf8';
      size = 40;
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size/2}" cy="${size/2}" r="${size/2 - 2}" fill="${bg}" fill-opacity="0.92" stroke="${border}" stroke-width="2.5" /><text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" fill="#ffffff" font-family="Inter, system-ui, sans-serif" font-weight="700" font-size="${size >= 44 ? 13 : 11}">${count}</text></svg>`;
    const icon = {
      url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
      scaledSize: new google.maps.Size(size, size),
      anchor: new google.maps.Point(size / 2, size / 2),
    };
    return new google.maps.Marker({
      position,
      icon,
      title: `Cluster of ${count} healthcare facilities (Click to zoom)`,
      zIndex: Number(google.maps.Marker.MAX_ZINDEX) + count,
    });
  },
};

// DOM refs
const el = {
  stateSelect: document.getElementById('state-select'),
  navAgentLink: document.getElementById('nav-agent-link'),
  navExplorerLink: document.getElementById('nav-explorer-link'),
  stateFocusSub: document.getElementById('state-focus-subtitle'),
  auditGuardPill: document.getElementById('audit-guard-pill'),
  auditGuardText: document.getElementById('audit-guard-text'),
  bqSourceText: document.getElementById('bq-source-text'),
  refreshBtn: document.getElementById('refresh-btn'),
  kpiTracts: document.getElementById('kpi-tracts'),
  kpiTractsSub: document.getElementById('kpi-tracts-sub'),
  kpiBaseline: document.getElementById('kpi-baseline'),
  kpiGapSpread: document.getElementById('kpi-gap-spread'),
  kpiBqmlR2: document.getElementById('kpi-bqml-r2'),
  kpiBqmlMae: document.getElementById('kpi-bqml-mae'),
  kpiDeserts: document.getElementById('kpi-deserts'),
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
  toggleClustering: document.getElementById('toggle-clustering'),
  mapLodBadge: document.getElementById('map-lod-badge'),
  toggleDesertsOnly: document.getElementById('toggle-deserts-only'),
  fitBoundsBtn: document.getElementById('fit-bounds-btn'),
  routeModeBtn: document.getElementById('route-mode-btn'),
  routeSwapBtn: document.getElementById('route-swap-btn'),
  routeClearBtn: document.getElementById('route-clear-btn'),
  routePointALabel: document.getElementById('route-point-a-label'),
  routePointBLabel: document.getElementById('route-point-b-label'),
  routeResultBox: document.getElementById('route-result-box'),
  mapStage: document.getElementById('map-stage'),
  hoverCard: document.getElementById('tract-hover-card'),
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
  countyTrackSelect: document.getElementById('county-track-select'),
  countyTracksGrid: document.getElementById('county-tracks-grid'),
  auditGrid: document.getElementById('audit-grid'),
  budgetSlider: document.getElementById('budget-slider'),
  budgetDisplay: document.getElementById('budget-display'),
  budgetRuralOnly: document.getElementById('budget-rural-only'),
  copyProposalBtn: document.getElementById('copy-proposal-btn'),
  proposalContent: document.getElementById('proposal-content'),
  bqmlPanel: document.getElementById('bqml-panel'),
  scatterXSelect: document.getElementById('scatter-x-select'),
  scatterContainer: document.getElementById('scatter-container'),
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

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = Number.parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0'))
      .join('')
  );
}

function interpolateStops(val, stops) {
  const v = Number(val ?? 0);
  if (v <= stops[0][0]) return stops[0][1];
  if (v >= stops[stops.length - 1][0]) return stops[stops.length - 1][1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [v0, c0] = stops[i];
    const [v1, c1] = stops[i + 1];
    if (v >= v0 && v <= v1) {
      const t = (v - v0) / (v1 - v0 || 1);
      const [r0, g0, b0] = hexToRgb(c0);
      const [r1, g1, b1] = hexToRgb(c1);
      return rgbToHex(r0 + (r1 - r0) * t, g0 + (g1 - g0) * t, b0 + (b1 - b0) * t);
    }
  }
  return '#cbd5e1';
}

function getTractColor(props, metricKey) {
  const meta = METRIC_META[metricKey];
  if (!meta) return '#cbd5e1';
  if (meta.categorical === 'tier') {
    return TIER_META[props.intervention_tier]?.color || '#cbd5e1';
  }
  if (meta.categorical === 'track') {
    const choice = props[metricKey];
    return TRACK_PALETTES[metricKey]?.options?.[choice]?.color || '#cbd5e1';
  }
  const raw = props[metricKey];
  if (raw === null || raw === undefined) return '#cbd5e1';
  return interpolateStops(raw, meta.stops);
}

function topBqmlDriverSummary(p) {
  if (p.bqml_top_attributions?.length) {
    // Prefer positive gap-increasing driver if gap > 0, else largest magnitude
    const pos = p.bqml_top_attributions.filter((a) => Number(a.attribution) > 0);
    const top = pos[0] || p.bqml_top_attributions[0];
    const name = FEATURE_LABELS[top.feature] || top.feature;
    const sign = Number(top.attribution) >= 0 ? '+' : '';
    return `${name} (${sign}${Number(top.attribution).toFixed(2)} pts)`;
  }
  return p.primary_barrier || 'Mixed barriers';
}

function renderLegend() {
  const meta = METRIC_META[state.metric];
  if (meta.categorical === 'tier') {
    const items = Object.entries(TIER_META)
      .map(
        ([, t]) => `
        <div class="legend-cat-item">
          <span class="legend-cat-swatch" style="background:${t.color}"></span>
          <span>${escapeHtml(t.short)}</span>
        </div>`
      )
      .join('');
    el.legendContainer.innerHTML = `<div class="legend-cat-list">${items}</div>`;
  } else if (meta.categorical === 'track') {
    const pal = TRACK_PALETTES[state.metric];
    const items = Object.values(pal.options)
      .map(
        (opt) => `
        <div class="legend-cat-item">
          <span class="legend-cat-swatch" style="background:${opt.color}"></span>
          <span>${escapeHtml(opt.label)}</span>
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

function loadGoogleMapsScript(apiKey) {
  if (window.google?.maps) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Maps JavaScript API script'));
    document.head.appendChild(script);
  });
}

function initGoogleMap() {
  gmap = new google.maps.Map(document.getElementById('map'), {
    center: { lat: 33.4, lng: -90.45 },
    zoom: 7,
    styles: CLEAN_GMAP_STYLE,
    mapTypeControl: true,
    mapTypeControlOptions: {
      position: google.maps.ControlPosition.TOP_RIGHT,
      mapTypeIds: ['roadmap', 'terrain', 'hybrid', 'satellite'],
    },
    streetViewControl: false,
    fullscreenControl: true,
  });

  infoWindow = new google.maps.InfoWindow();

  gmap.data.setStyle((feature) => {
    const geoid = feature.getProperty('census_tract_geoid');
    const props = tractPropsByGeoid.get(geoid) || {};
    const isSelected = geoid === state.selectedGeoid;
    const isHovered = geoid === state.hoveredGeoid;
    return {
      fillColor: getTractColor(props, state.metric),
      fillOpacity: isSelected ? 0.86 : isHovered ? 0.82 : 0.72,
      strokeColor: isSelected ? '#0f172a' : isHovered ? '#1e293b' : '#334155',
      strokeWeight: isSelected ? 3.2 : isHovered ? 2.0 : 0.85,
      strokeOpacity: isSelected ? 1.0 : 0.7,
      zIndex: isSelected ? 10 : isHovered ? 6 : 1,
    };
  });

  gmap.data.addListener('mouseover', (event) => {
    const geoid = event.feature.getProperty('census_tract_geoid');
    state.hoveredGeoid = geoid;
    gmap.data.overrideStyle(event.feature, { strokeWeight: 2.2, strokeColor: '#0f172a', zIndex: 6 });

    const p = tractPropsByGeoid.get(geoid);
    if (!p) return;
    const meta = METRIC_META[state.metric];
    const metricDisplay = meta.format(p[state.metric], p);
    el.hoverCard.innerHTML = `
      <div class="popup-title">${escapeHtml(fmtCounty(p.county_name))} · ${escapeHtml(p.rural_urban_context)}</div>
      <div class="popup-mono">Tract ${escapeHtml(p.census_tract_geoid)}</div>
      <div class="popup-grid">
        <span class="popup-k">Active layer:</span>
        <span class="popup-v">${escapeHtml(metricDisplay)}</span>
        <span class="popup-k">BQML predicted:</span>
        <span class="popup-v">${p.bqml_predicted_gap != null ? `${p.bqml_predicted_gap >= 0 ? '+' : ''}${p.bqml_predicted_gap.toFixed(2)} pts` : '—'}</span>
        <span class="popup-k">Top driver:</span>
        <span class="popup-v">${escapeHtml(topBqmlDriverSummary(p))}</span>
        <span class="popup-k">Intervention:</span>
        <span class="popup-v">${escapeHtml(p.intervention_short)}</span>
      </div>
    `;
    el.hoverCard.classList.remove('hidden');
  });

  gmap.data.addListener('mousemove', (event) => {
    if (event.domEvent && !el.hoverCard.classList.contains('hidden')) {
      const rect = el.mapStage.getBoundingClientRect();
      const x = event.domEvent.clientX - rect.left;
      const y = event.domEvent.clientY - rect.top;
      el.hoverCard.style.left = `${Math.min(rect.width - 280, Math.max(10, x + 14))}px`;
      el.hoverCard.style.top = `${Math.min(rect.height - 140, Math.max(10, y + 14))}px`;
    }
  });

  gmap.data.addListener('mouseout', (event) => {
    state.hoveredGeoid = null;
    gmap.data.revertStyle(event.feature);
    el.hoverCard.classList.add('hidden');
  });

  gmap.data.addListener('click', (event) => {
    const geoid = event.feature.getProperty('census_tract_geoid');
    if (!geoid) return;
    if (state.routeMode) {
      const p = tractPropsByGeoid.get(geoid) || {};
      const center = getFeatureCentroid(event.feature, event.latLng);
      if (center) {
        pickRouteObject({
          kind: 'tract',
          id: geoid,
          label: `Tract ${geoid} (${fmtCounty(p.county_name || '')})`,
          lat: center.lat,
          lng: center.lng,
          noVehicleShare: Number(p.no_vehicle_rate) || 0,
        });
      }
      return;
    }
    selectTract(geoid, { fly: false });
  });

  gmap.addListener('zoom_changed', () => handleZoomLod());
  gmap.addListener('idle', () => handleZoomLod());

  state.mapReady = true;
}

function handleZoomLod() {
  if (!gmap) return;
  const zoom = Math.round(gmap.getZoom() || 7);
  state.currentZoom = zoom;

  if (el.mapLodBadge) {
    let lodText = '';
    if (zoom < 8) {
      lodText = `State View (z${zoom}) · ${state.clusteringEnabled ? 'Clustered' : 'Safety-Net Focus'}`;
    } else if (zoom < 12) {
      lodText = `County View (z${zoom}) · ${state.clusteringEnabled ? 'Clustered' : 'Regional Markers'}`;
    } else {
      lodText = `Local View (z${zoom}) · Individual Providers`;
    }
    el.mapLodBadge.textContent = lodText;
  }

  // At macro zoom (< 7.5), hide buffer circles to avoid cluttering the state
  const showRings = el.toggleClosureRings?.checked ?? true;
  const ringsVisible = showRings && zoom >= 7.5;
  for (const c of closureCircles) {
    c.setVisible(ringsVisible);
  }

  // If clustering is disabled, enforce zoom threshold on general facilities to preserve performance
  if (!state.clusteringEnabled && el.toggleOtherFac?.checked) {
    const showOtherByZoom = zoom >= 9;
    for (const mk of otherFacMarkers) {
      mk.setVisible(showOtherByZoom);
    }
  }
}

function getActiveFacilityMarkers() {
  const showSafety = el.toggleSafetyNet ? el.toggleSafetyNet.checked : true;
  const showOther = el.toggleOtherFac ? el.toggleOtherFac.checked : false;
  const list = [];
  if (showSafety) list.push(...safetyNetMarkers);
  if (showOther) list.push(...otherFacMarkers);
  return list;
}

function updateFacilityOverlays() {
  const activeMarkers = getActiveFacilityMarkers();

  if (state.clusteringEnabled && window.markerClusterer?.MarkerClusterer) {
    // Hide individual markers from direct map rendering while clusterer is active
    for (const m of safetyNetMarkers) m.setMap(null);
    for (const m of otherFacMarkers) m.setMap(null);

    if (!facilityClusterer) {
      facilityClusterer = new window.markerClusterer.MarkerClusterer({
        map: gmap,
        markers: activeMarkers,
        renderer: customClusterRenderer,
      });
    } else {
      facilityClusterer.clearMarkers();
      facilityClusterer.addMarkers(activeMarkers);
      facilityClusterer.render();
    }
  } else {
    if (facilityClusterer) {
      facilityClusterer.clearMarkers();
    }
    const showSafety = el.toggleSafetyNet ? el.toggleSafetyNet.checked : true;
    const showOther = el.toggleOtherFac ? el.toggleOtherFac.checked : false;
    const zoom = gmap ? (gmap.getZoom() || 7) : 7;
    for (const m of safetyNetMarkers) {
      m.setMap(showSafety ? gmap : null);
      m.setVisible(true);
    }
    for (const m of otherFacMarkers) {
      m.setMap(showOther ? gmap : null);
      m.setVisible(zoom >= 9);
    }
  }
  handleZoomLod();
}

function clearMapOverlays() {
  if (facilityClusterer) {
    facilityClusterer.clearMarkers();
  }
  for (const m of safetyNetMarkers) m.setMap(null);
  for (const m of otherFacMarkers) m.setMap(null);
  for (const m of closureMarkers) m.setMap(null);
  for (const c of closureCircles) c.setMap(null);
  safetyNetMarkers = [];
  otherFacMarkers = [];
  closureMarkers = [];
  closureCircles = [];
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

function fitGoogleMapToFeatures(features) {
  if (!gmap || !features.length) return;
  const bounds = new google.maps.LatLngBounds();
  let count = 0;
  const extendCoords = (coords) => {
    if (typeof coords[0] === 'number') {
      bounds.extend({ lat: coords[1], lng: coords[0] });
      count += 1;
    } else {
      for (const c of coords) extendCoords(c);
    }
  };
  for (const f of features) {
    if (f.geometry?.coordinates) extendCoords(f.geometry.coordinates);
  }
  if (count > 0) {
    gmap.fitBounds(bounds, 32);
  }
}

function updateMapSources({ fit = false } = {}) {
  if (!state.mapReady || !state.data) return;

  // Clear existing GeoJSON polygons
  gmap.data.forEach((f) => gmap.data.remove(f));
  tractPropsByGeoid.clear();
  for (const feat of state.data.tractsGeoJson.features) {
    tractPropsByGeoid.set(feat.properties.census_tract_geoid, feat.properties);
  }

  const filtered = getFilteredFeatures();
  gmap.data.addGeoJson({
    type: 'FeatureCollection',
    features: filtered,
  });

  // Rebuild facility & closure overlays
  clearMapOverlays();

  const selectedCounty = state.countyFilter;
  const showClosures = el.toggleClosures.checked;
  const showRings = el.toggleClosureRings.checked && (gmap?.getZoom() || 7) >= 7.5;

  for (const f of state.data.facilities) {
    if (f.latitude == null || f.longitude == null) continue;
    if (selectedCounty !== 'ALL' && f.county_name !== selectedCounty) continue;
    const isSafety = Boolean(f.is_statutory_safety_net_clinic);
    const marker = new google.maps.Marker({
      position: { lat: f.latitude, lng: f.longitude },
      map: null,
      title: f.facility_name,
      zIndex: isSafety ? 22 : 16,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: isSafety ? 6 : 4.5,
        fillColor: isSafety ? '#059669' : '#0284c7',
        fillOpacity: 0.95,
        strokeColor: '#ffffff',
        strokeWeight: 1.8,
      },
    });
    marker.addListener('click', () => {
      if (state.routeMode) {
        pickRouteObject({
          kind: 'facility',
          id: f.facility_npi,
          label: f.facility_name,
          lat: f.latitude,
          lng: f.longitude,
        });
        return;
      }
      infoWindow.setContent(`
        <div style="font-family:Inter,sans-serif;max-width:250px;">
          <div class="popup-title">${escapeHtml(f.facility_name)}</div>
          <div class="popup-mono">NPI ${escapeHtml(f.facility_npi)} · ${escapeHtml(f.city)}, ${escapeHtml(f.state_code)}</div>
          <div class="popup-grid">
            <span class="popup-k">Type:</span>
            <span class="popup-v">${escapeHtml(f.facility_type)}</span>
            <span class="popup-k">Safety-net:</span>
            <span class="popup-v">${isSafety ? 'Yes (Statutory)' : 'No'}</span>
            <span class="popup-k">HPSA score:</span>
            <span class="popup-v">${f.hpsa_primary_care_score ?? '—'} / 26</span>
          </div>
        </div>
      `);
      infoWindow.open({ anchor: marker, map: gmap });
    });
    if (isSafety) safetyNetMarkers.push(marker);
    else otherFacMarkers.push(marker);
  }

  for (const c of state.data.closures) {
    if (c.latitude == null || c.longitude == null) continue;
    if (selectedCounty !== 'ALL' && c.county_name !== selectedCounty) continue;
    const pos = { lat: c.latitude, lng: c.longitude };

    const circle = new google.maps.Circle({
      center: pos,
      radius: 25000, // 25 km driving-distance proxy
      map: showRings ? gmap : null,
      fillColor: '#dc2626',
      fillOpacity: 0.055,
      strokeColor: '#dc2626',
      strokeOpacity: 0.48,
      strokeWeight: 1.2,
      clickable: false,
      zIndex: 4,
    });
    closureCircles.push(circle);

    const marker = new google.maps.Marker({
      position: pos,
      map: showClosures ? gmap : null,
      title: `Closed (${c.closure_year}): ${c.facility_name}`,
      zIndex: 30,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 7.2,
        fillColor: '#dc2626',
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 2.2,
      },
    });
    marker.addListener('click', () => {
      if (state.routeMode) {
        pickRouteObject({
          kind: 'closure',
          id: c.facility_name,
          label: `Closed (${c.closure_year}): ${c.facility_name}`,
          lat: c.latitude,
          lng: c.longitude,
        });
        return;
      }
      infoWindow.setContent(`
        <div style="font-family:Inter,sans-serif;max-width:255px;">
          <div class="popup-title" style="color:#b91c1c;">Closed: ${escapeHtml(c.facility_name)}</div>
          <div class="popup-mono">${escapeHtml(fmtCounty(c.county_name))} · ${escapeHtml(c.city)} (${escapeHtml(c.closure_year)})</div>
          <div class="popup-grid">
            <span class="popup-k">Prior type:</span>
            <span class="popup-v">${escapeHtml(c.prior_facility_type)}</span>
            <span class="popup-k">Status:</span>
            <span class="popup-v">${escapeHtml(c.closure_reason_or_status)}</span>
          </div>
        </div>
      `);
      infoWindow.open({ anchor: marker, map: gmap });
    });
    closureMarkers.push(marker);
  }

  updateFacilityOverlays();

  const total = state.data.tractsGeoJson.features.length;
  el.mapFilterBadge.textContent =
    filtered.length === total
      ? `Google Maps · Showing all ${total} tracts in ${state.data.meta.name}`
      : `Google Maps · Showing ${filtered.length} of ${total} tracts (filtered)`;

  if (fit) fitGoogleMapToFeatures(filtered.length ? filtered : state.data.tractsGeoJson.features);
}

function renderKpis() {
  const { summary, meta, bqml } = state.data;
  el.stateFocusSub.textContent = meta.focusArea || `${meta.name} (${meta.dataset})`;
  el.bqSourceText.textContent = `${meta.projectId}.${meta.dataset}`;

  if (bqml?.zeroAuditColumnsVerified) {
    el.auditGuardText.textContent = `Verified: 0 audit_* cols in BQML (${bqml.trainedFeatures?.length || 9} structural inputs)`;
  }

  el.kpiTracts.textContent = summary.totalTracts;
  el.kpiTractsSub.textContent = `${summary.ruralTracts} rural · ${summary.urbanTracts} urban comparator`;
  el.kpiBaseline.textContent = fmtPct(summary.stateMeanCheckupPct, 1);
  el.kpiGapSpread.textContent = `Spread: ${summary.gapSpreadPts.toFixed(1)} pts (max +${summary.maxCheckupGapPts.toFixed(1)})`;

  if (bqml?.evaluation) {
    el.kpiBqmlR2.textContent = bqml.evaluation.r2_score.toFixed(3);
    el.kpiBqmlMae.textContent = `MAE ${bqml.evaluation.mae.toFixed(2)} pts · 0 audit_* cols`;
  } else {
    el.kpiBqmlR2.textContent = '—';
    el.kpiBqmlMae.textContent = 'No model found';
  }

  el.kpiDeserts.textContent = summary.doubleJeopardyCount;
  el.kpiSafetyNet.textContent = summary.safetyNetCount;
  el.kpiFacilitiesSub.textContent = `Total Type-2 orgs: ${summary.activeFacilitiesCount}`;
  el.kpiClosures.textContent = summary.closuresCount;

  el.countySelect.innerHTML =
    '<option value="ALL">All Counties</option>' +
    summary.counties.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(fmtCounty(c))}</option>`).join('');
  el.countySelect.value = state.countyFilter;

  el.tierSummaryList.innerHTML =
    `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--ink-3);margin-bottom:2px;">${escapeHtml(meta.name)} Allocation Summary</div>` +
    Object.entries(TIER_META)
      .map(([key, t]) => {
        const count = summary.tierCounts[key] || 0;
        return `
          <div class="tier-summary-row">
            <span style="display:flex;align-items:center;gap:7px;">
              <span class="legend-cat-swatch" style="background:${t.color}"></span>
              ${escapeHtml(t.short)}
            </span>
            <strong>${count} tracts</strong>
          </div>`;
      })
      .join('');
}

function selectTract(geoid, { fly = true } = {}) {
  state.selectedGeoid = geoid;
  if (state.mapReady) {
    // Re-evaluate Data layer styling to highlight selected tract
    gmap.data.setStyle(gmap.data.getStyle());
  }

  const feature = state.data?.tractsGeoJson.features.find((f) => f.properties.census_tract_geoid === geoid);
  if (!feature) {
    el.inspectorEmpty.classList.remove('hidden');
    el.inspectorContent.classList.add('hidden');
    return;
  }

  if (fly && state.mapReady) {
    fitGoogleMapToFeatures([feature]);
  }

  const p = feature.properties;
  const tier = TIER_META[p.intervention_tier] || TIER_META.baseline_monitor;

  const bqmlSection = p.bqml_top_attributions
    ? (() => {
        const maxAbs = Math.max(0.4, ...p.bqml_top_attributions.map((a) => Math.abs(Number(a.attribution) || 0)));
        return `
          <div class="inspector-block">
            <h4>Why Falling Behind · ML.EXPLAIN_PREDICT</h4>
            <div class="spatial-list" style="margin-bottom:8px;">
              <div class="spatial-row">
                <span>BQML Predicted Gap</span>
                <strong style="color:${p.bqml_predicted_gap > 0 ? '#b91c1c' : '#0f766e'}">${p.bqml_predicted_gap >= 0 ? '+' : ''}${Number(p.bqml_predicted_gap).toFixed(2)} pts</strong>
              </div>
              <div class="spatial-row">
                <span>Empirical Actual Gap</span>
                <strong>${p.checkup_gap_pct_pts >= 0 ? '+' : ''}${Number(p.checkup_gap_pct_pts).toFixed(2)} pts</strong>
              </div>
            </div>
            <div class="bar-list">
              ${p.bqml_top_attributions
                .map((a) => {
                  const v = Number(a.attribution) || 0;
                  const w = Math.min(100, (Math.abs(v) / maxAbs) * 100);
                  const col = v >= 0 ? '#dc2626' : '#0f766e';
                  const friendly = FEATURE_LABELS[a.feature] || a.feature;
                  return `
                    <div>
                      <div class="bar-item-head">
                        <span>${escapeHtml(friendly)}</span>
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

    ${bqmlSection}

    <div class="inspector-block">
      <h4>3-Track Option A vs. Option B Confidence</h4>
      <div class="spatial-list">
        <div class="spatial-row">
          <span>🏥 Closure Triage</span>
          <strong>${escapeHtml(p.track1_choice)}: ${p.track1_conf}%</strong>
        </div>
        <div style="font-size:11px;color:var(--ink-3);margin-top:-3px;margin-bottom:4px;">${escapeHtml(p.track1_label)}</div>
        <div class="spatial-row">
          <span>📶 Grant Cycle</span>
          <strong>${escapeHtml(p.track2_choice)}: ${p.track2_conf}%</strong>
        </div>
        <div style="font-size:11px;color:var(--ink-3);margin-top:-3px;margin-bottom:4px;">${escapeHtml(p.track2_label)}</div>
        <div class="spatial-row">
          <span>🚐 FQHC Operating Yr</span>
          <strong>${escapeHtml(p.track3_choice)}: ${p.track3_conf}%</strong>
        </div>
        <div style="font-size:11px;color:var(--ink-3);margin-top:-3px;">${escapeHtml(p.track3_label)}</div>
      </div>
    </div>

    <div class="inspector-block">
      <h4>Spatial Access &amp; Demographics</h4>
      <div class="spatial-list">
        <div class="spatial-row"><span>Population / Households</span><strong>${Number(p.total_population || 0).toLocaleString()} / ${Number(p.total_households || 0).toLocaleString()}</strong></div>
        <div class="spatial-row"><span>Median Household Income</span><strong>${fmtUsd(p.median_household_income)}</strong></div>
        <div class="spatial-row"><span>Unserved BSLs [Modeled]</span><strong>${fmtPct(p.unserved_bsl_share, 1)}</strong></div>
        <div class="spatial-row"><span>No Device / Cellular-Only</span><strong>${fmtPct(p.no_device_share, 1)} / ${fmtPct(p.cellular_only_share, 1)}</strong></div>
        <div class="spatial-row"><span>Nearest Safety-Net Clinic</span><strong>${Number(p.nearest_safety_net_km).toFixed(1)} km</strong></div>
        <div class="spatial-row"><span>Nearest 10-Yr Closure</span><strong>${p.nearest_closure_km != null ? `${Number(p.nearest_closure_km).toFixed(1)} km` : '—'} (${p.closures_within_25km ?? 0} within 25km)</strong></div>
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
        topBqmlDriverSummary(p).toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const av = a[state.sortCol] ?? -999;
      const bv = b[state.sortCol] ?? -999;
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
      const pred = p.bqml_predicted_gap;
      return `
        <tr data-geoid="${escapeHtml(p.census_tract_geoid)}" class="${selected}">
          <td style="font-family:var(--font-mono);font-size:11.5px;">${escapeHtml(p.census_tract_geoid)}</td>
          <td>${escapeHtml(fmtCounty(p.county_name))}</td>
          <td>${escapeHtml(p.rural_urban_context)}</td>
          <td class="num" style="font-weight:700;color:${(pred ?? 0) > 0 ? '#b91c1c' : '#0f766e'}">
            ${pred != null ? `${pred >= 0 ? '+' : ''}${Number(pred).toFixed(2)}` : '—'}
          </td>
          <td class="num">${p.checkup_gap_pct_pts >= 0 ? '+' : ''}${Number(p.checkup_gap_pct_pts).toFixed(2)}</td>
          <td style="font-size:11.5px;color:var(--ink-2);">${escapeHtml(topBqmlDriverSummary(p))}</td>
          <td>
            <span class="tier-chip" style="background:${tier.bg};color:${tier.ink};">
              <span class="legend-cat-swatch" style="width:7px;height:7px;background:${tier.color};border-radius:50%;"></span>
              ${escapeHtml(tier.short)}
            </span>
          </td>
          <td class="num">${fmtPct(p.unserved_bsl_share, 1)}</td>
          <td class="num">${fmtPct(p.no_device_share, 1)}</td>
          <td class="num">${Number(p.nearest_safety_net_km).toFixed(1)}</td>
          <td class="num">${p.nearest_closure_km != null ? Number(p.nearest_closure_km).toFixed(1) : '—'}</td>
        </tr>`;
    })
    .join('');
}

function renderCountyTracks() {
  const counties = state.data?.countyDecisions || [];
  const tKey = state.countyTrack; // 'track1' | 'track2' | 'track3'
  const mapMetricKey = `${tKey}_choice`;
  const pal = TRACK_PALETTES[mapMetricKey];

  el.countyTracksGrid.innerHTML = counties
    .map((c) => {
      const tr = c[tKey];
      const optColor = pal?.options?.[tr.winner]?.color || '#0f766e';
      return `
        <div class="audit-card county-card" data-county="${escapeHtml(c.countyName)}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <h3>${escapeHtml(fmtCounty(c.countyName))}</h3>
            <span class="pill ${c.context === 'Rural' ? 'pill-rural' : 'pill-urban'}">${escapeHtml(c.context)}</span>
          </div>
          <div class="audit-sub">${c.tractCount} tracts · ${Number(c.totalPopulation).toLocaleString()} pop · Avg Predicted Gap: ${c.avgPredictedGap >= 0 ? '+' : ''}${c.avgPredictedGap} pts</div>
          <div style="padding:8px 10px;border-radius:7px;background:#fff;border-left:4px solid ${optColor};margin-bottom:8px;">
            <div style="font-weight:700;color:${optColor};font-size:12.5px;">${escapeHtml(tr.recommendation)}</div>
            <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-top:4px;color:var(--ink-2);">
              <span>Decision Confidence: <strong>${tr.confidence}%</strong></span>
              <span>Tract Split: ${tr.tractsA} A / ${tr.tractsB} B</span>
            </div>
            <div class="bar-track" style="margin-top:5px;">
              <div class="bar-fill" style="width:${tr.confidence}%;background:${optColor};"></div>
            </div>
          </div>
          <div class="audit-row"><span>Population Consensus</span><span class="audit-val">${tr.consensusPct}%</span></div>
          <div class="audit-row"><span>10-Yr Closures within 25 km</span><span class="audit-val">${c.closuresWithin25km}</span></div>
        </div>
      `;
    })
    .join('');

  el.countyTracksGrid.querySelectorAll('.county-card').forEach((card) => {
    card.addEventListener('click', () => {
      const cname = card.getAttribute('data-county');
      state.countyFilter = cname;
      state.metric = mapMetricKey;
      el.countySelect.value = cname;
      el.metricSelect.value = mapMetricKey;
      renderLegend();
      updateMapSources({ fit: true });
      renderTable();
    });
  });
}

function renderEquityAudit() {
  const audit = state.data?.equityAudit;
  if (!audit) return;

  const base = audit.stateBaseline;
  const groups = [
    { title: 'State Baseline (All Tracts)', data: base, showDelta: false },
    { title: 'Top-Quartile Priority Tracts', data: audit.topQuartileGap, showDelta: true },
    { title: 'Double-Jeopardy Offline Deserts', data: audit.doubleJeopardy, showDelta: true },
  ];

  const metrics = [
    { key: 'ruralShare', label: 'Rural Tract Share', pct: true },
    { key: 'avgCheckupGap', label: 'Avg Checkup Gap (pts)', pts: true },
    { key: 'avgPovertyRate', label: 'Avg Poverty Rate', pct: true },
    { key: 'avgNoVehicleRate', label: 'Avg Zero-Vehicle Rate', pct: true },
    { key: 'avgNoInternetShare', label: 'Avg No-Internet Share', pct: true },
    { key: 'auditBlackShare', label: 'audit_black_share (Post-Output)', pct: true },
    { key: 'auditHispanicShare', label: 'audit_hispanic_share (Post-Output)', pct: true },
    { key: 'auditWhiteShare', label: 'audit_white_share (Post-Output)', pct: true },
    { key: 'auditAsianShare', label: 'audit_asian_share (Post-Output)', pct: true },
    { key: 'auditIndigenousShare', label: 'audit_indigenous_share (Post-Output)', pct: true },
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
          ${g.data.count === 0 ? '<p style="color:var(--ink-3);font-size:12px;">No tracts in this category.</p>' : rows}
        </div>`;
    })
    .join('');
}

let proposalRequestSeq = 0;

async function renderGrantProposal() {
  if (!state.data || !state.currentStateCode) return;
  const seq = ++proposalRequestSeq;
  const { meta, summary, bqml, equityAudit } = state.data;
  const budget = state.budgetUsd;
  el.budgetDisplay.textContent = fmtUsd(budget);

  let plan = null;
  try {
    const res = await fetch(`/api/states/${encodeURIComponent(state.currentStateCode)}/allocate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        budgetUsd: budget,
        ruralOnly: state.budgetRuralOnly,
        ...(state.countyFilter !== 'ALL' ? { counties: [state.countyFilter] } : {}),
      }),
    });
    if (res.ok) plan = await res.json();
  } catch {
    // Fall back to client-side calculation below if offline
  }
  if (seq !== proposalRequestSeq) return;

  let spent = 0;
  let remaining = budget;
  let funded = [];
  const fundedByTier = {};
  let fundedPop = 0;
  let fundedRuralPct = '0.0';

  if (plan) {
    spent = plan.spentUsd ?? 0;
    remaining = plan.remainingUsd ?? Math.max(0, budget - spent);
    funded = (plan.fundedTracts || []).map((t) => ({ ...t, unitCost: t.unit_cost_usd }));
    for (const row of plan.tierBreakdown || []) {
      fundedByTier[row.tier] = row.count;
    }
    fundedPop = plan.fundedPopulation ?? 0;
    fundedRuralPct = Number(plan.fundedRuralPct ?? 0).toFixed(1);
  } else {
    const candidates = state.data.tractsGeoJson.features
      .map((f) => f.properties)
      .filter((p) => (!state.budgetRuralOnly || p.rural_urban_context === 'Rural'))
      .filter((p) => (state.countyFilter === 'ALL' || p.county_name === state.countyFilter))
      .sort((a, b) => (b.bqml_predicted_gap ?? b.checkup_gap_pct_pts) - (a.bqml_predicted_gap ?? a.checkup_gap_pct_pts));

    for (const t of candidates) {
      const cost = TIER_META[t.intervention_tier]?.unitCost || 100000;
      if (spent + cost <= budget) {
        spent += cost;
        funded.push({ ...t, unitCost: cost });
        fundedByTier[t.intervention_tier] = (fundedByTier[t.intervention_tier] || 0) + 1;
      }
    }
    remaining = Math.max(0, budget - spent);
    fundedPop = funded.reduce((s, t) => s + (t.total_population || 0), 0);
    fundedRuralPct = funded.length
      ? ((funded.filter((t) => t.rural_urban_context === 'Rural').length / funded.length) * 100).toFixed(1)
      : '0.0';
  }

  const top5 = funded.slice(0, 5);
  const r2 = bqml?.evaluation?.r2_score ?? '—';
  const mae = bqml?.evaluation?.mae ?? '—';
  const baseAudit = equityAudit?.stateBaseline || {};
  const topAudit = equityAudit?.topQuartileGap || {};

  const md = plan?.memoMarkdown || `# Executive Grant Allocation Memo — ${meta.name} (${meta.code})
**To:** State Broadband & Rural Health Equity Grant Board
**Budget Allocated:** ${fmtUsd(spent)} of ${fmtUsd(budget)} (${funded.length} priority census tracts covering ${fundedPop.toLocaleString()} residents)
**Model Backbone:** BigQuery ML \`${meta.dataset}.checkup_gap_model\` (\`LINEAR_REG\`, \`R² = ${r2}\`, \`MAE = ${mae} pct pts\`, **0 \`audit_*\` demographic columns used in training**)

## 1. Why Blanket Tablet Grants Will Fail in ${meta.name}
Across ${meta.name}'s ${summary.totalTracts} analyzed tracts (${summary.ruralTracts} rural + ${summary.urbanTracts} urban comparator; ${summary.closuresCount} documented 10-year facility closures), **${summary.doubleJeopardyCount} tracts are Double-Jeopardy Offline Deserts**—neighborhoods facing high unserved broadband (\`<25/3 Mbps\`) alongside clinic travel burdens or zero-vehicle isolation. Mailing cellular tablets into dead zones strands grant funds; instead, \`ML.EXPLAIN_PREDICT\` matches each funded tract's local barrier driver to the right intervention:
- **Mobile Clinic Vans & NEMT ($165k/tract):** ${fundedByTier.mobile_van || 0} tracts
- **Fixed-Broadband Last-Mile Subsidies ($140k/tract):** ${fundedByTier.wireline_subsidy || 0} tracts
- **Community Telehealth Kiosks at FQHCs/Libraries ($85k/tract):** ${fundedByTier.telehealth_kiosk || 0} tracts
- **Cellular-Enabled Tablet Lending Kits ($65k/tract):** ${fundedByTier.tablet_kit || 0} tracts

## 2. Top 5 Funded Priority Tracts (Ranked by BQML Predicted Shortfall)
${top5
  .map(
    (t, idx) =>
      `${idx + 1}. **Tract ${t.census_tract_geoid}** (${fmtCounty(t.county_name)}, ${t.rural_urban_context}) — Predicted Gap: **+${Number(t.bqml_predicted_gap ?? t.checkup_gap_pct_pts).toFixed(2)} pts** | Top Driver: *${t.top_driver || topBqmlDriverSummary(t)}* → **${t.intervention_label}** (${fmtUsd(t.unitCost)})`
  )
  .join('\n')}

## 3. Post-Output Equity Audit ("Who Lives Here")
All \`audit_*\` demographic shares were strictly excluded from \`CREATE MODEL\` and joined post-output:
- **Rural Coverage:** ${fundedRuralPct}% of funded tracts are rural high-need communities.
- **Economic & Mobility Need:** Priority tracts average **${fmtPct(topAudit.avgPovertyRate, 1)}** poverty (vs. ${fmtPct(baseAudit.avgPovertyRate, 1)} state baseline) and **${fmtPct(topAudit.avgNoVehicleRate, 1)}** zero-vehicle households (vs. ${fmtPct(baseAudit.avgNoVehicleRate, 1)} baseline).
- **Demographic Reach (Top-Quartile Priority vs. Baseline):** Black share ${fmtPct(topAudit.auditBlackShare, 1)} (vs. ${fmtPct(baseAudit.auditBlackShare, 1)}), Hispanic share ${fmtPct(topAudit.auditHispanicShare, 1)} (vs. ${fmtPct(baseAudit.auditHispanicShare, 1)}), White share ${fmtPct(topAudit.auditWhiteShare, 1)} (vs. ${fmtPct(baseAudit.auditWhiteShare, 1)}), Indigenous share ${fmtPct(topAudit.auditIndigenousShare, 1)}.

## 4. Data Provenance & Limitations Caveat
Routine checkup shortfalls come from **100% empirical CDC PLACES** (\`cwsq-ngmh\`), household internet/device/vehicle shares from **US Census ACS 5-Year**, and organizational facilities/closures from **CMS NPPES Type-2 entities** (zero individual clinicians) and the **UNC Sheps Center**. Broadband location counts (\`fcc_broadband_coverage_by_tract\`) are **[Modeled]** from FCC BDC speed-tier benchmarks, and \`ST_DISTANCE\` measures straight-line kilometers rather than highway drive times.`;

  state.lastProposalMarkdown = md;

  el.proposalContent.innerHTML = `
    <h3>Executive Grant Allocation Memo — ${escapeHtml(meta.name)} (${escapeHtml(meta.code)})</h3>
    <div style="color:var(--ink-2);font-size:12.5px;margin-bottom:10px;">
      <strong>Allocated:</strong> ${fmtUsd(spent)} of ${fmtUsd(budget)} (${fmtUsd(remaining)} reserve) across <strong>${funded.length} tracts</strong> (${fundedPop.toLocaleString()} residents · ${fundedRuralPct}% rural) · <strong>Model:</strong> <code>${escapeHtml(meta.dataset)}.checkup_gap_model</code> (<code>R² = ${r2}</code>, 0 <code>audit_*</code> training features)
    </div>

    <h4>1. Recommended Budget Split (Synced with Shared <code>/api/states/${escapeHtml(meta.code)}/allocate</code> Engine)</h4>
    <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;">
      ${['mobile_van', 'wireline_subsidy', 'telehealth_kiosk', 'tablet_kit']
        .map((k) => {
          const t = TIER_META[k];
          const n = fundedByTier[k] || 0;
          return `
            <div class="mini-stat" style="border-left:3px solid ${t.color};">
              <div class="mini-stat-label">${escapeHtml(t.short)}</div>
              <div class="mini-stat-val">${n} tracts</div>
              <div style="font-size:11px;color:var(--ink-3);">${fmtUsd(n * t.unitCost)}</div>
            </div>`;
        })
        .join('')}
    </div>

    <h4>2. Top 5 Funded Priority Tracts (by BQML Predicted Checkup Gap)</h4>
    <ol style="margin:4px 0 0;padding-left:20px;">
      ${top5
        .map(
          (t) =>
            `<li style="margin-bottom:4px;"><strong>Tract ${escapeHtml(t.census_tract_geoid)}</strong> (${escapeHtml(fmtCounty(t.county_name))}, ${escapeHtml(t.rural_urban_context)}) — Predicted Gap: <strong style="color:#f87171;">+${Number(t.bqml_predicted_gap ?? t.checkup_gap_pct_pts).toFixed(2)} pts</strong> · Driver: <em>${escapeHtml(t.top_driver || topBqmlDriverSummary(t))}</em> → <strong>${escapeHtml(t.intervention_label)}</strong> (${fmtUsd(t.unitCost)})</li>`
        )
        .join('')}
    </ol>

    <h4>3. Post-Output Equity Audit &amp; Provenance Honesty</h4>
    <p style="margin:4px 0;">
      <strong>Strict Fairness Separation:</strong> Zero <code>audit_*</code> columns were passed to <code>CREATE MODEL</code>. Joining post-output confirms priority tracts serve communities with <strong>${fmtPct(topAudit.avgPovertyRate, 1)}</strong> poverty (vs. ${fmtPct(baseAudit.avgPovertyRate, 1)} baseline), <strong>${fmtPct(topAudit.avgNoVehicleRate, 1)}</strong> zero-vehicle households (vs. ${fmtPct(baseAudit.avgNoVehicleRate, 1)}), Black share ${fmtPct(topAudit.auditBlackShare, 1)}, Hispanic share ${fmtPct(topAudit.auditHispanicShare, 1)}, and Indigenous share ${fmtPct(topAudit.auditIndigenousShare, 1)}.
    </p>
    <p style="margin:6px 0 0;color:var(--ink-2);font-size:12.5px;">
      <strong>Provenance Caveat:</strong> CDC PLACES checkup rates, US Census ACS household shares, and CMS NPPES Type-2 organizational facilities/UNC Sheps closures are empirical public records; <code>fcc_broadband_coverage_by_tract</code> BSL counts are <strong>[Modeled]</strong> from FCC BDC benchmarks, and <code>ST_DISTANCE</code> reflects straight-line distance.
    </p>
  `;
}

function renderBqmlPanel() {
  const bqml = state.data?.bqml;
  if (!bqml) {
    el.bqmlPanel.innerHTML = `<div class="audit-banner">No trained <code>checkup_gap_model</code> detected yet in <code>${escapeHtml(state.data?.meta?.dataset || '')}</code>.</div>`;
    return;
  }

  const ev = bqml.evaluation || {};
  const maxAttr = Math.max(0.1, ...bqml.globalExplain.map((g) => Number(g.attribution) || 0));

  el.bqmlPanel.innerHTML = `
    <div class="audit-banner" style="background:#ecfdf5;border-color:#6ee7b7;color:#065f46;">
      <strong>Live BigQuery ML.FEATURE_INFO Audit Proof:</strong> Model <code>${escapeHtml(bqml.modelName)}</code> verified with <strong>${bqml.zeroAuditColumnsVerified ? '0 audit_* demographic columns' : 'WARNING'}</strong> and realistic empirical fit (<code>R² = ${ev.r2_score}</code>, confirming zero target leakage).
    </div>
    <div class="audit-grid">
      <div class="audit-card">
        <h3>ML.EVALUATE Metrics</h3>
        <div class="audit-sub">Empirical CDC PLACES checkup shortfall regression</div>
        <div class="audit-row"><span>R² Score (well below 1.0 = no leakage)</span><span class="audit-val">${ev.r2_score ?? '—'}</span></div>
        <div class="audit-row"><span>Mean Absolute Error (MAE)</span><span class="audit-val">${ev.mae ?? '—'} pts</span></div>
        <div class="audit-row"><span>Root Mean Squared Error (RMSE)</span><span class="audit-val">${ev.rmse ?? '—'} pts</span></div>
        <div class="audit-row"><span>Explained Variance</span><span class="audit-val">${ev.explained_variance ?? '—'}</span></div>
      </div>
      <div class="audit-card">
        <h3>ML.GLOBAL_EXPLAIN Drivers</h3>
        <div class="audit-sub">Statewide feature attribution magnitudes</div>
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
        <h3>Exact Trained Inputs (ML.FEATURE_INFO)</h3>
        <div class="audit-sub">${(bqml.trainedFeatures || []).length} structural &amp; spatial columns — zero <code>audit_*</code></div>
        <div class="pill-row" style="margin-bottom:10px;">
          ${(bqml.trainedFeatures || [])
            .map((f) => `<span class="pill" style="background:#e2e8f0;color:#0f172a;font-family:var(--font-mono);font-size:10.5px;">${escapeHtml(f)}</span>`)
            .join('')}
        </div>
        <div style="font-size:11.5px;color:var(--ink-3);border-top:1px solid var(--border);padding-top:8px;">
          <strong>Excluded by design:</strong>
          <ul style="margin:4px 0 0;padding-left:16px;">
            ${bqml.excludedForHygiene.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>
      </div>
    </div>
  `;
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
      tip.innerHTML = `<strong>${escapeHtml(fmtCounty(t.county_name))}</strong> (${escapeHtml(t.census_tract_geoid)})<br/>Gap: ${t.checkup_gap_pct_pts >= 0 ? '+' : ''}${t.checkup_gap_pct_pts.toFixed(2)} pts · ${xVal}<br/>${escapeHtml(t.intervention_short)}`;
      tip.style.left = `${Math.min(rect.width - 220, ev.clientX - rect.left + 12)}px`;
      tip.style.top = `${Math.max(8, ev.clientY - rect.top - 52)}px`;
      tip.classList.remove('hidden');
    });
    dot.addEventListener('mouseleave', () => tip.classList.add('hidden'));
    dot.addEventListener('click', () => selectTract(geoid, { fly: true }));
  });
}

function exportCsv() {
  const rows = getTableRows();
  if (!rows.length) return;
  const cols = [
    'census_tract_geoid',
    'state_code',
    'county_name',
    'rural_urban_context',
    'bqml_predicted_gap',
    'checkup_gap_pct_pts',
    'intervention_tier',
    'intervention_label',
    'is_double_jeopardy',
    'track1_label',
    'track1_conf',
    'track2_label',
    'track2_conf',
    'track3_label',
    'track3_conf',
    'unserved_bsl_share',
    'no_internet_share',
    'cellular_only_share',
    'no_device_share',
    'no_vehicle_rate',
    'uninsured_adults_pct',
    'poverty_rate',
    'nearest_safety_net_km',
    'nearest_closure_km',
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
  a.download = `intervention_allocation_plan_${state.currentStateCode.toLowerCase()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

async function loadStateData(stateCode, { refresh = false } = {}) {
  state.currentStateCode = stateCode;
  state.countyFilter = 'ALL';
  state.contextFilter = 'ALL';
  state.desertsOnly = false;
  state.selectedGeoid = null;
  clearRouteSelection();

  el.contextSelect.value = 'ALL';
  el.toggleDesertsOnly.checked = false;
  el.mapError.classList.add('hidden');
  el.mapLoadingText.textContent = `Querying BigQuery ML for ${stateCode}…`;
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
    renderCountyTracks();
    renderEquityAudit();
    renderGrantProposal();
    renderBqmlPanel();
    renderScatter();

    const u = new URL(window.location.href);
    u.searchParams.set('state', stateCode);
    window.history.replaceState({}, '', u);
    const qs = `?state=${encodeURIComponent(stateCode)}`;
    if (el.navAgentLink) el.navAgentLink.href = `/agent${qs}`;
    if (el.navExplorerLink) el.navExplorerLink.href = `/${qs}`;
  } catch (err) {
    el.mapError.textContent = `Failed to load ${stateCode} from BigQuery: ${err.message}`;
    el.mapError.classList.remove('hidden');
  } finally {
    el.mapLoading.classList.add('hidden');
  }
}

async function bootstrap() {
  renderLegend();

  try {
    const res = await fetch('/api/states');
    const cfg = await res.json();
    if (!res.ok) throw new Error(cfg.error || 'Failed to discover states');

    if (!cfg.googleMapsApiKey) {
      throw new Error('GOOGLE_MAPS_API_KEY is not configured on the server.');
    }

    await loadGoogleMapsScript(cfg.googleMapsApiKey);
    initGoogleMap();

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
    el.mapError.textContent = `Initialization error: ${err.message}`;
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
    gmap.data.setStyle(gmap.data.getStyle());
  }
});

el.countySelect.addEventListener('change', (e) => {
  state.countyFilter = e.target.value;
  updateMapSources({ fit: true });
  renderTable();
  renderGrantProposal();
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
  if (state.data) fitGoogleMapToFeatures(getFilteredFeatures());
});

// ---------------------------------------------------------------------------
// Two-Object Route & Distance Tool (A <-> B)
// ---------------------------------------------------------------------------

function decodePolyline(encoded) {
  if (!encoded) return [];
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

function getFeatureCentroid(feature, fallbackLatLng) {
  const bounds = new google.maps.LatLngBounds();
  const geom = feature.getGeometry();
  if (geom) {
    geom.forEachLatLng((latLng) => bounds.extend(latLng));
  }
  if (!bounds.isEmpty()) {
    const center = bounds.getCenter();
    return { lat: center.lat(), lng: center.lng() };
  }
  if (fallbackLatLng) {
    return { lat: fallbackLatLng.lat(), lng: fallbackLatLng.lng() };
  }
  return null;
}

function clearRouteOverlays() {
  if (routeMarkerA) {
    routeMarkerA.setMap(null);
    routeMarkerA = null;
  }
  if (routeMarkerB) {
    routeMarkerB.setMap(null);
    routeMarkerB = null;
  }
  if (routeRoadPolyline) {
    routeRoadPolyline.setMap(null);
    routeRoadPolyline = null;
  }
  if (routeStraightPolyline) {
    routeStraightPolyline.setMap(null);
    routeStraightPolyline = null;
  }
}

function updateRoutePanelUi() {
  if (el.routeModeBtn) {
    el.routeModeBtn.classList.toggle('active', state.routeMode);
    el.routeModeBtn.textContent = state.routeMode ? 'Route Mode: ON' : 'Pick A & B';
  }
  if (el.routePointALabel) {
    el.routePointALabel.textContent = state.routePointA ? state.routePointA.label : 'Click 1st object on map…';
  }
  if (el.routePointBLabel) {
    el.routePointBLabel.textContent = state.routePointB ? state.routePointB.label : 'Click 2nd object on map…';
  }
  if (el.routeSwapBtn) {
    el.routeSwapBtn.disabled = !(state.routePointA && state.routePointB);
  }
  if (el.routeClearBtn) {
    el.routeClearBtn.disabled = !(state.routePointA || state.routePointB || state.routeResult);
  }
}

function clearRouteSelection() {
  state.routePointA = null;
  state.routePointB = null;
  state.routeResult = null;
  clearRouteOverlays();
  if (el.routeResultBox) {
    el.routeResultBox.classList.add('hidden');
    el.routeResultBox.innerHTML = '';
  }
  updateRoutePanelUi();
}

function renderRouteMarkers() {
  if (!state.mapReady) return;
  clearRouteOverlays();

  if (state.routePointA) {
    routeMarkerA = new google.maps.Marker({
      position: { lat: state.routePointA.lat, lng: state.routePointA.lng },
      map: gmap,
      label: { text: 'A', color: '#ffffff', fontWeight: '700', fontSize: '12px' },
      title: `Origin A: ${state.routePointA.label}`,
      zIndex: 45,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 11,
        fillColor: '#059669',
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 2,
      },
    });
  }

  if (state.routePointB) {
    routeMarkerB = new google.maps.Marker({
      position: { lat: state.routePointB.lat, lng: state.routePointB.lng },
      map: gmap,
      label: { text: 'B', color: '#ffffff', fontWeight: '700', fontSize: '12px' },
      title: `Destination B: ${state.routePointB.label}`,
      zIndex: 45,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 11,
        fillColor: '#dc2626',
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 2,
      },
    });
  }
}

function renderRouteResult(data) {
  if (!el.routeResultBox) return;
  const severityLabels = {
    CRITICAL_ISOLATION: 'Critical Isolation',
    MODERATE_TERRAIN_DELAY: 'Moderate Terrain Delay',
    MANAGEABLE_TRANSIT: 'Manageable Transit',
  };
  const sevLabel = severityLabels[data.transitSeverity] || data.transitSeverity;
  const sourceNote = data.isStub
    ? 'Modeled rural detour estimate (no Routes API key)'
    : `Live Google Maps Routes API (${escapeHtml(data.routeDescription || 'DRIVE')})`;

  el.routeResultBox.innerHTML = `
    <span class="route-severity-pill route-severity-${escapeHtml(data.transitSeverity)}">${escapeHtml(sevLabel)}</span>
    <div class="route-metrics-grid">
      <div class="route-metric-cell">
        <span class="route-metric-k">Drive Time</span>
        <span class="route-metric-v">${Number(data.driveTimeMinutes).toFixed(1)} min</span>
      </div>
      <div class="route-metric-cell">
        <span class="route-metric-k">Road Distance</span>
        <span class="route-metric-v">${Number(data.roadDistanceKm).toFixed(1)} km</span>
      </div>
      <div class="route-metric-cell">
        <span class="route-metric-k">Straight-Line</span>
        <span class="route-metric-v">${Number(data.straightLineKm).toFixed(1)} km</span>
      </div>
      <div class="route-metric-cell">
        <span class="route-metric-k">Detour Ratio</span>
        <span class="route-metric-v">${Number(data.detourRatio).toFixed(2)}×</span>
      </div>
    </div>
    <div class="route-support-recommendation"><strong>Support:</strong> ${escapeHtml(data.recommendedSupport)}</div>
    <p class="route-support-note">${sourceNote}</p>
  `;
  el.routeResultBox.classList.remove('hidden');
}

async function calculateAndRenderRoute() {
  if (!state.routePointA || !state.routePointB) return;
  renderRouteMarkers();

  if (el.routeResultBox) {
    el.routeResultBox.innerHTML = '<div class="route-support-note">Calculating road route…</div>';
    el.routeResultBox.classList.remove('hidden');
  }

  try {
    const noVehicleShare = Math.max(
      Number(state.routePointA.noVehicleShare) || 0,
      Number(state.routePointB.noVehicleShare) || 0
    );
    const res = await fetch('/api/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: state.routePointA,
        destination: state.routePointB,
        noVehicleShare,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    state.routeResult = data;
    renderRouteResult(data);

    if (state.mapReady) {
      const straightPath = [
        { lat: state.routePointA.lat, lng: state.routePointA.lng },
        { lat: state.routePointB.lat, lng: state.routePointB.lng },
      ];
      routeStraightPolyline = new google.maps.Polyline({
        path: straightPath,
        map: gmap,
        geodesic: true,
        strokeColor: '#64748b',
        strokeOpacity: 0,
        strokeWeight: 2,
        icons: [
          {
            icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.85, scale: 3 },
            offset: '0',
            repeat: '12px',
          },
        ],
        zIndex: 35,
      });

      const roadPath = decodePolyline(data.encodedPolyline);
      const bounds = new google.maps.LatLngBounds();
      for (const pt of straightPath) bounds.extend(pt);

      if (roadPath.length > 1) {
        routeRoadPolyline = new google.maps.Polyline({
          path: roadPath,
          map: gmap,
          strokeColor: '#2563eb',
          strokeOpacity: 0.92,
          strokeWeight: 4.5,
          zIndex: 40,
        });
        for (const pt of roadPath) bounds.extend(pt);
      }

      gmap.fitBounds(bounds, 60);
    }
  } catch (err) {
    if (el.routeResultBox) {
      el.routeResultBox.innerHTML = `<div class="route-support-note" style="color:var(--crimson, #f87171);">Route error: ${escapeHtml(err.message)}</div>`;
      el.routeResultBox.classList.remove('hidden');
    }
  }
}

function pickRouteObject(obj) {
  if (!state.routePointA || (state.routePointA && state.routePointB)) {
    state.routePointA = obj;
    state.routePointB = null;
    state.routeResult = null;
    if (el.routeResultBox) el.routeResultBox.classList.add('hidden');
    renderRouteMarkers();
    updateRoutePanelUi();
    return;
  }

  state.routePointB = obj;
  updateRoutePanelUi();
  calculateAndRenderRoute();
}

el.routeModeBtn?.addEventListener('click', () => {
  state.routeMode = !state.routeMode;
  if (state.routeMode && infoWindow) infoWindow.close();
  updateRoutePanelUi();
});

el.routeSwapBtn?.addEventListener('click', () => {
  if (!state.routePointA || !state.routePointB) return;
  const prevA = state.routePointA;
  state.routePointA = state.routePointB;
  state.routePointB = prevA;
  updateRoutePanelUi();
  calculateAndRenderRoute();
});

el.routeClearBtn?.addEventListener('click', () => {
  clearRouteSelection();
});

el.toggleSafetyNet?.addEventListener('change', () => updateFacilityOverlays());
el.toggleOtherFac?.addEventListener('change', () => updateFacilityOverlays());
el.toggleClustering?.addEventListener('change', (e) => {
  state.clusteringEnabled = e.target.checked;
  updateFacilityOverlays();
});
el.toggleClosures?.addEventListener('change', (e) => {
  const m = e.target.checked ? gmap : null;
  for (const mk of closureMarkers) mk.setMap(m);
});
el.toggleClosureRings?.addEventListener('change', (e) => {
  const show = e.target.checked && (gmap?.getZoom() || 7) >= 7.5;
  for (const c of closureCircles) c.setVisible(show);
});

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

el.countyTrackSelect.addEventListener('change', (e) => {
  state.countyTrack = e.target.value;
  renderCountyTracks();
});

let proposalBudgetDebounce = null;
el.budgetSlider.addEventListener('input', (e) => {
  state.budgetUsd = Number(e.target.value);
  el.budgetDisplay.textContent = fmtUsd(state.budgetUsd);
  clearTimeout(proposalBudgetDebounce);
  proposalBudgetDebounce = setTimeout(renderGrantProposal, 120);
});

el.budgetRuralOnly?.addEventListener('change', (e) => {
  state.budgetRuralOnly = e.target.checked;
  renderGrantProposal();
});

el.copyProposalBtn.addEventListener('click', async () => {
  if (!state.lastProposalMarkdown) return;
  try {
    await navigator.clipboard.writeText(state.lastProposalMarkdown);
    const orig = el.copyProposalBtn.textContent;
    el.copyProposalBtn.textContent = 'Copied!';
    setTimeout(() => {
      el.copyProposalBtn.textContent = orig;
    }, 1800);
  } catch {
    // Clipboard fallback ignored
  }
});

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
    const activeTract = state.selectedGeoid ? tractPropsByGeoid.get(state.selectedGeoid) || null : null;
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: text,
        stateCode: state.currentStateCode || 'MS',
        selectedGeoid: state.selectedGeoid || null,
        selectedTract: activeTract,
        countyFilter: state.countyFilter || 'ALL',
      }),
    });
    const data = await res.json();
    document.getElementById(typingId)?.remove();
    if (data.memoMarkdown) state.lastProposalMarkdown = data.memoMarkdown;
    appendChatBubble(data.response || 'No response returned.', 'bot');
  } catch (err) {
    document.getElementById(typingId)?.remove();
    appendChatBubble(`Error reaching policy assistant: ${escapeHtml(err.message)}`, 'bot');
  }
}

function appendChatBubble(content, sender) {
  const msgDiv = document.createElement('div');
  msgDiv.className = `chat-msg chat-msg-${sender}`;
  msgDiv.innerHTML = `
    <div class="chat-avatar">${sender === 'user' ? 'You' : 'AI'}</div>
    <div class="chat-bubble">${sender === 'user' ? escapeHtml(content) : content}</div>
  `;
  chatThread.appendChild(msgDiv);
  chatThread.scrollTop = chatThread.scrollHeight;
}

chatThread?.addEventListener('click', async (e) => {
  const copyBtn = e.target.closest('.copy-memo-btn');
  if (copyBtn && state.lastProposalMarkdown) {
    try {
      await navigator.clipboard.writeText(state.lastProposalMarkdown);
      const orig = copyBtn.textContent;
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = orig;
      }, 1600);
    } catch {
      // Clipboard fallback ignored
    }
  }
});

chatForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  submitChat(chatInput.value);
});

bootstrap();
