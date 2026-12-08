"""Configuration, cost assumptions, and guardrail constants for CareBridge AI."""

from __future__ import annotations

import os
from typing import Final

# Configure Vertex AI defaults for Google ADK / google-genai using ADC only (no secrets).
PROJECT_ID: Final[str] = os.environ.get(
    "GOOGLE_CLOUD_PROJECT", "YOUR_GCP_PROJECT_ID"
)
VERTEX_LOCATION: Final[str] = os.environ.get("GOOGLE_CLOUD_LOCATION", "us-central1")
BQ_DATASET: Final[str] = os.environ.get("A4I_DATASET", "a4i_telehealth")
BQ_LOCATION: Final[str] = os.environ.get("A4I_LOCATION", "US")
BQ_TRAINING_VIEW: Final[str] = os.environ.get(
    "CAREBRIDGE_TRAINING_VIEW", "v_tract_training_features"
)
BQ_MODEL_NAME: Final[str] = os.environ.get(
    "CAREBRIDGE_BQML_MODEL", "checkup_gap_model_v2"
)
GEMINI_MODEL: Final[str] = os.environ.get("CAREBRIDGE_MODEL", "gemini-2.5-flash")
BIGQUERY_MCP_URL: Final[str] = os.environ.get(
    "BIGQUERY_MCP_URL", "https://bigquery.googleapis.com/mcp"
)
TARGET_STATE: Final[str] = os.environ.get("CAREBRIDGE_STATE", "MS")

# Ensure ADK uses Vertex AI backend via Application Default Credentials.
os.environ.setdefault("GOOGLE_GENAI_USE_VERTEXAI", "true")
os.environ.setdefault("GOOGLE_CLOUD_PROJECT", PROJECT_ID)
os.environ.setdefault("GOOGLE_CLOUD_LOCATION", VERTEX_LOCATION)

# Maximum bytes billed per read-only BigQuery query (100 MB safety cap).
MAX_BYTES_BILLED: Final[int] = int(
    os.environ.get("CAREBRIDGE_MAX_BYTES_BILLED", str(100 * 1024 * 1024))
)

# Validated BigQuery ML evaluation reference metrics for checkup_gap_model_v2.
MODEL_EVAL_SUMMARY: Final[dict[str, object]] = {
    "model_fqn": f"{PROJECT_ID}.{BQ_DATASET}.{BQ_MODEL_NAME}",
    "training_view_fqn": f"{PROJECT_ID}.{BQ_DATASET}.{BQ_TRAINING_VIEW}",
    "model_type": "LINEAR_REGRESSION",
    "mean_absolute_error_pct_pts": 1.0148,
    "r2_score": 0.3928,
    "leakage_free_verified": True,
    "excluded_leakage_columns": [
        "routine_checkup_within_1yr_pct",
        "state_mean_checkup_pct",
    ],
    "excluded_collinear_columns": ["satellite_only_bsl_count"],
    "excluded_Protected_audit_columns": [
        "audit_black_share",
        "audit_hispanic_share",
        "audit_asian_share",
        "audit_indigenous_share",
        "audit_white_share",
    ],
}

# Planning unit cost assumptions (clearly disclosed as planning estimates, not vendor quotes).
DEFAULT_UNIT_COSTS_USD: Final[dict[str, int]] = {
    # Co-funded state last-mile broadband drop/line-extension subsidy per unserved BSL
    "broadband_subsidy_per_bsl": 1200,
    # LTE/5G cellular-enabled tablet + 12-month data plan + digital literacy onboarding per household kit
    "cellular_tablet_kit_per_hh": 650,
    # Privacy-booth community telehealth kiosk + clinical peripherals + anchor fiber hookup
    "telehealth_kiosk_per_site": 45000,
    # Annualized weekly mobile primary-care clinic stop + non-emergency transport support per tract
    "mobile_clinic_per_tract_stop": 125000,
}

# Per-tract unit caps so a single tract does not monopolize a regional grant cycle.
DEFAULT_PER_TRACT_CAPS: Final[dict[str, int]] = {
    "max_subsidized_bsls_per_tract": 150,
    "min_subsidized_bsls_per_tract": 25,
    "max_tablet_kits_per_tract": 120,
    "min_tablet_kits_per_tract": 25,
}

GEOGRAPHIC_SCOPE_DISCLOSURE: Final[str] = (
    "[GEOGRAPHIC SCOPE — 65 TRACTS ACROSS 6 MISSISSIPPI COUNTIES ONLY] This dataset "
    "contains ONLY 65 census tracts across six Mississippi counties (47 Rural Delta "
    "tracts in Bolivar, Coahoma, Leflore, Sunflower, and Washington counties + 18 "
    "Urban Comparator tracts in Hinds County), NOT the entire State of Mississippi "
    "(82 counties). All rankings, allocations, and equity audit baselines reflect "
    "this 6-county, 65-tract sample, not a statewide Mississippi baseline."
)

DATA_PROVENANCE_DISCLOSURES: Final[dict[str, str]] = {
    "dataset_geographic_scope": GEOGRAPHIC_SCOPE_DISCLOSURE,
    "cdc_tract_health_utilization": (
        "[EMPIRICAL PRIMARY EVIDENCE] Real CDC PLACES (cwsq-ngmh, 2023) adult routine "
        "checkup rate, state-centered checkup_gap_pct_pts, uninsured share, diabetes, "
        "hypertension, and disability prevalence."
    ),
    "acs_income_and_device_ownership": (
        "[EMPIRICAL PUBLIC SURVEY] US Census ACS 5-Year household wireline, cellular-only, "
        "no-internet, no-computing-device, zero-vehicle, and poverty estimates. Sampling "
        "margins of error apply to small rural tracts."
    ),
    "fcc_broadband_coverage_by_tract": (
        "[MODELED INFRASTRUCTURE ESTIMATE] Tract-level Broadband Serviceable Location (BSL) "
        "counts are modeled/calibrated to FCC Broadband Data Collection (BDC) and ACS "
        "benchmarks, NOT raw address-level BDC fabric filings. Note: satellite_only_bsl_count "
        "is identical to unserved_bsl_under_25_3_count in this modeled table."
    ),
    "cellular_coverage_limitation": (
        "[UNKNOWN / MISSING DATA] Carrier-verified mobile LTE/5G RF signal polygons are NOT "
        "present in BigQuery. ACS cellular_only_share reflects existing household cellular "
        "data plan adoption only; field RF signal verification is required before deploying "
        "cellular tablet kits."
    ),
    "clinic_and_closure_proximity": (
        "[EMPIRICAL ORGANIZATIONAL GEOSPATIAL] Active CMS NPPES Type-2 organizational "
        "facilities (zero individual clinicians) and UNC Sheps / CMS 10-year closures. "
        "Distances use straight-line ST_DISTANCE (km) from tract centroids, not road drive time."
    ),
    "bqml_attribution_guardrail": (
        "[SUPPORTING MODEL EVIDENCE — NON-CAUSAL] checkup_gap_model_v2 (LINEAR_REG, "
        "MAE=1.0148 pct pts, R2=0.3928) provides statistical predictions and local linear "
        "feature attributions via ML.EXPLAIN_PREDICT. Attributions are observational "
        "associations, NEVER proven causes. In Mississippi, older high-diabetes rural Delta "
        "tracts attend routine checkups slightly more often on average than younger urban "
        "comparator tracts, creating negative linear weights on poverty/rurality even where "
        "severe chronic-care and connectivity barriers exist."
    ),
}
