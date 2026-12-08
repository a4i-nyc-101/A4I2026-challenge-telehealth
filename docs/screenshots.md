# Screenshot Guide: Key Features to Capture

This page catalogs the high-impact features across the **Web Explorer (`/`)**, **Budget & Equity Workspace (`/agent`)**, and **Native Mobile Apps (`ios/` & `android/`)** that are worth capturing for demos, grant packets, and documentation.

---

## Web: Deep Dive Data Explorer (`/`)

- **Statewide KPI Strip & Zero-`audit_*` Verification Header**: Shows the top navigation bar with live BigQuery ML status, multi-state selector (`MS`, `AL`, `GA`, `TX`, `CA`, `NY`), the `Verified: 0 audit_* cols in BQML` badge, and the 6 state summary cards (Census Tracts, State Checkup Baseline, BigQuery ML Fit $R^2$, Double-Jeopardy Deserts, Active Safety-Net Clinics, and 10-Yr Facility Closures).
- **Google Maps Choropleth & Spatial Overlays**: Captures the interactive census-tract polygon map colored by Predicted Checkup Gap, Empirical Gap, 5-tier Intervention Plan, or structural barriers, layered with Safety-Net Clinics (FQHC/RHC/CAH), 10-Year Facility Closures, and 25 km Closure Driving Buffers.
- **Route & Distance Tool (A ↔ B)**: Demonstrates selecting any two map objects (tract, clinic, or closed facility) to compare straight-line distance against real road drive time.
- **Tract Inspector & `ML.EXPLAIN_PREDICT` Drivers**: Shows the right-hand deep-metrics panel after clicking a tract polygon or table row, detailing predicted vs. actual checkup gap, top local `ML.EXPLAIN_PREDICT` feature attributions, 3-track Option A/B confidence, and matched intervention.
- **Intervention Allocation Plan Table**: Highlights the searchable, sortable tract table ranking census tracts by BigQuery ML predicted gap alongside top local barrier, matched intervention, unserved broadband share, device ownership, clinic/closure distances, and CSV export.
- **County 3-Track Decisions (Option A vs. B)**: Shows county-level decision cards rolling up tract attributions across Topic 1 (Virtual Absorption vs. Physical Triage), Topic 2 (Wireline Buildout vs. Tablet Kits), and Topic 3 (Telehealth Kiosks vs. Mobile Clinic Van) with confidence ratings.
- **Post-Output Equity Audit ("Who Lives Here")**: Displays the post-prediction demographic comparison across State Baseline, Top 25% Gap, and Double-Jeopardy Desert tracts, demonstrating equitable targeting without passing `audit_*` columns into `CREATE MODEL`.
- **Interactive Board Grant Proposal Memo**: Captures the regional budget slider (`$250K`–`$5.0M`) and rural-only toggle dynamically generating a copy-ready Markdown grant justification memo.
- **BQML & Zero-`audit_*` Proof Tab**: Shows `ML.EVALUATE` fit metrics, `ML.GLOBAL_EXPLAIN` feature drivers, and `ML.FEATURE_INFO` verification proving zero demographic target leakage.
- **Scatter Explorer**: Visualizes the relationship between any structural barrier (unserved broadband, no device, zero-vehicle, poverty, clinic distance) and checkup gaps, color-coded by Rural High-Need, Urban Comparator, and Double-Jeopardy Desert.

---

## Web: Budget & Equity Workspace (`/agent`)

- **Live Budget Allocator & Per-Tier Caps**: Shows the interactive grant budget slider with quick presets (`$500K`–`$5.0M`), rural-only filter, per-tier tract caps (Van, Wireline, Tablet, Kiosk), utilization progress bar, and funded-tract highlighting on the map.
- **Embedded Post-Output Equity Audit Card**: Captures the compact equity audit comparison table with the `0 audit_* in BQML` badge and the one-click **Ask Agent to Explain** handoff into the policy chat.
- **Telehealth Policy Agent Chat (`ADK + MCP`)**: Demonstrates the Gemini 2.5 Flash + Google ADK + MCP analyst chat with one-tap quick prompts (*Double-Jeopardy Tracts*, *Compare 2 Tract Drivers*, *Run Equity Audit*, *Board Memo Justification*) and grounded policy responses.

---

## Native Mobile Apps (`ios/` & `android/`)

- **iOS MapKit Choropleth & Tract Detail (`ios/`)**: Shows the native SwiftUI + `MKMapView` choropleth rendering live BigQuery GeoJSON polygons, safety-net clinic and closure pins, and per-tract `ML.EXPLAIN_PREDICT` drivers with zero external Maps API key required.
- **Android Jetpack Compose Canvas Map (`android/`)**: Captures the Material 3 interactive `Canvas` GeoJSON choropleth with pinch-to-zoom, panning, tap-to-inspect tracts, and clinic/closure overlays.
- **Mobile Budget Planner, Equity Audit & `ADK + MCP` Chat**: Shows the native budget slider, State vs. Top 25% vs. Double-Jeopardy equity comparison, native Share Sheet Markdown memo export, and embedded agent chat displaying the `ADK + MCP` (or `BQ Grounded`) source badge.
