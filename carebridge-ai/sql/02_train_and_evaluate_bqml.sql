-- 02_train_and_evaluate_bqml.sql
-- BigQuery ML LINEAR_REG model training, evaluation, and linear weight inspection.
-- Replace `YOUR_GCP_PROJECT_ID` with your Google Cloud project ID before executing.
--
-- Observed evaluation metrics on the 65-tract, 6-county Mississippi dataset:
--   Mean Absolute Error (MAE): ~1.0148 percentage points
--   R-squared (R^2):           ~0.3928

CREATE OR REPLACE MODEL `YOUR_GCP_PROJECT_ID.a4i_telehealth.checkup_gap_model_v2`
OPTIONS (
  model_type = 'LINEAR_REG',
  input_label_cols = ['checkup_gap_pct_pts'],
  enable_global_explain = TRUE
) AS
SELECT * EXCEPT (census_tract_geoid, state_code)
FROM `YOUR_GCP_PROJECT_ID.a4i_telehealth.v_tract_training_features`;

-- Evaluate model accuracy and verify absence of R^2 = 1.0 target leakage
SELECT *
FROM ML.EVALUATE(MODEL `YOUR_GCP_PROJECT_ID.a4i_telehealth.checkup_gap_model_v2`);

-- Inspect learned linear weights (observational associations, not causal effects)
SELECT *
FROM ML.WEIGHTS(MODEL `YOUR_GCP_PROJECT_ID.a4i_telehealth.checkup_gap_model_v2`);
