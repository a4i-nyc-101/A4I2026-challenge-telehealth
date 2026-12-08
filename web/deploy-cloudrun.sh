#!/usr/bin/env bash
# Deploy the Digital Connectivity & Telehealth Access Equity web app to Google Cloud Run.
#
# Usage:
#   bash deploy-cloudrun.sh                        # defaults to MS + auto-expanded states
#   DEFAULT_STATE=NY bash deploy-cloudrun.sh       # start on New York
#   ENABLED_STATES=MS bash deploy-cloudrun.sh      # lock deployment to Mississippi only
#
set -euo pipefail

PROJECT_ID="${GCP_PROJECT:-$(gcloud config get-value project 2>/dev/null || echo '')}"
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

GCLOUD_BIN="${GCLOUD_BIN:-gcloud}"

# Auto-discover the restricted Maps JS API key in the GCP project if GOOGLE_MAPS_API_KEY is unset
if [[ -z "${GOOGLE_MAPS_API_KEY:-}" && -n "${PROJECT_ID}" ]]; then
  KEY_NAME="$("${GCLOUD_BIN}" services api-keys list \
    --project="${PROJECT_ID}" \
    --filter="displayName=a4i-telehealth-viz-maps-js" \
    --format="value(name)" 2>/dev/null | head -n 1 || true)"
  if [[ -n "${KEY_NAME}" ]]; then
    GOOGLE_MAPS_API_KEY="$("${GCLOUD_BIN}" services api-keys get-key-string "${KEY_NAME}" \
      --project="${PROJECT_ID}" \
      --format="value(keyString)" 2>/dev/null || true)"
  fi
fi

MAP_JS_SECRET="${MAP_JS_API_KEY_SECRET:-projects/${PROJECT_ID}/secrets/MAP_JS_API_KEY:latest}"
ROUTES_SECRET="${GOOGLE_MAPS_API_KEY_SECRET:-projects/${PROJECT_ID}/secrets/GOOGLE_MAPS_API_KEY:latest}"

ENV_VARS="GCP_PROJECT=${PROJECT_ID},DEFAULT_STATE=${DEFAULT_STATE},A4I_DATASET_PREFIX=${DATASET_PREFIX},A4I_LOCATION=US"
if [[ -n "${ENABLED_STATES}" ]]; then
  ENV_VARS="${ENV_VARS},ENABLED_STATES=${ENABLED_STATES}"
fi
if [[ -n "${AGENT_API_URL:-}" ]]; then
  ENV_VARS="${ENV_VARS},AGENT_API_URL=${AGENT_API_URL}"
fi
if [[ -n "${AGENT_APP_NAME:-}" ]]; then
  ENV_VARS="${ENV_VARS},AGENT_APP_NAME=${AGENT_APP_NAME}"
fi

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
  --set-env-vars="${ENV_VARS}" \
  --set-secrets="MAP_JS_API_KEY=${MAP_JS_SECRET},GOOGLE_MAPS_API_KEY=${ROUTES_SECRET}"
