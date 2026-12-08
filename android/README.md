# Telehealth Access Equity — Native Android App (Kotlin + Jetpack Compose)

Native Android (API 26+) Material 3 Jetpack Compose application consuming the shared Cloud Run REST API (`web/`).

## Features

- **Zero Maps API Key Setup Needed**: Includes an interactive native Jetpack Compose `Canvas` GeoJSON choropleth renderer supporting pinch-to-zoom, panning, tap-to-inspect census tracts (`Polygon` & `MultiPolygon`), and safety-net clinic / 10-year closure overlays out of the box.
- **Live BigQuery ML Explainability**: Displays `ML.EVALUATE` metrics, `ML.GLOBAL_EXPLAIN` drivers, per-tract `ML.EXPLAIN_PREDICT` attributions, and 3-track county & tract decisions.
- **Budget Planner & Post-Output Equity Audit**: Calls `POST /api/v1/states/:code/allocate` (with automatic offline/backward-compatible fallback), visualizes State vs. Top-Quartile vs. Double-Jeopardy Equity Audit shares, and shares a Markdown grant memo via Android's native Share Sheet.
- **HTTP Disk Caching & Leading-Zero FIPS Safety**: Uses OkHttp 32 MB cache (honoring `ETag` / `Cache-Control`) and keeps `census_tract_geoid` and `county_fips` strictly as `String`.

## Folder Structure

```text
android/
├── settings.gradle.kts
├── build.gradle.kts
├── gradle.properties
├── gradlew / gradle/wrapper/
└── app/
    ├── build.gradle.kts
    └── src/
        ├── main/
        │   ├── AndroidManifest.xml
        │   └── java/com/a4i/telehealth/
        │       ├── MainActivity.kt
        │       ├── data/api/TelehealthApiClient.kt
        │       ├── data/model/ApiModels.kt
        │       ├── domain/BudgetAllocator.kt
        │       └── ui/
        │           ├── TelehealthViewModel.kt
        │           ├── theme/Theme.kt
        │           ├── components/CommonComponents.kt
        │           └── screens/
        │               ├── TelehealthApp.kt
        │               ├── OverviewScreen.kt
        │               ├── EquityMapScreen.kt
        │               ├── TractListScreen.kt
        │               └── BudgetAuditScreen.kt
        └── test/java/com/a4i/telehealth/
            └── ApiModelsAndAllocatorTest.kt
```

## Build & Test

Open `android/` in Android Studio, or build and test from the CLI:

```bash
cd android
./gradlew testDebugUnitTest assembleDebug
```

To point at a local Cloud Run server (`http://10.0.2.2:8080` from Android Emulator), update `API_BASE_URL` in `android/app/build.gradle.kts`.
