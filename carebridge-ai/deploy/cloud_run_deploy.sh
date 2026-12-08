#!/usr/bin/env bash
# Authenticated Cloud Run deployment script for CareBridge AI (MS) with A2A v1.0 enabled.
# Uses --no-allow-unauthenticated so public/anonymous access is NEVER granted.
#
# Required environment variables before running:
#   export GOOGLE_CLOUD_PROJECT="YOUR_GCP_PROJECT_ID"
#   export PROJECT_NUMBER="YOUR_PROJECT_NUMBER"
#   export RUNTIME_SERVICE_ACCOUNT="YOUR_RUNTIME_SA@YOUR_GCP_PROJECT_ID.iam.gserviceaccount.com"
#
# Optional overrides:
#   export REGION="us-central1"
#   export SERVICE_NAME="carebridge-ai-ms"

set -euo pipefail

: "${GOOGLE_CLOUD_PROJECT:?Set GOOGLE_CLOUD_PROJECT}"
: "${PROJECT_NUMBER:?Set PROJECT_NUMBER}"
: "${RUNTIME_SERVICE_ACCOUNT:?Set RUNTIME_SERVICE_ACCOUNT}"

REGION="${REGION:-us-central1}"
SERVICE_NAME="${SERVICE_NAME:-carebridge-ai-ms}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "Deploying ${SERVICE_NAME} to Cloud Run (${REGION}) in project ${GOOGLE_CLOUD_PROJECT}..."

gcloud run deploy "${SERVICE_NAME}" \
  --source="${APP_DIR}" \
  --project="${GOOGLE_CLOUD_PROJECT}" \
  --region="${REGION}" \
  --service-account="${RUNTIME_SERVICE_ACCOUNT}" \
  --port=8080 \
  --min-instances=1 \
  --max-instances=3 \
  --memory=1Gi \
  --cpu=1 \
  --timeout=180 \
  --no-allow-unauthenticated \
  --set-env-vars="GOOGLE_GENAI_USE_VERTEXAI=true,GOOGLE_CLOUD_PROJECT=${GOOGLE_CLOUD_PROJECT},GOOGLE_CLOUD_LOCATION=${REGION},A4I_DATASET=a4i_telehealth,A4I_LOCATION=US,CAREBRIDGE_STATE=MS,CAREBRIDGE_TRAINING_VIEW=v_tract_training_features,CAREBRIDGE_BQML_MODEL=checkup_gap_model_v2,CAREBRIDGE_MODEL=gemini-2.5-flash,CAREBRIDGE_ENABLE_A2A=true,CAREBRIDGE_ENABLE_WEB_UI=true" \
  --quiet

echo ""
echo "Next step (requires human approval for IAM modification):"
echo "Grant least-privilege roles/run.invoker ONLY to the Discovery Engine service agent"
echo "so Gemini Enterprise can invoke ${SERVICE_NAME} via X-Serverless-Authorization:"
echo ""
echo "  gcloud run services add-iam-policy-binding ${SERVICE_NAME} \\"
echo "    --project=${GOOGLE_CLOUD_PROJECT} \\"
echo "    --region=${REGION} \\"
echo "    --member=serviceAccount:service-${PROJECT_NUMBER}@gcp-sa-discoveryengine.iam.gserviceaccount.com \\"
echo "    --role=roles/run.invoker \\"
echo "    --quiet"
