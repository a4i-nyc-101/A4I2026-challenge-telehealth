# Telehealth Access Equity — Native iOS App (SwiftUI + MapKit)

Native iOS 17+ SwiftUI application consuming the shared Cloud Run REST API (`https://a4i-telehealth-viz-vxllwpvksq-uc.a.run.app`), including live Budget Allocation, Post-Output Equity Audits, and the ADK + MCP Policy Agent.

## Architecture & Data Flow

```text
iOS App (SwiftUI + MapKit)
  ├─ GET  /api/v1/states                      -> Discovered states, tier unit-cost catalog, feature labels
  ├─ GET  /api/v1/states/:code/data           -> Live BigQuery GeoJSON tracts, ML.EXPLAIN_PREDICT, Equity Audit
  ├─ POST /api/v1/states/:code/allocate       -> Shared budget-constrained allocator + board memo
  └─ POST /api/v1/chat                        -> a4i-telehealth-viz -> a4i-telehealth-agent (ADK + Gemini 2.5 Flash)
                                                  -> a4i-telehealth-mcp (/mcp) + Google BigQuery MCP
```

## Features

- **Zero external dependencies / zero Maps API key needed**: Uses Apple MapKit (`MKMapView` + `MKPolygonRenderer`) to render live BigQuery GeoJSON census tract choropleths (`Polygon`, `MultiPolygon`, and `GeometryCollection`) plus safety-net clinics and 10-year facility closures.
- **Live BigQuery ML Explainability**: Displays `ML.EVALUATE` metrics, `ML.GLOBAL_EXPLAIN` feature drivers, per-tract `ML.EXPLAIN_PREDICT` attributions, and 3-track county & tract decisions.
- **Budget Planner & Post-Output Equity Audit**: Calls `POST /api/v1/states/:code/allocate` (with seamless offline/backward-compatible fallback), displays State vs. Top 25% Gap vs. Double-Jeopardy Equity Audit shares (`0 audit_* in BQML`), and shares a board-ready Markdown grant memo via the native iOS Share Sheet.
- **Live Budget & Equity Agent Chat**: Embedded inside `BudgetPlannerView` calling `POST /api/v1/chat` with one-tap prompts (*Deserts*, *Equity*, *Memo*) and custom analyst questions. Displays an **`ADK + MCP`** badge when served by the Cloud Run ADK + MCP agent (`agentSource == "adk-mcp"`), or `BQ Grounded` on deterministic fallback.
- **Leading-Zero FIPS Safety**: Preserves `census_tract_geoid` (11 chars) and `county_fips` (5 chars) strictly as `String`.

## Folder Structure

```text
ios/
├── TelehealthEquity.xcodeproj/
└── TelehealthEquity/
    ├── App/             # Entrypoint + AppConfig (Cloud Run base URL, 60s timeout for cold starts)
    ├── Models/          # Codable API models (incl. AgentChatRequest/Response) + GeoJSON decoder
    ├── Networking/      # Async/await TelehealthAPIClient (URLCache + ETag + /allocate + /chat)
    ├── ViewModels/      # @Observable EquityViewModel (state, allocation, equity audit & agent chat)
    ├── Views/           # Overview, MapKit Choropleth, Priority Tracts, Tract Detail, Budget & Equity + Agent
    └── Resources/       # Assets.xcassets
```

## Build & Run

Open `ios/TelehealthEquity.xcodeproj` in Xcode, or build for the iOS Simulator from the CLI:

```bash
xcodebuild \
  -project ios/TelehealthEquity.xcodeproj \
  -scheme TelehealthEquity \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro' \
  build
```

By default `AppConfig.swift` targets the live Cloud Run backend (`https://a4i-telehealth-viz-vxllwpvksq-uc.a.run.app`). To point at a local server (`http://localhost:8080`), set the `API_BASE_URL` environment variable in the Xcode scheme or UserDefaults key `api_base_url`.
