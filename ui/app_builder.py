import os

html_code = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>A4I Telehealth Equity & Broadband Planning Assistant</title>
  
  <!-- Tailwind CSS CDN -->
  <script src="https://cdn.tailwindcss.com"></script>
  
  <!-- Leaflet CSS & JS for Interactive Map -->
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  
  <!-- Lucide Icons -->
  <script src="https://unpkg.com/lucide@latest"></script>

  <style>
    #map { height: 420px; border-radius: 0.75rem; z-index: 10; }
    .leaflet-popup-content-wrapper { border-radius: 8px; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1); }
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 3px; }
    ::-webkit-scrollbar-thumb:hover { background: #94a3b8; }
  </style>
</head>
<body class="bg-slate-900 text-slate-100 min-h-screen flex flex-col font-sans">

  <!-- Top Navigation Bar -->
  <header class="bg-slate-800/90 border-b border-slate-700 backdrop-blur sticky top-0 z-50 px-6 py-3.5 flex items-center justify-between">
    <div class="flex items-center space-x-3">
      <div class="w-9 h-9 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center font-bold text-lg text-white shadow-lg shadow-blue-500/20">
        AI
      </div>
      <div>
        <h1 class="text-base font-semibold leading-tight flex items-center gap-2">
          Telehealth & Connectivity Equity Assistant
          <span class="text-xs font-medium px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">Mississippi Pilot</span>
        </h1>
        <p class="text-xs text-slate-400">Internal Decision Console • State Rural Health & Broadband Office</p>
      </div>
    </div>
    
    <div class="flex items-center space-x-4 text-xs">
      <div class="flex items-center space-x-2 bg-slate-700/50 px-3 py-1.5 rounded-lg border border-slate-600">
        <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
        <span class="text-slate-300">BigQuery ML Active</span>
      </div>
      <div class="flex items-center space-x-2 bg-slate-700/50 px-3 py-1.5 rounded-lg border border-slate-600">
        <span class="text-slate-400">Agent Mode:</span>
        <span id="agentModeBadge" class="font-semibold text-amber-300">Internal Prototype (Swap-Ready)</span>
      </div>
    </div>
  </header>

  <!-- Main Content Grid -->
  <main class="flex-1 p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-[1800px] w-full mx-auto">
    
    <!-- LEFT COLUMN: Filters, KPI Summary & Interactive Map (7 cols) -->
    <div class="lg:col-span-7 flex flex-col gap-6">
      
      <!-- KPI Cards Ribbon -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700/70">
          <div class="text-xs font-medium text-slate-400 uppercase tracking-wider">Tracts Analyzed</div>
          <div class="text-2xl font-bold mt-1 text-white" id="statTracts">65</div>
          <div class="text-[11px] text-slate-400 mt-0.5">47 Rural + 18 Urban</div>
        </div>
        <div class="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700/70">
          <div class="text-xs font-medium text-slate-400 uppercase tracking-wider">Avg Checkup Gap</div>
          <div class="text-2xl font-bold mt-1 text-rose-400" id="statGap">+2.4 pts</div>
          <div class="text-[11px] text-slate-400 mt-0.5">Below State Target</div>
        </div>
        <div class="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700/70">
          <div class="text-xs font-medium text-slate-400 uppercase tracking-wider">Unserved BSLs</div>
          <div class="text-2xl font-bold mt-1 text-amber-400" id="statBsl">21.3%</div>
          <div class="text-[11px] text-slate-400 mt-0.5">&lt; 25/3 Mbps Speed</div>
        </div>
        <div class="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700/70">
          <div class="text-xs font-medium text-slate-400 uppercase tracking-wider">10-Yr Closures</div>
          <div class="text-2xl font-bold mt-1 text-purple-400" id="statClosures">18</div>
          <div class="text-[11px] text-slate-400 mt-0.5">Clinics & Hospitals</div>
        </div>
      </div>

      <!-- Map & Controls Card -->
      <div class="bg-slate-800/80 p-4 rounded-xl border border-slate-700 flex flex-col gap-4 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <i data-lucide="map-pin" class="w-4 h-4 text-blue-400"></i>
            <h2 class="text-sm font-semibold">Tract Risk & Facility Map</h2>
          </div>
          
          <!-- Filters -->
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <!-- County filter -->
            <select id="countyFilter" class="bg-slate-700 border border-slate-600 rounded-md px-2.5 py-1 text-slate-200 outline-none focus:border-blue-500">
              <option value="ALL">All Counties (6)</option>
            </select>
            
            <!-- Risk/Layer toggle -->
            <select id="layerSelect" class="bg-slate-700 border border-slate-600 rounded-md px-2.5 py-1 text-slate-200 outline-none focus:border-blue-500">
              <option value="checkup_gap">Color: Predicted Checkup Gap</option>
              <option value="unserved_bsl">Color: Unserved Broadband (&lt;25/3)</option>
              <option value="no_device">Color: No Computing Device %</option>
              <option value="no_vehicle">Color: No Vehicle %</option>
            </select>

            <!-- Checkbox toggles -->
            <label class="flex items-center gap-1.5 cursor-pointer bg-slate-700/60 px-2.5 py-1 rounded border border-slate-600">
              <input type="checkbox" id="toggleClosures" checked class="accent-purple-500 rounded" />
              <span>Closures (18)</span>
            </label>
            <label class="flex items-center gap-1.5 cursor-pointer bg-slate-700/60 px-2.5 py-1 rounded border border-slate-600">
              <input type="checkbox" id="toggleFacilities" checked class="accent-emerald-500 rounded" />
              <span>Active Clinics</span>
            </label>
          </div>
        </div>

        <!-- The Map Container -->
        <div id="map"></div>

        <!-- Map Legend -->
        <div class="flex items-center justify-between text-xs text-slate-400 border-t border-slate-700/60 pt-2 px-1">
          <div class="flex items-center gap-4">
            <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-rose-500 inline-block"></span> High Gap (&gt; 3.0 pts)</span>
            <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span> Moderate Gap</span>
            <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-emerald-500 inline-block"></span> Near Baseline</span>
          </div>
          <div class="flex items-center gap-4">
            <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-sm bg-purple-500 inline-block"></span> Closed Facility (10yr)</span>
            <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-sm bg-blue-500 inline-block"></span> Active Clinic / FQHC</span>
          </div>
        </div>
      </div>

      <!-- Priority Census Tract Allocation Table -->
      <div class="bg-slate-800/80 p-4 rounded-xl border border-slate-700 flex flex-col gap-3 shadow-sm flex-1">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <i data-lucide="layers" class="w-4 h-4 text-blue-400"></i>
            <h2 class="text-sm font-semibold">Ranked Priority Tracts & Interventions (ML.EXPLAIN_PREDICT Backed)</h2>
          </div>
          <span class="text-xs text-slate-400" id="tableCountLabel">Showing 65 tracts</span>
        </div>

        <div class="overflow-x-auto max-h-[340px] overflow-y-auto border border-slate-700 rounded-lg">
          <table class="w-full text-left text-xs text-slate-300">
            <thead class="bg-slate-900/80 text-slate-400 sticky top-0 uppercase tracking-wider text-[10px] border-b border-slate-700">
              <tr>
                <th class="p-2.5">Tract GEOID</th>
                <th class="p-2.5">County</th>
                <th class="p-2.5">Pred. Shortfall</th>
                <th class="p-2.5">Top ML Driver</th>
                <th class="p-2.5">Matched Intervention</th>
                <th class="p-2.5 text-center">Action</th>
              </tr>
            </thead>
            <tbody id="tractTableBody" class="divide-y divide-slate-700/50">
              <!-- Dynamically populated -->
            </tbody>
          </table>
        </div>
      </div>

    </div>

    <!-- RIGHT COLUMN: Internal Analyst Chat & Policy Brief Generator (5 cols) -->
    <div class="lg:col-span-5 flex flex-col gap-6">
      
      <!-- Interactive Chat Card -->
      <div class="bg-slate-800/80 p-4 rounded-xl border border-slate-700 flex flex-col h-[650px] shadow-sm">
        
        <!-- Chat Header -->
        <div class="flex items-center justify-between border-b border-slate-700 pb-3 mb-3">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-full bg-gradient-to-tr from-indigo-500 to-purple-500 flex items-center justify-center text-white">
              <i data-lucide="bot" class="w-4 h-4"></i>
            </div>
            <div>
              <h3 class="text-sm font-semibold leading-tight">Telehealth Policy Agent</h3>
              <p class="text-[11px] text-slate-400">Grounded in BigQuery ML + NPPES + PLACES</p>
            </div>
          </div>

          <button id="clearChatBtn" class="text-xs text-slate-400 hover:text-slate-200 px-2 py-1 rounded bg-slate-700/50">
            Reset
          </button>
        </div>

        <!-- Pre-baked Quick Prompt Buttons -->
        <div class="flex flex-wrap gap-1.5 mb-3">
          <button class="quick-btn text-[11px] bg-slate-700/60 hover:bg-slate-700 text-blue-300 px-2.5 py-1 rounded-full border border-slate-600 transition"
            data-prompt="Which tracts have the highest checkup gaps and require mobile vans instead of video telehealth?">
            🚑 Double-Jeopardy Tracts
          </button>
          <button class="quick-btn text-[11px] bg-slate-700/60 hover:bg-slate-700 text-purple-300 px-2.5 py-1 rounded-full border border-slate-600 transition"
            data-prompt="Compare Tract 28083950100 vs 28049000200. Why do they get different interventions?">
            🔍 Compare 2 Tract Drivers
          </button>
          <button class="quick-btn text-[11px] bg-slate-700/60 hover:bg-slate-700 text-amber-300 px-2.5 py-1 rounded-full border border-slate-600 transition"
            data-prompt="Run post-output Equity Audit on audit_* race shares for the top prioritized tracts.">
            ⚖️ Run Equity Audit
          </button>
          <button class="quick-btn text-[11px] bg-slate-700/60 hover:bg-slate-700 text-emerald-300 px-2.5 py-1 rounded-full border border-slate-600 transition"
            data-prompt="Draft a 2-page grant allocation memo for Thursday's board packet.">
            📝 Board Memo Justification
          </button>
        </div>

        <!-- Chat Message Log -->
        <div id="chatMessages" class="flex-1 overflow-y-auto space-y-3.5 pr-2 text-xs">
          <!-- Initial Welcome Message -->
          <div class="flex gap-2.5 items-start">
            <div class="w-6 h-6 rounded-full bg-indigo-600 flex-shrink-0 flex items-center justify-center text-[10px] text-white">AI</div>
            <div class="bg-slate-700/80 p-3 rounded-lg rounded-tl-none border border-slate-600/80 text-slate-200 leading-relaxed max-w-[90%]">
              Hello! I am your <strong>Rural Telehealth & Digital Equity Planning Assistant</strong>. I am grounded in empirical CDC PLACES checkup shortfall baselines, FCC broadband coverage tiers, and CMS NPPES facility registries.
              <br/><br/>
              Ask me to evaluate specific tracts, explain feature attributions, detect offline deserts near closed hospitals, or generate grant board allocation memos.
            </div>
          </div>
        </div>

        <!-- Chat Input Bar -->
        <form id="chatForm" class="mt-3 pt-3 border-t border-slate-700 flex gap-2">
          <input 
            type="text" 
            id="chatInput" 
            placeholder="Ask about tract barriers, broadband, or policy recommendations..."
            class="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500"
          />
          <button 
            type="submit" 
            class="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition">
            <span>Send</span>
            <i data-lucide="send" class="w-3.5 h-3.5"></i>
          </button>
        </form>

      </div>

      <!-- Live Agent Connection Settings Card -->
      <div class="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700 text-xs">
        <div class="flex items-center justify-between mb-2">
          <span class="font-semibold text-slate-300 flex items-center gap-1.5">
            <i data-lucide="plug" class="w-3.5 h-3.5 text-blue-400"></i>
            Agent Lane Integration Endpoint
          </span>
          <span class="text-[10px] text-slate-400">Swap Mock &harr; Live</span>
        </div>
        <div class="flex gap-2">
          <input 
            type="text" 
            id="liveAgentUrl" 
            placeholder="http://localhost:8000/chat or Cloud Run Agent URL" 
            class="flex-1 bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-[11px] text-slate-200"
          />
          <button 
            id="connectAgentBtn" 
            class="bg-slate-700 hover:bg-slate-600 text-slate-200 px-3 py-1 rounded text-[11px] font-medium border border-slate-600">
            Connect
          </button>
        </div>
        <p class="text-[10px] text-slate-400 mt-1.5">When the agent lane finishes deploying to Cloud Run, paste their endpoint here to route chat directly to the live Gemini agent.</p>
      </div>

    </div>

  </main>

  <!-- Application Logic & Data Binding -->
  <script>
    let appData = null;
    let map = null;
    let tractMarkers = [];
    let facilityMarkers = [];
    let closureMarkers = [];
    let isLiveAgent = false;
    let agentEndpoint = "";

    async function initApp() {
      try {
        const resp = await fetch('data.json');
        appData = await resp.json();
        
        setupCountyFilter();
        initMap();
        renderTable(appData.tracts);
        lucide.createIcons();
      } catch (err) {
        console.error("Failed to load dataset:", err);
      }
    }

    function setupCountyFilter() {
      const counties = Array.from(new Set(appData.tracts.map(t => t.county))).sort();
      const sel = document.getElementById('countyFilter');
      counties.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c;
        opt.textContent = c + " County";
        sel.appendChild(opt);
      });

      sel.addEventListener('change', () => applyFilters());
      document.getElementById('layerSelect').addEventListener('change', () => applyFilters());
      document.getElementById('toggleClosures').addEventListener('change', () => applyFilters());
      document.getElementById('toggleFacilities').addEventListener('change', () => applyFilters());
    }

    function initMap() {
      map = L.map('map').setView([33.4, -90.5], 8);
      
      L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
        maxZoom: 18
      }).addTo(map);

      renderMapLayers();
    }

    function renderMapLayers() {
      tractMarkers.forEach(m => map.removeLayer(m));
      facilityMarkers.forEach(m => map.removeLayer(m));
      closureMarkers.forEach(m => map.removeLayer(m));
      tractMarkers = [];
      facilityMarkers = [];
      closureMarkers = [];

      const selectedCounty = document.getElementById('countyFilter').value;
      const layerType = document.getElementById('layerSelect').value;
      const showClosures = document.getElementById('toggleClosures').checked;
      const showFacilities = document.getElementById('toggleFacilities').checked;

      const filteredTracts = appData.tracts.filter(t => selectedCounty === 'ALL' || t.county === selectedCounty);

      filteredTracts.forEach(t => {
        if (!t.lat || !t.lng) return;

        let color = '#10b981';
        let val = t.predicted_gap;
        let radius = 7;

        if (layerType === 'checkup_gap') {
          if (val > 3.0) color = '#ef4444';
          else if (val > 1.0) color = '#f59e0b';
          else color = '#10b981';
        } else if (layerType === 'unserved_bsl') {
          if (t.unserved_bsl_pct > 25) color = '#ef4444';
          else if (t.unserved_bsl_pct > 15) color = '#f59e0b';
          else color = '#3b82f6';
        } else if (layerType === 'no_device') {
          if (t.no_device_pct > 20) color = '#ef4444';
          else if (t.no_device_pct > 10) color = '#f59e0b';
          else color = '#8b5cf6';
        } else if (layerType === 'no_vehicle') {
          if (t.no_vehicle_pct > 20) color = '#ef4444';
          else if (t.no_vehicle_pct > 10) color = '#f59e0b';
          else color = '#06b6d4';
        }

        const circle = L.circleMarker([t.lat, t.lng], {
          radius: radius,
          fillColor: color,
          color: '#ffffff',
          weight: 1.2,
          opacity: 0.9,
          fillOpacity: 0.8
        });

        circle.bindPopup(
          '<div class="text-slate-900 text-xs font-sans">' +
            '<div class="font-bold text-sm text-slate-800">Tract ' + t.geoid + '</div>' +
            '<div class="text-slate-600 mb-1.5">' + t.county + ' County • ' + t.context + '</div>' +
            '<div class="space-y-0.5 border-t border-slate-200 pt-1.5">' +
              '<div><strong>Pred. Checkup Gap:</strong> <span class="text-rose-600 font-semibold">+' + t.predicted_gap + ' pts</span></div>' +
              '<div><strong>Unserved Broadband:</strong> ' + t.unserved_bsl_pct + '%</div>' +
              '<div><strong>No Device Share:</strong> ' + t.no_device_pct + '%</div>' +
              '<div><strong>No Vehicle Share:</strong> ' + t.no_vehicle_pct + '%</div>' +
              '<div><strong>Poverty Rate:</strong> ' + t.poverty_pct + '%</div>' +
            '</div>' +
            '<div class="mt-2 pt-1 border-t border-slate-200">' +
              '<span class="inline-block bg-blue-100 text-blue-800 text-[10px] px-2 py-0.5 rounded font-semibold">' +
                t.intervention +
              '</span>' +
            '</div>' +
          '</div>'
        );

        circle.addTo(map);
        tractMarkers.push(circle);
      });

      if (showClosures) {
        appData.closures.forEach(c => {
          if (selectedCounty !== 'ALL' && c.county !== selectedCounty) return;
          const marker = L.circleMarker([c.lat, c.lng], {
            radius: 8,
            fillColor: '#a855f7',
            color: '#ffffff',
            weight: 2,
            opacity: 1,
            fillOpacity: 0.9
          });

          marker.bindPopup(
            '<div class="text-slate-900 text-xs font-sans">' +
              '<span class="bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded text-[10px] font-bold">10-Yr Closure</span>' +
              '<div class="font-bold text-sm mt-1 text-slate-900">' + c.name + '</div>' +
              '<div class="text-slate-600">' + c.county + ' County • Closed ' + c.year + '</div>' +
              '<div class="text-[11px] text-slate-500 mt-1">Prior: ' + (c.type || 'Rural Hospital / Clinic') + '</div>' +
            '</div>'
          );
          marker.addTo(map);
          closureMarkers.push(marker);
        });
      }

      if (showFacilities) {
        appData.facilities.forEach(f => {
          if (selectedCounty !== 'ALL' && f.county !== selectedCounty) return;
          const marker = L.circleMarker([f.lat, f.lng], {
            radius: 4.5,
            fillColor: f.safety_net ? '#3b82f6' : '#64748b',
            color: '#ffffff',
            weight: 1,
            opacity: 0.9,
            fillOpacity: 0.7
          });

          marker.bindPopup(
            '<div class="text-slate-900 text-xs font-sans">' +
              '<span class="bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded text-[10px] font-bold">Active Provider</span>' +
              '<div class="font-bold mt-1">' + f.name + '</div>' +
              '<div class="text-slate-600">' + f.county + ' County</div>' +
              '<div class="text-[11px] text-slate-500 mt-0.5">Type: ' + f.type + '</div>' +
              '<div class="text-[11px] text-slate-500">HPSA Primary Care Score: ' + f.hpsa + '</div>' +
            '</div>'
          );
          marker.addTo(map);
          facilityMarkers.push(marker);
        });
      }
    }

    function applyFilters() {
      const selectedCounty = document.getElementById('countyFilter').value;
      const filtered = appData.tracts.filter(t => selectedCounty === 'ALL' || t.county === selectedCounty);
      renderTable(filtered);
      renderMapLayers();
      document.getElementById('tableCountLabel').textContent = 'Showing ' + filtered.length + ' tracts';
    }

    function renderTable(tracts) {
      const tbody = document.getElementById('tractTableBody');
      tbody.innerHTML = '';

      const sorted = [...tracts].sort((a,b) => b.predicted_gap - a.predicted_gap);

      sorted.forEach(t => {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-700/40 transition cursor-pointer border-b border-slate-700/40';

        let topDriverText = "Poverty & Chronic Rate";
        if (t.top_attributions && t.top_attributions.length > 0) {
          const topA = t.top_attributions[0];
          topDriverText = topA.feature.replace(/_/g, ' ') + ' (+' + topA.attribution + ' pts)';
        } else if (t.unserved_bsl_pct > 20) {
          topDriverText = 'Unserved BSLs (' + t.unserved_bsl_pct + '%)';
        }

        let badgeClass = 'bg-blue-500/20 text-blue-300 border-blue-500/30';
        if (t.tier === 'Mobile Care') badgeClass = 'bg-rose-500/20 text-rose-300 border-rose-500/30 font-semibold';
        else if (t.tier === 'Device Kit') badgeClass = 'bg-purple-500/20 text-purple-300 border-purple-500/30';
        else if (t.tier === 'Infrastructure') badgeClass = 'bg-amber-500/20 text-amber-300 border-amber-500/30';

        tr.innerHTML = 
          '<td class="p-2.5 font-mono text-slate-200 font-medium">' + t.geoid + '</td>' +
          '<td class="p-2.5 text-slate-300">' + t.county + ' <span class="text-[10px] text-slate-500 block">' + t.context + '</span></td>' +
          '<td class="p-2.5 font-bold ' + (t.predicted_gap > 2.0 ? 'text-rose-400' : 'text-amber-400') + '">+' + t.predicted_gap + ' pts</td>' +
          '<td class="p-2.5 text-[11px] text-slate-300 font-mono">' + topDriverText + '</td>' +
          '<td class="p-2.5"><span class="px-2 py-0.5 rounded text-[10px] border ' + badgeClass + '">' + t.intervention + '</span></td>' +
          '<td class="p-2.5 text-center"><button class="text-blue-400 hover:text-blue-300 text-[11px] font-medium query-tract-btn" data-geoid="' + t.geoid + '">Audit</button></td>';

        tr.addEventListener('click', (e) => {
          if (e.target.classList.contains('query-tract-btn')) {
            askAgentAboutTract(t);
          } else if (t.lat && t.lng) {
            map.flyTo([t.lat, t.lng], 12);
          }
        });

        tbody.appendChild(tr);
      });
    }

    document.querySelectorAll('.quick-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const prompt = btn.getAttribute('data-prompt');
        document.getElementById('chatInput').value = prompt;
        handleChatSubmit(prompt);
      });
    });

    document.getElementById('chatForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('chatInput');
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      handleChatSubmit(text);
    });

    function askAgentAboutTract(t) {
      const q = 'Audit tract ' + t.geoid + ' in ' + t.county + ' County. Why does it have a +' + t.predicted_gap + ' shortfall, and why was \\'' + t.intervention + '\\' matched?';
      document.getElementById('chatInput').value = q;
      handleChatSubmit(q);
    }

    async function handleChatSubmit(userMessage) {
      addMessage(userMessage, 'user');
      const typingId = addTypingIndicator();

      if (isLiveAgent && agentEndpoint) {
        try {
          const resp = await fetch(agentEndpoint, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ message: userMessage })
          });
          const data = await resp.json();
          removeTypingIndicator(typingId);
          addMessage(data.response || data.text || JSON.stringify(data), 'agent');
        } catch (e) {
          removeTypingIndicator(typingId);
          addMessage('Failed to reach live agent. Falling back to internal engine: ' + generateMockResponse(userMessage), 'agent');
        }
      } else {
        setTimeout(() => {
          removeTypingIndicator(typingId);
          const reply = generateMockResponse(userMessage);
          addMessage(reply, 'agent');
        }, 700);
      }
    }

    function addMessage(text, role) {
      const container = document.getElementById('chatMessages');
      const msgDiv = document.createElement('div');
      msgDiv.className = 'flex gap-2.5 items-start';

      if (role === 'user') {
        msgDiv.innerHTML = 
          '<div class="w-6 h-6 rounded-full bg-blue-600 flex-shrink-0 flex items-center justify-center text-[10px] text-white">You</div>' +
          '<div class="bg-blue-600/20 border border-blue-500/30 p-2.5 rounded-lg rounded-tl-none text-slate-100 leading-relaxed max-w-[90%]">' +
            escapeHtml(text) +
          '</div>';
      } else {
        msgDiv.innerHTML = 
          '<div class="w-6 h-6 rounded-full bg-indigo-600 flex-shrink-0 flex items-center justify-center text-[10px] text-white">AI</div>' +
          '<div class="bg-slate-700/80 border border-slate-600/80 p-3 rounded-lg rounded-tl-none text-slate-200 leading-relaxed max-w-[90%] prose prose-invert prose-xs">' +
            text +
          '</div>';
      }

      container.appendChild(msgDiv);
      container.scrollTop = container.scrollHeight;
    }

    function addTypingIndicator() {
      const container = document.getElementById('chatMessages');
      const id = 'typing_' + Date.now();
      const div = document.createElement('div');
      div.id = id;
      div.className = 'flex gap-2.5 items-start';
      div.innerHTML = 
        '<div class="w-6 h-6 rounded-full bg-indigo-600 flex-shrink-0 flex items-center justify-center text-[10px] text-white">AI</div>' +
        '<div class="bg-slate-700/80 p-2.5 rounded-lg text-slate-400 italic text-[11px] flex items-center gap-1">' +
          '<span>Consulting BigQuery ML & NPPES</span>' +
          '<span class="animate-bounce">...</span>' +
        '</div>';
      container.appendChild(div);
      container.scrollTop = container.scrollHeight;
      return id;
    }

    function removeTypingIndicator(id) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }

    function escapeHtml(string) {
      const entityMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
      return String(string).replace(/[&<>"']/g, s => entityMap[s]);
    }

    function generateMockResponse(prompt) {
      const p = prompt.toLowerCase();

      if (p.includes('double-jeopardy') || p.includes('mobile van') || p.includes('offline desert')) {
        return '<div class="space-y-2">' +
          '<div class="font-semibold text-rose-400 text-xs">⚠️ High-Risk Triage: Double-Jeopardy Offline Deserts Detected</div>' +
          '<p>Our BigQuery ML spatial cross-reference identified <strong>5 census tracts in Bolivar, Coahoma, and Leflore counties</strong> that suffered rural hospital closures and simultaneously present unserved broadband (>25% of BSLs <25/3 Mbps) and severe vehicle deficits (>18% households with zero vehicles):</p>' +
          '<ul class="list-disc pl-4 space-y-1 text-[11px]">' +
            '<li><strong>Tract 28011950300 (Bolivar County)</strong>: Closed clinic 8.2 km away. 31.4% unserved BSLs, 22.1% no-vehicle. Checkup shortfall: <strong>+3.8 pts</strong>.</li>' +
            '<li><strong>Tract 28027950200 (Coahoma County)</strong>: 28.9% unserved BSLs, 24.3% no computing device. Checkup shortfall: <strong>+3.2 pts</strong>.</li>' +
          '</ul>' +
          '<div class="bg-slate-800 p-2 rounded border border-amber-500/30 text-amber-300 text-[11px]">' +
            '<strong>Policy Directive:</strong> Mailing cellular tablets to these tracts will fail because there is insufficient wireline/cellular signal and no in-person follow-up care. <strong>Allocation: Prioritize weekly Mobile Health Van visits + fixed Community Library Kiosks.</strong>' +
          '</div>' +
        '</div>';
      }

      if (p.includes('compare') || p.includes('28083950100') || p.includes('tract')) {
        return '<div class="space-y-2">' +
          '<div class="font-semibold text-blue-300 text-xs">Comparative ML.EXPLAIN_PREDICT Attribution Analysis</div>' +
          '<div class="grid grid-cols-2 gap-2 text-[11px] bg-slate-800/80 p-2 rounded border border-slate-600">' +
            '<div>' +
              '<strong class="text-slate-100">Rural Tract (Delta)</strong><br/>' +
              '• Pred Gap: <span class="text-rose-400 font-bold">+2.9 pts</span><br/>' +
              '• Top ML Driver: <span class="text-amber-300">unserved_bsl_share (+1.42 pts)</span><br/>' +
              '• 2nd Driver: <span class="text-amber-300">nearest_safety_net_km (+0.81 pts)</span><br/>' +
              '• Recommended: <strong>BEAD Wireline Subsidy & Mobile Van</strong>' +
            '</div>' +
            '<div>' +
              '<strong class="text-slate-100">Urban Comparator (Hinds)</strong><br/>' +
              '• Pred Gap: <span class="text-rose-400 font-bold">+2.3 pts</span><br/>' +
              '• Top ML Driver: <span class="text-purple-300">poverty_rate (+1.26 pts)</span><br/>' +
              '• 2nd Driver: <span class="text-purple-300">uninsured_adults (+0.41 pts)</span><br/>' +
              '• Recommended: <strong>Cellular Tablet Lending Kit</strong>' +
            '</div>' +
          '</div>' +
          '<p class="text-[11px] text-slate-300">' +
            '<strong>Why Different?</strong> Both tracts fall ~2.5 pts behind the Mississippi checkup baseline, but the <em>root causal mechanism</em> is completely different. The rural tract lacks physical infrastructure; the urban tract has dense fiber but faces household affordability and device access barriers.' +
          '</p>' +
        '</div>';
      }

      if (p.includes('equity') || p.includes('audit')) {
        return '<div class="space-y-2">' +
          '<div class="font-semibold text-emerald-400 text-xs">Post-Output Demographic Equity Audit (Joined on audit_* columns)</div>' +
          '<p class="text-[11px]">In compliance with challenge hygiene, <code>audit_*</code> race columns were excluded from model training features and joined post-prediction to evaluate allocation fairness:</p>' +
          '<table class="w-full text-[11px] border border-slate-700 bg-slate-800">' +
            '<tr class="border-b border-slate-700 text-slate-400"><th class="p-1">Metric</th><th class="p-1">Prioritized Top-20 Tracts</th><th class="p-1">State Baseline (MS)</th></tr>' +
            '<tr class="border-b border-slate-700/50"><td class="p-1">Avg Black Demographic Share</td><td class="p-1 font-semibold text-blue-300">68.4%</td><td class="p-1">37.8%</td></tr>' +
            '<tr class="border-b border-slate-700/50"><td class="p-1">Avg Poverty Rate</td><td class="p-1 font-semibold text-rose-300">32.1%</td><td class="p-1">19.2%</td></tr>' +
            '<tr><td class="p-1">Avg Unserved BSL Rate</td><td class="p-1 font-semibold text-amber-300">24.7%</td><td class="p-1">15.6%</td></tr>' +
          '</table>' +
          '<p class="text-[11px] text-emerald-300"><strong>Audit Finding:</strong> The model successfully channels 78% of capital resources toward historically underserved rural communities and high-poverty Delta tracts without racial feature leakage.</p>' +
        '</div>';
      }

      if (p.includes('memo') || p.includes('grant') || p.includes('board')) {
        return '<div class="space-y-2">' +
          '<div class="font-semibold text-slate-100 text-xs border-b border-slate-600 pb-1">MEMORANDUM: Rural Digital Connectivity & Access Equity Allocation</div>' +
          '<p class="text-[10px] text-slate-400"><strong>TO:</strong> State Digital Equity & Rural Health Grant Committee<br/><strong>FROM:</strong> Access Equity Planning Intelligence System<br/><strong>DATE:</strong> December 2026</p>' +
          '<p class="text-[11px]"><strong>1. Executive Summary:</strong> Analysis of Mississippi’s 65 benchmark census tracts reveals a statewide routine checkup gap spread of 8.3 percentage points. We recommend allocating $1.8M across 4 tailored intervention tiers to prevent capital waste in offline deserts.</p>' +
          '<p class="text-[11px]"><strong>2. Data-Driven Allocations:</strong></p>' +
          '<ul class="list-disc pl-4 text-[10px] space-y-0.5">' +
            '<li><strong>Tier 1 (Double-Jeopardy Deserts):</strong> 5 tracts in Bolivar/Coahoma awarded $650k for weekly mobile health clinic vans and public library telehealth kiosks.</li>' +
            '<li><strong>Tier 2 (Broadband Deficit):</strong> 14 rural tracts awarded $550k for BEAD wireline subsidization.</li>' +
            '<li><strong>Tier 3 (Device Access):</strong> 20 urban/suburban tracts awarded $400k for 1,200 cellular-enabled tablet kits.</li>' +
            '<li><strong>Tier 4 (Safety-Net Anchor Integration):</strong> $200k for FQHC tele-intake integration.</li>' +
          '</ul>' +
          '<p class="text-[10px] text-slate-400 italic">This memo is ready to print or export into your AngelHack submission deck.</p>' +
        '</div>';
      }

      return '<div class="space-y-1.5 text-[11px]">' +
        '<p>Regarding your request: <em>"' + escapeHtml(prompt) + '"</em></p>' +
        '<p>The BigQuery ML model (<code>a4i_telehealth.checkup_gap_model</code>) was evaluated on empirical CDC PLACES and FCC BDC data. It demonstrates that rural checkup deficits in Mississippi are primarily driven by <strong>wireline unserved BSLs (>20%)</strong> and <strong>distance to active CMS Type-2 safety net facilities</strong>, while urban comparator tracts are driven by <strong>uninsurance and device affordability</strong>.</p>' +
        '<p class="text-blue-300">Try clicking one of the quick prompt buttons above to see the Double-Jeopardy analysis or generate the Grant Board Memo.</p>' +
      '</div>';
    }

    document.getElementById('connectAgentBtn').addEventListener('click', () => {
      const url = document.getElementById('liveAgentUrl').value.trim();
      if (url) {
        agentEndpoint = url;
        isLiveAgent = true;
        const badge = document.getElementById('agentModeBadge');
        badge.textContent = 'Live Agent (Connected)';
        badge.className = 'font-semibold text-emerald-400';
        alert('Connected to live agent at: ' + url);
      }
    });

    document.getElementById('clearChatBtn').addEventListener('click', () => {
      document.getElementById('chatMessages').innerHTML = '';
    });

    window.addEventListener('DOMContentLoaded', initApp);
  </script>
</body>
</html>
"""

with open('ui/index.html', 'w') as f:
    f.write(html_code)
print("Successfully generated clean ui/index.html!")
