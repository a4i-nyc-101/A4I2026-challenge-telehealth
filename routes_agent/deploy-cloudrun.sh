#!/usr/bin/env bash
# Deploy the simple Routes API test ADK agent to Google Cloud Run.
#
# Usage:
#   bash routes_agent/deploy-cloudrun.sh
#
# Binds GOOGLE_MAPS_API_KEY from Google Cloud Secret Manager:
#   projects/<PROJECT_ID>/secrets/GOOGLE_MAPS_API_KEY:latest
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

PROJECT_ID="${GCP_PROJECT:-$(gcloud config get-value project 2>/dev/null || echo '')}"
REGION="${CLOUD_RUN_REGION:-us-central1}"
SERVICE_NAME="${CLOUD_RUN_SERVICE:-a4i-routes-test-agent}"
ADK_MODEL="${ADK_MODEL:-gemini-2.5-flash}"
MAPS_SECRET="${GOOGLE_MAPS_API_KEY_SECRET:-projects/${PROJECT_ID}/secrets/GOOGLE_MAPS_API_KEY:latest}"

# Sync the latest routes_tool.py into the deployable agent package
cp "${REPO_ROOT}/agent/routes_tool.py" "${SCRIPT_DIR}/agents/routes_test_agent/routes_tool.py"

ENV_VARS="GOOGLE_GENAI_USE_VERTEXAI=TRUE,GOOGLE_CLOUD_PROJECT=${PROJECT_ID},GOOGLE_CLOUD_LOCATION=${REGION},ADK_MODEL=${ADK_MODEL}"

echo "Deploying ${SERVICE_NAME} to Cloud Run..."
echo "  Project    : ${PROJECT_ID}"
echo "  Region     : ${REGION}"
echo "  Model      : ${ADK_MODEL}"
echo "  Maps Secret: ${MAPS_SECRET}"
echo

gcloud run deploy "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --source="${SCRIPT_DIR}" \
  --allow-unauthenticated \
  --quiet \
  --port=8080 \
  --memory=1Gi \
  --cpu=1 \
  --min-instances=0 \
  --max-instances=3 \
  --set-env-vars="${ENV_VARS}" \
  --set-secrets="GOOGLE_MAPS_API_KEY=${MAPS_SECRET}"
