"""BigQuery ML EXPLAIN_PREDICT Tool for Telehealth & Broadband Equity Planning.

This module provides an ADK-compatible / Python function tool that executes
ML.EXPLAIN_PREDICT queries against BigQuery ML models (e.g. `checkup_gap_model`)
and translates per-tract barrier attributions into concrete public health interventions:
  - Fixed-broadband last-mile subsidies (unserved BSL / connectivity gaps)
  - Cellular-enabled tablet lending kits (cellular coverage + no device)
  - Community telehealth kiosks in libraries/FQHCs (device & affordability gaps)
  - Mobile physical health clinic vans / NEMT (double-jeopardy care + transport deserts)
"""

from __future__ import annotations

import json
import logging
import os
from dataclasses import asdict, dataclass
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Data Models & Schemas
# ---------------------------------------------------------------------------

@dataclass
class FeatureAttribution:
    feature: str
    attribution: float
    feature_value: Optional[float] = None
    baseline_value: Optional[float] = None


@dataclass
class TractInterventionPlan:
    census_tract_geoid: str
    state_code: str
    rural_urban_context: str
    predicted_checkup_gap_pct_pts: float
    top_feature_attributions: List[FeatureAttribution]
    primary_barrier: str
    recommended_intervention: str
    intervention_tier: str
    double_jeopardy_risk: bool
    rationale: str


@dataclass
class ExplainPredictResponse:
    success: bool
    is_stub: bool
    total_tracts_analyzed: int
    dataset: str
    model_name: str
    plans: List[TractInterventionPlan]
    query_executed: Optional[str] = None
    error_message: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


# ---------------------------------------------------------------------------
# Intervention Matching Logic
# ---------------------------------------------------------------------------

def map_attributions_to_intervention(
    tract_geoid: str,
    rural_urban_context: str,
    predicted_gap: float,
    attributions: List[FeatureAttribution],
    features: Optional[Dict[str, float]] = None,
) -> tuple[str, str, str, bool, str]:
    """Translates ML.EXPLAIN_PREDICT top barrier drivers into concrete interventions.

    Returns:
        (primary_barrier, recommended_intervention, intervention_tier, double_jeopardy_risk, rationale)
    """
    feat_map = {attr.feature: attr.attribution for attr in attributions}
    vals = features or {}

    # Sort top positive drivers (factors widening the checkup gap)
    positive_drivers = sorted(
        [a for a in attributions if a.attribution > 0],
        key=lambda x: x.attribution,
        reverse=True,
    )
    top_driver = positive_drivers[0].feature if positive_drivers else (
        attributions[0].feature if attributions else "unspecified"
    )

    unserved_bsl = vals.get("unserved_bsl_share", 0.0)
    no_internet = vals.get("no_internet_share", 0.0)
    no_device = vals.get("no_device_share", 0.0)
    cellular_only = vals.get("cellular_only_share", 0.0)
    no_vehicle = vals.get("no_vehicle_share", 0.0)
    safety_net_dist = vals.get("nearest_safety_net_km", 0.0)

    # Check for Double-Jeopardy Desert:
    # Tract lacks wireline/device connectivity AND has high distance to physical safety net / high vehicle deficit
    is_double_jeopardy = (
        (unserved_bsl > 0.35 or no_internet > 0.30 or feat_map.get("unserved_bsl_share", 0) > 0.4)
        and (safety_net_dist > 25.0 or no_vehicle > 0.15 or feat_map.get("nearest_safety_net_km", 0) > 0.3)
    )

    if is_double_jeopardy:
        barrier = "Double-Jeopardy Healthcare & Connectivity Desert"
        intervention = "Mobile Physical Health Clinic Van & Non-Emergency Medical Transport (NEMT)"
        tier = "Tier 1: Comprehensive In-Person + Satellite Uplink"
        rationale = (
            f"Tract {tract_geoid} suffers from compound isolation: high physical distance to safety net "
            f"({safety_net_dist:.1f} km / vehicle deficit) paired with severe broadband deficits. "
            f"Telehealth alone fails; dispatched mobile physical clinic van with satellite connectivity is required."
        )
    elif top_driver in ("unserved_bsl_share", "no_internet_share"):
        barrier = "Broadband Infrastructure Deficit (<25/3 Mbps wireline unserved)"
        intervention = "Fixed-Broadband Last-Mile Grant Subsidies & Community Telehealth Kiosks (Library/Community Center)"
        tier = "Tier 2: Infrastructure & Anchor Institution Access"
        rationale = (
            f"Primary checkup gap driver is missing wireline broadband infrastructure. "
            f"Deploy community telehealth kiosks at public anchor institutions while deploying last-mile fiber subsidies."
        )
    elif top_driver in ("no_device_share", "cellular_only_share"):
        barrier = "End-User Device & Affordability Gap (Cellular LTE present, no laptop/tablet)"
        intervention = "Cellular-Enabled Tablet Lending Kits & Digital Health Navigator Program"
        tier = "Tier 3: Device & Digital Literacy Lending Program"
        rationale = (
            f"Cellular connectivity exists ({cellular_only:.1%} cellular-only share), but households lack computing devices "
            f"({no_device:.1%} no-device share). Cellular-enabled tablet lending kits resolve virtual care visits immediately."
        )
    elif top_driver in ("nearest_safety_net_km", "no_vehicle_share"):
        barrier = "Geographic & Transportation Safety-Net Isolation"
        intervention = "Community Telehealth Access Point & Subsidized Transportation Rideshare"
        tier = "Tier 2: Local Access Point & Transit Integration"
        rationale = (
            f"Distance to statutory safety-net clinic ({safety_net_dist:.1f} km) and vehicle deficits prevent in-person care. "
            f"Establish regional telehealth booths paired with transit vouchers."
        )
    elif top_driver in ("uninsured_adults_pct", "poverty_rate"):
        barrier = "Economic & Insurance Coverage Barrier"
        intervention = "FQHC Sliding-Fee Scale Enrollment & Subsidized Virtual Primary Care"
        tier = "Tier 4: Financial Assistance & Coverage Navigation"
        rationale = (
            f"Poverty and uninsurance drive delayed preventive care. Provide bilingual benefit enrollment "
            f"and zero-copay telehealth navigation through community health workers."
        )
    else:
        barrier = f"Multifactor Barrier ({top_driver})"
        intervention = "Integrated Digital Health Navigator & Mobile Screening Days"
        tier = "Tier 3: Hybrid Community Outreach"
        rationale = f"Predicted checkup gap of {predicted_gap:+.2f} pts driven by {top_driver}."

    return barrier, intervention, tier, is_double_jeopardy, rationale


# ---------------------------------------------------------------------------
# Query Builder
# ---------------------------------------------------------------------------

def build_explain_predict_query(
    project_id: str,
    dataset: str,
    model_name: str = "checkup_gap_model",
    feature_view: str = "v_tract_training_features",
    state_code: Optional[str] = None,
    tract_geoid: Optional[str] = None,
    top_k_features: int = 3,
    limit: int = 10,
) -> str:
    """Builds a standardized BigQuery ML.EXPLAIN_PREDICT SQL query."""
    where_clauses = []
    if state_code:
        where_clauses.append(f"state_code = '{state_code.upper()}'")
    if tract_geoid:
        where_clauses.append(f"census_tract_geoid = '{tract_geoid}'")

    where_stmt = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

    query = f"""
SELECT
  census_tract_geoid,
  state_code,
  rural_urban_context,
  ROUND(predicted_checkup_gap_pct_pts, 3) AS predicted_checkup_gap_pct_pts,
  top_feature_attributions,
  unserved_bsl_share,
  no_internet_share,
  cellular_only_share,
  no_device_share,
  no_vehicle_share,
  poverty_rate,
  uninsured_adults_pct,
  nearest_safety_net_km
FROM ML.EXPLAIN_PREDICT(
  MODEL `{project_id}.{dataset}.{model_name}`,
  (
    SELECT *
    FROM `{project_id}.{dataset}.{feature_view}`
    {where_stmt}
  ),
  STRUCT({top_k_features} AS top_k_features)
)
ORDER BY predicted_checkup_gap_pct_pts DESC
LIMIT {limit};
""".strip()
    return query


# ---------------------------------------------------------------------------
# Mock / Offline Stub Data Generator
# ---------------------------------------------------------------------------

def generate_mock_explain_predict(
    state_code: Optional[str] = "MS",
    limit: int = 5,
) -> List[Dict[str, Any]]:
    """Generates realistic offline mock data for testing and development."""
    st_code = (state_code or "MS").upper()
    
    mock_samples = [
        {
            "census_tract_geoid": f"{st_code}28001000100",
            "state_code": st_code,
            "rural_urban_context": "Rural",
            "predicted_checkup_gap_pct_pts": 5.82,
            "top_feature_attributions": [
                {"feature": "unserved_bsl_share", "attribution": 2.65, "feature_value": 0.48, "baseline_value": 0.12},
                {"feature": "nearest_safety_net_km", "attribution": 1.84, "feature_value": 38.5, "baseline_value": 8.2},
                {"feature": "no_vehicle_share", "attribution": 1.33, "feature_value": 0.19, "baseline_value": 0.06},
            ],
            "unserved_bsl_share": 0.48,
            "no_internet_share": 0.39,
            "cellular_only_share": 0.22,
            "no_device_share": 0.24,
            "no_vehicle_share": 0.19,
            "poverty_rate": 28.4,
            "uninsured_adults_pct": 21.3,
            "nearest_safety_net_km": 38.5,
        },
        {
            "census_tract_geoid": f"{st_code}28001000200",
            "state_code": st_code,
            "rural_urban_context": "Small Town",
            "predicted_checkup_gap_pct_pts": 3.91,
            "top_feature_attributions": [
                {"feature": "no_device_share", "attribution": 1.95, "feature_value": 0.26, "baseline_value": 0.09},
                {"feature": "cellular_only_share", "attribution": 1.42, "feature_value": 0.34, "baseline_value": 0.14},
                {"feature": "uninsured_adults_pct", "attribution": 0.54, "feature_value": 18.2, "baseline_value": 11.5},
            ],
            "unserved_bsl_share": 0.08,
            "no_internet_share": 0.12,
            "cellular_only_share": 0.34,
            "no_device_share": 0.26,
            "no_vehicle_share": 0.07,
            "poverty_rate": 22.1,
            "uninsured_adults_pct": 18.2,
            "nearest_safety_net_km": 11.2,
        },
        {
            "census_tract_geoid": f"{st_code}28001000300",
            "state_code": st_code,
            "rural_urban_context": "Urban Fringe",
            "predicted_checkup_gap_pct_pts": 2.74,
            "top_feature_attributions": [
                {"feature": "unserved_bsl_share", "attribution": 1.80, "feature_value": 0.31, "baseline_value": 0.12},
                {"feature": "poverty_rate", "attribution": 0.65, "feature_value": 24.5, "baseline_value": 14.1},
                {"feature": "no_internet_share", "attribution": 0.29, "feature_value": 0.22, "baseline_value": 0.10},
            ],
            "unserved_bsl_share": 0.31,
            "no_internet_share": 0.22,
            "cellular_only_share": 0.15,
            "no_device_share": 0.11,
            "no_vehicle_share": 0.05,
            "poverty_rate": 24.5,
            "uninsured_adults_pct": 14.0,
            "nearest_safety_net_km": 6.4,
        },
    ]
    return mock_samples[:limit]


# ---------------------------------------------------------------------------
# BigQuery ML Tool Implementation
# ---------------------------------------------------------------------------

class BigQueryExplainPredictTool:
    """Custom Agent Tool to invoke BigQuery ML.EXPLAIN_PREDICT & allocate interventions."""

    def __init__(
        self,
        project_id: Optional[str] = None,
        dataset: Optional[str] = None,
        model_name: str = "checkup_gap_model",
        feature_view: str = "v_tract_training_features",
        force_stub: bool = False,
    ):
        self.project_id = (
            project_id
            or os.getenv("GOOGLE_CLOUD_PROJECT")
            or os.getenv("A4I_PROJECT_ID", "qwiklabs-gcp-00-1dc41a6f5026")
        )
        self.dataset = dataset or os.getenv("A4I_DATASET", "a4i_telehealth")
        self.model_name = model_name
        self.feature_view = feature_view
        self.force_stub = force_stub

    def _get_bq_client(self):
        """Attempts to initialize google.cloud.bigquery.Client if available."""
        if self.force_stub:
            return None
        try:
            from google.cloud import bigquery
            return bigquery.Client(project=self.project_id)
        except Exception as e:
            logger.info("BigQuery client not available or unauthenticated (%s). Using stub mode.", e)
            return None

    def execute(
        self,
        state_code: Optional[str] = None,
        tract_geoid: Optional[str] = None,
        top_k_features: int = 3,
        limit: int = 10,
    ) -> ExplainPredictResponse:
        """Executes ML.EXPLAIN_PREDICT against BigQuery or fallback stub, returning prioritized intervention plans."""
        query = build_explain_predict_query(
            project_id=self.project_id,
            dataset=self.dataset,
            model_name=self.model_name,
            feature_view=self.feature_view,
            state_code=state_code,
            tract_geoid=tract_geoid,
            top_k_features=top_k_features,
            limit=limit,
        )

        client = self._get_bq_client()

        if client is not None:
            try:
                logger.info("Executing ML.EXPLAIN_PREDICT on BigQuery: %s", query)
                query_job = client.query(query)
                results = list(query_job.result())
                
                plans = []
                for row in results:
                    row_dict = dict(row.items())
                    raw_attrs = row_dict.get("top_feature_attributions", [])
                    
                    attributions = [
                        FeatureAttribution(
                            feature=a.get("feature", "unknown"),
                            attribution=float(a.get("attribution", 0.0)),
                            feature_value=float(a.get("feature_value")) if a.get("feature_value") is not None else None,
                            baseline_value=float(a.get("baseline_value")) if a.get("baseline_value") is not None else None,
                        )
                        for a in raw_attrs
                    ]

                    barrier, intervention, tier, double_jeopardy, rationale = map_attributions_to_intervention(
                        tract_geoid=row_dict.get("census_tract_geoid", ""),
                        rural_urban_context=row_dict.get("rural_urban_context", "Unknown"),
                        predicted_gap=float(row_dict.get("predicted_checkup_gap_pct_pts", 0.0)),
                        attributions=attributions,
                        features=row_dict,
                    )

                    plans.append(
                        TractInterventionPlan(
                            census_tract_geoid=str(row_dict.get("census_tract_geoid", "")),
                            state_code=str(row_dict.get("state_code", "")),
                            rural_urban_context=str(row_dict.get("rural_urban_context", "")),
                            predicted_checkup_gap_pct_pts=float(row_dict.get("predicted_checkup_gap_pct_pts", 0.0)),
                            top_feature_attributions=attributions,
                            primary_barrier=barrier,
                            recommended_intervention=intervention,
                            intervention_tier=tier,
                            double_jeopardy_risk=double_jeopardy,
                            rationale=rationale,
                        )
                    )

                return ExplainPredictResponse(
                    success=True,
                    is_stub=False,
                    total_tracts_analyzed=len(plans),
                    dataset=self.dataset,
                    model_name=self.model_name,
                    plans=plans,
                    query_executed=query,
                )
            except Exception as bq_err:
                logger.warning("BigQuery query failed (%s). Falling back to stub.", bq_err)

        # Fallback to stub mode
        mock_rows = generate_mock_explain_predict(state_code=state_code, limit=limit)
        plans = []
        for row in mock_rows:
            attributions = [
                FeatureAttribution(
                    feature=a["feature"],
                    attribution=a["attribution"],
                    feature_value=a.get("feature_value"),
                    baseline_value=a.get("baseline_value"),
                )
                for a in row["top_feature_attributions"]
            ]
            barrier, intervention, tier, double_jeopardy, rationale = map_attributions_to_intervention(
                tract_geoid=row["census_tract_geoid"],
                rural_urban_context=row["rural_urban_context"],
                predicted_gap=row["predicted_checkup_gap_pct_pts"],
                attributions=attributions,
                features=row,
            )
            plans.append(
                TractInterventionPlan(
                    census_tract_geoid=row["census_tract_geoid"],
                    state_code=row["state_code"],
                    rural_urban_context=row["rural_urban_context"],
                    predicted_checkup_gap_pct_pts=row["predicted_checkup_gap_pct_pts"],
                    top_feature_attributions=attributions,
                    primary_barrier=barrier,
                    recommended_intervention=intervention,
                    intervention_tier=tier,
                    double_jeopardy_risk=double_jeopardy,
                    rationale=rationale,
                )
            )

        return ExplainPredictResponse(
            success=True,
            is_stub=True,
            total_tracts_analyzed=len(plans),
            dataset=self.dataset,
            model_name=self.model_name,
            plans=plans,
            query_executed=query,
        )


# ---------------------------------------------------------------------------
# ADK / Callable Tool Function Wrapper
# ---------------------------------------------------------------------------

def explain_and_allocate_interventions(
    state_code: Optional[str] = None,
    tract_geoid: Optional[str] = None,
    top_k_features: int = 3,
    limit: int = 5,
    force_stub: bool = False,
) -> str:
    """Tool entrypoint for AI Agents.

    Queries ML.EXPLAIN_PREDICT for census tracts in a target state, assesses
    broadband vs device vs care-distance barriers, and returns prioritized intervention allocations.

    Args:
        state_code: Two-letter state code (e.g. 'MS', 'WV', 'KY', 'NM', 'MT', 'ME').
        tract_geoid: Optional 11-digit census tract GEOID for single-tract drill-down.
        top_k_features: Number of top barrier drivers to retrieve (default: 3).
        limit: Max number of prioritized tracts to return (default: 5).
        force_stub: Force stub output for testing without live BigQuery credentials.

    Returns:
        JSON string representation of the explain predict and intervention allocation report.
    """
    tool = BigQueryExplainPredictTool(force_stub=force_stub)
    response = tool.execute(
        state_code=state_code,
        tract_geoid=tract_geoid,
        top_k_features=top_k_features,
        limit=limit,
    )
    return json.dumps(response.to_dict(), indent=2)
