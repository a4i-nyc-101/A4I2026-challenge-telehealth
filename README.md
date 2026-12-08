# Digital Connectivity & Telehealth Access Equity ("The Offline Community")

**Agents for Impact 2026**

An AI-powered rural health and broadband planning platform that predicts census-tract preventive-care shortfalls (`checkup_gap_pct_pts`) with **BigQuery ML** (`CREATE MODEL` + `ML.EXPLAIN_PREDICT`), explains the exact barriers driving each tract, enforces Double-Jeopardy offline-desert guardrails, and allocates fixed grant budgets across interventions (wireline subsidies, cellular tablet kits, community telehealth kiosks, and mobile clinic vans) with a post-output Equity Audit.

---

## Live Cloud Run Deployment (`us-central1`)

| Service | Live URL | Role |
|---|---|---|
| **Web + Mobile REST API** (`a4i-telehealth-viz`) | https://a4i-telehealth-viz-vxllwpvksq-uc.a.run.app | Serves `/` (Deep Dive Data Explorer), `/agent` (Agent Assistant + Budget & Equity UI), and `/api/v1/*` for Web, iOS, and Android; proxies `POST /api/v1/chat` to `a4i-telehealth-agent` with `bigquery-grounded` fallback |
| **Google ADK Agent** (`a4i-telehealth-agent`) | https://a4i-telehealth-agent-vxllwpvksq-uc.a.run.app | `adk api_server` (`agent/agent.py`, Gemini 2.5 Flash via Vertex AI) connected to `a4i-telehealth-mcp` and Google's managed BigQuery MCP |
| **Standalone MCP Server** (`a4i-telehealth-mcp`) | https://a4i-telehealth-mcp-vxllwpvksq-uc.a.run.app/mcp (health: `/health`) | Stateless Streamable HTTP MCP server (`agent/mcp_server.py`) exposing 8 budget, equity, tract explainability, county decision, BQML, and Google Routes tools + 2 MCP resources |

See **[`docs/architecture.md`](docs/architecture.md)** for the full system architecture diagram and stack details.

---

## Key Differentiators

Beyond the core single-state, single-track, web-only baseline, this repository ships four major differentiators end-to-end:

1. **All 3 Challenge Tracks in One Architecture:** Rather than focusing on a single scenario, the BigQuery ML pipeline, MCP tools, Web UI, and county Option A vs. B decision engine cover **all three tracks** simultaneously ([`docs/challenge-guide.md`](docs/challenge-guide.md)):
   - **Track 1 — After a Facility Closure:** Post-closure triage around `historical_facility_closures_10yr` separating telehealth-viable tracts from Double-Jeopardy offline deserts.
   - **Track 2 — Broadband & Device Grant Cycle:** Attributing wireline last-mile subsidies (`unserved_bsl_share`) vs. cellular-enabled tablet lending kits (`cellular_only_share` + `no_device_share`).
   - **Track 3 — FQHC Operating Year:** Siting fixed community telehealth kiosks vs. weekly mobile clinic vans & NEMT (`nearest_safety_net_km`, `no_vehicle_share`, and chronic-disease burden).
2. **Expanded Multi-State & Live Spatial Data:** Loaded and served **all 6 pre-staged states** (`MS`, `AL`, `GA`, `TX`, `CA`, `NY` — **428 census tracts**, **539 active Type-2 clinics**, and **38 documented 10-year closures**, with strict leading-zero FIPS preservation for `AL`/`CA`) instead of a single state, enriched with **live Google Maps Routes API** road distance, drive duration, and rural terrain detour ratios (`POST /api/v1/route`, [`agent/routes_tool.py`](agent/routes_tool.py), and [`routes_agent/`](routes_agent/README.md)).
3. **Multi-Model BigQuery ML Benchmarking:** Trained and compared **3 candidate model families** on the exact same deterministic 80/20 stratified holdout ([`sql/03_candidate_models.sql`](sql/03_candidate_models.sql), [`scripts/train_candidates.sh`](scripts/train_candidates.sh)) — **Ridge `LINEAR_REG`** (production `checkup_gap_model`), **Elastic Net `LINEAR_REG`**, and a shallow regularized **`BOOSTED_TREE_REGRESSOR`** — with live side-by-side held-out RMSE/MAE/R² leaderboards surfaced in the Web UI and ADK agent tools, plus programmatic `ML.FEATURE_INFO` verification of zero target leakage and zero `audit_*` demographic features.
4. **Native iOS & Android Mobile Apps:** Built full-featured native **iOS** ([`ios/`](ios/README.md), SwiftUI + Apple MapKit) and **Android** ([`android/`](android/README.md), Kotlin + Jetpack Compose) apps connected to the live Cloud Run `/api/v1/*` API, with GeoJSON choropleth maps, `ML.EXPLAIN_PREDICT` tract drivers, interactive Budget & Equity planning, Share Sheet Markdown memo export, and live **ADK + MCP** Telehealth Agent chat (see [Mobile App Demos & Recordings](#mobile-app-demos--recordings)).

---

## Data Coverage & Real-Time Spatial Enrichment

Beyond the single-state Mississippi default, the platform loads and serves **all 6 pre-staged states** (`MS`, `AL`, `GA`, `TX`, `CA`, `NY`) into BigQuery (`a4i_telehealth_<state>`) and enriches static tract geometry with **live Google Maps Routes API** road travel data:

| Data Layer | Coverage & Volume | Provenance / Source |
|---|---|---|
| **6-State Multi-Dataset Pack** | **428 census tracts** (`320` rural high-need + `108` urban comparator across `MS`, `AL`, `GA`, `TX`, `CA`, `NY`) | CDC PLACES (`cwsq-ngmh`) empirical checkup & chronic burden + US Census ACS 5-Year internet, device, vehicle, poverty & `audit_*` shares |
| **Broadband Coverage Tiers** | **428 census tracts** (`<25/3` Mbps unserved BSLs, terrestrial vs. satellite tiers) | Modeled from FCC BDC rural/urban availability benchmarks & ACS baselines |
| **Health Facilities & Closures** | **539 active Type-2 clinics** (FQHC/RHC/CAH + HRSA HPSA) & **38 documented 10-year closures** (2016–2023) | CMS NPPES Type-2 organizational records (zero individual clinicians) + UNC Sheps Center rural hospital closures |
| **BigQuery ML Models & Benchmarks** | Production Ridge `LINEAR_REG` (`checkup_gap_model`) + 3-candidate holdout benchmark (Ridge, Elastic Net, shallow `BOOSTED_TREE_REGRESSOR`) | Trained in-database via `sql/bqml_pipeline.sql` & `sql/03_candidate_models.sql` with `ML.EXPLAIN_PREDICT` & `ML.FEATURE_INFO` |
| **Live Road Travel & Drive Times** | On-demand **A ↔ B** road distance, drive duration, and rural transit severity vs. straight-line `ST_DISTANCE` | Google Maps Routes API (`POST /api/v1/route`, `agent/routes_tool.py`, and `routes_agent/`) |

See **[`docs/bqml-and-data.md`](docs/bqml-and-data.md)** for the per-state breakdown, table schemas, and BYOD licensing rules.

---

## Native Mobile Apps (iOS & Android)

In addition to the web workspace (`/` and `/agent`), we implemented **native iOS and Android applications** that connect directly to the live Cloud Run REST API (`/api/v1/*` and `/api/v1/chat`) with zero external Maps API key required on mobile:

- **Native iOS App ([`ios/`](ios/README.md)):** SwiftUI (iOS 17+) + Apple MapKit (`MKMapView` / `MKPolygonRenderer`) rendering live BigQuery GeoJSON census tract choropleths, safety-net clinic & 10-year closure pins, `ML.EXPLAIN_PREDICT` tract drivers, an interactive Budget Planner with native Share Sheet Markdown memo export, Post-Output Equity Audit (`0 audit_*` verified), and embedded **ADK + MCP** Telehealth Agent chat.
- **Native Android App ([`android/`](android/README.md)):** Kotlin + Jetpack Compose (Material 3, API 26+) with an interactive `Canvas` GeoJSON choropleth (pinch-to-zoom, pan, tap-to-inspect), OkHttp ETag disk caching, Budget Planner + Share Sheet export, Post-Output Equity Audit, and live **ADK + MCP** Agent chat.

### Mobile App Demos & Recordings

- **iOS Simulator Showcase Video (`.mp4`):** [Watch `docs/recording/ios-simulator-showcase.mp4`](docs/recording/ios-simulator-showcase.mp4) — includes MapKit choropleth exploration, tract inspection, Budget & Equity planner, and live **Telehealth Agent (`ADK + MCP`)** chat interaction.
- **Android Simulator Showcase (`.gif`):** [View `docs/recording/android-simulator-showcase.gif`](docs/recording/android-simulator-showcase.gif)
- **Feature Screenshot & Demo Guide:** [`docs/screenshots.md`](docs/screenshots.md)

![Android Simulator Showcase](docs/recording/android-simulator-showcase.gif)

---

## Documentation

| Guide | Contents |
|---|---|
| **[`docs/architecture.md`](docs/architecture.md)** | System architecture diagram (Mermaid), Cloud Run 3-service topology, deploy commands, and technology stack |
| **[`docs/bqml-and-data.md`](docs/bqml-and-data.md)** | 6 pre-staged states (`MS`, `AL`, `GA`, `TX`, `CA`, `NY`), 5 core tables, empirical vs. modeled provenance, Section 13 BQML models & hygiene rules, Equity Audit, and BYOD licensing |
| **[`docs/getting-started.md`](docs/getting-started.md)** | Team lane runbook (Data, Agent, Front end, Story), Cloud Shell & Antigravity setup, and data loading via Colab Enterprise or CLI |
| **[`docs/challenge-guide.md`](docs/challenge-guide.md)** | Challenge brief, core concepts, three planning tracks, scenario walkthrough, Intervention Allocation Plan spec, and judging rubric |
| **[`docs/screenshots.md`](docs/screenshots.md)** | Key features to capture across Web Explorer (`/`), Budget & Equity (`/agent`), and Native Mobile Apps (`ios/` & `android/`) |

### Component READMEs

- **Agent & MCP Server:** [`agent/README.md`](agent/README.md)
- **CareBridge AI (MS Grant Agent / Gemini Enterprise A2A):** [`carebridge-ai/README.md`](carebridge-ai/README.md)
- **Routes API Test Agent:** [`routes_agent/README.md`](routes_agent/README.md)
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
  screenshots.md                 Key web & mobile features guide for demos and screenshots.
  recording/                     Mobile simulator showcase video (`ios-simulator-showcase.mp4`) & GIF (`android-simulator-showcase.gif`).
sql/                             Section 13 BQML views, production model & 3-candidate benchmark SQL.
scripts/                         BigQuery loaders (`load.sh`, `load_all_states.sh`) & candidate trainer.
notebooks/                       Exploration, validation & Section 13 BQML notebook (`c_telehealth_01_load_explore.ipynb`).
data/                            Pre-staged 6-state GeoParquet tables (5 tables × 6 states).
agent/                           Standalone MCP server (`mcp_server.py`), ADK agent (`agent.py`), BQML/Routes tools & deploy script.
carebridge-ai/                   CareBridge AI (MS) broadband & telehealth grant allocation agent (ADK + A2A / Gemini Enterprise).
routes_agent/                    Cloud Run ADK test agent for Google Maps Routes API drive-time verification.
web/                             Cloud Run Node.js 22 API (`/api/v1/*`, `/api/v1/chat`, `/api/v1/route`), `/` Explorer & `/agent` UI.
ios/                             Native iOS 17+ SwiftUI + MapKit app with Budget Planner, Equity Audit & ADK+MCP Chat.
android/                         Native Android (API 26+) Kotlin + Jetpack Compose app with Budget Planner, Equity Audit & Chat.
Dockerfile / .dockerignore       Shared Python 3.12 container image for `a4i-telehealth-agent` and `a4i-telehealth-mcp`.
```
