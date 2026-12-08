#!/usr/bin/env bash
#
# Multi-state BigQuery loader + optional BQML trainer (Bash 3.2+ / macOS & Cloud Shell compatible).
# Stages the 5 GeoParquet files once and populates `a4i_telehealth_<state>` datasets
# for all 6 starter states (MS, AL, GA, TX, CA, NY).
#
# Usage:
#   bash scripts/load_all_states.sh                   # load all 6 state datasets
#   bash scripts/load_all_states.sh --with-bqml       # load + train production checkup_gap_model (6x)
#   bash scripts/load_all_states.sh --with-candidates # load + train all 3 candidate models (6x)
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
DATA_DIR="${REPO_ROOT}/data"
SQL_TEMPLATE="${REPO_ROOT}/sql/bqml_pipeline.sql"
CANDIDATE_TEMPLATE="${REPO_ROOT}/sql/03_candidate_models.sql"

BQ_BIN="${BQ_BIN:-bq}"
GCLOUD_BIN="${GCLOUD_BIN:-gcloud}"
LOCATION="${A4I_LOCATION:-US}"
DATASET_PREFIX="${A4I_DATASET_PREFIX:-a4i_telehealth}"
PROJECT_ID="${GCP_PROJECT:-$(${GCLOUD_BIN} config get-value project 2>/dev/null || true)}"

if [[ -z "${PROJECT_ID}" || "${PROJECT_ID}" == "(unset)" ]]; then
  echo "ERROR: Set GCP_PROJECT or run 'gcloud config set project YOUR_PROJECT_ID'." >&2
  exit 1
fi

WITH_BQML=0
WITH_CANDIDATES=0
for arg in "$@"; do
  case "${arg}" in
    --with-bqml) WITH_BQML=1 ;;
    --with-candidates) WITH_BQML=1; WITH_CANDIDATES=1 ;;
  esac
done

STATES="MS:ms AL:al GA:ga TX:tx CA:ca NY:ny"
STAGE_DS="${DATASET_PREFIX}_ms"

echo "Project : ${PROJECT_ID} (${LOCATION})"
echo "Prefix  : ${DATASET_PREFIX}_<state>"
echo

for pair in ${STATES}; do
  st="${pair##*:}"
  ds="${DATASET_PREFIX}_${st}"
  "${BQ_BIN}" --project_id="${PROJECT_ID}" --location="${LOCATION}" mk --dataset --force "${PROJECT_ID}:${ds}" >/dev/null 2>&1 || \
    "${BQ_BIN}" --project_id="${PROJECT_ID}" show --dataset --format=none "${PROJECT_ID}:${ds}" >/dev/null
  echo "Dataset ready: ${PROJECT_ID}.${ds}"
done

for tbl in cdc_tract_health_utilization acs_income_and_device_ownership fcc_broadband_coverage_by_tract active_health_facilities_registry historical_facility_closures_10yr; do
  echo "Staging ${tbl}..."
  "${BQ_BIN}" --project_id="${PROJECT_ID}" --location="${LOCATION}" load \
    --source_format=PARQUET --replace \
    "${STAGE_DS}._raw_${tbl}" "${DATA_DIR}/${tbl}.parquet" >/dev/null
done

SQL=""
for pair in ${STATES}; do
  ST="${pair%%:*}"
  st="${pair##*:}"
  DS="${DATASET_PREFIX}_${st}"
  SQL="${SQL}
CREATE OR REPLACE TABLE \`${PROJECT_ID}.${DS}.cdc_tract_health_utilization\` AS
SELECT * REPLACE (LPAD(census_tract_geoid, 11, '0') AS census_tract_geoid)
FROM \`${PROJECT_ID}.${STAGE_DS}._raw_cdc_tract_health_utilization\` WHERE state_code = '${ST}';

CREATE OR REPLACE TABLE \`${PROJECT_ID}.${DS}.acs_income_and_device_ownership\` AS
SELECT * REPLACE (LPAD(census_tract_geoid, 11, '0') AS census_tract_geoid, LPAD(county_fips, 5, '0') AS county_fips)
FROM \`${PROJECT_ID}.${STAGE_DS}._raw_acs_income_and_device_ownership\` WHERE state_code = '${ST}';

CREATE OR REPLACE TABLE \`${PROJECT_ID}.${DS}.fcc_broadband_coverage_by_tract\` AS
SELECT * REPLACE (LPAD(census_tract_geoid, 11, '0') AS census_tract_geoid, LPAD(county_fips, 5, '0') AS county_fips)
FROM \`${PROJECT_ID}.${STAGE_DS}._raw_fcc_broadband_coverage_by_tract\` WHERE state_code = '${ST}';

CREATE OR REPLACE TABLE \`${PROJECT_ID}.${DS}.active_health_facilities_registry\` AS
SELECT * REPLACE (LPAD(facility_npi, 10, '0') AS facility_npi, LPAD(zip_code, 5, '0') AS zip_code)
FROM \`${PROJECT_ID}.${STAGE_DS}._raw_active_health_facilities_registry\` WHERE state_code = '${ST}';

CREATE OR REPLACE TABLE \`${PROJECT_ID}.${DS}.historical_facility_closures_10yr\` AS
SELECT * REPLACE (LPAD(npi, 10, '0') AS npi)
FROM \`${PROJECT_ID}.${STAGE_DS}._raw_historical_facility_closures_10yr\` WHERE state_code = '${ST}';
"
done

for tbl in cdc_tract_health_utilization acs_income_and_device_ownership fcc_broadband_coverage_by_tract active_health_facilities_registry historical_facility_closures_10yr; do
  SQL="${SQL}
DROP TABLE IF EXISTS \`${PROJECT_ID}.${STAGE_DS}._raw_${tbl}\`;"
done

printf '%s\n' "${SQL}" | "${BQ_BIN}" --project_id="${PROJECT_ID}" --location="${LOCATION}" query --use_legacy_sql=false --format=none
echo "Populated all 6 state datasets."

if [[ "${WITH_BQML}" -eq 1 ]]; then
  echo "Training leakage-free BigQuery ML models across all 6 datasets..."
  BQML_SQL=""
  for pair in ${STATES}; do
    st="${pair##*:}"
    ds="${DATASET_PREFIX}_${st}"
    BQML_SQL="${BQML_SQL}$(sed -e "s/\${PROJECT}/${PROJECT_ID}/g" -e "s/\${DATASET}/${ds}/g" "${SQL_TEMPLATE}")"$'\n'
  done
  printf '%s\n' "${BQML_SQL}" | "${BQ_BIN}" --project_id="${PROJECT_ID}" --location="${LOCATION}" query --use_legacy_sql=false --format=none
  echo "All 6 checkup_gap_model BQML models trained."
fi

if [[ "${WITH_CANDIDATES}" -eq 1 ]]; then
  echo "Training candidate benchmark models (Elastic Net + Boosted Tree) across all 6 datasets..."
  for pair in ${STATES}; do
    st="${pair##*:}"
    ds="${DATASET_PREFIX}_${st}"
    echo "  Benchmarking ${ds}..."
    sed -e "s/\${PROJECT}/${PROJECT_ID}/g" -e "s/\${DATASET}/${ds}/g" "${CANDIDATE_TEMPLATE}" \
      | "${BQ_BIN}" --project_id="${PROJECT_ID}" --location="${LOCATION}" query --use_legacy_sql=false --format=pretty
  done
  echo "All candidate models trained and evaluated."
fi
