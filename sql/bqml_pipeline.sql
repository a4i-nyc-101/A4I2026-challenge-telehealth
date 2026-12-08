-- A4I 2026 Digital Connectivity & Telehealth Access Equity
-- Canonical Section 13 leakage-free, collinearity-free, race-free BigQuery ML
-- feature view & production model DDL (aligned with notebooks/c_telehealth_01_load_explore.ipynb).
--
-- Used by `scripts/load_all_states.sh --with-bqml` across all state datasets
-- (`a4i_telehealth_<state>`), and matched 1:1 by `sql/01_training_view.sql`,
-- `sql/02_train_and_evaluate.sql`, and `sql/03_candidate_models.sql`.
--
-- Replace `${PROJECT}` and `${DATASET}` (e.g. `my-gcp-project` and `a4i_telehealth_ms`).
--
-- Deliberately excluded (Section 13 hygiene rules):
--   1. routine_checkup_within_1yr_pct & state_mean_checkup_pct (algebraic target leakage -> R^2 = 1.0)
--   2. satellite_only_bsl_count (100% collinear with unserved_bsl_under_25_3_count)
--   3. audit_* demographic shares (strictly reserved for post-output Equity Audit)
--
-- Validation split:
--   `is_eval` defines a deterministic 80/20 train/validation split stratified by
--   `rural_urban_context` (BQML's default AUTO_SPLIT skips holding out a validation
--   set when rows < 500). BQML automatically excludes `data_split_col` from model features.

CREATE OR REPLACE VIEW `${PROJECT}.${DATASET}.v_tract_training_features` AS
WITH clinic_dist AS (
  SELECT
    a.census_tract_geoid,
    ROUND(MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom)) / 1000.0, 2)
      AS nearest_active_clinic_km,
    ROUND(
      MIN(IF(f.is_statutory_safety_net_clinic,
             ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom), NULL)) / 1000.0,
      2
    ) AS nearest_safety_net_km
  FROM `${PROJECT}.${DATASET}.acs_income_and_device_ownership` AS a
  INNER JOIN `${PROJECT}.${DATASET}.active_health_facilities_registry` AS f
    ON a.state_code = f.state_code
  GROUP BY 1
)
SELECT
  u.census_tract_geoid,
  u.state_code,
  MOD(
    ROW_NUMBER() OVER (
      PARTITION BY b.rural_urban_context
      ORDER BY FARM_FINGERPRINT(u.census_tract_geoid)
    ),
    5
  ) = 0 AS is_eval,
  b.rural_urban_context,
  u.checkup_gap_pct_pts,
  ROUND(SAFE_DIVIDE(b.unserved_bsl_under_25_3_count, b.total_bsl_locations), 4) AS unserved_bsl_share,
  ROUND(SAFE_DIVIDE(a.hh_no_internet_access_count, a.total_households), 4) AS no_internet_share,
  ROUND(SAFE_DIVIDE(a.hh_cellular_data_only_count, a.total_households), 4) AS cellular_only_share,
  ROUND(SAFE_DIVIDE(a.hh_no_computing_device_count, a.total_households), 4) AS no_device_share,
  ROUND(SAFE_DIVIDE(a.hh_no_vehicle_count, a.total_households), 4) AS no_vehicle_share,
  a.poverty_rate,
  u.uninsured_adults_pct,
  d.nearest_safety_net_km
FROM `${PROJECT}.${DATASET}.cdc_tract_health_utilization` AS u
INNER JOIN `${PROJECT}.${DATASET}.acs_income_and_device_ownership` AS a USING (census_tract_geoid)
INNER JOIN `${PROJECT}.${DATASET}.fcc_broadband_coverage_by_tract` AS b USING (census_tract_geoid)
INNER JOIN clinic_dist AS d USING (census_tract_geoid);

CREATE OR REPLACE MODEL `${PROJECT}.${DATASET}.checkup_gap_model`
OPTIONS (
  model_type = 'LINEAR_REG',
  input_label_cols = ['checkup_gap_pct_pts'],
  l2_reg = 0.1,
  data_split_method = 'CUSTOM',
  data_split_col = 'is_eval',
  enable_global_explain = TRUE
) AS
SELECT * EXCEPT (census_tract_geoid, state_code)
FROM `${PROJECT}.${DATASET}.v_tract_training_features`;
