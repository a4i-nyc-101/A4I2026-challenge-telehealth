# Challenge Brief, Tracks & Judging Rubric

**Agents for Impact 2026 — Digital Connectivity & Telehealth Access Equity ("The Offline Community")**

---

## Why This Matters

When a rural hospital or safety-net clinic closes its doors, virtual care is often promised as the bridge. Across rural America, nearly two hundred hospitals have shut down or ended inpatient care over the past two decades. Moving routine preventive care onto video only helps households that actually have a broadband line, a computing device, or a working car when an in-person follow-up is required.

State broadband offices and regional rural-health planners rarely have three things in one place:
1. An empirical measure of preventive-care shortfalls at the **census-tract level**,
2. Clear per-tract attribution showing **which specific barrier** drives the gap here vs. ten miles away, and
3. A conversational planning assistant that adapts when a grant budget shifts at 4pm on a Thursday.

This is an **intervention-matching problem under a fixed budget**. Laying fiber to unserved locations, lending cellular-enabled tablets to households with LTE coverage but no computer, placing telehealth kiosks in county libraries, and dispatching a mobile clinic van solve four completely different barriers.

---

## Core Concepts

| Term | What it means |
|---|---|
| **Checkup Gap (`checkup_gap_pct_pts`)** | Percentage points a census tract's annual routine checkup rate falls *below* its state mean (`> 0` means worse preventive-care utilization than the state baseline). The **BigQuery ML** prediction target. |
| **Barrier Attribution** | Per-tract top feature drivers returned by `ML.EXPLAIN_PREDICT`, showing whether unserved wireline locations, missing home devices, zero-vehicle isolation, uninsurance, or distance to safety-net care drives the predicted gap. |
| **Double-Jeopardy Offline Desert** | A tract far from active safety-net clinics (or near a closed hospital) where households *also* lack wireline broadband and computing devices — meaning virtual care alone fails without mobile physical care or kiosks. |
| **Intervention Allocation Plan** | Ranked priority tracts paired with their predicted checkup shortfall, top barrier attributions, matched intervention type, post-output Equity Audit summary, and a board-ready grant memo. |

---

## Three Tracks, One Architecture

Every team shares the same spine: five tract and facility tables, a leakage-free BigQuery ML model (`CREATE MODEL`), per-tract feature attributions (`ML.EXPLAIN_PREDICT`), and an ADK planning agent that maps attributions to interventions.

| Track | Planning trigger | Primary decision | What makes it hard |
|---|---|---|---|
| 🏥 **After a facility closure** | A rural hospital or clinic shut down (`historical_facility_closures_10yr`) | Triage surrounding tracts losing physical access | Separating neighborhoods where telehealth can absorb demand from offline tracts that need mobile vans |
| 📶 **This broadband & device grant cycle** | State digital-equity office allocating infrastructure subsidies vs. cellular tablet kits | Assign wireline subsidies (`unserved_bsl_share`) vs. LTE device kits (`cellular_only_share` + `no_device_share`) | Avoiding giving tablets where wireline/cellular infrastructure is missing, or laying fiber where affordability/devices are the real barrier |
| 🚐 **This FQHC operating year** | Regional safety-net network siting library telehealth kiosks vs. a weekly mobile health van | Match fixed kiosks vs. wheeled physical outreach (`nearest_safety_net_km` + `no_vehicle_share`) | Older rural tracts with high diabetes/hypertension (`diabetes_pct`) can face severe travel burdens even when baseline checkup rates vary |

Scenario framing template:
> *"We advise rural health and broadband allocation in ______. Following ______, our board must allocate resources across ______ counties between wireline subsidies, device kits, kiosks, and mobile care. Here is what our model predicts, and why."*

---

## What You're Building

> **2:30pm, Thursday.** A regional grant committee has \$1.8M left to allocate across rural counties before Friday's filing deadline. Half the board wants to spend it all on telehealth tablet kits after a county hospital closure. Your planner needs proof of where tablets will work and where they will sit dark in a drawer.

| What the planner asks | What answers it |
|---|---|
| *"Which tracts in our state have the largest predicted routine checkup gap, and what is driving each one?"* | Custom tool calling `ML.EXPLAIN_PREDICT` on the leakage-free BigQuery ML model |
| *"Why does Tract A get cellular tablet kits while Tract B ten miles away gets a mobile clinic van?"* | Comparing top feature attributions (`no_device_share` + `cellular_only_share` vs. `unserved_bsl_share` + `nearest_safety_net_km` + `no_vehicle_share`) |
| *"Which tracts sit within 25 km of a closed hospital or clinic from the last ten years?"* | Spatial `ST_DISTANCE` join between `acs_income_and_device_ownership.tract_geom` and `historical_facility_closures_10yr.closure_geom` |
| *"How accurate is your model, and how do we know it isn't leaking the answer?"* | `ML.EVALUATE` metrics (`R^2` well below `1.0`) and `ML.FEATURE_INFO` hygiene verification |
| *"If we cap tablet kits at 15 tracts and fund 3 telehealth kiosks near active FQHCs, which tracts make the cut?"* | Multi-turn constraint reasoning over model predictions + `active_health_facilities_registry` (`is_statutory_safety_net_clinic`) |
| *"Who lives in the tracts our plan prioritizes compared with the state as a whole?"* | Post-output Equity Audit joining `audit_*` demographic columns |
| *"Draft the two-page executive justification for tomorrow's grant board packet."* | Gemini synthesizing predictions, attributions, facility distances, data provenance caveats, and Equity Audit numbers |

### Output Artifact: The Intervention Allocation Plan

- **Ranked priority census tracts** in the chosen state with `predicted_checkup_gap_pct_pts`
- **Per-tract `ML.EXPLAIN_PREDICT` barrier attributions** (top 3 local drivers in plain English)
- **Recommended intervention per tract** (wireline subsidy, cellular tablet kit, library/FQHC telehealth kiosk, or mobile clinic van) with nearby safety-net clinic / closure context
- **Post-output Equity Audit summary** comparing prioritized tracts against the state baseline
- **Drafted grant board justification memo**

### Extensions Beyond the Base Dataset

| Question | What to add |
|---|---|
| *"Real road drive time on rural highways instead of straight-line kilometers"* | Google Maps Routes API (implemented in [`agent/routes_tool.py`](../agent/routes_tool.py)) |
| *"Actual cellular carrier tower coverage polygons"* | Public FCC mobile coverage or state broadband award datasets (check [BYOD license rules](bqml-and-data.md#bringing-your-own-data-byod-licensing-rules)) |
| *"Save and compare three competing grant budget scenarios across sessions"* | Firestore, Cloud SQL, or AlloyDB scenario persistence |
| *"Verify anchor-institution site readiness for a community kiosk"* | Check nearby public libraries, FQHCs, and transit/walkability constraints to draft an operational checklist |

---

## Judging Rubric

Judges score submissions asynchronously from the four submitted artifacts (repo, Google Skills project link, pitch deck, and <=3-minute live demo video) against your chosen state and track:

| Dimension | Weight | What judges look for |
|---|---:|---|
| **Impact & insight** | 30 | Would a state broadband or rural-health planner actually defend this allocation to a grant board? |
| **Technical execution** | 30 | Does the deployed ADK agent work end to end, using MCP, a custom tool, and genuine `CREATE MODEL` + `ML.EXPLAIN_PREDICT`? |
| **Rigor & judgment** | 25 | Avoided target leakage and BSL collinearity, stated empirical vs. modeled data honestly, and reported quantitative `audit_*` Equity Audit findings? |
| **Craft & communication** | 15 | Does the <=3-minute video show a crisp live run, and is the interface choice defended? |
| **Bonus: range** | **+10** | Thoughtful extensions (budget optimization, BYOD layers, multi-agent workflows, multi-platform apps) |

### Rigor & Judgment Checklist

1. **Data provenance honesty:** CDC PLACES checkup rates, ACS internet/device counts, and CMS NPPES Type-2 facilities are empirical public records; `fcc_broadband_coverage_by_tract` is modeled from FCC BDC benchmarks.
2. **Validation & leakage discipline:** Show `ML.EVALUATE` metrics (`R^2 = 1.00` indicates target leakage, not success) and drop collinear `satellite_only_bsl_count`.
3. **Bias handling:** Exclude `audit_*` columns from `CREATE MODEL`, run the post-output Equity Audit, and report exact numbers vs. state baseline.
4. **Domain judgment:** Acknowledge what virtual care cannot solve (e.g., inpatient emergency care after a rural hospital closure in zero-vehicle, offline tracts).

---

## Lane Reading Guide & Getting Help

| If you are... | Read first | Reference next |
|---|---|---|
| **Everyone** | [Core Concepts](#core-concepts) · [Three Tracks](#three-tracks-one-architecture) · [States](bqml-and-data.md#pre-staged-states-6-state-starter-pack) | [`docs/architecture.md`](architecture.md) |
| **Data lane** | [Step 4: Load Data](getting-started.md#step-4-load-the-data) · [`docs/bqml-and-data.md`](bqml-and-data.md) | Notebook Section 13 |
| **Agent lane** | [`docs/architecture.md`](architecture.md) · [`agent/README.md`](../agent/README.md) | [What You're Building](#what-youre-building) |
| **Front end lane** | [Front end lane](getting-started.md#front-end-lane-2-people) · [`web/README.md`](../web/README.md) | [`ios/README.md`](../ios/README.md) · [`android/README.md`](../android/README.md) |
| **Story lane** | [Output Artifact](#output-artifact-the-intervention-allocation-plan) · [Judging Rubric](#judging-rubric) | [Data Provenance](bqml-and-data.md#empirical-vs-modeled-provenance) |

**Need help?** Ask your **Table Captain** or **ROI facilitator** / event Discord. For dataset issues, run **Section 14 (Diagnostic summary)** in [`notebooks/c_telehealth_01_load_explore.ipynb`](../notebooks/c_telehealth_01_load_explore.ipynb) and share the output.
