# Digital Connectivity & Telehealth Access Equity ("The Offline Community")

**Agents for Impact 2026**

An AI-powered rural health and broadband planning platform that predicts census-tract preventive-care shortfalls (`checkup_gap_pct_pts`) with **BigQuery ML** (`CREATE MODEL` + `ML.EXPLAIN_PREDICT`), explains the exact barriers driving each tract, enforces Double-Jeopardy offline-desert guardrails, and allocates fixed grant budgets across interventions (wireline subsidies, cellular tablet kits, community telehealth kiosks, and mobile clinic vans) with a post-output Equity Audit.

---

## Live Cloud Run Deployment (`qwiklabs-gcp-00-1dc41a6f5026`, `us-central1`)

| Service | Live URL | Role |
|---|---|---|
| **Web + Mobile REST API** (`a4i-telehealth-viz`) | https://a4i-telehealth-viz-vxllwpvksq-uc.a.run.app | Serves `/` (Deep Dive Data Explorer), `/agent` (Agent Assistant + Budget & Equity UI), and `/api/v1/*` for Web, iOS, and Android; proxies `POST /api/v1/chat` to `a4i-telehealth-agent` with `bigquery-grounded` fallback |
| **Google ADK Agent** (`a4i-telehealth-agent`) | https://a4i-telehealth-agent-vxllwpvksq-uc.a.run.app | `adk api_server` (`agent/agent.py`, Gemini 2.5 Flash via Vertex AI) connected to `a4i-telehealth-mcp` and Google's managed BigQuery MCP |
| **Standalone MCP Server** (`a4i-telehealth-mcp`) | https://a4i-telehealth-mcp-vxllwpvksq-uc.a.run.app/mcp (health: `/health`) | Stateless Streamable HTTP MCP server (`agent/mcp_server.py`) exposing 8 budget, equity, tract explainability, county decision, BQML, and Google Routes tools + 2 MCP resources |

See **[`docs/architecture.md`](docs/architecture.md)** for the full system architecture diagram and stack details.

---

## Documentation

| Guide | Contents |
|---|---|
| **[`docs/architecture.md`](docs/architecture.md)** | System architecture diagram (Mermaid), Cloud Run 3-service topology, deploy commands, and technology stack |
| **[`docs/bqml-and-data.md`](docs/bqml-and-data.md)** | 6 pre-staged states (`MS`, `AL`, `GA`, `TX`, `CA`, `NY`), 5 core tables, empirical vs. modeled provenance, Section 13 BQML models & hygiene rules, Equity Audit, and BYOD licensing |
| **[`docs/getting-started.md`](docs/getting-started.md)** | Team lane runbook (Data, Agent, Front end, Story), Cloud Shell & Antigravity setup, and data loading via Colab Enterprise or CLI |
| **[`docs/challenge-guide.md`](docs/challenge-guide.md)** | Challenge brief, core concepts, three planning tracks, scenario walkthrough, Intervention Allocation Plan spec, and judging rubric |

### Component READMEs

- **Agent & MCP Server:** [`agent/README.md`](agent/README.md)
- **Web App & REST API:** [`web/README.md`](web/README.md)
- **Native iOS App:** [`ios/README.md`](ios/README.md)
- **Native Android App:** [`android/README.md`](android/README.md)
- **Data & Loader Scripts:** [`data/README.md`](data/README.md) · [`scripts/README.md`](scripts/README.md)

---

## Quick Start

### 1. Load Data & Train Section 13 BigQuery ML Models

```bash
# Single state into `a4i_telehealth` (default: MS)
bash scripts/load.sh MS

# All 6 states (`a4i_telehealth_<state>`) + production BQML pipeline
bash scripts/load_all_states.sh --with-bqml

# Optional: benchmark all 3 candidate models (Ridge, Elastic Net, shallow Boosted Tree)
bash scripts/train_candidates.sh MS
```

### 2. Deploy the 3-Service Cloud Run Stack

```bash
# 1. Build shared Python image & deploy a4i-telehealth-mcp + a4i-telehealth-agent
bash agent/deploy-cloudrun.sh

# 2. Deploy Web + Mobile REST API wired to the live ADK + MCP agent
AGENT_API_URL=https://a4i-telehealth-agent-vxllwpvksq-uc.a.run.app \
  AGENT_APP_NAME=agent \
  bash web/deploy-cloudrun.sh
```

---

## Key Data & Modeling Guardrails

1. **Empirical vs. modeled provenance:** CDC PLACES checkup rates (`cdc_tract_health_utilization`), ACS internet/device/poverty metrics (`acs_income_and_device_ownership`), and CMS NPPES Type-2 facility registries are empirical public records; `fcc_broadband_coverage_by_tract` is modeled from FCC BDC benchmarks.
2. **Zero target leakage & collinearity:** `routine_checkup_within_1yr_pct`, `state_mean_checkup_pct`, and `satellite_only_bsl_count` are strictly excluded from `v_tract_training_features` (`sql/bqml_pipeline.sql`).
3. **Post-output Equity Audit only:** All `audit_*` demographic columns are excluded from `CREATE MODEL` (programmatically verified via `ML.FEATURE_INFO`) and joined only after prioritization to audit equity outcomes.

---

## Repository Structure

```text
README.md                        Project overview, live URLs, and quick start.
docs/
  architecture.md                Mermaid architecture diagram, Cloud Run topology & stack.
  bqml-and-data.md               States, tables, provenance, Section 13 BQML & Equity Audit.
  getting-started.md             Team lanes, Cloud Shell / Antigravity setup & data loading.
  challenge-guide.md             Problem framing, 3 tracks, output spec & judging rubric.
sql/                             Section 13 BQML views, production model & 3-candidate benchmark SQL.
scripts/                         BigQuery loaders (`load.sh`, `load_all_states.sh`) & candidate trainer.
notebooks/                       Exploration, validation & Section 13 BQML notebook (`c_telehealth_01_load_explore.ipynb`).
data/                            Pre-staged 6-state GeoParquet tables (5 tables × 6 states).
agent/                           Standalone MCP server (`mcp_server.py`), ADK agent (`agent.py`), BQML/Routes tools & deploy script.
web/                             Cloud Run Node.js 22 API (`/api/v1/*`, `/api/v1/chat`), `/` Explorer & `/agent` UI.
ios/                             Native iOS 17+ SwiftUI + MapKit app with Budget Planner, Equity Audit & ADK+MCP Chat.
android/                         Native Android (API 26+) Kotlin + Jetpack Compose app with Budget Planner, Equity Audit & Chat.
Dockerfile / .dockerignore       Shared Python 3.12 container image for `a4i-telehealth-agent` and `a4i-telehealth-mcp`.
```
