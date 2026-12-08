# Digital Connectivity & Telehealth Access Equity — Web Visualizer

Interactive geospatial and equity-audit web application backed live by BigQuery (`a4i_telehealth_<state>` datasets), designed to start focused on a single state (`MS` by default) and expand seamlessly to any additional state loaded into BigQuery.

## Architecture

- **Backend (`src/server.mjs`, `src/bigquery.mjs`, `src/queries.mjs`)**: Zero-dependency Node.js 22 HTTP server querying BigQuery live via REST (`ST_ASGEOJSON`, `ST_DISTANCE`, spatial joins, and optional `ML.EXPLAIN_PREDICT` auto-detection if `checkup_gap_model` exists in a state's dataset).
- **Frontend (`public/`)**: MapLibre GL JS multi-layer choropleth + facility/closure overlays, interactive tract barrier inspector, sortable priority allocation table with CSV export, post-output Equity Audit comparison (`audit_*`), and barrier-vs-checkup-gap scatter explorer.
- **Auth**: Automatically uses the **Cloud Run Metadata Server** in production and falls back to local `gcloud auth print-access-token` during local development.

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
