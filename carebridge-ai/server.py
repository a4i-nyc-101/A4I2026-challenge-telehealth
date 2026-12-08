"""Cloud Run and local FastAPI entrypoint for CareBridge AI (Google ADK)."""

from __future__ import annotations

import os
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from google.adk.cli.fast_api import get_fast_api_app

from carebridge_ai.config import (
    BQ_DATASET,
    BQ_MODEL_NAME,
    BQ_TRAINING_VIEW,
    GEMINI_MODEL,
    PROJECT_ID,
    TARGET_STATE,
)

AGENTS_DIR = str(Path(__file__).resolve().parent)
PORT = int(os.environ.get("PORT", "8080"))
HOST = os.environ.get("HOST", "0.0.0.0")
ENABLE_WEB_UI = os.environ.get("CAREBRIDGE_ENABLE_WEB_UI", "true").lower() in {
    "1",
    "true",
    "yes",
}
ENABLE_A2A = os.environ.get("CAREBRIDGE_ENABLE_A2A", "true").lower() in {
    "1",
    "true",
    "yes",
}

# Restrict allowed origins to explicit local and Google Cloud Console / Gemini Enterprise origins.
DEFAULT_ALLOW_ORIGINS = [
    "http://127.0.0.1:8080",
    "http://localhost:8080",
    "https://console.cloud.google.com",
    "https://vertexaisearch.cloud.google.com",
]
raw_origins = os.environ.get("CAREBRIDGE_ALLOW_ORIGINS", "").strip()
ALLOW_ORIGINS = (
    [o.strip() for o in raw_origins.split(",") if o.strip()]
    if raw_origins
    else DEFAULT_ALLOW_ORIGINS
)

app: FastAPI = get_fast_api_app(
    agents_dir=AGENTS_DIR,
    web=ENABLE_WEB_UI,
    a2a=ENABLE_A2A,
    use_local_storage=False,
    allow_origins=ALLOW_ORIGINS,
    host=HOST,
    bind_host=HOST,
    port=PORT,
)


@app.get("/healthz")
async def healthz() -> dict[str, object]:
    """Lightweight readiness/liveness endpoint for Cloud Run."""
    return {
        "status": "ok",
        "agent": "carebridge_ai",
        "state": TARGET_STATE,
        "project": PROJECT_ID,
        "dataset": BQ_DATASET,
        "training_view": BQ_TRAINING_VIEW,
        "bqml_model": BQ_MODEL_NAME,
        "gemini_model": GEMINI_MODEL,
        "bigquery_mode": "readonly",
    }


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)
