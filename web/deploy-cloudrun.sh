#!/usr/bin/env bash
# Deploy the Digital Connectivity & Telehealth Access Equity web app to Google Cloud Run.
#
# Usage:
#   bash deploy-cloudrun.sh                        # defaults to MS + auto-expanded states
#   DEFAULT_STATE=NY bash deploy-cloudrun.sh       # start on New York
#   ENABLED_STATES=MS bash deploy-cloudrun.sh      # lock deployment to Mississippi only
#
set -euo pipefail

PROJECT_ID="${GCP_PROJECT:-qwiklabs-gcp-00-1dc41a6f5026}"
REGION="${CLOUD_RUN_REGION:-us-central1}"
SERVICE_NAME="${CLOUD_RUN_SERVICE:-a4i-telehealth-viz}"
DEFAULT_STATE="${DEFAULT_STATE:-MS}"
ENABLED_STATES="${ENABLED_STATES:-}"
DATASET_PREFIX="${A4I_DATASET_PREFIX:-a4i_telehealth}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Deploying ${SERVICE_NAME} to Cloud Run..."
echo "  Project       : ${PROJECT_ID}"
echo "  Region        : ${REGION}"
echo "  Default state : ${DEFAULT_STATE}"
echo "  Enabled states: ${ENABLED_STATES:-<all discovered ${DATASET_PREFIX}_* datasets>}"
echo

ENV_VARS="GCP_PROJECT=${PROJECT_ID},DEFAULT_STATE=${DEFAULT_STATE},A4I_DATASET_PREFIX=${DATASET_PREFIX},A4I_LOCATION=US"
if [[ -n "${ENABLED_STATES}" ]]; then
  ENV_VARS="${ENV_VARS},ENABLED_STATES=${ENABLED_STATES}"
fi

GCLOUD_BIN="${GCLOUD_BIN:-gcloud}"

"${GCLOUD_BIN}" run deploy "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --source="${SCRIPT_DIR}" \
  --allow-unauthenticated \
  --quiet \
  --port=8080 \
  --memory=512Mi \
  --cpu=1 \
  --min-instances=0 \
  --max-instances=5 \
  --set-env-vars="${ENV_VARS}"
