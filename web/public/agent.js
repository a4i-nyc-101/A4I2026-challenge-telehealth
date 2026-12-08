/**
 * Telehealth & Connectivity Equity Agent Assistant UI (`/agent`).
 * Modeled after the internal analyst decision console (`ui/index.html`),
 * wired directly to the live multi-state BigQuery ML REST APIs and swap-ready
 * for an external ADK / Gemini Agent endpoint.
 */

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

const TIER_STYLES = {
  mobile_van: {
    label: 'Mobile Clinic Van & NEMT',
    short: 'Mobile Clinic Van',
    color: '#f43f5e',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/30 font-semibold',
  },
  wireline_subsidy: {
    label: 'Fixed-Broadband Last-Mile Subsidy',
    short: 'Wireline Subsidy',
    color: '#f59e0b',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  },
  tablet_kit: {
    label: 'Cellular-Enabled Tablet Lending Kits',
    short: 'Cellular Tablet Kits',
    color: '#a855f7',
    badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
  },
  telehealth_kiosk: {
    label: 'Community Telehealth Kiosk',
    short: 'Telehealth Kiosk',
    color: '#3b82f6',
    badgeClass: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  },
  baseline_monitor: {
    label: 'Baseline Monitoring & Navigation',
    short: 'Baseline Monitor',
    color: '#10b981',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  },
};

const STORAGE_KEY_AGENT_URL = 'a4i_live_agent_url';

const appState = {
  availableStates: [],
  currentStateCode: null,
  data: null,
  selectedGeoid: null,
  isLiveAgent: false,
  agentEndpoint: '',
  lastMemoMarkdown: '',
  activeLowerTab: 'tracts',
  budgetUsd: 1800000,
  budgetRuralOnly: false,
  budgetHighlightMap: false,
  tierCaps: {},
  allocationPlan: null,
  fundedGeoids: new Set(),
};

let map = null;
let infoWindow = null;
let mapReady = false;
let tractMarkers = [];
let facilityMarkers = [];
let closureMarkers = [];
let facilityClusterer = null;
let clusteringEnabled = true;
let currentZoom = 7;
const markerByGeoid = new Map();
const tractByGeoid = new Map();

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
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2 - 2}" fill="${bg}" fill-opacity="0.92" stroke="${border}" stroke-width="2.5" /><text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" fill="#ffffff" font-family="Inter, system-ui, sans-serif" font-weight="700" font-size="${size >= 44 ? 13 : 11}">${count}</text></svg>`;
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

const DARK_GMAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#1e293b' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0f172a' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#94a3b8' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#cbd5e1' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#334155' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#1e293b' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#475569' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#e2e8f0' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0f172a' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#64748b' }] },
];

// DOM references
const el = {
  stateSelect: document.getElementById('stateSelect'),
  statePilotBadge: document.getElementById('statePilotBadge'),
  headerSubtitle: document.getElementById('headerSubtitle'),
  navAgentLink: document.getElementById('navAgentLink'),
  navExplorerLink: document.getElementById('navExplorerLink'),
  refreshBtn: document.getElementById('refreshBtn'),
  bqmlStatusDot: document.getElementById('bqmlStatusDot'),
  bqmlStatusText: document.getElementById('bqmlStatusText'),
  agentModeBadge: document.getElementById('agentModeBadge'),
  statTracts: document.getElementById('statTracts'),
  statTractsSub: document.getElementById('statTractsSub'),
  statGap: document.getElementById('statGap'),
  statGapSub: document.getElementById('statGapSub'),
  statBsl: document.getElementById('statBsl'),
  statClosures: document.getElementById('statClosures'),
  statClosuresSub: document.getElementById('statClosuresSub'),
  countyFilter: document.getElementById('countyFilter'),
  layerSelect: document.getElementById('layerSelect'),
  toggleClosures: document.getElementById('toggleClosures'),
  toggleFacilities: document.getElementById('toggleFacilities'),
  toggleClustering: document.getElementById('toggleClustering'),
  mapLodBadge: document.getElementById('mapLodBadge'),
  closuresToggleLabel: document.getElementById('closuresToggleLabel'),
  facilitiesToggleLabel: document.getElementById('facilitiesToggleLabel'),
  mapLoadingOverlay: document.getElementById('mapLoadingOverlay'),
  mapLoadingText: document.getElementById('mapLoadingText'),
  mapErrorBanner: document.getElementById('mapErrorBanner'),
  mapColorLegend: document.getElementById('mapColorLegend'),
  tractSearchInput: document.getElementById('tractSearchInput'),
  tableCountLabel: document.getElementById('tableCountLabel'),
  tractTableBody: document.getElementById('tractTableBody'),
  tabBtnTracts: document.getElementById('tabBtnTracts'),
  tabBtnBudget: document.getElementById('tabBtnBudget'),
  budgetTabBadge: document.getElementById('budgetTabBadge'),
  tractsToolbar: document.getElementById('tractsToolbar'),
  budgetToolbar: document.getElementById('budgetToolbar'),
  tractsPane: document.getElementById('tractsPane'),
  budgetPane: document.getElementById('budgetPane'),
  budgetSlider: document.getElementById('budgetSlider'),
  budgetReadout: document.getElementById('budgetReadout'),
  budgetScopePill: document.getElementById('budgetScopePill'),
  budgetRuralOnly: document.getElementById('budgetRuralOnly'),
  budgetHighlightMap: document.getElementById('budgetHighlightMap'),
  resetCapsBtn: document.getElementById('resetCapsBtn'),
  allocSpentVal: document.getElementById('allocSpentVal'),
  allocRemainingSub: document.getElementById('allocRemainingSub'),
  allocTractsVal: document.getElementById('allocTractsVal'),
  allocRuralSub: document.getElementById('allocRuralSub'),
  allocPopVal: document.getElementById('allocPopVal'),
  allocDjVal: document.getElementById('allocDjVal'),
  allocProgressBar: document.getElementById('allocProgressBar'),
  budgetTierBreakdown: document.getElementById('budgetTierBreakdown'),
  budgetFundedBody: document.getElementById('budgetFundedBody'),
  equityAuditGuardBadge: document.getElementById('equityAuditGuardBadge'),
  equityAuditNote: document.getElementById('equityAuditNote'),
  auditColBase: document.getElementById('auditColBase'),
  auditColTop: document.getElementById('auditColTop'),
  auditColDj: document.getElementById('auditColDj'),
  budgetEquityAuditBody: document.getElementById('budgetEquityAuditBody'),
  explainEquityAuditBtn: document.getElementById('explainEquityAuditBtn'),
  sendAllocationToChatBtn: document.getElementById('sendAllocationToChatBtn'),
  copyAllocationMemoBtn: document.getElementById('copyAllocationMemoBtn'),
  chatGroundingSub: document.getElementById('chatGroundingSub'),
  chatMessages: document.getElementById('chatMessages'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  clearChatBtn: document.getElementById('clearChatBtn'),
  quickDoubleJeopardy: document.getElementById('quickDoubleJeopardy'),
  quickCompare: document.getElementById('quickCompare'),
  quickEquity: document.getElementById('quickEquity'),
  quickMemo: document.getElementById('quickMemo'),
  liveAgentUrl: document.getElementById('liveAgentUrl'),
  connectAgentBtn: document.getElementById('connectAgentBtn'),
  disconnectAgentBtn: document.getElementById('disconnectAgentBtn'),
  agentEndpointHint: document.getElementById('agentEndpointHint'),
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtPct(val, digits = 1) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return `${(Number(val) * 100).toFixed(digits)}%`;
}

function fmtPts(val, digits = 2) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const num = Number(val);
  return `${num >= 0 ? '+' : ''}${num.toFixed(digits)} pts`;
}

function fmtUsd(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return `$${Math.round(Number(val)).toLocaleString('en-US')}`;
}

function fmtCounty(name) {
  const s = String(name || '').trim();
  if (!s) return 'Unknown County';
  return /\b(County|Parish|Borough|Census Area|Municipality)\b/i.test(s) ? s : `${s} County`;
}

function effectiveGap(t) {
  const v = t.bqml_predicted_gap ?? t.checkup_gap_pct_pts;
  return typeof v === 'number' && !Number.isNaN(v) ? v : 0;
}

function topAttribution(t) {
  const list = Array.isArray(t.bqml_top_attributions) ? t.bqml_top_attributions : [];
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => (Number(b.attribution) || 0) - (Number(a.attribution) || 0));
  return sorted[0];
}

function topDriverDisplay(t) {
  const top = topAttribution(t);
  if (top) {
    const sign = Number(top.attribution) >= 0 ? '+' : '';
    return `${top.feature.replace(/_/g, ' ')} (${sign}${Number(top.attribution).toFixed(2)} pts)`;
  }
  return t.primary_barrier || 'Mixed access barriers';
}

function getFilteredTracts() {
  if (!appState.data) return [];
  const selectedCounty = el.countyFilter.value;
  const query = el.tractSearchInput.value.trim().toLowerCase();

  return appState.data.tracts.filter((t) => {
    if (selectedCounty !== 'ALL' && t.county_name !== selectedCounty) return false;
    if (query) {
      const hay = [
        t.census_tract_geoid,
        t.county_name,
        t.rural_urban_context,
        t.intervention_label,
        t.intervention_short,
        t.primary_barrier,
        topDriverDisplay(t),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

function getTractColor(t, layerType) {
  if (layerType === 'checkup_gap') {
    const val = effectiveGap(t);
    if (val > 2.5) return '#ef4444';
    if (val > 0.8) return '#f59e0b';
    return '#10b981';
  }
  if (layerType === 'intervention_tier') {
    return TIER_STYLES[t.intervention_tier]?.color || '#3b82f6';
  }
  if (layerType === 'unserved_bsl') {
    const pct = (t.unserved_bsl_share || 0) * 100;
    if (pct > 25) return '#ef4444';
    if (pct > 15) return '#f59e0b';
    return '#3b82f6';
  }
  if (layerType === 'no_device') {
    const pct = (t.no_device_share || 0) * 100;
    if (pct > 20) return '#ef4444';
    if (pct > 10) return '#f59e0b';
    return '#8b5cf6';
  }
  if (layerType === 'no_vehicle') {
    const pct = (t.no_vehicle_rate ?? t.no_vehicle_share ?? 0) * 100;
    if (pct > 18) return '#ef4444';
    if (pct > 10) return '#f59e0b';
    return '#06b6d4';
  }
  return '#10b981';
}

function renderMapLegend() {
  const layerType = el.layerSelect.value;
  if (layerType === 'intervention_tier') {
    el.mapColorLegend.innerHTML = Object.values(TIER_STYLES)
      .map(
        (m) =>
          `<span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full inline-block" style="background:${m.color}"></span> ${escapeHtml(m.short)}</span>`
      )
      .join('');
    return;
  }
  if (layerType === 'unserved_bsl') {
    el.mapColorLegend.innerHTML = `
      <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-rose-500 inline-block"></span> &gt;25% Unserved</span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span> 15–25%</span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-blue-500 inline-block"></span> &lt;15%</span>`;
    return;
  }
  if (layerType === 'no_device') {
    el.mapColorLegend.innerHTML = `
      <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-rose-500 inline-block"></span> &gt;20% No Device</span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span> 10–20%</span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-violet-500 inline-block"></span> &lt;10%</span>`;
    return;
  }
  if (layerType === 'no_vehicle') {
    el.mapColorLegend.innerHTML = `
      <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-rose-500 inline-block"></span> &gt;18% No Vehicle</span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span> 10–18%</span>
      <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-cyan-500 inline-block"></span> &lt;10%</span>`;
    return;
  }
  el.mapColorLegend.innerHTML = `
    <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-rose-500 inline-block"></span> High Gap (&gt; 2.5 pts)</span>
    <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span> Moderate Gap</span>
    <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-emerald-500 inline-block"></span> Near Baseline</span>`;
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
  if (!window.google?.maps) return;
  map = new google.maps.Map(document.getElementById('map'), {
    center: { lat: 33.4, lng: -90.45 },
    zoom: 7,
    styles: DARK_GMAP_STYLE,
    mapTypeControl: true,
    mapTypeControlOptions: {
      position: google.maps.ControlPosition.TOP_RIGHT,
      mapTypeIds: ['roadmap', 'terrain', 'hybrid', 'satellite'],
    },
    streetViewControl: false,
    fullscreenControl: true,
  });

  infoWindow = new google.maps.InfoWindow();

  map.data.setStyle((feature) => {
    const geoid = feature.getProperty('census_tract_geoid');
    const props = tractByGeoid.get(geoid) || {};
    const layerType = el.layerSelect.value;
    const color = getTractColor(props, layerType);
    const highlightMode = appState.budgetHighlightMap && appState.fundedGeoids.size > 0;
    const isFunded = appState.fundedGeoids.has(geoid);
    const isSelected = geoid && geoid === appState.selectedGeoid;

    if (highlightMode && !isFunded) {
      return {
        strokeColor: '#475569',
        strokeWeight: 0.8,
        strokeOpacity: 0.35,
        fillColor: '#1e293b',
        fillOpacity: 0.14,
        zIndex: 1,
      };
    }

    return {
      strokeColor: isSelected ? '#ffffff' : highlightMode && isFunded ? '#34d399' : color,
      strokeWeight: isSelected ? 2.8 : highlightMode && isFunded ? 2.2 : 1.2,
      strokeOpacity: isSelected || (highlightMode && isFunded) ? 0.98 : 0.72,
      fillColor: color,
      fillOpacity: isSelected ? 0.45 : highlightMode && isFunded ? 0.38 : 0.26,
      zIndex: isSelected ? 12 : highlightMode && isFunded ? 6 : 2,
    };
  });

  map.data.addListener('click', (event) => {
    const geoid = event.feature.getProperty('census_tract_geoid');
    const t = tractByGeoid.get(geoid);
    if (!t) return;
    appState.selectedGeoid = t.census_tract_geoid;
    map.data.setStyle(map.data.getStyle());
    infoWindow.setContent(buildTractPopupHtml(t));
    infoWindow.setPosition(event.latLng);
    infoWindow.open({ map });
  });

  map.addListener('zoom_changed', () => handleZoomLod());
  map.addListener('idle', () => handleZoomLod());

  mapReady = true;
}

function handleZoomLod() {
  if (!map) return;
  const zoom = Math.round(map.getZoom() || 7);
  currentZoom = zoom;

  if (el.mapLodBadge) {
    el.mapLodBadge.classList.remove('hidden');
    let lodText = '';
    if (zoom < 8) {
      lodText = `State View (z${zoom}) · ${clusteringEnabled ? 'Clustered' : 'All Providers'}`;
    } else if (zoom < 12) {
      lodText = `County View (z${zoom}) · ${clusteringEnabled ? 'Clustered' : 'Regional Markers'}`;
    } else {
      lodText = `Local View (z${zoom}) · Individual Providers`;
    }
    el.mapLodBadge.textContent = lodText;
  }
}

function focusTractOnMap(tract, { openInfo = true } = {}) {
  if (!mapReady || !map || !tract || tract.latitude == null || tract.longitude == null) return;
  const pos = { lat: Number(tract.latitude), lng: Number(tract.longitude) };
  appState.selectedGeoid = tract.census_tract_geoid;
  map.panTo(pos);
  if ((map.getZoom() || 7) < 11) {
    map.setZoom(11);
  }
  if (openInfo && infoWindow) {
    const marker = markerByGeoid.get(tract.census_tract_geoid);
    infoWindow.setContent(buildTractPopupHtml(tract));
    if (marker) {
      infoWindow.open({ anchor: marker, map });
    } else {
      infoWindow.setPosition(pos);
      infoWindow.open({ map });
    }
  }
}

function extendBoundsFromGeometry(bounds, geometry) {
  let count = 0;
  if (!geometry) return 0;
  if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
    for (const g of geometry.geometries) {
      count += extendBoundsFromGeometry(bounds, g);
    }
    return count;
  }
  const walk = (coords) => {
    if (!Array.isArray(coords) || !coords.length) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      bounds.extend({ lat: coords[1], lng: coords[0] });
      count += 1;
    } else {
      for (const c of coords) walk(c);
    }
  };
  if (geometry.coordinates) walk(geometry.coordinates);
  return count;
}

function buildTractPopupHtml(t) {
  const gap = effectiveGap(t);
  const gapLabel = t.bqml_predicted_gap != null ? 'Pred. Checkup Gap' : 'Actual Checkup Gap';
  const tierMeta = TIER_STYLES[t.intervention_tier] || TIER_STYLES.telehealth_kiosk;
  return `
    <div class="text-slate-900 text-xs font-sans min-w-[215px]">
      <div class="font-bold text-sm text-slate-900">Tract ${escapeHtml(t.census_tract_geoid)}</div>
      <div class="text-slate-600 mb-1.5">${escapeHtml(fmtCounty(t.county_name))} • ${escapeHtml(t.rural_urban_context)}</div>
      <div class="space-y-0.5 border-t border-slate-200 pt-1.5">
        <div><strong>${gapLabel}:</strong> <span class="text-rose-600 font-semibold">${escapeHtml(fmtPts(gap))}</span></div>
        <div><strong>Unserved Broadband:</strong> ${escapeHtml(fmtPct(t.unserved_bsl_share))}</div>
        <div><strong>No Device Share:</strong> ${escapeHtml(fmtPct(t.no_device_share))}</div>
        <div><strong>No Vehicle Share:</strong> ${escapeHtml(fmtPct(t.no_vehicle_rate ?? t.no_vehicle_share))}</div>
        <div><strong>Safety-Net Clinic:</strong> ${t.nearest_safety_net_km != null ? `${Number(t.nearest_safety_net_km).toFixed(1)} km` : '—'}</div>
      </div>
      <div class="mt-2 pt-1.5 border-t border-slate-200 flex items-center justify-between gap-2">
        <span class="inline-block bg-slate-100 text-slate-800 text-[10px] px-2 py-0.5 rounded font-semibold border border-slate-300">
          ${escapeHtml(tierMeta.short)}
        </span>
        <button
          type="button"
          class="popup-audit-btn bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold px-2 py-1 rounded cursor-pointer"
          data-geoid="${escapeHtml(t.census_tract_geoid)}">
          Audit with Agent
        </button>
      </div>
    </div>
  `;
}

function renderMapLayers({ fit = false } = {}) {
  if (!mapReady || !map || !appState.data) return;

  // Clear previous GeoJSON features and Google Maps markers
  map.data.forEach((f) => map.data.remove(f));
  tractMarkers.forEach((m) => m.setMap(null));
  facilityMarkers.forEach((m) => m.setMap(null));
  closureMarkers.forEach((m) => m.setMap(null));
  if (facilityClusterer) {
    facilityClusterer.clearMarkers();
  }
  tractMarkers = [];
  facilityMarkers = [];
  closureMarkers = [];
  markerByGeoid.clear();
  tractByGeoid.clear();
  for (const t of appState.data.tracts || []) {
    tractByGeoid.set(t.census_tract_geoid, t);
  }

  const selectedCounty = el.countyFilter.value;
  const layerType = el.layerSelect.value;
  const showClosures = el.toggleClosures.checked;
  const showFacilities = el.toggleFacilities.checked;

  const filteredTracts = appState.data.tracts.filter(
    (t) => selectedCounty === 'ALL' || t.county_name === selectedCounty
  );
  const filteredGeoids = new Set(filteredTracts.map((t) => t.census_tract_geoid));

  const bounds = new google.maps.LatLngBounds();
  let boundsCount = 0;

  // GeoJSON tract polygons
  const hasGeoJson = Boolean(appState.data.tractsGeoJson?.features?.length);
  if (hasGeoJson) {
    const filteredFeatures = appState.data.tractsGeoJson.features.filter((f) =>
      filteredGeoids.has(f.properties?.census_tract_geoid || f.id)
    );
    if (filteredFeatures.length) {
      map.data.addGeoJson({ type: 'FeatureCollection', features: filteredFeatures });
      for (const f of filteredFeatures) {
        boundsCount += extendBoundsFromGeometry(bounds, f.geometry);
      }
    }
  }

  // Fallback to centroid markers only if GeoJSON polygons are not available
  if (!hasGeoJson) {
    filteredTracts.forEach((t) => {
      if (t.latitude == null || t.longitude == null) return;
      const pos = { lat: Number(t.latitude), lng: Number(t.longitude) };
      if (boundsCount === 0) {
        bounds.extend(pos);
      }

      const color = getTractColor(t, layerType);
      const highlightMode = appState.budgetHighlightMap && appState.fundedGeoids.size > 0;
      const isFunded = appState.fundedGeoids.has(t.census_tract_geoid);

      const marker = new google.maps.Marker({
        position: pos,
        map,
        title: `Tract ${t.census_tract_geoid} (${fmtCounty(t.county_name)})`,
        zIndex: highlightMode && isFunded ? 18 : t.is_double_jeopardy ? 15 : 10,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: highlightMode ? (isFunded ? 8.5 : 4.5) : t.is_double_jeopardy ? 8 : 6.5,
          fillColor: highlightMode && !isFunded ? '#475569' : color,
          fillOpacity: highlightMode && !isFunded ? 0.28 : 0.88,
          strokeColor: highlightMode && isFunded ? '#34d399' : t.is_double_jeopardy ? '#fef08a' : '#ffffff',
          strokeOpacity: highlightMode && !isFunded ? 0.4 : 0.95,
          strokeWeight: highlightMode && isFunded ? 2.4 : t.is_double_jeopardy ? 2 : 1.2,
        },
      });

      marker.addListener('click', () => {
        appState.selectedGeoid = t.census_tract_geoid;
        infoWindow.setContent(buildTractPopupHtml(t));
        infoWindow.open({ anchor: marker, map });
      });

      tractMarkers.push(marker);
      markerByGeoid.set(t.census_tract_geoid, marker);
    });
  } else if (boundsCount === 0) {
    for (const t of filteredTracts) {
      if (t.latitude != null && t.longitude != null) {
        bounds.extend({ lat: Number(t.latitude), lng: Number(t.longitude) });
      }
    }
  }

  if (showClosures && Array.isArray(appState.data.closures)) {
    appState.data.closures.forEach((c) => {
      if (selectedCounty !== 'ALL' && c.county_name !== selectedCounty) return;
      if (c.latitude == null || c.longitude == null) return;
      const marker = new google.maps.Marker({
        position: { lat: Number(c.latitude), lng: Number(c.longitude) },
        map,
        title: `Closed: ${c.facility_name}`,
        zIndex: 25,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 7.5,
          fillColor: '#a855f7',
          fillOpacity: 0.94,
          strokeColor: '#ffffff',
          strokeWeight: 2,
        },
      });
      marker.addListener('click', () => {
        infoWindow.setContent(`
          <div class="text-slate-900 text-xs font-sans">
            <span class="bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded text-[10px] font-bold">10-Yr Closure</span>
            <div class="font-bold text-sm mt-1 text-slate-900">${escapeHtml(c.facility_name)}</div>
            <div class="text-slate-600">${escapeHtml(fmtCounty(c.county_name))} • Closed ${escapeHtml(c.closure_year)}</div>
            <div class="text-[11px] text-slate-500 mt-1">Prior: ${escapeHtml(c.prior_facility_type || 'Rural Hospital / Clinic')}</div>
          </div>
        `);
        infoWindow.open({ anchor: marker, map });
      });
      closureMarkers.push(marker);
    });
  }

  if (showFacilities && Array.isArray(appState.data.facilities)) {
    appState.data.facilities.forEach((f) => {
      if (selectedCounty !== 'ALL' && f.county_name !== selectedCounty) return;
      if (f.latitude == null || f.longitude == null) return;
      const isSafetyNet = Boolean(f.is_statutory_safety_net_clinic);
      const marker = new google.maps.Marker({
        position: { lat: Number(f.latitude), lng: Number(f.longitude) },
        map: clusteringEnabled ? null : map,
        title: f.facility_name,
        zIndex: isSafetyNet ? 22 : 16,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: isSafetyNet ? 5.2 : 3.6,
          fillColor: isSafetyNet ? '#3b82f6' : '#64748b',
          fillOpacity: isSafetyNet ? 0.9 : 0.65,
          strokeColor: '#ffffff',
          strokeWeight: 1.2,
        },
      });
      marker.addListener('click', () => {
        infoWindow.setContent(`
          <div class="text-slate-900 text-xs font-sans">
            <span class="bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded text-[10px] font-bold">${isSafetyNet ? 'Safety-Net Clinic' : 'Active Provider'}</span>
            <div class="font-bold mt-1">${escapeHtml(f.facility_name)}</div>
            <div class="text-slate-600">${escapeHtml(fmtCounty(f.county_name))}${f.city ? ` • ${escapeHtml(f.city)}` : ''}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">Type: ${escapeHtml(f.facility_type || 'Clinic')}</div>
            ${f.hpsa_primary_care_score != null ? `<div class="text-[11px] text-slate-500">HPSA Primary Care Score: ${escapeHtml(f.hpsa_primary_care_score)}</div>` : ''}
          </div>
        `);
        infoWindow.open({ anchor: marker, map });
      });
      facilityMarkers.push(marker);
    });

    if (clusteringEnabled && window.markerClusterer?.MarkerClusterer) {
      if (!facilityClusterer) {
        facilityClusterer = new window.markerClusterer.MarkerClusterer({
          map,
          markers: facilityMarkers,
          renderer: customClusterRenderer,
        });
      } else {
        facilityClusterer.clearMarkers();
        facilityClusterer.addMarkers(facilityMarkers);
        facilityClusterer.render();
      }
    } else {
      if (facilityClusterer) {
        facilityClusterer.clearMarkers();
      }
      for (const m of facilityMarkers) {
        m.setMap(map);
      }
    }
  } else if (facilityClusterer) {
    facilityClusterer.clearMarkers();
  }

  handleZoomLod();

  if (fit && !bounds.isEmpty()) {
    map.fitBounds(bounds, 28);
    google.maps.event.addListenerOnce(map, 'idle', () => {
      if ((map.getZoom() || 0) > 11) map.setZoom(11);
    });
  }
}

function renderKpis() {
  if (!appState.data) return;
  const { meta, summary, bqml } = appState.data;

  el.statePilotBadge.textContent = `${meta.name || meta.code} (${meta.code})`;
  el.headerSubtitle.textContent = meta.focusArea || 'Internal Decision Console • State Rural Health & Broadband Office';
  el.chatGroundingSub.textContent = `Grounded in ${meta.dataset} • BigQuery ML + NPPES + PLACES`;

  if (el.statTracts) el.statTracts.textContent = summary.totalTracts;
  if (el.statTractsSub) el.statTractsSub.textContent = `${summary.ruralTracts} Rural + ${summary.urbanTracts} Urban`;

  if (el.statGap) el.statGap.textContent = fmtPts(summary.maxCheckupGapPts, 1);
  if (el.statGapSub) el.statGapSub.textContent = `${summary.doubleJeopardyCount} Double-Jeopardy • Spread ${summary.gapSpreadPts} pts`;

  if (el.statBsl) el.statBsl.textContent = fmtPct(summary.avgUnservedBslShare, 1);
  if (el.statClosures) el.statClosures.textContent = summary.closuresCount;
  if (el.statClosuresSub) el.statClosuresSub.textContent = `10-Yr Closed • ${summary.safetyNetCount} Active Safety-Net`;

  el.closuresToggleLabel.textContent = `Closures (${summary.closuresCount})`;
  el.facilitiesToggleLabel.textContent = `Active Clinics (${summary.activeFacilitiesCount})`;

  if (bqml?.evaluation) {
    const r2 = bqml.evaluation.r2_score;
    const auditTag = bqml.zeroAuditColumnsVerified ? ' · 0 audit_*' : '';
    el.bqmlStatusText.textContent = `BigQuery ML Active (R² ${r2}${auditTag})`;
    el.bqmlStatusDot.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse';
  } else {
    el.bqmlStatusText.textContent = `BigQuery Live (${meta.dataset})`;
    el.bqmlStatusDot.className = 'w-2 h-2 rounded-full bg-sky-400';
  }
}

function setupCountyDropdown() {
  const counties = appState.data?.summary?.counties || [];
  el.countyFilter.innerHTML = `<option value="ALL">All Counties (${counties.length})</option>`;
  counties.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = fmtCounty(c);
    el.countyFilter.appendChild(opt);
  });
}

function updateQuickPromptsForState() {
  if (!appState.data) return;
  const tracts = appState.data.tracts || [];
  const topRural = [...tracts]
    .filter((t) => t.rural_urban_context === 'Rural')
    .sort((a, b) => effectiveGap(b) - effectiveGap(a))[0];
  const topUrban = [...tracts]
    .filter((t) => t.rural_urban_context !== 'Rural')
    .sort((a, b) => effectiveGap(b) - effectiveGap(a))[0];

  if (topRural && topUrban) {
    el.quickCompare.setAttribute(
      'data-prompt',
      `Compare Tract ${topRural.census_tract_geoid} vs ${topUrban.census_tract_geoid}. Why do they get different interventions?`
    );
  }
  el.quickMemo.setAttribute(
    'data-prompt',
    `Draft a $1.8M grant allocation memo for ${appState.data.meta?.name || appState.currentStateCode} for Thursday's board packet.`
  );
}

function renderTable() {
  const tracts = getFilteredTracts();
  el.tableCountLabel.textContent = `Showing ${tracts.length} tracts`;
  el.tractTableBody.innerHTML = '';

  const sorted = [...tracts].sort((a, b) => effectiveGap(b) - effectiveGap(a));

  if (!sorted.length) {
    el.tractTableBody.innerHTML =
      '<tr><td colspan="6" class="p-4 text-center text-slate-500">No census tracts match the current filter.</td></tr>';
    return;
  }

  sorted.forEach((t) => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-700/40 transition cursor-pointer border-b border-slate-700/40';
    tr.dataset.geoid = t.census_tract_geoid;

    const gap = effectiveGap(t);
    const tierStyle = TIER_STYLES[t.intervention_tier] || TIER_STYLES.telehealth_kiosk;
    const djDot = t.is_double_jeopardy
      ? '<span class="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-amber-400" title="Double-Jeopardy Offline Desert"></span>'
      : '';

    tr.innerHTML = `
      <td class="p-2.5 font-mono text-slate-200 font-medium whitespace-nowrap">${escapeHtml(t.census_tract_geoid)}${djDot}</td>
      <td class="p-2.5 text-slate-300">${escapeHtml(t.county_name)} <span class="text-[10px] text-slate-500 block">${escapeHtml(t.rural_urban_context)}</span></td>
      <td class="p-2.5 font-bold whitespace-nowrap ${gap > 2.0 ? 'text-rose-400' : gap > 0.5 ? 'text-amber-400' : 'text-emerald-400'}">${escapeHtml(fmtPts(gap, 2))}</td>
      <td class="p-2.5 text-[11px] text-slate-300 font-mono">${escapeHtml(topDriverDisplay(t))}</td>
      <td class="p-2.5"><span class="px-2 py-0.5 rounded text-[10px] border whitespace-nowrap ${tierStyle.badgeClass}">${escapeHtml(t.intervention_short || tierStyle.short)}</span></td>
      <td class="p-2.5 text-center"><button type="button" class="text-blue-400 hover:text-blue-300 text-[11px] font-semibold query-tract-btn" data-geoid="${escapeHtml(t.census_tract_geoid)}">Audit</button></td>
    `;

    tr.addEventListener('click', (e) => {
      if (e.target.classList.contains('query-tract-btn')) {
        askAgentAboutTract(t);
        return;
      }
      focusTractOnMap(t, { openInfo: true });
    });

    el.tractTableBody.appendChild(tr);
  });
}

function applyFilters({ fitMap = false } = {}) {
  renderMapLegend();
  renderTable();
  renderMapLayers({ fit: fitMap });
}

// =========================================================================
// Live Interactive Budget Allocator (POST /api/states/:code/allocate)
// =========================================================================

let allocationRequestSeq = 0;

function switchLowerTab(tab) {
  appState.activeLowerTab = tab;
  const isTracts = tab === 'tracts';

  el.tabBtnTracts.setAttribute('aria-selected', isTracts ? 'true' : 'false');
  el.tabBtnBudget.setAttribute('aria-selected', isTracts ? 'false' : 'true');

  el.tabBtnTracts.className = isTracts
    ? 'px-3 py-1.5 rounded-md font-semibold bg-blue-600/90 text-white transition flex items-center gap-1.5'
    : 'px-3 py-1.5 rounded-md font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition flex items-center gap-1.5';
  el.tabBtnBudget.className = !isTracts
    ? 'px-3 py-1.5 rounded-md font-semibold bg-emerald-600/90 text-white transition flex items-center gap-1.5'
    : 'px-3 py-1.5 rounded-md font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition flex items-center gap-1.5';

  el.tractsPane.classList.toggle('hidden', !isTracts);
  el.tractsToolbar.classList.toggle('hidden', !isTracts);
  el.budgetPane.classList.toggle('hidden', isTracts);
  el.budgetToolbar.classList.toggle('hidden', isTracts);

  if (!isTracts && !appState.allocationPlan && appState.currentStateCode) {
    recomputeBudgetAllocation();
  }
}

function readTierCapsFromInputs() {
  const caps = {};
  document.querySelectorAll('.tier-cap-input').forEach((inp) => {
    const tier = inp.getAttribute('data-cap-tier');
    const raw = inp.value.trim();
    if (raw !== '') {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        caps[tier] = parsed;
      }
    }
  });
  appState.tierCaps = caps;
  return caps;
}

async function recomputeBudgetAllocation() {
  if (!appState.currentStateCode) return;
  const seq = ++allocationRequestSeq;
  const selectedCounty = el.countyFilter.value;
  const tierCaps = readTierCapsFromInputs();

  el.budgetReadout.textContent = fmtUsd(appState.budgetUsd);
  el.budgetScopePill.textContent =
    selectedCounty !== 'ALL'
      ? `${fmtCounty(selectedCounty)}${appState.budgetRuralOnly ? ' · Rural' : ''}`
      : appState.budgetRuralOnly
        ? 'Statewide · Rural Only'
        : 'Statewide';

  try {
    const resp = await fetch(`/api/states/${encodeURIComponent(appState.currentStateCode)}/allocate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        budgetUsd: appState.budgetUsd,
        ruralOnly: appState.budgetRuralOnly,
        ...(selectedCounty !== 'ALL' ? { counties: [selectedCounty] } : {}),
        ...(Object.keys(tierCaps).length ? { tierCaps } : {}),
      }),
    });
    const plan = await resp.json();
    if (!resp.ok) throw new Error(plan.error || `HTTP ${resp.status}`);
    if (seq !== allocationRequestSeq) return; // stale response

    appState.allocationPlan = plan;
    appState.fundedGeoids = new Set((plan.fundedTracts || []).map((t) => t.census_tract_geoid));
    if (plan.memoMarkdown) appState.lastMemoMarkdown = plan.memoMarkdown;

    renderBudgetAllocation(plan);
    if (appState.budgetHighlightMap) {
      renderMapLayers({ fit: false });
    }
  } catch (err) {
    if (seq !== allocationRequestSeq) return;
    el.budgetTabBadge.textContent = 'Err';
    el.budgetTierBreakdown.innerHTML = `<div class="col-span-full text-rose-300 text-[11px]">Allocation error: ${escapeHtml(err.message)}</div>`;
  }
}

function renderBudgetAllocation(plan) {
  const spent = plan.spentUsd || 0;
  const budget = plan.budgetUsd || 1;
  const pct = Math.min(100, Math.round((spent / budget) * 100));

  el.budgetTabBadge.textContent = `${plan.fundedTractCount} · ${spent >= 1_000_000 ? `$${(spent / 1_000_000).toFixed(2)}M` : `$${Math.round(spent / 1000)}K`}`;
  el.allocSpentVal.textContent = fmtUsd(spent);
  el.allocRemainingSub.textContent = `Reserve: ${fmtUsd(plan.remainingUsd)}`;
  el.allocTractsVal.textContent = `${plan.fundedTractCount} / ${plan.totalCandidateTracts}`;
  el.allocRuralSub.textContent = `${plan.fundedRuralPct}% rural`;
  el.allocPopVal.textContent = Number(plan.fundedPopulation || 0).toLocaleString('en-US');
  el.allocDjVal.textContent = String(plan.doubleJeopardyFunded ?? 0);
  el.allocProgressBar.style.width = `${pct}%`;

  const breakdown = plan.tierBreakdown || [];
  if (!breakdown.length) {
    el.budgetTierBreakdown.innerHTML =
      '<div class="col-span-full text-slate-400 text-[11px] bg-slate-900/50 p-2 rounded border border-slate-700/60">No tracts fit within the selected budget and constraint settings.</div>';
  } else {
    el.budgetTierBreakdown.innerHTML = breakdown
      .map((row) => {
        const style = TIER_STYLES[row.tier] || TIER_STYLES.telehealth_kiosk;
        return `
          <div class="bg-slate-900/70 p-2 rounded-lg border border-slate-700/80" style="border-left:3px solid ${style.color};">
            <div class="text-[10px] text-slate-400 truncate">${escapeHtml(row.shortLabel || row.label)}</div>
            <div class="flex items-baseline justify-between mt-0.5">
              <span class="font-bold text-slate-100">${row.count}×</span>
              <span class="font-mono font-semibold text-slate-200">${escapeHtml(fmtUsd(row.subtotalUsd))}</span>
            </div>
            <div class="text-[9.5px] text-slate-500 font-mono">${escapeHtml(fmtUsd(row.unitCostUsd))}/tract</div>
          </div>`;
      })
      .join('');
  }

  const funded = plan.fundedTracts || [];
  el.budgetFundedBody.innerHTML = '';
  if (!funded.length) {
    el.budgetFundedBody.innerHTML =
      '<tr><td colspan="5" class="p-3 text-center text-slate-500">Adjust budget or tier caps to fund priority tracts.</td></tr>';
    return;
  }

  funded.forEach((item, idx) => {
    const style = TIER_STYLES[item.intervention_tier] || TIER_STYLES.telehealth_kiosk;
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-700/40 transition cursor-pointer';
    tr.innerHTML = `
      <td class="p-2 text-slate-500 font-mono align-top">${idx + 1}</td>
      <td class="p-2 align-top">
        <div class="font-mono text-slate-200 font-medium">Tract ${escapeHtml(item.census_tract_geoid)} <span class="font-sans text-slate-400">· ${escapeHtml(item.county_name)}</span></div>
        <div class="text-[10.5px] text-slate-400 truncate max-w-[270px]" title="${escapeHtml(item.top_driver || '')}">${escapeHtml(item.top_driver || '')}</div>
      </td>
      <td class="p-2 align-top"><span class="px-1.5 py-0.5 rounded text-[10px] border whitespace-nowrap ${style.badgeClass}">${escapeHtml(style.short)}</span></td>
      <td class="p-2 text-right font-mono font-semibold text-emerald-300 align-top whitespace-nowrap">${escapeHtml(fmtUsd(item.unit_cost_usd))}</td>
      <td class="p-2 text-center align-top"><button type="button" class="budget-audit-btn text-blue-400 hover:text-blue-300 text-[11px] font-semibold" data-geoid="${escapeHtml(item.census_tract_geoid)}">Audit</button></td>
    `;
    tr.addEventListener('click', (e) => {
      const fullTract = appState.data?.tracts?.find((t) => t.census_tract_geoid === item.census_tract_geoid);
      if (e.target.classList.contains('budget-audit-btn')) {
        if (fullTract) askAgentAboutTract(fullTract);
        return;
      }
      focusTractOnMap(fullTract, { openInfo: true });
    });
    el.budgetFundedBody.appendChild(tr);
  });
}

function renderBudgetEquityAudit() {
  const audit = appState.data?.equityAudit;
  const zeroVerified = appState.data?.bqml?.zeroAuditColumnsVerified;
  if (el.equityAuditGuardBadge) {
    el.equityAuditGuardBadge.textContent = zeroVerified
      ? '0 audit_* in BQML (Verified)'
      : '0 audit_* in training';
  }
  if (!audit) {
    el.budgetEquityAuditBody.innerHTML =
      '<tr><td colspan="4" class="p-3 text-center text-slate-500">No post-output equity audit available for this state.</td></tr>';
    return;
  }

  if (audit.note) {
    el.equityAuditNote.textContent = audit.note;
  }

  const base = audit.stateBaseline || {};
  const top = audit.topQuartileGap || {};
  const dj = audit.doubleJeopardy || {};

  el.auditColBase.textContent = `State (${base.count ?? 0})`;
  el.auditColTop.textContent = `Top 25% (${top.count ?? 0})`;
  el.auditColDj.textContent = `DJ (${dj.count ?? 0})`;

  const rows = [
    { label: 'Rural Share', base: base.ruralShare, top: top.ruralShare, dj: dj.ruralShare },
    { label: 'Poverty Rate', base: base.avgPovertyRate, top: top.avgPovertyRate, dj: dj.avgPovertyRate },
    { label: 'No Internet', base: base.avgNoInternetShare, top: top.avgNoInternetShare, dj: dj.avgNoInternetShare },
    { label: 'Black Pop Share', base: base.auditBlackShare, top: top.auditBlackShare, dj: dj.auditBlackShare },
    { label: 'Hispanic Pop Share', base: base.auditHispanicShare, top: top.auditHispanicShare, dj: dj.auditHispanicShare },
    { label: 'White Pop Share', base: base.auditWhiteShare, top: top.auditWhiteShare, dj: dj.auditWhiteShare },
  ];

  el.budgetEquityAuditBody.innerHTML = rows
    .map(
      (r) => `
        <tr class="hover:bg-slate-800/40">
          <td class="py-1.5 px-2.5 text-slate-300 font-medium">${escapeHtml(r.label)}</td>
          <td class="py-1.5 px-2.5 text-right font-mono text-slate-400">${escapeHtml(fmtPct(r.base, 0))}</td>
          <td class="py-1.5 px-2.5 text-right font-mono font-semibold text-slate-100">${escapeHtml(fmtPct(r.top, 0))}</td>
          <td class="py-1.5 px-2.5 text-right font-mono font-bold text-rose-400">${dj.count ? escapeHtml(fmtPct(r.dj, 0)) : '—'}</td>
        </tr>`
    )
    .join('');
}

function sendCurrentAllocationToChat() {
  const plan = appState.allocationPlan;
  if (!plan) return;
  const scopeNote = el.countyFilter.value !== 'ALL' ? ` in ${fmtCounty(el.countyFilter.value)}` : '';
  const ruralNote = appState.budgetRuralOnly ? ' (rural tracts only)' : '';
  const capEntries = Object.entries(appState.tierCaps);
  const capNote = capEntries.length
    ? ` with caps (${capEntries.map(([k, v]) => `${TIER_STYLES[k]?.short || k} ≤ ${v}`).join(', ')})`
    : '';
  const userText = `Draft a ${fmtUsd(plan.budgetUsd)} grant allocation memo for ${plan.stateName || appState.currentStateCode}${scopeNote}${ruralNote}${capNote}.`;
  addMessage(userText, 'user');

  const tierItems = (plan.tierBreakdown || [])
    .map(
      (tb) =>
        `<li><strong>${escapeHtml(tb.label)}:</strong> ${tb.count} tract${tb.count === 1 ? '' : 's'} — <strong>${escapeHtml(fmtUsd(tb.subtotalUsd))}</strong> (${escapeHtml(fmtUsd(tb.unitCostUsd))}/tract)</li>`
    )
    .join('');

  appState.lastMemoMarkdown = plan.memoMarkdown || '';
  addMessage(
    `
      <div class="space-y-2">
        <div class="flex items-center justify-between border-b border-slate-600 pb-1">
          <span class="font-semibold text-slate-100 text-xs">MEMORANDUM: ${escapeHtml(plan.stateName || appState.currentStateCode)} Grant Allocation</span>
          <button type="button" class="copy-memo-btn bg-slate-600 hover:bg-slate-500 text-slate-100 px-2 py-0.5 rounded text-[10px] font-medium">Copy Markdown</button>
        </div>
        <p class="text-[10.5px] text-slate-400">
          <strong>BUDGET:</strong> ${escapeHtml(fmtUsd(plan.spentUsd))} allocated of ${escapeHtml(fmtUsd(plan.budgetUsd))} (${escapeHtml(fmtUsd(plan.remainingUsd))} unspent reserve)
        </p>
        <p class="text-[11px]">
          Funds <strong>${plan.fundedTractCount}</strong> of ${plan.totalCandidateTracts} candidate tracts covering <strong>${Number(plan.fundedPopulation || 0).toLocaleString('en-US')}</strong> residents (<strong>${plan.fundedRuralPct}% rural</strong>, <strong>${plan.doubleJeopardyFunded}</strong> Double-Jeopardy offline deserts).
        </p>
        <ul class="list-disc pl-4 text-[10.5px] space-y-0.5">${tierItems || '<li>No tracts fit the selected constraints.</li>'}</ul>
        <p class="text-[10px] text-emerald-300">Synced with live <code>POST /api/states/${escapeHtml(appState.currentStateCode)}/allocate</code>.</p>
      </div>
    `,
    'agent'
  );
}

// =========================================================================
// Policy Agent Chat & Live BigQuery-Grounded Response Engine
// =========================================================================

function renderWelcomeMessage() {
  const stateName = appState.data?.meta?.name || 'the active state';
  const count = appState.data?.summary?.totalTracts ?? '—';
  const dataset = appState.data?.meta?.dataset || 'a4i_telehealth';

  el.chatMessages.innerHTML = '';
  addMessage(
    `Hello! I am your <strong>Rural Telehealth &amp; Digital Equity Planning Assistant</strong>, live-grounded in BigQuery dataset <code>${escapeHtml(dataset)}</code> (<strong>${escapeHtml(count)} tracts</strong> in ${escapeHtml(stateName)}).` +
      `<br/><br/>Ask me to <strong>audit any tract GEOID</strong>, compare rural vs. urban <code>ML.EXPLAIN_PREDICT</code> drivers, identify Double-Jeopardy offline deserts, run the post-output <code>audit_*</code> Equity Audit, or draft a budget-constrained board grant memo.`,
    'agent'
  );
}

function addMessage(content, role) {
  const msgDiv = document.createElement('div');
  msgDiv.className = 'flex gap-2.5 items-start';

  if (role === 'user') {
    msgDiv.innerHTML = `
      <div class="w-6 h-6 rounded-full bg-blue-600 flex-shrink-0 flex items-center justify-center text-[10px] text-white font-semibold">You</div>
      <div class="bg-blue-600/20 border border-blue-500/30 p-2.5 rounded-lg rounded-tl-none text-slate-100 leading-relaxed max-w-[90%]">
        ${escapeHtml(content)}
      </div>`;
  } else {
    msgDiv.innerHTML = `
      <div class="w-6 h-6 rounded-full bg-indigo-600 flex-shrink-0 flex items-center justify-center text-[10px] text-white font-semibold">AI</div>
      <div class="bg-slate-700/80 border border-slate-600/80 p-3 rounded-lg rounded-tl-none text-slate-200 leading-relaxed max-w-[92%] space-y-1.5">
        ${content}
      </div>`;
  }

  el.chatMessages.appendChild(msgDiv);
  el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
}

function addTypingIndicator() {
  const id = `typing_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const div = document.createElement('div');
  div.id = id;
  div.className = 'flex gap-2.5 items-start';
  div.innerHTML = `
    <div class="w-6 h-6 rounded-full bg-indigo-600 flex-shrink-0 flex items-center justify-center text-[10px] text-white font-semibold">AI</div>
    <div class="bg-slate-700/80 p-2.5 rounded-lg text-slate-400 italic text-[11px] flex items-center gap-1.5">
      <span>${appState.isLiveAgent ? 'Contacting Live Policy Agent' : 'Consulting BigQuery ML & NPPES'}</span>
      <span class="animate-pulse">•••</span>
    </div>`;
  el.chatMessages.appendChild(div);
  el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
  return id;
}

function removeTypingIndicator(id) {
  const node = document.getElementById(id);
  if (node) node.remove();
}

function askAgentAboutTract(t) {
  appState.selectedGeoid = t.census_tract_geoid;
  const gapStr = fmtPts(effectiveGap(t), 2);
  const q = `Audit tract ${t.census_tract_geoid} in ${fmtCounty(t.county_name)}. Why does it have a ${gapStr} shortfall, and why was '${t.intervention_label}' matched?`;
  el.chatInput.value = '';
  handleChatSubmit(q);
}

function renderTractAuditCard(t) {
  const attrs = Array.isArray(t.bqml_top_attributions) ? t.bqml_top_attributions : [];
  const attrRows = attrs.length
    ? attrs
        .map((a) => {
          const val = Number(a.attribution) || 0;
          const cls = val >= 0 ? 'text-rose-300' : 'text-emerald-300';
          const label = FEATURE_LABELS[a.feature] || a.feature.replace(/_/g, ' ');
          return `<li class="flex items-center justify-between gap-2"><span>${escapeHtml(label)}</span><span class="font-mono font-semibold ${cls}">${val >= 0 ? '+' : ''}${val.toFixed(2)} pts</span></li>`;
        })
        .join('')
    : `<li class="text-slate-400">Primary empirical barrier: ${escapeHtml(t.primary_barrier)}</li>`;

  const djBanner = t.is_double_jeopardy
    ? `<div class="bg-rose-950/70 border border-rose-500/40 text-rose-200 p-2 rounded text-[11px]"><strong>⚠️ Double-Jeopardy Offline Desert:</strong> Severe wireline deficit combined with physical clinic/vehicle isolation. Video-only telehealth kits are blocked by guardrail.</div>`
    : '';

  return `
    <div class="space-y-2">
      <div class="flex items-center justify-between gap-2 border-b border-slate-600 pb-1">
        <span class="font-semibold text-blue-300 text-xs">Tract Audit: ${escapeHtml(t.census_tract_geoid)}</span>
        <span class="text-[10px] text-slate-400">${escapeHtml(fmtCounty(t.county_name))} • ${escapeHtml(t.rural_urban_context)}</span>
      </div>
      ${djBanner}
      <div class="grid grid-cols-2 gap-2 text-[11px] bg-slate-800/80 p-2 rounded border border-slate-600/80">
        <div><strong>BQML Predicted Gap:</strong> <span class="text-rose-400 font-semibold">${escapeHtml(fmtPts(t.bqml_predicted_gap))}</span></div>
        <div><strong>CDC Actual Gap:</strong> <span class="text-slate-200 font-semibold">${escapeHtml(fmtPts(t.checkup_gap_pct_pts))}</span></div>
        <div><strong>Unserved BSLs:</strong> ${escapeHtml(fmtPct(t.unserved_bsl_share))}</div>
        <div><strong>No Device / Cell-Only:</strong> ${escapeHtml(fmtPct(t.no_device_share))} / ${escapeHtml(fmtPct(t.cellular_only_share))}</div>
        <div><strong>Zero-Vehicle / Poverty:</strong> ${escapeHtml(fmtPct(t.no_vehicle_rate))} / ${escapeHtml(fmtPct(t.poverty_rate))}</div>
        <div><strong>Safety-Net / Closure:</strong> ${t.nearest_safety_net_km != null ? `${Number(t.nearest_safety_net_km).toFixed(1)} km` : '—'} / ${t.nearest_closure_km != null ? `${Number(t.nearest_closure_km).toFixed(1)} km` : '—'}</div>
      </div>
      <div class="text-[11px]">
        <div class="text-slate-400 uppercase tracking-wider text-[10px] font-semibold mb-1">ML.EXPLAIN_PREDICT Feature Attributions</div>
        <ul class="space-y-0.5 bg-slate-900/50 p-2 rounded border border-slate-700">${attrRows}</ul>
      </div>
      <div class="bg-slate-800/90 p-2 rounded border border-blue-500/30 text-[11px]">
        <div class="text-blue-300 font-semibold">Matched Intervention: ${escapeHtml(t.intervention_label)}</div>
        <p class="text-slate-300 mt-0.5">${escapeHtml(t.intervention_rationale)}</p>
      </div>
      <div class="text-[10px] text-slate-400 space-y-0.5">
        <div><strong>Track 1 (Closure):</strong> ${escapeHtml(t.track1_label)} (${escapeHtml(t.track1_conf)}%)</div>
        <div><strong>Track 2 (Grant):</strong> ${escapeHtml(t.track2_label)} (${escapeHtml(t.track2_conf)}%)</div>
        <div><strong>Track 3 (FQHC):</strong> ${escapeHtml(t.track3_label)} (${escapeHtml(t.track3_conf)}%)</div>
      </div>
    </div>`;
}

function renderCompareCard(t1, t2) {
  const renderCol = (t, accentClass) => {
    const attrs = (t.bqml_top_attributions || []).slice(0, 2);
    const attrLines = attrs.length
      ? attrs
          .map(
            (a) =>
              `• ${escapeHtml(a.feature)}: <span class="${accentClass}">${Number(a.attribution) >= 0 ? '+' : ''}${Number(a.attribution).toFixed(2)} pts</span>`
          )
          .join('<br/>')
      : `• Barrier: <span class="${accentClass}">${escapeHtml(t.primary_barrier)}</span>`;
    return `
      <div>
        <strong class="text-slate-100">${escapeHtml(t.census_tract_geoid)}</strong>
        <div class="text-[10px] text-slate-400 mb-1">${escapeHtml(fmtCounty(t.county_name))} (${escapeHtml(t.rural_urban_context)})</div>
        • Pred Gap: <span class="text-rose-400 font-bold">${escapeHtml(fmtPts(effectiveGap(t), 2))}</span><br/>
        ${attrLines}<br/>
        • Unserved BSL: ${escapeHtml(fmtPct(t.unserved_bsl_share))} | No Device: ${escapeHtml(fmtPct(t.no_device_share))}<br/>
        • Matched: <strong class="text-slate-100">${escapeHtml(t.intervention_short || t.intervention_label)}</strong>
      </div>`;
  };

  return `
    <div class="space-y-2">
      <div class="font-semibold text-blue-300 text-xs">Comparative ML.EXPLAIN_PREDICT Attribution Analysis</div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] bg-slate-800/80 p-2.5 rounded border border-slate-600">
        ${renderCol(t1, 'text-amber-300')}
        ${renderCol(t2, 'text-purple-300')}
      </div>
      <p class="text-[11px] text-slate-300">
        <strong>Why Different?</strong> ${escapeHtml(t1.census_tract_geoid)} is primarily constrained by <em>${escapeHtml(t1.primary_barrier)}</em> (${escapeHtml(t1.intervention_short)}), whereas ${escapeHtml(t2.census_tract_geoid)} is driven by <em>${escapeHtml(t2.primary_barrier)}</em> (${escapeHtml(t2.intervention_short)}). Matching capital to each tract's top attribution prevents one-size-fits-all grant waste.
      </p>
    </div>`;
}

function parseBudgetUsd(prompt) {
  const mMatch = prompt.match(/\$\s*(\d+(?:\.\d+)?)\s*(m|million)\b/i);
  if (mMatch) return Math.round(Number(mMatch[1]) * 1_000_000);
  const kMatch = prompt.match(/\$\s*(\d+(?:\.\d+)?)\s*(k|thousand)\b/i);
  if (kMatch) return Math.round(Number(kMatch[1]) * 1_000);
  const rawMatch = prompt.match(/\$\s*(\d{1,3}(?:,\d{3})+|\d{5,9})/);
  if (rawMatch) return Number(rawMatch[1].replace(/,/g, ''));
  return 1_800_000;
}

async function generateGroundedResponse(prompt) {
  const data = appState.data;
  if (!data) {
    return '<p class="text-amber-300">State data is still loading from BigQuery. Please try again in a moment.</p>';
  }

  const p = prompt.toLowerCase();
  const tracts = data.tracts || [];

  // 1. Check for explicit 11-digit Census Tract GEOIDs in prompt
  const geoidMatches = [...new Set(prompt.match(/\b\d{11}\b/g) || [])];
  if (geoidMatches.length >= 2) {
    const t1 = tracts.find((t) => t.census_tract_geoid === geoidMatches[0]);
    const t2 = tracts.find((t) => t.census_tract_geoid === geoidMatches[1]);
    if (t1 && t2) return renderCompareCard(t1, t2);
  }
  if (geoidMatches.length === 1) {
    const found = tracts.find((t) => t.census_tract_geoid === geoidMatches[0]);
    if (found) {
      focusTractOnMap(found, { openInfo: false });
      return renderTractAuditCard(found);
    }
    return `<p>Tract <code>${escapeHtml(geoidMatches[0])}</code> was not found in <strong>${escapeHtml(data.meta?.name || appState.currentStateCode)}</strong>. Switch states in the top bar or click <strong>Audit</strong> on any row in the priority table.</p>`;
  }

  // 2. Grant Board Allocation Memo (calls live POST /api/states/:code/allocate)
  if (p.includes('memo') || p.includes('grant') || p.includes('board') || p.includes('budget') || p.includes('allocate')) {
    const budgetUsd = parseBudgetUsd(prompt);
    const ruralOnly = p.includes('rural only') || p.includes('only rural');
    const selectedCounty = el.countyFilter.value;
    const body = {
      budgetUsd,
      ruralOnly,
      ...(selectedCounty !== 'ALL' ? { counties: [selectedCounty] } : {}),
    };

    try {
      const resp = await fetch(`/api/states/${encodeURIComponent(appState.currentStateCode)}/allocate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const plan = await resp.json();
      if (!resp.ok) throw new Error(plan.error || `HTTP ${resp.status}`);

      appState.lastMemoMarkdown = plan.memoMarkdown || '';
      const tierItems = (plan.tierBreakdown || [])
        .map(
          (tb) =>
            `<li><strong>${escapeHtml(tb.label)}:</strong> ${tb.count} tract${tb.count === 1 ? '' : 's'} — <strong>${escapeHtml(fmtUsd(tb.subtotalUsd))}</strong> (${escapeHtml(fmtUsd(tb.unitCostUsd))}/tract)</li>`
        )
        .join('');

      return `
        <div class="space-y-2">
          <div class="flex items-center justify-between border-b border-slate-600 pb-1">
            <span class="font-semibold text-slate-100 text-xs">MEMORANDUM: ${escapeHtml(plan.stateName || appState.currentStateCode)} Equity Allocation</span>
            <button type="button" class="copy-memo-btn bg-slate-600 hover:bg-slate-500 text-slate-100 px-2 py-0.5 rounded text-[10px] font-medium">Copy Markdown</button>
          </div>
          <p class="text-[10px] text-slate-400">
            <strong>TO:</strong> State Digital Equity &amp; Rural Health Grant Committee<br/>
            <strong>SOURCE:</strong> Live BigQuery ML (<code>${escapeHtml(data.meta?.dataset)}.checkup_gap_model</code>)<br/>
            <strong>BUDGET:</strong> ${escapeHtml(fmtUsd(plan.spentUsd))} allocated of ${escapeHtml(fmtUsd(plan.budgetUsd))} (${escapeHtml(fmtUsd(plan.remainingUsd))} reserve)
          </p>
          <p class="text-[11px]">
            <strong>1. Executive Summary:</strong> Covers <strong>${plan.fundedTractCount}</strong> of ${plan.totalCandidateTracts} candidate tracts (<strong>${Number(plan.fundedPopulation || 0).toLocaleString()}</strong> residents, <strong>${plan.fundedRuralPct}% rural</strong>, <strong>${plan.doubleJeopardyFunded}</strong> Double-Jeopardy offline deserts).
          </p>
          <p class="text-[11px]"><strong>2. Tiered Capital Allocation:</strong></p>
          <ul class="list-disc pl-4 text-[10.5px] space-y-0.5">${tierItems || '<li>No tracts fit the selected budget constraint.</li>'}</ul>
          <p class="text-[10px] text-emerald-300">Guardrail: Double-Jeopardy offline deserts are routed to Mobile Clinic Vans &amp; NEMT rather than video-only tablet kits.</p>
        </div>`;
    } catch (err) {
      return `<p class="text-rose-300">Failed to compute allocation memo from server: ${escapeHtml(err.message)}</p>`;
    }
  }

  // 3. Double-Jeopardy Offline Deserts / Mobile Vans
  if (p.includes('double-jeopardy') || p.includes('double jeopardy') || p.includes('mobile van') || p.includes('offline desert')) {
    const deserts = tracts
      .filter((t) => t.is_double_jeopardy)
      .sort((a, b) => effectiveGap(b) - effectiveGap(a));

    if (!deserts.length) {
      const topOffline = [...tracts]
        .sort((a, b) => (b.unserved_bsl_share || 0) - (a.unserved_bsl_share || 0))
        .slice(0, 4);
      return `
        <div class="space-y-2">
          <div class="font-semibold text-amber-300 text-xs">No Strict Double-Jeopardy Offline Deserts Triggered in ${escapeHtml(data.meta?.name)}</div>
          <p class="text-[11px]">None of the ${tracts.length} tracts simultaneously breach all strict offline + clinic-isolation thresholds. Highest wireline-deficit tracts to watch:</p>
          <ul class="list-disc pl-4 space-y-1 text-[11px]">
            ${topOffline.map((t) => `<li><strong>Tract ${escapeHtml(t.census_tract_geoid)}</strong> (${escapeHtml(t.county_name)}): ${escapeHtml(fmtPct(t.unserved_bsl_share))} unserved BSLs, gap ${escapeHtml(fmtPts(effectiveGap(t)))}, matched to <em>${escapeHtml(t.intervention_short)}</em>.</li>`).join('')}
          </ul>
        </div>`;
    }

    const counties = [...new Set(deserts.map((t) => t.county_name))];
    const topItems = deserts.slice(0, 5).map((t) => {
      const closureNote = t.nearest_closure_km != null ? `Nearest closure ${Number(t.nearest_closure_km).toFixed(1)} km away. ` : '';
      return `<li><strong>Tract ${escapeHtml(t.census_tract_geoid)} (${escapeHtml(fmtCounty(t.county_name))})</strong>: ${closureNote}${escapeHtml(fmtPct(t.unserved_bsl_share))} unserved BSLs, ${escapeHtml(fmtPct(t.no_vehicle_rate))} no-vehicle. Pred. shortfall: <strong>${escapeHtml(fmtPts(effectiveGap(t)))}</strong>.</li>`;
    });

    return `
      <div class="space-y-2">
        <div class="font-semibold text-rose-400 text-xs">⚠️ High-Risk Triage: ${deserts.length} Double-Jeopardy Offline Desert${deserts.length === 1 ? '' : 's'} Detected</div>
        <p class="text-[11px]">Live BigQuery ML + spatial analysis identified <strong>${deserts.length} census tract${deserts.length === 1 ? '' : 's'}</strong> across <strong>${escapeHtml(counties.join(', '))}</strong> combining severe unserved broadband (&ge;24% BSLs &lt;25/3 Mbps) with physical clinic/closure &amp; vehicle isolation:</p>
        <ul class="list-disc pl-4 space-y-1 text-[11px]">${topItems.join('')}</ul>
        <div class="bg-slate-800 p-2 rounded border border-amber-500/30 text-amber-300 text-[11px]">
          <strong>Policy Directive:</strong> Mailing video-only tablets to these tracts will fail due to insufficient signal and missing local follow-up care. <strong>Allocation: Prioritize Mobile Clinic Vans &amp; NEMT + assisted Community Kiosks.</strong>
        </div>
      </div>`;
  }

  // 4. Post-Output Demographic Equity Audit
  if (p.includes('equity') || p.includes('audit_') || p.includes('audit')) {
    const audit = data.equityAudit;
    if (!audit) {
      return '<p>No equity audit summary available for this dataset.</p>';
    }
    const base = audit.stateBaseline;
    const top = audit.topQuartileGap;
    const zeroVerified = data.bqml?.zeroAuditColumnsVerified;

    return `
      <div class="space-y-2">
        <div class="font-semibold text-emerald-400 text-xs">Post-Output Demographic Equity Audit (Joined on audit_* columns)</div>
        <p class="text-[11px]">${zeroVerified ? 'Verified via <code>ML.FEATURE_INFO</code>: <strong>0 <code>audit_*</code> columns</strong> were passed to <code>CREATE MODEL</code>.' : '<code>audit_*</code> demographic shares are excluded from model training.'} Joined strictly post-prediction on top ${top.count} prioritized tracts vs. ${escapeHtml(data.meta?.name)} baseline:</p>
        <table class="w-full text-[11px] border border-slate-700 bg-slate-800">
          <tr class="border-b border-slate-700 text-slate-400 text-left"><th class="p-1.5">Metric</th><th class="p-1.5">Top Prioritized (${top.count})</th><th class="p-1.5">State Baseline (${base.count})</th></tr>
          <tr class="border-b border-slate-700/50"><td class="p-1.5">Rural Tract Share</td><td class="p-1.5 font-semibold text-emerald-300">${escapeHtml(fmtPct(top.ruralShare))}</td><td class="p-1.5">${escapeHtml(fmtPct(base.ruralShare))}</td></tr>
          <tr class="border-b border-slate-700/50"><td class="p-1.5">Avg Black Share (audit)</td><td class="p-1.5 font-semibold text-blue-300">${escapeHtml(fmtPct(top.auditBlackShare))}</td><td class="p-1.5">${escapeHtml(fmtPct(base.auditBlackShare))}</td></tr>
          <tr class="border-b border-slate-700/50"><td class="p-1.5">Avg Hispanic Share (audit)</td><td class="p-1.5 font-semibold text-blue-300">${escapeHtml(fmtPct(top.auditHispanicShare))}</td><td class="p-1.5">${escapeHtml(fmtPct(base.auditHispanicShare))}</td></tr>
          <tr class="border-b border-slate-700/50"><td class="p-1.5">Avg Poverty Rate</td><td class="p-1.5 font-semibold text-rose-300">${escapeHtml(fmtPct(top.avgPovertyRate))}</td><td class="p-1.5">${escapeHtml(fmtPct(base.avgPovertyRate))}</td></tr>
          <tr><td class="p-1.5">Avg Unserved BSL Share</td><td class="p-1.5 font-semibold text-amber-300">${escapeHtml(fmtPct(top.avgUnservedBslShare))}</td><td class="p-1.5">${escapeHtml(fmtPct(base.avgUnservedBslShare))}</td></tr>
        </table>
        <p class="text-[11px] text-emerald-300"><strong>Audit Finding:</strong> Prioritized tracts have an average checkup gap of <strong>${escapeHtml(fmtPts(top.avgCheckupGap))}</strong> (vs. ${escapeHtml(fmtPts(base.avgCheckupGap))} baseline), directing resources to high-need communities without demographic feature leakage.</p>
      </div>`;
  }

  // 5. Compare Rural vs. Urban Drivers
  if (p.includes('compare') || p.includes('driver') || p.includes('versus') || p.includes('vs')) {
    const topRural = [...tracts]
      .filter((t) => t.rural_urban_context === 'Rural')
      .sort((a, b) => effectiveGap(b) - effectiveGap(a))[0];
    const topUrban = [...tracts]
      .filter((t) => t.rural_urban_context !== 'Rural')
      .sort((a, b) => effectiveGap(b) - effectiveGap(a))[0];
    if (topRural && topUrban) {
      return renderCompareCard(topRural, topUrban);
    }
  }

  // 6. BigQuery ML Model Evaluation & Candidate Leaderboard
  if (p.includes('model') || p.includes('r2') || p.includes('mae') || p.includes('rmse') || p.includes('bqml') || p.includes('candidate')) {
    const bqml = data.bqml;
    if (!bqml) {
      return `<p>No trained BigQuery ML model was detected in <code>${escapeHtml(data.meta?.dataset)}</code>. Run <code>sql/bqml_pipeline.sql</code> to enable live <code>ML.EXPLAIN_PREDICT</code>.</p>`;
    }
    const ev = bqml.evaluation || {};
    const topGlobal = (bqml.globalExplain || [])
      .slice(0, 4)
      .map((g) => `<li><code>${escapeHtml(g.feature)}</code>: ${Number(g.attribution).toFixed(3)}</li>`)
      .join('');
    const candRows = (bqml.candidateModels || [])
      .map(
        (m) =>
          `<tr class="border-t border-slate-700/60"><td class="p-1 font-mono">${escapeHtml(m.modelName)}${m.isProduction ? ' ★' : ''}</td><td class="p-1">${m.rmse ?? '—'}</td><td class="p-1">${m.mae ?? '—'}</td><td class="p-1">${m.r2_score ?? '—'}</td></tr>`
      )
      .join('');

    return `
      <div class="space-y-2">
        <div class="font-semibold text-blue-300 text-xs">BigQuery ML Model Proof: <code>${escapeHtml(bqml.modelName)}</code></div>
        <div class="text-[11px] text-slate-300">Held-out Metrics: <strong>R² = ${ev.r2_score ?? '—'}</strong> · <strong>MAE = ${ev.mae ?? '—'}</strong> · <strong>RMSE = ${ev.rmse ?? '—'}</strong></div>
        <div class="text-[11px] text-emerald-300">Hygiene: ${bqml.zeroAuditColumnsVerified ? '✓ 0 audit_* columns' : '⚠ Check audit_*'} · ${bqml.zeroLeakageColumnsVerified ? '✓ 0 leakage columns' : '⚠ Check leakage'} (${(bqml.trainedFeatures || []).length} features)</div>
        ${topGlobal ? `<div><div class="text-[10px] uppercase text-slate-400 font-semibold">ML.GLOBAL_EXPLAIN Top Drivers</div><ul class="list-disc pl-4 text-[11px]">${topGlobal}</ul></div>` : ''}
        ${candRows ? `<table class="w-full text-[10.5px] border border-slate-700 bg-slate-800"><tr class="text-slate-400 text-left"><th class="p-1">Candidate Model</th><th class="p-1">RMSE</th><th class="p-1">MAE</th><th class="p-1">R²</th></tr>${candRows}</table>` : ''}
      </div>`;
  }

  // 7. County or 3-Track Decision Inquiry
  const matchedCounty = (data.countyDecisions || []).find((c) => p.includes(c.countyName.toLowerCase().replace(/\s+county$/i, '')));
  if (matchedCounty || p.includes('track 1') || p.includes('track 2') || p.includes('track 3') || p.includes('county')) {
    const targets = matchedCounty ? [matchedCounty] : (data.countyDecisions || []).slice(0, 3);
    const cards = targets
      .map(
        (c) => `
          <div class="bg-slate-800/80 p-2 rounded border border-slate-700 text-[11px]">
            <div class="font-semibold text-slate-100">${escapeHtml(fmtCounty(c.countyName))} <span class="text-slate-400 font-normal">(${c.tractCount} tracts • Avg Pred Gap ${escapeHtml(fmtPts(c.avgPredictedGap))})</span></div>
            <div class="mt-1 space-y-0.5 text-[10.5px] text-slate-300">
              <div>• <strong>Track 1:</strong> ${escapeHtml(c.track1.recommendation)} (${c.track1.confidence}% conf)</div>
              <div>• <strong>Track 2:</strong> ${escapeHtml(c.track2.recommendation)} (${c.track2.confidence}% conf)</div>
              <div>• <strong>Track 3:</strong> ${escapeHtml(c.track3.recommendation)} (${c.track3.confidence}% conf)</div>
            </div>
          </div>`
      )
      .join('');
    return `
      <div class="space-y-2">
        <div class="font-semibold text-blue-300 text-xs">County 3-Track Option A vs. B Decisions (${escapeHtml(data.meta?.name)})</div>
        ${cards}
      </div>`;
  }

  // 8. Default live-grounded state summary response
  const topTract = [...tracts].sort((a, b) => effectiveGap(b) - effectiveGap(a))[0];
  const topGlobal = data.bqml?.globalExplain?.[0];
  return `
    <div class="space-y-1.5 text-[11px]">
      <p>Regarding your request: <em>"${escapeHtml(prompt)}"</em></p>
      <p>Across <strong>${data.summary.totalTracts} tracts</strong> in <strong>${escapeHtml(data.meta?.name)}</strong> (<code>${escapeHtml(data.meta?.dataset)}</code>), the highest-risk tract is <strong>${escapeHtml(topTract?.census_tract_geoid || '—')}</strong> (${escapeHtml(fmtCounty(topTract?.county_name))}, predicted gap <strong>${escapeHtml(fmtPts(effectiveGap(topTract || {})))}</strong>, matched to <strong>${escapeHtml(topTract?.intervention_label || '—')}</strong>).</p>
      ${topGlobal ? `<p>The #1 statewide <code>ML.GLOBAL_EXPLAIN</code> driver is <strong>${escapeHtml(FEATURE_LABELS[topGlobal.feature] || topGlobal.feature)}</strong> (attribution ${Number(topGlobal.attribution).toFixed(3)}), alongside <strong>${data.summary.doubleJeopardyCount}</strong> Double-Jeopardy offline deserts and <strong>${data.summary.closuresCount}</strong> 10-year facility closures.</p>` : ''}
      <p class="text-blue-300">Try asking about a specific 11-digit tract GEOID, a county name, model accuracy, or click one of the quick prompt buttons above.</p>
    </div>`;
}

function extractExternalReply(payload) {
  if (!payload) return '';
  if (typeof payload === 'string') return payload;
  if (typeof payload.response === 'string') return payload.response;
  if (typeof payload.text === 'string') return payload.text;
  if (typeof payload.reply === 'string') return payload.reply;
  if (typeof payload.answer === 'string') return payload.answer;
  if (typeof payload.output === 'string') return payload.output;
  if (Array.isArray(payload) && payload.length) {
    // Support Google ADK /run event list format
    const parts = [];
    for (const ev of payload) {
      const contentParts = ev?.content?.parts || [];
      for (const part of contentParts) {
        if (part?.text) parts.push(part.text);
      }
    }
    if (parts.length) return parts.join('\n\n');
  }
  return JSON.stringify(payload, null, 2);
}

async function handleChatSubmit(userMessage) {
  addMessage(userMessage, 'user');
  const typingId = addTypingIndicator();

  if (appState.isLiveAgent && appState.agentEndpoint) {
    try {
      const resp = await fetch(appState.agentEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMessage,
          stateCode: appState.currentStateCode,
          dataset: appState.data?.meta?.dataset || '',
          selectedGeoid: appState.selectedGeoid,
          countyFilter: el.countyFilter.value,
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const payload = await resp.json();
      removeTypingIndicator(typingId);
      const reply = extractExternalReply(payload);
      addMessage(`<div class="whitespace-pre-wrap">${escapeHtml(reply)}</div>`, 'agent');
      return;
    } catch (err) {
      const fallbackHtml = await generateGroundedResponse(userMessage);
      removeTypingIndicator(typingId);
      addMessage(
        `<div class="text-[10.5px] text-amber-300 bg-amber-950/50 border border-amber-500/30 px-2 py-1 rounded mb-2">Live endpoint unreachable (${escapeHtml(err.message)}). Answered via built-in BigQuery ML engine:</div>${fallbackHtml}`,
        'agent'
      );
      return;
    }
  }

  // Default: call unified live BigQuery-grounded /api/chat backend (falls back locally if unreachable)
  try {
    const activeTract = appState.selectedGeoid
      ? appState.data?.tracts?.find((t) => t.census_tract_geoid === appState.selectedGeoid) || null
      : null;
    const resp = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: userMessage,
        stateCode: appState.currentStateCode || 'MS',
        selectedGeoid: appState.selectedGeoid || null,
        selectedTract: activeTract,
        countyFilter: el.countyFilter.value,
        budgetUsd: appState.budgetUsd,
        ruralOnly: appState.budgetRuralOnly,
      }),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = await resp.json();
    if (payload.memoMarkdown) appState.lastMemoMarkdown = payload.memoMarkdown;
    // If prompt named a single GEOID present in state, smoothly fly map to it
    const geoidMatch = userMessage.match(/\b\d{11}\b/);
    if (geoidMatch) {
      const target = appState.data?.tracts?.find((t) => t.census_tract_geoid === geoidMatch[0]);
      if (target) focusTractOnMap(target, { openInfo: false });
    }
    removeTypingIndicator(typingId);
    const sourceBadge =
      payload.agentSource === 'adk-mcp'
        ? '<div class="text-[9.5px] font-mono text-emerald-300 mb-1">● ADK Agent + Budget/Equity MCP</div>'
        : '';
    addMessage(`${sourceBadge}${payload.response || 'No guidance returned.'}`, 'agent');
    return;
  } catch {
    const replyHtml = await generateGroundedResponse(userMessage);
    removeTypingIndicator(typingId);
    addMessage(replyHtml, 'agent');
  }
}

function setLiveAgentMode(url, { persist = true } = {}) {
  const cleanUrl = String(url || '').trim();
  if (cleanUrl) {
    appState.agentEndpoint = cleanUrl;
    appState.isLiveAgent = true;
    if (el.liveAgentUrl) el.liveAgentUrl.value = cleanUrl;
    if (el.agentModeBadge) {
      el.agentModeBadge.textContent = 'Live Agent (Connected)';
      el.agentModeBadge.className = 'font-semibold text-emerald-400';
    }
    el.disconnectAgentBtn?.classList.remove('hidden');
    if (el.agentEndpointHint) {
      el.agentEndpointHint.textContent = `Routing chat requests to ${cleanUrl} (automatic fallback to BigQuery ML engine on network error).`;
    }
    if (persist) localStorage.setItem(STORAGE_KEY_AGENT_URL, cleanUrl);
  } else {
    appState.agentEndpoint = '';
    appState.isLiveAgent = false;
    if (el.agentModeBadge) {
      el.agentModeBadge.textContent = 'BigQuery Grounded (Swap-Ready)';
      el.agentModeBadge.className = 'font-semibold text-amber-300';
    }
    el.disconnectAgentBtn?.classList.add('hidden');
    if (el.agentEndpointHint) {
      el.agentEndpointHint.textContent =
        'Currently running on the built-in BigQuery ML grounded engine. Paste a deployed Cloud Run ADK / Gemini agent URL to route chat live.';
    }
    if (persist) localStorage.removeItem(STORAGE_KEY_AGENT_URL);
  }
}

// =========================================================================
// State Data Loading & Bootstrap
// =========================================================================

async function loadStateData(stateCode, { refresh = false } = {}) {
  appState.currentStateCode = stateCode;
  appState.selectedGeoid = null;
  el.tractSearchInput.value = '';
  el.mapErrorBanner.classList.add('hidden');
  el.mapLoadingText.textContent = `Querying BigQuery ML for ${stateCode}…`;
  el.mapLoadingOverlay.classList.remove('hidden');

  try {
    const res = await fetch(
      `/api/states/${encodeURIComponent(stateCode)}/data?simplify=1${refresh ? '&refresh=1' : ''}`
    );
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);

    appState.data = json;
    renderKpis();
    setupCountyDropdown();
    updateQuickPromptsForState();
    applyFilters({ fitMap: true });
    renderBudgetEquityAudit();
    recomputeBudgetAllocation();
    renderWelcomeMessage();

    const u = new URL(window.location.href);
    u.searchParams.set('state', stateCode);
    window.history.replaceState({}, '', u);
    const qs = `?state=${encodeURIComponent(stateCode)}`;
    el.navAgentLink.href = `/agent${qs}`;
    el.navExplorerLink.href = `/${qs}`;
  } catch (err) {
    el.mapErrorBanner.textContent = `Failed to load ${stateCode} from BigQuery: ${err.message}`;
    el.mapErrorBanner.classList.remove('hidden');
  } finally {
    el.mapLoadingOverlay.classList.add('hidden');
  }
}

async function bootstrap() {
  renderMapLegend();
  if (window.lucide) window.lucide.createIcons();

  try {
    const res = await fetch('/api/states');
    const cfg = await res.json();
    if (!res.ok) throw new Error(cfg.error || 'Failed to discover states');

    if (cfg.googleMapsApiKey) {
      await loadGoogleMapsScript(cfg.googleMapsApiKey);
      initGoogleMap();
    } else {
      el.mapErrorBanner.textContent =
        'Google Maps API key not configured (set GOOGLE_MAPS_API_KEY). Tables, Budget Allocator, Equity Audit, and Agent Chat remain fully active.';
      el.mapErrorBanner.classList.remove('hidden');
    }

    appState.availableStates = cfg.states || [];
    el.stateSelect.innerHTML = appState.availableStates
      .map(
        (s) =>
          `<option value="${escapeHtml(s.code)}">${escapeHtml(s.name)} (${escapeHtml(s.code)})${s.isDefault ? ' · Primary' : ''}</option>`
      )
      .join('');

    // Pre-populate live agent URL if saved in localStorage or configured via AGENT_API_URL
    const savedUrl = localStorage.getItem(STORAGE_KEY_AGENT_URL) || cfg.agentApiUrl || '';
    if (savedUrl) {
      setLiveAgentMode(savedUrl, { persist: false });
    }

    const urlState = new URLSearchParams(window.location.search).get('state')?.toUpperCase();
    const initial = appState.availableStates.some((s) => s.code === urlState)
      ? urlState
      : cfg.defaultState;

    el.stateSelect.value = initial;
    await loadStateData(initial);
  } catch (err) {
    el.mapErrorBanner.textContent = `Initialization error: ${err.message}`;
    el.mapErrorBanner.classList.remove('hidden');
  }
}

// =========================================================================
// Event Listeners
// =========================================================================

el.stateSelect.addEventListener('change', (e) => loadStateData(e.target.value));
el.refreshBtn.addEventListener('click', () => {
  if (appState.currentStateCode) loadStateData(appState.currentStateCode, { refresh: true });
});

el.countyFilter.addEventListener('change', () => {
  applyFilters({ fitMap: true });
  recomputeBudgetAllocation();
});
el.layerSelect.addEventListener('change', () => applyFilters({ fitMap: false }));
el.toggleClosures.addEventListener('change', () => applyFilters({ fitMap: false }));
el.toggleFacilities.addEventListener('change', () => applyFilters({ fitMap: false }));
el.toggleClustering?.addEventListener('change', (e) => {
  clusteringEnabled = e.target.checked;
  if (clusteringEnabled && window.markerClusterer?.MarkerClusterer) {
    for (const m of facilityMarkers) m.setMap(null);
    if (!facilityClusterer) {
      facilityClusterer = new window.markerClusterer.MarkerClusterer({
        map,
        markers: facilityMarkers,
        renderer: customClusterRenderer,
      });
    } else {
      facilityClusterer.clearMarkers();
      facilityClusterer.addMarkers(facilityMarkers);
      facilityClusterer.render();
    }
  } else {
    if (facilityClusterer) {
      facilityClusterer.clearMarkers();
    }
    for (const m of facilityMarkers) {
      m.setMap(map);
    }
  }
  handleZoomLod();
});
el.tractSearchInput.addEventListener('input', () => renderTable());

// Lower-left tab & Budget Allocator listeners
el.tabBtnTracts.addEventListener('click', () => switchLowerTab('tracts'));
el.tabBtnBudget.addEventListener('click', () => switchLowerTab('budget'));

let budgetDebounce = null;
el.budgetSlider.addEventListener('input', (e) => {
  appState.budgetUsd = Number(e.target.value);
  el.budgetReadout.textContent = fmtUsd(appState.budgetUsd);
  clearTimeout(budgetDebounce);
  budgetDebounce = setTimeout(recomputeBudgetAllocation, 120);
});

document.querySelectorAll('.budget-preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const val = Number(btn.getAttribute('data-budget'));
    if (!Number.isFinite(val)) return;
    appState.budgetUsd = val;
    el.budgetSlider.value = String(val);
    recomputeBudgetAllocation();
  });
});

el.budgetRuralOnly.addEventListener('change', (e) => {
  appState.budgetRuralOnly = e.target.checked;
  recomputeBudgetAllocation();
});

el.budgetHighlightMap.addEventListener('change', (e) => {
  appState.budgetHighlightMap = e.target.checked;
  renderMapLayers({ fit: false });
});

document.querySelectorAll('.tier-cap-input').forEach((inp) => {
  inp.addEventListener('input', () => {
    clearTimeout(budgetDebounce);
    budgetDebounce = setTimeout(recomputeBudgetAllocation, 180);
  });
});

el.resetCapsBtn.addEventListener('click', () => {
  document.querySelectorAll('.tier-cap-input').forEach((inp) => {
    inp.value = '';
  });
  appState.tierCaps = {};
  recomputeBudgetAllocation();
});

el.sendAllocationToChatBtn.addEventListener('click', sendCurrentAllocationToChat);

el.explainEquityAuditBtn?.addEventListener('click', () => {
  handleChatSubmit('Run post-output Equity Audit on audit_* race shares for the top prioritized tracts.');
});

el.copyAllocationMemoBtn.addEventListener('click', async () => {
  const md = appState.allocationPlan?.memoMarkdown || appState.lastMemoMarkdown;
  if (!md) return;
  try {
    await navigator.clipboard.writeText(md);
    const orig = el.copyAllocationMemoBtn.textContent;
    el.copyAllocationMemoBtn.textContent = 'Copied!';
    setTimeout(() => {
      el.copyAllocationMemoBtn.textContent = orig;
    }, 1600);
  } catch {
    // Clipboard unavailable
  }
});

document.querySelectorAll('.quick-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const prompt = btn.getAttribute('data-prompt');
    if (prompt) handleChatSubmit(prompt);
  });
});

el.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = el.chatInput.value.trim();
  if (!text) return;
  el.chatInput.value = '';
  handleChatSubmit(text);
});

el.clearChatBtn.addEventListener('click', () => {
  renderWelcomeMessage();
});

// Delegated handlers for map popup "Audit with Agent" buttons & chat "Copy Markdown" buttons
document.addEventListener('click', async (e) => {
  const popupAuditBtn = e.target.closest('.popup-audit-btn');
  if (popupAuditBtn) {
    const geoid = popupAuditBtn.getAttribute('data-geoid');
    const tract = appState.data?.tracts?.find((t) => t.census_tract_geoid === geoid);
    if (tract) askAgentAboutTract(tract);
    return;
  }

  const copyBtn = e.target.closest('.copy-memo-btn');
  if (copyBtn && appState.lastMemoMarkdown) {
    try {
      await navigator.clipboard.writeText(appState.lastMemoMarkdown);
      const orig = copyBtn.textContent;
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = orig;
      }, 1600);
    } catch {
      // Clipboard API unavailable
    }
  }
});

el.connectAgentBtn?.addEventListener('click', () => {
  const url = el.liveAgentUrl?.value?.trim();
  if (url) {
    setLiveAgentMode(url, { persist: true });
  }
});

el.disconnectAgentBtn?.addEventListener('click', () => {
  if (el.liveAgentUrl) el.liveAgentUrl.value = '';
  setLiveAgentMode('', { persist: true });
});

window.addEventListener('DOMContentLoaded', bootstrap);
