# Agent Modules (`agent/`)

Python BigQuery ML tooling and attribution-driven intervention rules aligned with **Section 13** of [`notebooks/c_telehealth_01_load_explore.ipynb`](../notebooks/c_telehealth_01_load_explore.ipynb) and [`sql/bqml_pipeline.sql`](../sql/bqml_pipeline.sql).

## Implemented Modules

- **`agent/bq_tools.py`** — BigQuery ML function tools ready to wire into an ADK agent:
  - `build_intervention_plan(top_n, county_name, ...)` — Runs `ML.EXPLAIN_PREDICT` against `checkup_gap_model` and the unified 9-feature `v_tract_training_features` view, enriches tracts with spatial clinic/closure distances (`ST_DISTANCE`) and county metadata, applies attribution-driven intervention matching, and runs a side-by-side **Post-Output Equity Audit** (`prioritized_tracts` vs. `state_baseline` on `audit_*` columns).
  - `get_model_evaluation()` — Queries `ML.EVALUATE` (held-out metrics on the stratified 80/20 `is_eval` split), auto-detects trained candidate models (`checkup_gap_model_elastic`, `checkup_gap_model_boosted_tree`) into a sorted `candidate_models` leaderboard, fetches `ML.GLOBAL_EXPLAIN`, and runs `ML.FEATURE_INFO` to verify zero target leakage, zero collinear BSL duplicates, and zero `audit_*` columns in training.
  - `inspect_state_data()` (aliased as `inspect_ms_data`) — Verifies row counts across all five source tables for the active state.
- **`agent/rules.py`** — `recommend_intervention(row, thresholds=None)`:
  - Combines signed `ML.EXPLAIN_PREDICT` local feature attributions (`top_feature_attributions`) with hard infrastructure and physical-access guardrails.
  - Separates wireline buildout (`WIRELINE_LAST_MILE`), cellular tablet lending (`CELLULAR_TABLET_KITS`), phased buildout (`PHASED_WIRELINE_PLUS_DEVICE_SUPPORT`), community telehealth kiosks (`COMMUNITY_TELEHEALTH_KIOSK`), and review tiers, while attaching `DOUBLE_JEOPARDY_FLAG` whenever physically isolated tracts are also offline so video-only care is never recommended.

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
