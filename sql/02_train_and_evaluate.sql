-- Replace YOUR_PROJECT with your Google Cloud project ID.
CREATE OR REPLACE MODEL `YOUR_PROJECT.a4i_telehealth.checkup_gap_model`
OPTIONS (
  model_type = 'LINEAR_REG',
  input_label_cols = ['checkup_gap_pct_pts'],
  enable_global_explain = TRUE,
  data_split_method = 'AUTO_SPLIT',
  data_split_eval_fraction = 0.20
) AS
SELECT * EXCEPT (census_tract_geoid, state_code)
FROM `YOUR_PROJECT.a4i_telehealth.v_tract_training_features`;

-- Review metrics. R^2 = 1.0 is a leakage warning.
SELECT *
FROM ML.EVALUATE(MODEL `YOUR_PROJECT.a4i_telehealth.checkup_gap_model`);

-- Example per-tract local explanations.
SELECT
  census_tract_geoid,
  rural_urban_context,
  ROUND(checkup_gap_pct_pts, 2) AS actual_gap_pts,
  ROUND(predicted_checkup_gap_pct_pts, 2) AS predicted_gap_pts,
  top_feature_attributions
FROM ML.EXPLAIN_PREDICT(
  MODEL `YOUR_PROJECT.a4i_telehealth.checkup_gap_model`,
  (SELECT * FROM `YOUR_PROJECT.a4i_telehealth.v_tract_training_features`),
  STRUCT(5 AS top_k_features)
)
ORDER BY predicted_checkup_gap_pct_pts DESC
LIMIT 20;

-- Post-output equity audit only. Never use audit_* fields in model training.
SELECT
  COUNT(*) AS prioritized_tracts,
  AVG(a.audit_black_share) AS avg_black_share,
  AVG(a.audit_hispanic_share) AS avg_hispanic_share,
  AVG(a.audit_asian_share) AS avg_asian_share,
  AVG(a.audit_indigenous_share) AS avg_indigenous_share,
  AVG(a.audit_white_share) AS avg_white_share
FROM `YOUR_PROJECT.a4i_telehealth.acs_income_and_device_ownership` a
JOIN (
  SELECT census_tract_geoid
  FROM ML.PREDICT(
    MODEL `YOUR_PROJECT.a4i_telehealth.checkup_gap_model`,
    (SELECT * FROM `YOUR_PROJECT.a4i_telehealth.v_tract_training_features`)
  )
  ORDER BY predicted_checkup_gap_pct_pts DESC
  LIMIT 15
) p USING (census_tract_geoid);
