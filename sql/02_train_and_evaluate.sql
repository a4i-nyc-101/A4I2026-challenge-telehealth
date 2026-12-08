-- Section 13 Step B — Train production model, verify hygiene, evaluate on held-out
-- stratified validation split, explain, and run post-output Equity Audit.
-- Aligned 1:1 with `sql/bqml_pipeline.sql` and `notebooks/c_telehealth_01_load_explore.ipynb` (Section 13).
--
-- Replace `${PROJECT}` and `${DATASET}` (e.g. `your-gcp-project` and `a4i_telehealth_ms`
-- or `a4i_telehealth`).
--
-- Validation split:
--   Uses `data_split_method = 'CUSTOM'` with `data_split_col = 'is_eval'` (stratified 80/20
--   by `rural_urban_context` in `v_tract_training_features`). This guarantees genuine held-out
--   evaluation metrics even on 43-101 tract state datasets where `AUTO_SPLIT` would skip splitting.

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

-- 1. Verify train/validation split counts across Rural vs. Urban Comparator strata.
SELECT
  rural_urban_context,
  COUNTIF(NOT is_eval) AS train_tracts,
  COUNTIF(is_eval) AS validation_tracts,
  COUNT(*) AS total_tracts
FROM `${PROJECT}.${DATASET}.v_tract_training_features`
GROUP BY rural_urban_context
ORDER BY rural_urban_context;

-- 2. Verify model feature hygiene (must show 9 Section 13 features, zero leakage & zero audit_* columns;
--    BQML automatically excludes `is_eval` because it is registered as `data_split_col`).
SELECT
  input AS feature_name,
  STARTS_WITH(input, 'audit_') AS is_audit_violation,
  input IN ('routine_checkup_within_1yr_pct', 'state_mean_checkup_pct', 'satellite_only_bsl_count')
    AS is_leakage_or_collinear_violation
FROM ML.FEATURE_INFO(MODEL `${PROJECT}.${DATASET}.checkup_gap_model`)
ORDER BY input;

-- 3. Review held-out validation metrics (R^2 = 1.0 is a target-leakage bug, not a win).
SELECT
  ROUND(mean_absolute_error, 3) AS mae,
  ROUND(SQRT(mean_squared_error), 3) AS rmse,
  ROUND(r2_score, 3) AS r2_score,
  ROUND(explained_variance, 3) AS explained_variance
FROM ML.EVALUATE(MODEL `${PROJECT}.${DATASET}.checkup_gap_model`);

-- 4. Global feature importance across the state.
SELECT
  feature,
  ROUND(attribution, 3) AS attribution
FROM ML.GLOBAL_EXPLAIN(MODEL `${PROJECT}.${DATASET}.checkup_gap_model`)
ORDER BY attribution DESC;

-- 5. Per-tract local feature attributions for intervention matching (all tracts scored).
SELECT
  census_tract_geoid,
  rural_urban_context,
  is_eval AS is_validation_tract,
  ROUND(checkup_gap_pct_pts, 2) AS actual_gap_pts,
  ROUND(predicted_checkup_gap_pct_pts, 2) AS predicted_gap_pts,
  top_feature_attributions
FROM ML.EXPLAIN_PREDICT(
  MODEL `${PROJECT}.${DATASET}.checkup_gap_model`,
  (SELECT * FROM `${PROJECT}.${DATASET}.v_tract_training_features`),
  STRUCT(4 AS top_k_features)
)
ORDER BY predicted_checkup_gap_pct_pts DESC
LIMIT 20;

-- 6. Post-output Equity Audit (Section 13 Trap 5): compare Top-15 prioritized tracts
--    against the full state baseline using `audit_*` demographic columns joined AFTER prediction.
WITH prioritized AS (
  SELECT census_tract_geoid
  FROM ML.PREDICT(
    MODEL `${PROJECT}.${DATASET}.checkup_gap_model`,
    (SELECT * FROM `${PROJECT}.${DATASET}.v_tract_training_features`)
  )
  ORDER BY predicted_checkup_gap_pct_pts DESC
  LIMIT 15
)
SELECT
  cohort,
  COUNT(*) AS tract_count,
  ROUND(AVG(IF(b.rural_urban_context = 'Rural', 1.0, 0.0)), 4) AS rural_share,
  ROUND(AVG(a.poverty_rate), 4) AS avg_poverty_rate,
  ROUND(AVG(a.no_vehicle_rate), 4) AS avg_no_vehicle_rate,
  ROUND(AVG(a.audit_black_share), 4) AS avg_black_share,
  ROUND(AVG(a.audit_hispanic_share), 4) AS avg_hispanic_share,
  ROUND(AVG(a.audit_asian_share), 4) AS avg_asian_share,
  ROUND(AVG(a.audit_indigenous_share), 4) AS avg_indigenous_share,
  ROUND(AVG(a.audit_white_share), 4) AS avg_white_share
FROM (
  SELECT 'Top 15 Prioritized' AS cohort, census_tract_geoid FROM prioritized
  UNION ALL
  SELECT 'State Baseline' AS cohort, census_tract_geoid
  FROM `${PROJECT}.${DATASET}.acs_income_and_device_ownership`
) AS c
INNER JOIN `${PROJECT}.${DATASET}.acs_income_and_device_ownership` AS a
  USING (census_tract_geoid)
INNER JOIN `${PROJECT}.${DATASET}.fcc_broadband_coverage_by_tract` AS b
  USING (census_tract_geoid)
GROUP BY cohort
ORDER BY cohort DESC;
