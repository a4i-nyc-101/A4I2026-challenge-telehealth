# Agent & MCP Modules (`agent/`)

Python MCP Server, Google ADK agent, BigQuery ML tooling, and attribution-driven intervention rules aligned with **Section 13** of [`notebooks/c_telehealth_01_load_explore.ipynb`](../notebooks/c_telehealth_01_load_explore.ipynb) and [`sql/bqml_pipeline.sql`](../sql/bqml_pipeline.sql).

## Implemented Modules

- **`agent/mcp_server.py`** — Official Python MCP Server (`telehealth-budget-equity-mcp`) supporting `--transport stdio` and stateless `--transport streamable-http` (Cloud Run ready, reads `$PORT`, exposes `/mcp`, `/health`, and `/`), serving:
  - **8 MCP Tools**: `list_available_states`, `compute_budget_allocation`, `get_post_output_equity_audit`, `get_county_track_decisions`, `inspect_tract_profile`, `evaluate_transit_drive_time`, `build_bqml_intervention_plan`, and `get_bqml_model_evaluation`.
  - **2 MCP Resources**: `telehealth://states` and `telehealth://states/{state_code}/equity-audit`.
  - Backed by the shared Web/Mobile REST API (`TELEHEALTH_API_BASE_URL`) plus direct `agent/bq_tools.py` & `agent/routes_tool.py` helpers.
- **`agent/agent.py`** — Google ADK `root_agent` (`telehealth_budget_equity_agent`, Gemini 2.5 Flash on Vertex AI) wired via `McpToolset` to:
  1. Custom Budget & Equity MCP Server (`BUDGET_EQUITY_MCP_URL` over Streamable HTTP in Cloud Run, or automatic local `stdio` during development).
  2. Google's managed BigQuery MCP server (`https://bigquery.googleapis.com/mcp`) with an auto-refreshing ADC `header_provider`.
- **`agent/bq_tools.py`** — Direct BigQuery ML function tools aligned with Section 13:
  - `build_intervention_plan(top_n, county_name, ...)` — Runs `ML.EXPLAIN_PREDICT` against `checkup_gap_model` and `v_tract_training_features`, enriches tracts with spatial clinic/closure distances (`ST_DISTANCE`), applies attribution-driven intervention matching, and runs a side-by-side **Post-Output Equity Audit**.
  - `get_model_evaluation()` — Queries `ML.EVALUATE`, auto-detects trained candidate models (`checkup_gap_model_elastic`, `checkup_gap_model_boosted_tree`), fetches `ML.GLOBAL_EXPLAIN`, and verifies zero leakage / zero `audit_*` via `ML.FEATURE_INFO`.
  - `inspect_state_data()` (aliased as `inspect_ms_data`) — Verifies row counts across all five source tables for the active state.
- **`agent/rules.py`** — `recommend_intervention(row, thresholds=None)` combining signed `ML.EXPLAIN_PREDICT` attributions with hard infrastructure and Double-Jeopardy physical-access guardrails.
- **`agent/routes_tool.py`** — Google Maps Routes API drive-time & terrain detour evaluator.
- **`agent/deploy-cloudrun.sh`** — Builds the shared root [`Dockerfile`](../Dockerfile) once via Cloud Build and deploys both `a4i-telehealth-mcp` and `a4i-telehealth-agent` to Cloud Run.

## Live Cloud Run Deployment (`us-central1`)

| Service | Endpoint | Notes |
|---|---|---|
| `a4i-telehealth-mcp` | `https://a4i-telehealth-mcp-vxllwpvksq-uc.a.run.app/mcp` | Stateless Streamable HTTP MCP server (`GET /health` for JSON diagnostics) |
| `a4i-telehealth-agent` | `https://a4i-telehealth-agent-vxllwpvksq-uc.a.run.app` | Google ADK `api_server` (`app_name: "agent"`) wired to `a4i-telehealth-mcp` + Google BigQuery MCP |

Deploy or update both services:

```bash
bash agent/deploy-cloudrun.sh
```

Then wire the Web & Mobile REST API (`web/`) to the deployed ADK agent:

```bash
AGENT_API_URL=https://a4i-telehealth-agent-vxllwpvksq-uc.a.run.app \
  AGENT_APP_NAME=agent \
  bash web/deploy-cloudrun.sh
```

## Running Locally & Verification

```bash
# 1. Start the shared Web/Mobile REST API (port 8080)
cd web && npm run dev

# 2. Run MCP server standalone over Streamable HTTP (optional — ADK auto-spawns stdio if unset)
.venv/bin/python -m agent.mcp_server --transport streamable-http --port 8090

# 3. Start ADK API/Web server (port 8000) discovering `agent`
GOOGLE_CLOUD_PROJECT=qwiklabs-gcp-00-1dc41a6f5026 GOOGLE_GENAI_USE_VERTEXAI=TRUE \
  .venv/bin/adk web --host 0.0.0.0 --port 8000 .

# 4. Point Web + iOS + Android `/api/v1/chat` at the local ADK + MCP agent
AGENT_API_URL=http://localhost:8000 AGENT_APP_NAME=agent npm --prefix web run dev

# 5. Run MCP stdio protocol & ADK import verification checks
.venv/bin/python agent/test_mcp_server.py
```

## Configuration

| Environment Variable | Default | Purpose |
|---|---|---|
| `GOOGLE_CLOUD_PROJECT` (or `GCP_PROJECT`) | *(required)* | GCP project hosting BigQuery datasets & Vertex AI |
| `GOOGLE_CLOUD_LOCATION` | `us-central1` | Vertex AI region for Gemini |
| `GOOGLE_GENAI_USE_VERTEXAI` | `TRUE` | Route ADK Gemini calls through Vertex AI |
| `GOOGLE_ADK_MODEL` | `gemini-2.5-flash` | Gemini model backing `root_agent` |
| `TELEHEALTH_API_BASE_URL` | `http://localhost:8080` | Shared Web/Mobile REST API URL called by `agent/mcp_server.py` |
| `BUDGET_EQUITY_MCP_URL` | *(empty → local stdio)* | Remote Streamable HTTP MCP URL (`https://<mcp-service>/mcp`) for `McpToolset` |
| `MCP_STATELESS_HTTP` | `true` | Stateless Streamable HTTP sessions for Cloud Run autoscaling |
| `STATE_CODE` | `MS` | Default two-letter state code (`MS`, `AL`, `GA`, `TX`, `CA`, `NY`) |
| `BQ_DATASET` | `a4i_telehealth_<state>` | Dataset containing the 5 tables, `v_tract_training_features`, and `checkup_gap_model` |
| `BQ_MODEL` | `checkup_gap_model` | BigQuery ML model name |
| `BQ_TRAINING_VIEW` | `v_tract_training_features` | Section 13 training view name |
| `A4I_LOCATION` | `US` | BigQuery job location |
