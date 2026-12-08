-- Section 13 Step B — Train, verify hygiene, evaluate, explain, and run post-output Equity Audit.
-- Aligned 1:1 with `sql/bqml_pipeline.sql` and `notebooks/c_telehealth_01_load_explore.ipynb` (Section 13).
--
-- Replace `${PROJECT}` and `${DATASET}` (e.g. `your-gcp-project` and `a4i_telehealth_ms`
-- or `a4i_telehealth`).
--
-- Note on regularization & splits:
--   Each single-state starter dataset contains 43-101 census tracts. In BigQuery ML,
--   `data_split_method = 'AUTO_SPLIT'` trains on 100% of rows when row count < 500.
--   Using `LINEAR_REG` with `l2_reg = 0.1` keeps coefficients stable on small state
--   samples while enabling both global and per-tract local feature attributions.

CREATE OR REPLACE MODEL `${PROJECT}.${DATASET}.checkup_gap_model`
OPTIONS (
  model_type = 'LINEAR_REG',
  input_label_cols = ['checkup_gap_pct_pts'],
  l2_reg = 0.1,
  enable_global_explain = TRUE
) AS
SELECT * EXCEPT (census_tract_geoid, state_code)
FROM `${PROJECT}.${DATASET}.v_tract_training_features`;

-- 1. Verify model feature hygiene (must show 9 Section 13 features, zero leakage & zero audit_* columns).
SELECT
  input AS feature_name,
  STARTS_WITH(input, 'audit_') AS is_audit_violation,
  input IN ('routine_checkup_within_1yr_pct', 'state_mean_checkup_pct', 'satellite_only_bsl_count')
    AS is_leakage_or_collinear_violation
FROM ML.FEATURE_INFO(MODEL `${PROJECT}.${DATASET}.checkup_gap_model`)
ORDER BY input;

-- 2. Review model evaluation metrics (R^2 = 1.0 is a target-leakage bug, not a win).
SELECT
  ROUND(mean_absolute_error, 3) AS mae,
  ROUND(SQRT(mean_squared_error), 3) AS rmse,
  ROUND(r2_score, 3) AS r2_score,
  ROUND(explained_variance, 3) AS explained_variance
FROM ML.EVALUATE(MODEL `${PROJECT}.${DATASET}.checkup_gap_model`);

-- 3. Global feature importance across the state.
SELECT
  feature,
  ROUND(attribution, 3) AS attribution
FROM ML.GLOBAL_EXPLAIN(MODEL `${PROJECT}.${DATASET}.checkup_gap_model`)
ORDER BY attribution DESC;

-- 4. Per-tract local feature attributions for intervention matching.
SELECT
  census_tract_geoid,
  rural_urban_context,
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

-- 5. Post-output Equity Audit (Section 13 Trap 5): compare Top-15 prioritized tracts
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
