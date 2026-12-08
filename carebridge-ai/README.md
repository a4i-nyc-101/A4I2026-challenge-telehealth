# CareBridge AI — Intelligent Healthcare Grant Allocation Agent

## Executive Summary

CareBridge AI is an AI-powered decision-support agent designed to help government agencies identify underserved communities and make informed healthcare funding decisions.

The agent analyzes healthcare utilization, broadband availability, device ownership, poverty, transportation and healthcare facility accessibility to identify potential barriers to healthcare.

It uses Google BigQuery, BigQuery ML, Explainable AI, Google ADK, Gemini, Google's managed MCP server and custom Python tools to generate evidence-based recommendations.

The agent recommends appropriate interventions, including broadband subsidies, cellular-enabled tablets, telehealth kiosks and mobile clinics. It incorporates budget constraints, demographic equity auditing and human review requirements.

During our proof-of-concept demonstration, CareBridge AI evaluated a $1 million budget and proposed the following allocation:

- Mobile clinics: $375,000
- Broadband subsidies: $360,000
- Cellular tablet kits: $174,850
- Telehealth kiosks: $90,000
- Total proposed allocation: $999,850
- Remaining budget: $150
- Census tracts prioritized: 9
- Population residing in prioritized communities: 31,902

These are proposed allocations based on estimated costs, not actual funding commitments or confirmed beneficiaries.

The solution was developed using a subset of 65 census tracts across six Mississippi counties. It was successfully deployed to Google Cloud Run and integrated with Gemini Enterprise.

Our objective is to help government agencies spend the right money, in the right communities, on the right solutions.

---

## Hackathon Challenge & Problem Statement

**Agents for Impact 2026 — Digital Connectivity & Telehealth Access Equity ("The Offline Community")**

When rural hospitals or safety-net clinics close or reduce inpatient services, telehealth is frequently proposed as an immediate bridge. However, virtual preventive care only works when households have reliable internet connectivity, a computing device, and practical access to follow-up care.

State broadband offices and rural-health planners face an **intervention-matching problem under a fixed budget**:

- Mailing **cellular-enabled tablet kits** into areas without adequate cellular or wireline connectivity wastes grant dollars on unusable screens.
- Funding **last-mile broadband subsidies** where infrastructure already exists misses affordability or device-ownership barriers.
- Deploying **virtual-only care** in "double-jeopardy offline deserts" (communities far from active safety-net clinics or near recent hospital closures with low internet adoption and high zero-vehicle rates) fails residents who require physical outreach such as **mobile clinics** or wired community **telehealth kiosks**.

CareBridge AI turns regional budget questions into transparent, evidence-backed, tract-level intervention allocation drafts paired with `ML.EXPLAIN_PREDICT` feature attributions, demographic equity audits, and mandatory human funding review.

---

## Broadband and Device Grant Allocation Track

This implementation targets **Mississippi (`MS`, FIPS `28`)** on the **Broadband and Device Grant Allocation Track**:

- **Geographic Scope (6-County Sample Only)**: **65 census tracts across six Mississippi counties** — 47 Rural Delta tracts across **Bolivar, Coahoma, Leflore, Sunflower, and Washington** counties, plus 18 Urban Comparator tracts in **Hinds County** — paired with **90 active organizational health facilities** and **18 documented 10-year facility closures** (including the 2023 Greenwood Leflore Hospital inpatient service reductions and the 2016 Quitman County Hospital closure).
- **Four Matched Interventions**:
  1. **Broadband Subsidies (`broadband_subsidy`)**: Co-funded last-mile broadband drop/line-extension subsidies targeting modeled unserved `<25/3 Mbps` Broadband Serviceable Locations (BSLs).
  2. **Cellular Tablet Kits (`cellular_tablet_kits`)**: LTE/5G tablet + 12-month data plan + onboarding — **strictly gated on adequate connectivity evidence** and flagged for field carrier RF verification.
  3. **Telehealth Kiosks (`telehealth_kiosk`)**: Wired community anchor privacy booths at libraries, FQHCs, or county health offices where shared access bridges affordability/device gaps.
  4. **Mobile Clinics (`mobile_clinic`)**: Annualized weekly mobile primary-care van stops + non-emergency transport support for double-jeopardy offline deserts.

---

## Technical Architecture

```mermaid
flowchart TD
    User["State Broadband / Rural Health Planner"] --> GE["Gemini Enterprise Web App"]
    User --> LocalUI["ADK Web UI / FastAPI (server.py)"]
    GE -->|"A2A v1.0 JSON-RPC + X-Serverless-Authorization"| CR["Cloud Run: carebridge-ai-ms (IAM Authenticated)"]
    LocalUI --> ADK["Google ADK Agent: carebridge_ai"]
    CR --> ADK

    ADK -->|"Vertex AI ADC"| Gemini["Gemini 2.5 Flash (Vertex AI)"]
    ADK -->|"Streamable HTTP + Read-Only Filter"| BQMCP["Google-Managed BigQuery MCP Server (bigquery.googleapis.com/mcp)"]
    ADK --> Tools["Custom Python Tools (tools.py)"]

    Tools -->|"1. ML.EXPLAIN_PREDICT + Spatial SQL"| BQ["Google BigQuery (a4i_telehealth)"]
    Tools -->|"2. Budget-Constrained Allocator"| Guard["Connectivity, Budget Cap & Human-Approval Gate"]
    Tools -->|"3. Post-Allocation Equity Audit"| BQ
    BQMCP -->|"execute_sql_readonly / metadata"| BQ

    BQ --> Tables["5 Tables: CDC PLACES, ACS, Modeled FCC, CMS NPPES, 10-yr Closures"]
    BQ --> View["Leakage-Free View: v_tract_training_features"]
    BQ --> Model["BQML Model: checkup_gap_model_v2 (LINEAR_REG)"]
```

### Repository Layout (`carebridge-ai/`)

```text
carebridge-ai/
├── carebridge_ai/
│   ├── __init__.py          # ADK package entrypoint exporting root_agent
│   ├── agent.py             # CareBridge AI ADK Agent + mandatory domain/security instructions
│   ├── agent.json           # A2A v1.0 AgentCard (sanitized placeholder URL)
│   ├── config.py            # Environment defaults, unit cost assumptions, provenance disclosures
│   ├── mcp_integration.py   # Read-only Google-managed BigQuery remote MCP (McpToolset)
│   ├── requirements.txt     # Runtime dependencies for ADK packaging
│   └── tools.py             # ML.EXPLAIN_PREDICT, budget allocator, equity audit, human sign-off
├── sql/
│   ├── 01_training_view_v_tract_training_features.sql
│   ├── 02_train_and_evaluate_bqml.sql
│   ├── 03_explain_predict_and_spatial_barriers.sql
│   └── 04_demographic_equity_audit.sql
├── deploy/
│   ├── cloud_run_deploy.sh             # Authenticated Cloud Run deployment script
│   └── gemini_enterprise_register.py   # Gemini Enterprise A2A v1.0 registration script
├── tests/
│   ├── test_unit_guardrails.py         # Deterministic guardrail & budget math tests
│   └── test_integration_bigquery.py    # Live read-only BigQuery, BQML, MCP & ADK tests
├── server.py                # FastAPI + ADK Web UI + A2A server bound to 0.0.0.0:$PORT
├── Dockerfile               # Non-root Python 3.12 container image
├── .dockerignore            # Excludes credentials, .env, caches, and virtualenvs
├── .env.example             # Safe configuration template (no secrets)
├── pytest.ini               # Pytest configuration
├── requirements.txt         # Full project + test dependencies
└── README.md                # This documentation
```

---

## Data Sources & Provenance

| BigQuery Table | Grain | Row Count (`MS`) | Provenance & Honesty Disclosure |
|---|---|---:|---|
| `cdc_tract_health_utilization` | 1 row / census tract | 65 | **Empirical primary evidence**: CDC PLACES (`cwsq-ngmh`, 2023) routine checkup rate (`routine_checkup_within_1yr_pct`), state-centered `checkup_gap_pct_pts`, uninsured adults, diabetes, hypertension, and disability. |
| `acs_income_and_device_ownership` | 1 row / census tract | 65 | **Empirical public survey**: US Census ACS 5-Year wireline, cellular-only, no-internet, no-computing-device, zero-vehicle, poverty, `tract_geom`, and post-allocation `audit_*` shares. Sampling margins of error apply to small rural tracts. |
| `fcc_broadband_coverage_by_tract` | 1 row / census tract | 65 | **`[Modeled]` infrastructure estimate**: Tract BSL speed-tier counts calibrated to FCC Broadband Data Collection (BDC) and ACS benchmarks — **not** raw address-level BDC fabric filings. `satellite_only_bsl_count` equals `unserved_bsl_under_25_3_count` on every row. |
| `active_health_facilities_registry` | 1 row / organization | 90 | **Empirical public organizations only**: CMS NPPES Type-2 organizational NPIs (`entity_type_code = 2`, zero individual clinicians) + HRSA HPSA primary care scores + `facility_geom`. |
| `historical_facility_closures_10yr` | 1 row / closure event | 18 | **Empirical public organizations only**: UNC Sheps Center rural hospital closures and deactivated CMS Type-2 organizational facilities (`2016–2023`) + `closure_geom`. |

**Explicitly Disclosed Missing Data**:
- **Unknown Carrier Cellular RF Coverage**: Tower-level carrier LTE/5G signal polygons are **not** loaded in BigQuery. ACS `cellular_only_share` measures existing household cellular data plan subscriptions only; field RF signal verification is required before distributing cellular tablet kits.
- **Straight-Line Distances Only**: BigQuery `ST_DISTANCE` computes straight-line kilometers from tract centroids to facilities, not rural highway drive times.

---

## AI Agent Capabilities

CareBridge AI combines **four custom Python tools** in [tools.py](carebridge_ai/tools.py) with **Google's managed BigQuery MCP server** in [mcp_integration.py](mcp_integration.py):

1. **`analyze_tract_barriers_and_interventions`**: Runs a read-only BigQuery query joining `ML.EXPLAIN_PREDICT` on `checkup_gap_model_v2` with empirical CDC PLACES utilization, ACS internet/device/vehicle rates, modeled FCC broadband tiers, and `ST_DISTANCE` clinic/closure proximity. Ranks tracts using **empirical healthcare gaps and clinical isolation as primary evidence (~90% weight)** and **BQML predictions as supporting evidence (~10% weight)**, blocking standalone devices where connectivity evidence is inadequate.
2. **`allocate_grant_budget`**: Generates a budget-constrained allocation draft across broadband subsidies, cellular tablet kits, telehealth kiosks, and mobile clinics. Enforces `total_allocated_usd <= budget_usd`, supports planner constraints (`rural_only`, `county_filter`, `max_tablet_tracts`, `min_kiosk_tracts`, custom unit costs), and marks every plan `approval_status = "PENDING_HUMAN_APPROVAL"` (`funding_committed = False`).
3. **`run_demographic_equity_audit`**: Joins protected `audit_*` demographic shares, poverty, zero-vehicle rates, and rural/urban context **after** tract selection, comparing prioritized tracts against the **6-county, 65-tract Mississippi sample baseline** (`six_county_sample_baseline_summary`) and breaking down reach by intervention tier.
4. **`record_human_funding_decision`**: Governance gate requiring explicit human reviewer name/role and decision (`APPROVED`, `REVISE`, or `REJECTED`) before marking a draft ready for a grant board packet. Never writes to BigQuery or external financial systems.
5. **Google-Managed BigQuery MCP Tools (`https://bigquery.googleapis.com/mcp`)**: Strictly filtered to read-only operations (`list_dataset_ids`, `get_dataset_info`, `list_table_ids`, `get_table_info`, `execute_sql_readonly`) for ad-hoc schema inspection, facility/closure lookups, and read-only SQL analysis.

---

## Machine Learning Methodology & Evaluation Results

All SQL queries are preserved in [sql/](sql/).

### Leakage-Free, Collinearity-Free, Race-Free Feature Engineering
The view `v_tract_training_features` ([01_training_view_v_tract_training_features.sql](sql/01_training_view_v_tract_training_features.sql)) trains strictly on structural connectivity, device, vehicle, poverty, uninsurance, and clinic-proximity variables while explicitly excluding:
- `routine_checkup_within_1yr_pct` and `state_mean_checkup_pct` (prevents algebraic `R² = 1.0` target leakage).
- `satellite_only_bsl_count` (eliminates 100% collinearity with `unserved_bsl_under_25_3_count`).
- All five `audit_*` race/ethnicity columns (prevents demographic composition from entering model training or attribution).

### Model Evaluation (`checkup_gap_model_v2`)
Trained with BigQuery ML `LINEAR_REG` (`enable_global_explain = TRUE`) ([02_train_and_evaluate_bqml.sql](sql/02_train_and_evaluate_bqml.sql)):
- **Mean Absolute Error (MAE)**: approximately **1.0148 percentage points**
- **R-squared (`R²`)**: approximately **0.3928**
- **Explained Variance**: approximately **0.4086**

A realistic `R² ≈ 0.3928` on empirical CDC PLACES surveillance data confirms the absence of target leakage and highlights why model predictions must be used as **supporting evidence** alongside empirical healthcare statistics rather than sole allocation criteria.

---

## Explainable AI Findings

Calling `ML.EXPLAIN_PREDICT` ([03_explain_predict_and_spatial_barriers.sql](sql/03_explain_predict_and_spatial_barriers.sql)) surfaced a critical domain insight in Mississippi:

- **Cross-Sectional Age & Chronic-Disease Confounding**: Older rural Delta tracts with elevated diabetes (`22–28%`) and hypertension (`55%+`) often attend annual routine checkups at slightly higher average rates than younger urban comparator tracts in Hinds County. Consequently, linear regression assigns negative weights to `poverty_rate` and `unserved_bsl_share` across the 65-tract sample, even where individual rural tracts experience severe checkup shortfalls and double-jeopardy isolation (e.g., Sunflower County Tract `28133950100` has an actual checkup gap of `+4.31` pct pts despite a negative linear prediction of `-0.71` pct pts, and Washington County Tract `28151000600` combines `27.9%` diabetes, `45.0%` no-internet, and `32.5%` zero-vehicle households).
- **Non-Causal Attribution Guardrail**: Every local attribution returned by CareBridge AI is explicitly labeled `statistical_association_not_proven_cause`. Attributions inform barrier comparison alongside empirical CDC/ACS/spatial metrics and are never presented as proven causal effects.

---

## Responsible AI & Equity Auditing

1. **Train Blind to Race, Audit After Selection**: All five `audit_*` demographic columns are excluded from `v_tract_training_features`, `checkup_gap_model_v2`, and tract scoring, then joined strictly post-allocation in `run_demographic_equity_audit` ([04_demographic_equity_audit.sql](sql/04_demographic_equity_audit.sql)).
2. **Accurate Sample Baseline Terminology**: Equity comparisons report `six_county_sample_baseline_summary` and `prioritized_minus_sample_baseline_pct_pts`, explicitly stating that the benchmark is the **6-county, 65-tract Mississippi sample** rather than a statewide Mississippi average.
3. **Connectivity-Safe Device Gating**: Standalone `cellular_tablet_kits` are automatically blocked (`BLOCKED_INADEQUATE_CONNECTIVITY`) whenever `no_internet_share > 22%`, modeled `unserved_bsl_share >= 30%`, or household cellular/wireline adoption is insufficient — preventing wasted device deployments in offline zones.
4. **Human-in-the-Loop Governance**: Every budget allocation is labeled `PENDING_HUMAN_APPROVAL` (`funding_committed = False`) and requires explicit human reviewer sign-off via `record_human_funding_decision`.

---

## Security Architecture & Guardrails

- **Authenticated Cloud Run Deployment**: Deployed with `--no-allow-unauthenticated` (no `allUsers` or `allAuthenticatedUsers` public access). Unauthenticated calls receive `HTTP 403 Forbidden`.
- **Service-to-Service Gemini Enterprise IAM**: Gemini Enterprise invokes Cloud Run's A2A v1.0 endpoint via Google-signed OIDC tokens (`X-Serverless-Authorization`) authenticated solely through a service-scoped `roles/run.invoker` binding granted to the Discovery Engine service agent (`service-<PROJECT_NUMBER>@gcp-sa-discoveryengine.iam.gserviceaccount.com`).
- **Restricted Allowed Origins**: [server.py](server.py) restricts `DEFAULT_ALLOW_ORIGINS` to explicit localhost and Google Cloud Console / Gemini Enterprise origins (`http://127.0.0.1:8080`, `http://localhost:8080`, `https://console.cloud.google.com`, `https://vertexaisearch.cloud.google.com`).
- **Read-Only BigQuery Access**: Custom SQL tools enforce `assert_readonly_sql()` (rejecting all DDL/DML keywords) and cap `maximum_bytes_billed` (`100 MB`); BigQuery MCP is strictly filtered to `execute_sql_readonly` and metadata read tools.
- **Zero Hardcoded Secrets**: Uses Application Default Credentials (ADC) exclusively. No API keys, OAuth secrets, `.env` files, service account JSON keys, or environment-specific lab IDs are committed. Container runs as non-root user `appuser` (`uid 10001`).

---

## Automated Testing Results

Previously executed against the live Mississippi BigQuery environment, BigQuery ML model, Google-managed BigQuery MCP server, and local ADK server: **11 out of 11 tests passed** (`tests/test_unit_guardrails.py` + `tests/test_integration_bigquery.py`):

- **7 Unit Guardrail Tests** (`test_unit_guardrails.py`):
  - Read-only SQL guard blocks DDL/DML mutations (`CREATE`, `DROP`, `DELETE`, `INSERT`, `UPDATE`, `ALTER`).
  - BigQuery MCP tool filter exposes only read-only tools (`execute_sql_readonly`, excludes `execute_sql` and `cancel_job`).
  - Household tablet kits are blocked in offline tracts with inadequate connectivity (e.g., Tract `28151000600` routed to `mobile_clinic`).
  - Eligible tablet recommendations explicitly disclose unknown carrier RF tower polygons.
  - Budget allocator never exceeds supplied budgets across multiple ceilings (`$50K` to `$1.8M`), keeps `approval_status = PENDING_HUMAN_APPROVAL`, and labels attributions non-causal.
  - Human approval workflow validates approver name/role and decision states.
  - Equity audit computes accurate prioritized vs. `six_county_sample_baseline_summary` comparisons and discloses the 65-tract, 6-county scope.
- **4 Live Integration Tests** (`test_integration_bigquery.py`):
  - Live `ML.EXPLAIN_PREDICT` and barrier analysis across 47 rural Mississippi tracts.
  - Live `$1.8M` budget allocation + post-allocation demographic equity audit against the 65-tract sample.
  - Live Google-managed BigQuery MCP read-only tool discovery.
  - Live multi-tool conversational turn through the ADK web/API server.

---

## Example Demonstration Questions

1. *"Which rural Mississippi tracts in our 6-county sample have the most severe healthcare and connectivity barriers, and how do ML.EXPLAIN_PREDICT attributions compare with actual CDC checkup gaps?"*
2. *"Why does Sunflower County tract 28133950100 qualify for cellular tablet kits (with field RF verification) while Washington County tract 28151000600 requires a mobile clinic instead of tablets?"*
3. *"Allocate a $1,000,000 grant budget across rural Mississippi counties between mobile clinics, broadband subsidies, cellular tablet kits, and telehealth kiosks, then run the post-allocation demographic equity audit."*
4. *"Which Leflore County tracts sit within 25 km of the 2023 Greenwood Leflore Hospital inpatient service reductions?"*
5. *"I am [Name], [Title]. I approve plan `<PLAN_ID>` subject to carrier LTE signal verification and FQHC kiosk MOUs. Record my decision and draft a concise grant board memo."*

---

## Installation & Deployment Instructions

### 1. Local Installation & Unit Testing
```bash
cd carebridge-ai
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Copy safe template and set your GCP project ID
cp .env.example .env

# Run deterministic unit guardrail tests (no GCP calls required)
pytest -v tests/test_unit_guardrails.py
```

### 2. Run Locally (with Application Default Credentials)
```bash
gcloud auth application-default login
export GOOGLE_CLOUD_PROJECT="YOUR_GCP_PROJECT_ID"
export GOOGLE_CLOUD_LOCATION="us-central1"
python server.py
```
Open `http://127.0.0.1:8080` and select **`carebridge_ai`**.

### 3. Deploy to Cloud Run (Authenticated + A2A v1.0)
```bash
export GOOGLE_CLOUD_PROJECT="YOUR_GCP_PROJECT_ID"
export PROJECT_NUMBER="YOUR_PROJECT_NUMBER"
export RUNTIME_SERVICE_ACCOUNT="YOUR_RUNTIME_SA@YOUR_GCP_PROJECT_ID.iam.gserviceaccount.com"
bash deploy/cloud_run_deploy.sh
```

### 4. Register with Gemini Enterprise
After granting least-privilege `roles/run.invoker` on `carebridge-ai-ms` to `service-<PROJECT_NUMBER>@gcp-sa-discoveryengine.iam.gserviceaccount.com` (requires project administrator approval):
```bash
export GEMINI_ENTERPRISE_APP_ID="YOUR_GEMINI_ENTERPRISE_APP_ID"
export CLOUD_RUN_SERVICE_URL="https://YOUR_CLOUD_RUN_SERVICE_URL"
python deploy/gemini_enterprise_register.py
```

---

## Verified Accomplishments, Assumptions, Limitations & Future Scalability

### Verified Accomplishments (Implemented & Tested)
- End-to-end Google ADK agent (`carebridge_ai`) running Gemini 2.5 Flash on Vertex AI with Google-managed BigQuery MCP (`execute_sql_readonly`) and custom `ML.EXPLAIN_PREDICT` Python tools.
- Leakage-free `checkup_gap_model_v2` evaluated (`MAE ≈ 1.0148` pct pts, `R² ≈ 0.3928`) and queried live via `ML.EXPLAIN_PREDICT`.
- Strict budget cap validation, connectivity-safe device gating, post-allocation `audit_*` equity auditing, and mandatory human funding approval workflow verified across 11/11 automated tests.
- Authenticated Cloud Run (`carebridge-ai-ms`) deployment with A2A v1.0 integrated with Gemini Enterprise.

### Explicit Planning Assumptions (Estimated — Not Vendor Quotes)
- Default planning unit costs in [config.py](carebridge_ai/config.py): `$1,200` per subsidized unserved BSL, `$650` per cellular tablet lending kit (device + 12-month data + onboarding), `$45,000` per community anchor telehealth kiosk, and `$125,000` per tract-year weekly mobile clinic stop + transport support.
- Per-tract allocation caps (`25–150` BSLs, `25–120` tablet kits) to prevent a single tract from consuming an entire regional grant cycle. All cost and cap parameters are overridable per query.

### Data Limitations
- **6-County Subset Only**: Covers 65 census tracts across six Mississippi counties, not all 82 Mississippi counties.
- **Modeled Broadband Counts**: FCC BSL speed-tier counts are modeled/calibrated rather than raw address-level BDC fabric filings.
- **Unknown Carrier Cellular RF Maps**: Mobile tower coverage polygons are not included; tablet kit deployment requires field LTE/5G signal checks.
- **Straight-Line Proximity**: `ST_DISTANCE` does not capture rural highway drive times, bridge crossings, or seasonal road conditions.

### Future Nationwide Scalability
- **Multi-State Expansion**: Parameterize `CAREBRIDGE_STATE` across all 50 states using full CDC PLACES, ACS 5-Year, raw FCC BDC fabric, and HRSA/CMS facility datasets with state-centered targets to prevent cross-state BRFSS baseline confounding.
- **Routing & Carrier RF Integration**: Integrate Google Maps Routes API for real road drive-time matrices and public FCC mobile coverage polygons for address-level cellular verification.
- **Persistent Scenario Management & Governance**: Store multi-scenario grant drafts, human approval audit trails, and anchor-institution site-readiness checklists in Cloud SQL / Firestore with formal RBAC.

---

## Source Attribution & Licensing

- **Code License**: Apache License 2.0 (see repository root `LICENSE` and `NOTICE`).
- **Public Data Attribution**:
  - **CDC PLACES** (`cwsq-ngmh`, 2023) — Centers for Disease Control and Prevention (US Government Public Domain).
  - **American Community Survey (ACS) 5-Year Estimates & TIGER/Line Geographies** — US Census Bureau (US Government Public Domain).
  - **FCC Broadband Data Collection (BDC) Benchmarks** — Federal Communications Commission (modeled tract calibration).
  - **CMS NPPES Type-2 Organizational Registry & HRSA HPSA Scores** — Centers for Medicare & Medicaid Services / Health Resources and Services Administration (US Government Public Domain).
  - **Historical Rural Hospital Closures** — UNC Cecil G. Sheps Center for Health Services Research & deactivated CMS Type-2 organizational records.
- No raw data files are redistributed inside `carebridge-ai/`.
