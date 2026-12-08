# Telehealth Access Equity — Native iOS App (SwiftUI + MapKit)

Native iOS 17+ SwiftUI application consuming the shared Cloud Run REST API (`web/`).

## Features

- **Zero external dependencies / zero Maps API key needed**: Uses Apple MapKit (`MKMapView` + `MKPolygonRenderer`) to render live BigQuery GeoJSON census tract choropleths (`Polygon` & `MultiPolygon`) plus safety-net clinics and 10-year facility closures.
- **Live BigQuery ML Explainability**: Displays `ML.EVALUATE` metrics, `ML.GLOBAL_EXPLAIN` feature drivers, per-tract `ML.EXPLAIN_PREDICT` attributions, and 3-track county & tract decisions.
- **Budget Planner & Post-Output Equity Audit**: Calls `POST /api/v1/states/:code/allocate` (with seamless offline/backward-compatible fallback), displays state vs. top-quartile vs. Double-Jeopardy Equity Audit shares, and shares a board-ready Markdown grant memo via native iOS Share Sheet.
- **Leading-Zero FIPS Safety**: Preserves `census_tract_geoid` (11 chars) and `county_fips` (5 chars) strictly as `String`.

## Folder Structure

```text
ios/
├── TelehealthEquity.xcodeproj/
└── TelehealthEquity/
    ├── App/             # Entrypoint + AppConfig (Cloud Run base URL)
    ├── Models/          # Codable API models + GeoJSON Polygon/MultiPolygon decoder
    ├── Networking/      # Async/await TelehealthAPIClient (URLCache + ETag + allocate fallback)
    ├── ViewModels/      # @Observable EquityViewModel
    ├── Views/           # Overview, MapKit Choropleth, Priority Tracts, Tract Detail, Budget & Equity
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

To point at a local Cloud Run server (`http://localhost:8080`), set the `API_BASE_URL` environment variable in the Xcode scheme or UserDefaults key `api_base_url`.
