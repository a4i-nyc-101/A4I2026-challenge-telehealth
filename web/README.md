# Digital Connectivity & Telehealth Access Equity — Web Visualizer

Interactive geospatial and equity-audit web application backed live by BigQuery (`a4i_telehealth_<state>` datasets), designed to start focused on a single state (`MS` by default) and expand seamlessly to any additional state loaded into BigQuery.

## Architecture

- **Backend (`src/server.mjs`, `src/bigquery.mjs`, `src/queries.mjs`)**: Zero-dependency Node.js 22 HTTP server querying BigQuery live via REST (`ST_ASGEOJSON`, `ST_DISTANCE`, spatial joins, `ML.EVALUATE`, `ML.GLOBAL_EXPLAIN`, `ML.EXPLAIN_PREDICT`, and `ML.FEATURE_INFO` verification proving **0 `audit_*` demographic columns** in `CREATE MODEL`).
- **Frontend (`public/`)**: **Google Maps JavaScript API** (Roadmap / Terrain / Hybrid / Satellite) multi-layer choropleth + facility/closure overlays (`google.maps.Circle` 25 km buffers), 3-Track Option A vs. Option B confidence cards (tract & county rollup), ranked Intervention Allocation Plan with CSV export, post-output Equity Audit (`audit_*`), and an interactive Board Grant Proposal memo generator.
- **Auth & Maps API Key**: Automatically uses the **Cloud Run Metadata Server** in production (falling back to `gcloud auth print-access-token` locally), and `deploy-cloudrun.sh` auto-discovers the restricted `a4i-telehealth-viz-maps-js` Maps JavaScript API key in the GCP project without hardcoding keys in Git.

## Run Locally

```bash
cd A4I2026-challenge-telehealth/web
GCP_PROJECT=qwiklabs-gcp-00-1dc41a6f5026 DEFAULT_STATE=MS npm start
```

Open http://localhost:8080.

### Single-State vs. Multi-State Expansion

- **Default:** Starts on `DEFAULT_STATE` (`MS`) and dynamically discovers every `a4i_telehealth_<xx>` dataset present in BigQuery so users can switch to `AL`, `GA`, `TX`, `CA`, `NY` (or any newly loaded state) from the header dropdown.
- **Lock to one state:** Set `ENABLED_STATES=MS` to restrict the UI and API to a single state.
- **Add a new state:** Load its 5 tables into `<project>.a4i_telehealth_<state_code>` (e.g., `a4i_telehealth_nc`) — the `/api/states` endpoint auto-discovers it without any code changes.

## Deploy to Google Cloud Run

Ensure the Cloud Run service account has BigQuery permissions (`roles/bigquery.jobUser` and `roles/bigquery.dataViewer`) on your project, then run:

```bash
cd A4I2026-challenge-telehealth/web
bash deploy-cloudrun.sh
```

Or deploy with a custom starting state:

```bash
DEFAULT_STATE=NY bash deploy-cloudrun.sh
```
