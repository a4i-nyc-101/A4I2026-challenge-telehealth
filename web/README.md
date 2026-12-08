# Digital Connectivity & Telehealth Access Equity — Web Visualizer

Interactive geospatial, BigQuery ML explainability, and Equity Audit web application backed live by BigQuery (`a4i_telehealth_<state>` datasets). Starts focused on a single state (`MS` by default) and dynamically discovers every additional state loaded into BigQuery.

## Architecture

- **Backend (`src/server.mjs`, `src/bigquery.mjs`, `src/queries.mjs`, `src/allocation.mjs`, `src/config.mjs`)**: Zero-dependency Node.js 22 HTTP server querying BigQuery live via REST (`ST_ASGEOJSON`, `ST_SIMPLIFY`, `ST_DISTANCE`, spatial facility/closure joins) with gzip compression, `ETag`/`304` HTTP caching, CORS, versioned `/api/v1/*` mobile endpoints, shared budget allocation (`POST /api/v1/states/:code/allocate`), OpenAPI 3.1 contract (`openapi.yaml`), and 5-minute TTL caching.
- **Section 13 BigQuery ML Integration**: Automatically detects `checkup_gap_model` (plus optional candidate benchmark models `checkup_gap_model_elastic` and `checkup_gap_model_boosted_tree` trained on the same stratified 80/20 `CUSTOM` split) and queries:
  - `ML.EVALUATE` (held-out MAE, RMSE, $R^2$, explained variance, plus `bqml.candidateModels` leaderboard)
  - `ML.GLOBAL_EXPLAIN` (statewide driver ranking)
  - `ML.EXPLAIN_PREDICT` (`top_k_features = 4` per census tract, feeding both tract-level attribution-driven intervention matching and the 3-track Option A vs. Option B decision lenses)
  - `ML.FEATURE_INFO` (programmatic verification of zero `audit_*` demographic columns and zero leakage/collinear columns)
- **Frontend (`public/`)**: Two switchable UI entry points backed by the same live BigQuery APIs (`/` Data Explorer and `/agent` Agent Assistant):
  - **Agent Assistant (`/agent`)**: Streamlined analyst workflow console (modeled after `ui/index.html`) featuring a dark-mode Leaflet tract risk & facility map, ranked `ML.EXPLAIN_PREDICT` priority table, a **Budget & Equity** tab at full parity with the iOS and Android apps (grant budget slider/presets, `Rural tracts only`, per-tier caps, funded-tract map highlighting, top funded tracts with ML drivers, and 3-column Post-Output Equity Audit), interactive Telehealth Policy Agent chat (`POST /api/chat`), and a swap-ready live ADK/Gemini agent endpoint connector (`AGENT_API_URL`).
  - **Data Explorer (`/`, `/explorer`)**: Data-intensive Google Maps choropleth + facility/closure overlays, tract barrier & BQML attribution inspector, Care Navigator tab, county 3-track decision summary, sortable priority allocation table with CSV export, post-output Equity Audit, grant proposal builder, and scatter explorer.
- **Auth**: Uses the **Cloud Run Metadata Server** automatically in production and falls back to local `gcloud auth print-access-token` during local development.

## Load Data & Train Models First

From the repo root, load all 6 starter state datasets and train the Section 13 `checkup_gap_model` in each:

```bash
bash scripts/load_all_states.sh --with-bqml        # production Ridge model across all 6 states
bash scripts/train_candidates.sh MS                # optional: benchmark Elastic Net & Boosted Tree on MS
```

## Run Locally

```bash
cd web
GCP_PROJECT=<your-gcp-project> DEFAULT_STATE=MS npm start
```

Open http://localhost:8080.

### Single-State vs. Multi-State Expansion

- **Default:** Starts on `DEFAULT_STATE` (`MS`) and dynamically discovers every `a4i_telehealth_<xx>` dataset present in BigQuery so users can switch to `AL`, `GA`, `TX`, `CA`, `NY` (or any newly loaded state) from the header dropdown.
- **Lock to one state:** Set `ENABLED_STATES=MS` to restrict the UI and API to a single state.
- **Add a new state:** Load its 5 tables into `<project>.a4i_telehealth_<state_code>` (e.g., `a4i_telehealth_nc`) and run `sql/bqml_pipeline.sql` — the `/api/states` endpoint auto-discovers it without code changes.

## Deploy to Google Cloud Run

Ensure the Cloud Run service account has BigQuery permissions (`roles/bigquery.jobUser` and `roles/bigquery.dataViewer`) on your project, then run:

```bash
cd web
GCP_PROJECT=<your-gcp-project> bash deploy-cloudrun.sh
```

Or deploy with a custom starting state:

```bash
GCP_PROJECT=<your-gcp-project> DEFAULT_STATE=NY bash deploy-cloudrun.sh
```
