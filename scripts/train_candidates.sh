#!/usr/bin/env bash
#
# Train and benchmark all 3 Section 13 BigQuery ML candidate models on the exact same
# deterministic stratified 80/20 CUSTOM split (`is_eval` in `v_tract_training_features`):
#   1. checkup_gap_model              (Ridge LINEAR_REG, l2_reg=0.1 — Production)
#   2. checkup_gap_model_elastic      (Elastic Net LINEAR_REG, l1_reg=0.1, l2_reg=0.1)
#   3. checkup_gap_model_boosted_tree (Shallow BOOSTED_TREE_REGRESSOR, depth=2, L2=1.0)
#
# Usage:
#   bash scripts/train_candidates.sh                 # benchmarks MS (`a4i_telehealth_ms`)
#   bash scripts/train_candidates.sh NY              # benchmarks NY (`a4i_telehealth_ny`)
#   BQ_DATASET=a4i_telehealth bash scripts/train_candidates.sh MS  # single-state dataset
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
VIEW_SQL="${REPO_ROOT}/sql/01_training_view.sql"
CANDIDATE_SQL="${REPO_ROOT}/sql/03_candidate_models.sql"

BQ_BIN="${BQ_BIN:-bq}"
GCLOUD_BIN="${GCLOUD_BIN:-gcloud}"
LOCATION="${A4I_LOCATION:-US}"
DATASET_PREFIX="${A4I_DATASET_PREFIX:-a4i_telehealth}"
PROJECT_ID="${GCP_PROJECT:-${GOOGLE_CLOUD_PROJECT:-$(${GCLOUD_BIN} config get-value project 2>/dev/null || true)}}"

if [[ -z "${PROJECT_ID}" || "${PROJECT_ID}" == "(unset)" ]]; then
  echo "ERROR: Set GCP_PROJECT (or GOOGLE_CLOUD_PROJECT) or run 'gcloud config set project YOUR_PROJECT_ID'." >&2
  exit 1
fi

STATE_RAW="${1:-MS}"
STATE="$(printf '%s' "${STATE_RAW}" | tr '[:lower:]' '[:upper:]' | tr -d '[:space:]')"
if [[ ! "${STATE}" =~ ^[A-Z]{2}$ ]]; then
  echo "ERROR: '${STATE_RAW}' is not a two-letter state code (e.g., MS, AL, GA, TX, CA, NY)." >&2
  exit 1
fi

STATE_LOWER="$(printf '%s' "${STATE}" | tr '[:upper:]' '[:lower:]')"
DATASET="${BQ_DATASET:-${DATASET_PREFIX}_${STATE_LOWER}}"

echo "Project  : ${PROJECT_ID} (${LOCATION})"
echo "State    : ${STATE}"
echo "Dataset  : ${DATASET}"
echo
echo "1/2  Refreshing Section 13 training view (${DATASET}.v_tract_training_features)..."
sed -e "s/\${PROJECT}/${PROJECT_ID}/g" -e "s/\${DATASET}/${DATASET}/g" "${VIEW_SQL}" \
  | "${BQ_BIN}" --project_id="${PROJECT_ID}" --location="${LOCATION}" query --use_legacy_sql=false --format=none

echo "2/2  Training 3 candidate models and evaluating on stratified 20% holdout..."
sed -e "s/\${PROJECT}/${PROJECT_ID}/g" -e "s/\${DATASET}/${DATASET}/g" "${CANDIDATE_SQL}" \
  | "${BQ_BIN}" --project_id="${PROJECT_ID}" --location="${LOCATION}" query --use_legacy_sql=false --format=pretty
