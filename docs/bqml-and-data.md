# Data, BigQuery ML Pipeline & Equity Audit

## Pre-Staged States (6-State Starter Pack)

Every state pairs **five rural high-need counties** with **one urban comparator county** (`18` urban tracts per state):

| State | `FIPS` | Rural counties + *Urban comparator* | Tracts (`Rural` + `Urban`) | Unserved BSLs (`<25/3`) | No home internet | Active facilities (Safety-net) | 10-yr closures |
|---|---|---|---:|---:|---:|---:|---:|
| **MS** *(default)* | `28` | Leflore, Coahoma, Bolivar, Washington, Sunflower + *Hinds* | 65 (`47` + `18`) | 21.3% | 14.7% | 90 (`54`) | 18 |
| **AL** | `01` | Dallas, Wilcox, Perry, Lowndes, Sumter + *Jefferson* | 43 (`25` + `18`) | 15.6% | 10.4% | 89 (`53`) | 3 |
| **GA** | `13` | Dougherty, Terrell, Crisp, Ware, Emanuel + *Fulton* | 57 (`39` + `18`) | 20.6% | 12.9% | 90 (`54`) | 2 |
| **TX** | `48` | Hidalgo, Starr, Zavala, Cherokee, Nacogdoches + *Dallas* | 72 (`54` + `18`) | 19.0% | 11.0% | 90 (`54`) | 6 |
| **CA** | `06` | Madera, Merced, Fresno, Imperial, Shasta + *Santa Clara* | 101 (`83` + `18`) | 19.0% | 6.4% | 90 (`54`) | 6 |
| **NY** | `36` | Niagara, Chautauqua, St. Lawrence, Franklin, Delaware + *Bronx* | 90 (`72` + `18`) | 19.7% | 9.2% | 90 (`54`) | 3 |

Key signals to watch:
1. **Leading-zero FIPS (`AL` = `01`, `CA` = `06`):** Keep `census_tract_geoid` (11 chars) and `county_fips` (5 chars) as `STRING` everywhere so leading zeros are never stripped.
2. **Closure shock vs. urban-rural spread:** Mississippi (`MS`) carries **18** documented 10-year facility closures across the Delta, making it ideal for the post-closure track. California (`CA`, `101` tracts) and New York (`NY`, `90` tracts) offer the largest tract counts and sharp rural-vs-urban contrasts (*Imperial/Madera* vs. *Santa Clara*, or *St. Lawrence* vs. *Bronx*).

---

## Core BigQuery Tables & Data Provenance

Five validated tables live in `<project>.a4i_telehealth` (or `a4i_telehealth_<state>` for multi-state deployments):

| Table | Grain | Loaded rows (`MS` default) | 6-state pack total | Provenance summary |
|---|---|---:|---:|---|
| `cdc_tract_health_utilization` | 1 row / census tract | 65 | 428 | **100% real empirical** CDC PLACES (`cwsq-ngmh`) checkup gap & chronic burden |
| `acs_income_and_device_ownership` | 1 row / census tract | 65 | 428 | **Real public** US Census ACS internet, cellular-only, device, vehicle, poverty & `audit_*` shares |
| `fcc_broadband_coverage_by_tract` | 1 row / census tract | 65 | 428 | **Modeled** BSL speed-tier counts calibrated to FCC BDC & ACS baselines |
| `active_health_facilities_registry` | 1 row / organization | 90 | 539 | **Real public organizations only** (CMS NPPES Type-2 clinics + HRSA HPSA scores) |
| `historical_facility_closures_10yr` | 1 row / closure event | 18 | 38 | **Real public organizations only** (UNC Sheps Center rural hospital closures & deactivated Type-2 clinics) |

### Empirical vs. Modeled Provenance

- **Health utilization is 100% empirical.** CDC PLACES (`cwsq-ngmh`) provides census-tract routine checkup rates (`routine_checkup_within_1yr_pct`) centered against each state's baseline (`checkup_gap_pct_pts`), plus uninsurance, diabetes, hypertension, and disability. Older rural tracts with high chronic disease often report steady annual checkups despite losing nearby hospitals, making preventive checkup shortfall and chronic-care travel burden distinct dimensions.
- **Broadband location counts are modeled.** `fcc_broadband_coverage_by_tract` is calibrated to FCC Broadband Data Collection benchmarks — state this plainly rather than presenting BSL counts as raw FCC fabric filings.
- **Facilities are strictly organizational** (`entity_type_code = 2`), so zero individual clinicians or private home addresses appear anywhere.

---

## BigQuery ML Pipeline (Section 13 Compliant)

All model training lives in BigQuery ML SQL (no local Python training loop) and uses a **deterministic stratified 80/20 `CUSTOM` split** (`is_eval` partitioned by `rural_urban_context` via `FARM_FINGERPRINT(census_tract_geoid)`) so `ML.EVALUATE` reports true held-out validation metrics even on 43–101 tract state datasets where `AUTO_SPLIT` skips splitting.

Why BigQuery ML is central:
- Because `checkup_gap_pct_pts` is real empirical CDC PLACES surveillance data, valid models achieve a realistic, imperfect fit (`R^2` well under `1.0`) with genuine residuals worth analyzing.
- `LINEAR_REG` or `BOOSTED_TREE_REGRESSOR` with `ENABLE_GLOBAL_EXPLAIN = TRUE` lets the agent call `ML.EXPLAIN_PREDICT` live during a conversation to return per-tract `top_k_features` attributions.

### SQL & Training Scripts

- **[`sql/bqml_pipeline.sql`](../sql/bqml_pipeline.sql)** — Canonical parameterized Section 13 template defining `v_tract_training_features` (9 leakage-free, collinearity-free, race-free features + `is_eval`) and the production model `checkup_gap_model` (`LINEAR_REG`, `l2_reg = 0.1`, `enable_global_explain = TRUE`). Run across all 6 states via:
  ```bash
  bash scripts/load_all_states.sh --with-bqml
  ```
- **[`sql/01_training_view.sql`](../sql/01_training_view.sql)** & **[`sql/02_train_and_evaluate.sql`](../sql/02_train_and_evaluate.sql)** — Standalone step-by-step equivalents aligned 1:1 with `bqml_pipeline.sql`, plus split-balance check, `ML.FEATURE_INFO` hygiene verification, `ML.EVALUATE`, `ML.GLOBAL_EXPLAIN`, `ML.EXPLAIN_PREDICT`, and side-by-side Top-15 vs. Statewide Baseline Equity Audit SQL.
- **[`sql/03_candidate_models.sql`](../sql/03_candidate_models.sql)** — Benchmarks three candidate model families on the **exact same 80/20 stratified holdout**:
  1. `checkup_gap_model` — Ridge `LINEAR_REG` (`l2_reg = 0.1`, **production**)
  2. `checkup_gap_model_elastic` — Elastic Net `LINEAR_REG` (`l1_reg = 0.1`, `l2_reg = 0.1`)
  3. `checkup_gap_model_boosted_tree` — Shallow regularized `BOOSTED_TREE_REGRESSOR` (`max_tree_depth = 2`, `subsample = 0.8`, `l2_reg = 1.0`, `min_tree_child_weight = 3`, `max_iterations = 20`, `early_stop = FALSE`)

  Run for one state (`MS` default) or across all 6 states:
  ```bash
  bash scripts/train_candidates.sh MS               # benchmark one state & print RMSE leaderboard
  bash scripts/load_all_states.sh --with-candidates # load + benchmark all 6 states
  ```
  Both [`web/src/queries.mjs`](../web/src/queries.mjs) (`bqml.candidateModels`) and [`agent/bq_tools.py`](../agent/bq_tools.py) (`get_model_evaluation().candidate_models`) auto-detect trained candidate models and surface their side-by-side held-out metrics.

### Verified Section 13 Hygiene Rules

1. **No target leakage:** Exclude `routine_checkup_within_1yr_pct` and `state_mean_checkup_pct` (they define `checkup_gap_pct_pts` algebraically and cause trivial `R^2 = 1.0` leakage).
2. **No BSL collinearity:** Exclude `satellite_only_bsl_count` (exact duplicate of `unserved_bsl_under_25_3_count` on every row, which splits `ML.EXPLAIN_PREDICT` weights arbitrarily).
3. **No demographic features in training:** Exclude `audit_black_share`, `audit_hispanic_share`, `audit_asian_share`, `audit_indigenous_share`, and `audit_white_share` from `CREATE MODEL`. Verified programmatically via `ML.FEATURE_INFO` in both `web/src/queries.mjs` and `agent/bq_tools.py`.

See Section 13 of [`notebooks/c_telehealth_01_load_explore.ipynb`](../notebooks/c_telehealth_01_load_explore.ipynb) for full rationale and exploratory cells.

---

## Post-Output Equity Audit

Never train on `audit_*` demographic columns. Instead, audit the allocation outcome afterward:

1. Generate your top-priority tracts and matched interventions for your state.
2. Join those tracts back to `acs_income_and_device_ownership` (`audit_*` columns, `poverty_rate`, `no_vehicle_rate`, and `fcc_broadband_coverage_by_tract.rural_urban_context`).
3. Compare against the full state baseline: **did an uncalibrated score funnel every dollar into dense urban tracts while stranding rural hospital-closure tracts, or vice versa?** Report the exact numbers in your deck and demo.

---

## Bringing Your Own Data (BYOD) Licensing Rules

**Augment, do not replace.** Any external dataset loaded into BigQuery must pass all six licensing rules:

| Rule | Why |
|---|---|
| ❌ No **NonCommercial** (`CC BY-NC`) | Winning projects are promoted commercially |
| ❌ No **NoDerivatives** (`CC BY-ND`) | Derived modeling and outputs are required |
| ❌ No **Share-Alike** (`ODbL`, `CC BY-SA`) | Encumbers the team's work |
| ❌ No **individual-level personal data (PII)** | Aggregate public statistics and organizational facilities only |
| ❌ No **unstated license** | Unlicensed web tables cannot be redistributed |
| ✅ **Public domain, CC0, US Government works** | Safe |

> **Common license trap:** Anything derived from **OpenStreetMap** carries the `ODbL` share-alike license, and proprietary ISP speed-test / coverage datasets are almost always NonCommercial or all-rights-reserved. Verify the license before loading.
