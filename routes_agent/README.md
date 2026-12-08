# Routes API Test Agent (Cloud Run)

A minimal Google ADK agent that wraps `agent/routes_tool.py` (`calculate_real_drive_time_and_road_distance`) so you can test live Google Maps Routes API drive times directly on Cloud Run via the ADK Web UI or REST API.

## Secret Manager Setup (One-Time)

Cloud Run reads `GOOGLE_MAPS_API_KEY` from Secret Manager:
`projects/<PROJECT_ID_OR_NUMBER>/secrets/GOOGLE_MAPS_API_KEY`

Ensure the Cloud Run runtime service account has permission to access the secret:

```bash
PROJECT_ID="$(gcloud config get-value project)"
PROJECT_NUM="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)')"
SA="${PROJECT_NUM}-compute@developer.gserviceaccount.com"

gcloud secrets add-iam-policy-binding GOOGLE_MAPS_API_KEY \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${SA}" \
  --role="roles/secretmanager.secretAccessor"
```

## Deploy to Cloud Run

From the repository root:

```bash
bash routes_agent/deploy-cloudrun.sh
```

The script automatically:
1. Copies the latest `agent/routes_tool.py` into `routes_agent/agents/routes_test_agent/`.
2. Binds `GOOGLE_MAPS_API_KEY` from `projects/${PROJECT_ID}/secrets/GOOGLE_MAPS_API_KEY:latest` via `--set-secrets`.
3. Deploys `a4i-routes-test-agent` to Cloud Run in your project (`us-central1`) with Vertex AI enabled (`GOOGLE_GENAI_USE_VERTEXAI=TRUE`).

## How to Test After Deployment

1. Open the Cloud Run service URL in your browser (it serves the **ADK Web UI**).
2. Select **`routes_test_agent`** from the top-left agent dropdown.
3. Send a test prompt, e.g.:
   - *"Run the sample Mississippi Delta route test and tell me the real road drive time vs straight-line distance."*
   - *"Check drive time from (33.565, -90.551) to (33.743, -90.724) with 18% no-vehicle households."*
4. Inspect the tool call panel to verify `is_stub: false` and the live `road_distance_km` / `drive_time_minutes`.
