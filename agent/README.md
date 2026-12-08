# Agent Modules (`agent/`)

Python BigQuery ML tooling and attribution-driven intervention rules aligned with **Section 13** of [`notebooks/c_telehealth_01_load_explore.ipynb`](../notebooks/c_telehealth_01_load_explore.ipynb) and [`sql/bqml_pipeline.sql`](../sql/bqml_pipeline.sql).

## Implemented Modules

- **`agent/mcp_server.py`** — Official Python MCP Server (`telehealth-budget-equity-mcp`) supporting `--transport stdio` and `--transport streamable-http --port 8090`, exposing 8 tools (`list_available_states`, `compute_budget_allocation`, `get_post_output_equity_audit`, `get_county_track_decisions`, `inspect_tract_profile`, `evaluate_transit_drive_time`, `build_bqml_intervention_plan`, `get_bqml_model_evaluation`) and 2 resources (`telehealth://states`, `telehealth://states/{state_code}/equity-audit`) backed by the shared Web/Mobile REST API (`TELEHEALTH_API_BASE_URL`).
- **`agent/agent.py`** — Google ADK `root_agent` (`telehealth_budget_equity_agent`, Gemini 2.5 Flash) wired via `McpToolset` to `agent/mcp_server.py` (Streamable HTTP via `BUDGET_EQUITY_MCP_URL` or local stdio) plus Google's managed BigQuery MCP server when ADC is available.
- **`agent/bq_tools.py`** — BigQuery ML function tools aligned with Section 13:
  - `build_intervention_plan(top_n, county_name, ...)` — Runs `ML.EXPLAIN_PREDICT` against `checkup_gap_model` and the unified 9-feature `v_tract_training_features` view, enriches tracts with spatial clinic/closure distances (`ST_DISTANCE`) and county metadata, applies attribution-driven intervention matching, and runs a side-by-side **Post-Output Equity Audit** (`prioritized_tracts` vs. `state_baseline` on `audit_*` columns).
  - `get_model_evaluation()` — Queries `ML.EVALUATE` (held-out metrics on the stratified 80/20 `is_eval` split), auto-detects trained candidate models (`checkup_gap_model_elastic`, `checkup_gap_model_boosted_tree`) into a sorted `candidate_models` leaderboard, fetches `ML.GLOBAL_EXPLAIN`, and runs `ML.FEATURE_INFO` to verify zero target leakage, zero collinear BSL duplicates, and zero `audit_*` columns in training.
  - `inspect_state_data()` (aliased as `inspect_ms_data`) — Verifies row counts across all five source tables for the active state.
- **`agent/rules.py`** — `recommend_intervention(row, thresholds=None)`:
  - Combines signed `ML.EXPLAIN_PREDICT` local feature attributions (`top_feature_attributions`) with hard infrastructure and physical-access guardrails.
  - Separates wireline buildout (`WIRELINE_LAST_MILE`), cellular tablet lending (`CELLULAR_TABLET_KITS`), phased buildout (`PHASED_WIRELINE_PLUS_DEVICE_SUPPORT`), community telehealth kiosks (`COMMUNITY_TELEHEALTH_KIOSK`), and review tiers, while attaching `DOUBLE_JEOPARDY_FLAG` whenever physically isolated tracts are also offline so video-only care is never recommended.
- **`agent/routes_tool.py`** — Google Maps Routes API drive-time & terrain detour evaluator.

## Running Locally & Connecting Web/Mobile

```bash
# 1. Start the shared Web/Mobile REST API (port 8080)
cd web && npm run dev

# 2. Run MCP server standalone (optional — ADK agent auto-spawns stdio by default)
.venv/bin/python -m agent.mcp_server --transport streamable-http --port 8090

# 3. Start ADK API/Web server (port 8000) discovering `agent`
GOOGLE_CLOUD_PROJECT=qwiklabs-gcp-00-1dc41a6f5026 GOOGLE_GENAI_USE_VERTEXAI=TRUE \
  .venv/bin/adk web --host 0.0.0.0 --port 8000 .

# 4. Point Web + iOS + Android `/api/v1/chat` at the live ADK + MCP agent:
AGENT_API_URL=http://localhost:8000 AGENT_APP_NAME=agent cd web && npm run dev

# 5. Run MCP & ADK verification checks
.venv/bin/python agent/test_mcp_server.py
```

## Configuration

| Environment Variable | Default | Purpose |
|---|---|---|
| `GOOGLE_CLOUD_PROJECT` (or `GCP_PROJECT`) | *(required)* | GCP project hosting BigQuery datasets |
| `STATE_CODE` | `MS` | Two-letter state code (`MS`, `AL`, `GA`, `TX`, `CA`, `NY`) |
| `BQ_DATASET` | `a4i_telehealth_<state>` | Dataset containing the 5 tables, `v_tract_training_features`, and `checkup_gap_model` (set to `a4i_telehealth` if using `scripts/load.sh`) |
| `BQ_MODEL` | `checkup_gap_model` | BigQuery ML model name |
| `BQ_TRAINING_VIEW` | `v_tract_training_features` | Section 13 training view name |
| `A4I_LOCATION` | `US` | BigQuery job location |

## Remaining ADK & MCP Wiring Checklist

To complete the live conversational ADK deployment using the root [`Dockerfile`](../Dockerfile):

1. **Add `agent/agent.py`** exporting `root_agent` (Google ADK `LlmAgent` using Gemini) with `build_intervention_plan`, `get_model_evaluation`, and `inspect_state_data` registered as tools.
2. **Consume a Google-managed MCP server** (BigQuery built-in MCP server or MCP Toolbox for Databases) alongside the custom BQML tools.
3. **Add `requirements.txt`** at the repo root (`google-adk`, `google-cloud-bigquery`, etc.) so the root `Dockerfile` (`adk api_server`) builds and deploys cleanly to Cloud Run or Agent Runtime.
