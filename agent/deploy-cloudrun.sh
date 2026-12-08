#!/usr/bin/env bash
# Build and deploy the Telehealth Budget & Equity MCP Server (`a4i-telehealth-mcp`)
# and Google ADK Agent (`a4i-telehealth-agent`) to Google Cloud Run.
#
# Usage:
#   bash agent/deploy-cloudrun.sh
#
set -euo pipefail

PROJECT_ID="${GCP_PROJECT:-$(gcloud config get-value project 2>/dev/null || echo '')}"
REGION="${CLOUD_RUN_REGION:-us-central1}"
MCP_SERVICE="${MCP_SERVICE_NAME:-a4i-telehealth-mcp}"
AGENT_SERVICE="${AGENT_SERVICE_NAME:-a4i-telehealth-agent}"
WEB_API_URL="${TELEHEALTH_API_BASE_URL:-https://a4i-telehealth-viz-vxllwpvksq-uc.a.run.app}"
ADK_MODEL="${GOOGLE_ADK_MODEL:-gemini-2.5-flash}"
GCLOUD_BIN="${GCLOUD_BIN:-gcloud}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/cloud-run-source-deploy/${AGENT_SERVICE}:latest"

echo "=== 1/3 Building shared Python image for MCP Server + ADK Agent ==="
echo "  Project : ${PROJECT_ID}"
echo "  Region  : ${REGION}"
echo "  Image   : ${IMAGE_URI}"
echo "  Web API : ${WEB_API_URL}"
echo

"${GCLOUD_BIN}" builds submit "${REPO_ROOT}" \
  --project="${PROJECT_ID}" \
  --tag="${IMAGE_URI}" \
  --quiet

echo
echo "=== 2/3 Deploying standalone MCP Server (${MCP_SERVICE}) ==="
"${GCLOUD_BIN}" run deploy "${MCP_SERVICE}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --image="${IMAGE_URI}" \
  --command="python" \
  --args="-m,agent.mcp_server,--transport,streamable-http,--host,0.0.0.0,--port,8080" \
  --allow-unauthenticated \
  --quiet \
  --port=8080 \
  --memory=512Mi \
  --cpu=1 \
  --min-instances=0 \
  --max-instances=5 \
  --set-env-vars="GOOGLE_CLOUD_PROJECT=${PROJECT_ID},A4I_LOCATION=US,STATE_CODE=MS,TELEHEALTH_API_BASE_URL=${WEB_API_URL},MCP_STATELESS_HTTP=true"

MCP_URL="$("${GCLOUD_BIN}" run services describe "${MCP_SERVICE}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --format="value(status.url)")"
echo "  MCP Server URL : ${MCP_URL}"
echo "  MCP Endpoint   : ${MCP_URL}/mcp"

echo
echo "=== 3/3 Deploying ADK Agent (${AGENT_SERVICE}) wired to ${MCP_URL}/mcp ==="
"${GCLOUD_BIN}" run deploy "${AGENT_SERVICE}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --image="${IMAGE_URI}" \
  --allow-unauthenticated \
  --quiet \
  --port=8080 \
  --memory=1Gi \
  --cpu=1 \
  --min-instances=0 \
  --max-instances=5 \
  --set-env-vars="GOOGLE_CLOUD_PROJECT=${PROJECT_ID},GOOGLE_CLOUD_LOCATION=${REGION},GOOGLE_GENAI_USE_VERTEXAI=TRUE,GOOGLE_ADK_MODEL=${ADK_MODEL},A4I_LOCATION=US,STATE_CODE=MS,TELEHEALTH_API_BASE_URL=${WEB_API_URL},BUDGET_EQUITY_MCP_URL=${MCP_URL}/mcp,USE_MCP_TOOLSET=true"

AGENT_URL="$("${GCLOUD_BIN}" run services describe "${AGENT_SERVICE}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --format="value(status.url)")"

echo
echo "=== Deployment Complete ==="
echo "  MCP Server (Streamable HTTP): ${MCP_URL}/mcp"
echo "  MCP Health Check            : ${MCP_URL}/health"
echo "  ADK Agent API Server        : ${AGENT_URL}"
echo
echo "Next: Wire the Web Cloud Run app with:"
echo "  AGENT_API_URL=${AGENT_URL} AGENT_APP_NAME=agent bash web/deploy-cloudrun.sh"
