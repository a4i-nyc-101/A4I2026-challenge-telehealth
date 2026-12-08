-- Candidate Model Benchmark (Section 13 "Going Further: Compare model families honestly")
--
-- Trains three leakage-free BigQuery ML candidates on the EXACT same deterministic
-- stratified 80/20 `CUSTOM` split (`is_eval` in `v_tract_training_features`) so held-out
-- `ML.EVALUATE` metrics (MAE, RMSE, R^2, explained variance) are directly comparable:
--
--   1. checkup_gap_model              : Ridge LINEAR_REG (l2_reg = 0.1) — Production model
--   2. checkup_gap_model_elastic      : Elastic Net LINEAR_REG (l1_reg = 0.1, l2_reg = 0.1)
--   3. checkup_gap_model_boosted_tree : Shallow regularized BOOSTED_TREE_REGRESSOR
--                                       (max_tree_depth = 2, subsample = 0.8, l2_reg = 1.0,
--                                        min_tree_child_weight = 3, max_iterations = 20,
--                                        early_stop = FALSE for an unpeeked holdout comparison)
--
-- Prerequisite: `v_tract_training_features` exists (via `sql/bqml_pipeline.sql` or `sql/01_training_view.sql`).
-- Run via `bash scripts/train_candidates.sh <STATE>` or replace `${PROJECT}` and `${DATASET}` manually.

-- Candidate 1 (Production): Ridge Linear Regression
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

-- Candidate 2: Elastic Net Linear Regression (adds L1 sparsity to test correlated feature pruning)
CREATE OR REPLACE MODEL `${PROJECT}.${DATASET}.checkup_gap_model_elastic`
OPTIONS (
  model_type = 'LINEAR_REG',
  input_label_cols = ['checkup_gap_pct_pts'],
  l1_reg = 0.1,
  l2_reg = 0.1,
  data_split_method = 'CUSTOM',
  data_split_col = 'is_eval',
  enable_global_explain = TRUE
) AS
SELECT * EXCEPT (census_tract_geoid, state_code)
FROM `${PROJECT}.${DATASET}.v_tract_training_features`;

-- Candidate 3: Shallow Regularized Boosted Tree Regressor (tests nonlinear barrier interactions)
CREATE OR REPLACE MODEL `${PROJECT}.${DATASET}.checkup_gap_model_boosted_tree`
OPTIONS (
  model_type = 'BOOSTED_TREE_REGRESSOR',
  input_label_cols = ['checkup_gap_pct_pts'],
  max_tree_depth = 2,
  subsample = 0.8,
  l2_reg = 1.0,
  min_tree_child_weight = 3,
  max_iterations = 20,
  learn_rate = 0.1,
  early_stop = FALSE,
  data_split_method = 'CUSTOM',
  data_split_col = 'is_eval',
  enable_global_explain = TRUE
) AS
SELECT * EXCEPT (census_tract_geoid, state_code)
FROM `${PROJECT}.${DATASET}.v_tract_training_features`;

-- Side-by-side held-out validation leaderboard on the exact same stratified 20% `is_eval` holdout.
SELECT
  'checkup_gap_model' AS model_name,
  'LINEAR_REG (Ridge L2=0.1 — Production)' AS family,
  ROUND(mean_absolute_error, 3) AS mae,
  ROUND(SQRT(mean_squared_error), 3) AS rmse,
  ROUND(r2_score, 3) AS r2_score,
  ROUND(explained_variance, 3) AS explained_variance
FROM ML.EVALUATE(MODEL `${PROJECT}.${DATASET}.checkup_gap_model`)
UNION ALL
SELECT
  'checkup_gap_model_elastic' AS model_name,
  'LINEAR_REG (Elastic Net L1=0.1, L2=0.1)' AS family,
  ROUND(mean_absolute_error, 3) AS mae,
  ROUND(SQRT(mean_squared_error), 3) AS rmse,
  ROUND(r2_score, 3) AS r2_score,
  ROUND(explained_variance, 3) AS explained_variance
FROM ML.EVALUATE(MODEL `${PROJECT}.${DATASET}.checkup_gap_model_elastic`)
UNION ALL
SELECT
  'checkup_gap_model_boosted_tree' AS model_name,
  'BOOSTED_TREE_REGRESSOR (depth=2, sub=0.8, L2=1.0)' AS family,
  ROUND(mean_absolute_error, 3) AS mae,
  ROUND(SQRT(mean_squared_error), 3) AS rmse,
  ROUND(r2_score, 3) AS r2_score,
  ROUND(explained_variance, 3) AS explained_variance
FROM ML.EVALUATE(MODEL `${PROJECT}.${DATASET}.checkup_gap_model_boosted_tree`)
ORDER BY rmse ASC;
