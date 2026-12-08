"""Register CareBridge AI (MS) A2A v1.0 Cloud Run endpoint with Gemini Enterprise.

Usage:
    export GOOGLE_CLOUD_PROJECT="YOUR_GCP_PROJECT_ID"
    export PROJECT_NUMBER="YOUR_PROJECT_NUMBER"
    export GEMINI_ENTERPRISE_APP_ID="YOUR_GEMINI_ENTERPRISE_APP_ID"
    export CLOUD_RUN_SERVICE_URL="https://YOUR_CLOUD_RUN_SERVICE_URL"
    python deploy/gemini_enterprise_register.py

Authenticates via Application Default Credentials (ADC). Never stores secrets.
"""

from __future__ import annotations

import json
import os
import sys

import google.auth
import google.auth.transport.requests as tr
import requests
from google.oauth2 import id_token


def main() -> None:
    project_id = os.environ["GOOGLE_CLOUD_PROJECT"]
    project_number = os.environ["PROJECT_NUMBER"]
    app_id = os.environ["GEMINI_ENTERPRISE_APP_ID"]
    service_url = os.environ["CLOUD_RUN_SERVICE_URL"].rstrip("/")
    location = os.environ.get("GEMINI_ENTERPRISE_LOCATION", "global")
    display_name = os.environ.get("CAREBRIDGE_DISPLAY_NAME", "CareBridge AI (MS)")

    # Fetch live A2A agent card from the authenticated Cloud Run service
    oidc_token = id_token.fetch_id_token(tr.Request(), service_url)
    card_resp = requests.get(
        f"{service_url}/a2a/carebridge_ai/.well-known/agent-card.json",
        headers={"Authorization": f"Bearer {oidc_token}"},
        timeout=20,
    )
    card_resp.raise_for_status()
    card = card_resp.json()

    rpc_url = f"{service_url}/a2a/carebridge_ai"
    card["url"] = rpc_url
    card["protocolVersion"] = "1.0"
    for iface in card.get("supportedInterfaces", []):
        iface["url"] = rpc_url

    creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    creds.refresh(tr.Request())
    headers = {
        "Authorization": f"Bearer {creds.token}",
        "x-goog-user-project": project_id,
        "Content-Type": "application/json",
    }

    base = (
        "https://discoveryengine.googleapis.com"
        if location == "global"
        else f"https://{location}-discoveryengine.googleapis.com"
    )
    endpoint = (
        f"{base}/v1alpha/projects/{project_number}/locations/{location}"
        f"/collections/default_collection/engines/{app_id}"
        "/assistants/default_assistant/agents"
    )

    payload = {
        "displayName": display_name,
        "description": (
            "CareBridge AI: Mississippi broadband subsidy, cellular tablet kit, telehealth kiosk, "
            "and mobile clinic grant allocation planner across 65 census tracts in 6 Mississippi "
            "counties, powered by CDC PLACES, ACS, modeled FCC BDC, BigQuery ML "
            "(ML.EXPLAIN_PREDICT), and Google-managed BigQuery MCP."
        ),
        "sharingConfig": {"scope": "ALL_USERS"},
        "a2aAgentDefinition": {"jsonAgentCard": json.dumps(card)},
    }

    resp = requests.post(endpoint, headers=headers, json=payload, timeout=30)
    if not resp.ok:
        print(f"Registration failed ({resp.status_code}): {resp.text}", file=sys.stderr)
        sys.exit(1)

    result = resp.json()
    print(f"Registered agent: {result.get('name')} (state={result.get('state')})")


if __name__ == "__main__":
    main()
