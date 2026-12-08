# Telehealth Access Equity — Native Android App (Kotlin + Jetpack Compose)

Native Android (API 26+) Material 3 Jetpack Compose application consuming the shared Cloud Run REST API (`https://a4i-telehealth-viz-vxllwpvksq-uc.a.run.app`), including live Budget Allocation, Post-Output Equity Audits, and the ADK + MCP Policy Agent.

## Architecture & Data Flow

```text
Android App (Kotlin + Jetpack Compose)
  ├─ GET  /api/v1/states                      -> Discovered states, tier unit-cost catalog, feature labels
  ├─ GET  /api/v1/states/:code/data           -> Live BigQuery GeoJSON tracts, ML.EXPLAIN_PREDICT, Equity Audit
  ├─ POST /api/v1/states/:code/allocate       -> Shared budget-constrained allocator + board memo
  └─ POST /api/v1/chat                        -> a4i-telehealth-viz -> a4i-telehealth-agent (ADK + Gemini 2.5 Flash)
                                                  -> a4i-telehealth-mcp (/mcp) + Google BigQuery MCP
```

## Features

- **Zero Maps API Key Setup Needed**: Includes an interactive native Jetpack Compose `Canvas` GeoJSON choropleth renderer supporting pinch-to-zoom, panning, tap-to-inspect census tracts (`Polygon`, `MultiPolygon`, and `GeometryCollection`), and safety-net clinic / 10-year closure overlays out of the box.
- **Live BigQuery ML Explainability**: Displays `ML.EVALUATE` metrics, `ML.GLOBAL_EXPLAIN` drivers, per-tract `ML.EXPLAIN_PREDICT` attributions, and 3-track county & tract decisions.
- **Budget Planner & Post-Output Equity Audit**: Calls `POST /api/v1/states/:code/allocate` (with automatic offline/backward-compatible fallback), visualizes State vs. Top 25% Gap vs. Double-Jeopardy Equity Audit shares (`0 audit_* in BQML`), and shares a Markdown grant memo via Android's native Share Sheet.
- **Live Budget & Equity Agent Chat**: Embedded inside `BudgetAuditScreen` calling `POST /api/v1/chat` with quick prompts (*Deserts*, *Equity*, *Memo*) and freeform analyst questions. Shows an **`ADK + MCP`** indicator when served by the Cloud Run ADK + MCP agent (`agentSource == "adk-mcp"`), or `BQ Grounded` on fallback.
- **HTTP Disk Caching & Leading-Zero FIPS Safety**: Uses OkHttp 32 MB cache (honoring `ETag` / `Cache-Control`, 60s read timeout for Cloud Run cold starts) and keeps `census_tract_geoid` and `county_fips` strictly as `String`.

## Folder Structure

```text
android/
├── settings.gradle.kts
├── build.gradle.kts
├── gradle.properties
├── gradlew / gradle/wrapper/
└── app/
    ├── build.gradle.kts                         # API_BASE_URL pointing at live Cloud Run API
    └── src/
        ├── main/
        │   ├── AndroidManifest.xml
        │   └── java/com/a4i/telehealth/
        │       ├── MainActivity.kt
        │       ├── data/api/TelehealthApiClient.kt   # OkHttp client (/states, /data, /allocate, /chat)
        │       ├── data/model/ApiModels.kt           # Kotlinx Serialization models + AgentChatRequest/Response
        │       ├── domain/BudgetAllocator.kt
        │       └── ui/
        │           ├── TelehealthViewModel.kt        # State, allocation, equity audit & ADK+MCP chat
        │           ├── theme/Theme.kt
        │           ├── components/CommonComponents.kt
        │           └── screens/
        │               ├── TelehealthApp.kt
        │               ├── OverviewScreen.kt
        │               ├── EquityMapScreen.kt
        │               ├── TractListScreen.kt
        │               └── BudgetAuditScreen.kt      # Budget slider, Equity Audit & Budget & Equity Agent
        └── test/java/com/a4i/telehealth/
            └── ApiModelsAndAllocatorTest.kt
```

## Build & Test

Open `android/` in Android Studio, or build and test from the CLI:

```bash
cd android
./gradlew testDebugUnitTest assembleDebug
```

By default `android/app/build.gradle.kts` targets the live Cloud Run backend (`https://a4i-telehealth-viz-vxllwpvksq-uc.a.run.app`). To point at a local server (`http://10.0.2.2:8080` from Android Emulator), update `API_BASE_URL` in `android/app/build.gradle.kts`.
