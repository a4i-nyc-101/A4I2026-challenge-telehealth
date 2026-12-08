"""Telehealth Budget & Equity MCP Server (`agent/mcp_server.py`).

Exposes a single, consistent set of MCP tools and resources for Budget Allocation,
Post-Output Demographic Equity Audits (`audit_*`), Tract ML.EXPLAIN_PREDICT Drivers,
County 3-Track Option A/B Decisions, Google Maps Routes drive-time evaluation, and
BigQuery ML model hygiene checks.

Backed by the shared Telehealth Equity REST API (`TELEHEALTH_API_BASE_URL`, shared
with Web, iOS, and Android) plus direct `agent/bq_tools.py` & `agent/routes_tool.py`
helpers.

Usage:
  # Stdio transport (default — used by ADK StdioConnectionParams / local MCP clients)
  python -m agent.mcp_server

  # Streamable HTTP transport (for Cloud Run / remote ADK StreamableHTTPConnectionParams)
  python -m agent.mcp_server --transport streamable-http --host 0.0.0.0 --port 8090
"""

from __future__ import annotations

import argparse
import json
import os
from typing import Any

import requests
from dotenv import load_dotenv

try:
    from mcp.server.mcpserver import MCPServer as _BaseMCPServer
except ImportError:  # pragma: no cover - fallback for mcp v1.x
    from mcp.server.fastmcp import FastMCP as _BaseMCPServer  # type: ignore[no-redef]

from .routes_tool import calculate_real_drive_time_and_road_distance

load_dotenv()

DEFAULT_API_BASE_URL = (
    os.getenv("TELEHEALTH_API_BASE_URL")
    or os.getenv("A4I_API_BASE_URL")
    or "http://localhost:8080"
).rstrip("/")
REQUEST_TIMEOUT_SEC = float(os.getenv("TELEHEALTH_API_TIMEOUT_SEC", "25"))


def _api_base() -> str:
    return (
        os.getenv("TELEHEALTH_API_BASE_URL")
        or os.getenv("A4I_API_BASE_URL")
        or DEFAULT_API_BASE_URL
    ).rstrip("/")


def _api_get(path: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    url = f"{_api_base()}{path}"
    resp = requests.get(
        url,
        params=params,
        headers={"X-Client-Platform": "mcp-server"},
        timeout=REQUEST_TIMEOUT_SEC,
    )
    resp.raise_for_status()
    return resp.json()


def _api_post(path: str, body: dict[str, Any]) -> dict[str, Any]:
    url = f"{_api_base()}{path}"
    resp = requests.post(
        url,
        json=body,
        headers={
            "Content-Type": "application/json",
            "X-Client-Platform": "mcp-server",
        },
        timeout=REQUEST_TIMEOUT_SEC,
    )
    resp.raise_for_status()
    return resp.json()


def _normalize_state(state_code: str) -> str:
    code = (state_code or os.getenv("STATE_CODE", "MS")).strip().upper()
    if len(code) != 2 or not code.isalpha():
        raise ValueError(f"Invalid 2-letter US state code: {state_code!r}")
    return code


# ---------------------------------------------------------------------------
# Pure Python tool functions (reusable both via MCP and directly in tests/ADK)
# ---------------------------------------------------------------------------

def list_available_states() -> dict[str, Any]:
    """List all dynamically discovered BigQuery states, default state, and intervention unit-cost catalog."""
    data = _api_get("/api/v1/states", params={"platform": "mcp"})
    return {
        "api_version": data.get("apiVersion"),
        "project_id": data.get("projectId"),
        "default_state": data.get("defaultState"),
        "states": data.get("states", []),
        "tier_catalog": data.get("tierCatalog", {}),
        "feature_labels": data.get("featureLabels", {}),
    }


def compute_budget_allocation(
    state_code: str = "MS",
    budget_usd: float = 1_800_000.0,
    rural_only: bool = False,
    counties: list[str] | None = None,
    tier_caps: dict[str, int] | None = None,
) -> dict[str, Any]:
    """Run the shared budget-constrained intervention allocator (`POST /api/v1/states/:code/allocate`).

    Matches the exact allocation engine powering Web (`/agent`, `/`), iOS, and Android.
    Returns funded tracts, tier cost breakdown, resident reach, Double-Jeopardy coverage,
    and a board-ready `memoMarkdown`.
    """
    code = _normalize_state(state_code)
    payload: dict[str, Any] = {
        "budgetUsd": max(0.0, float(budget_usd)),
        "ruralOnly": bool(rural_only),
    }
    if counties:
        payload["counties"] = [str(c).strip() for c in counties if str(c).strip()]
    if tier_caps:
        payload["tierCaps"] = {
            str(k): int(v) for k, v in tier_caps.items() if v is not None and int(v) >= 0
        }
    return _api_post(f"/api/v1/states/{code}/allocate", payload)


def get_post_output_equity_audit(state_code: str = "MS") -> dict[str, Any]:
    """Return the Post-Output Demographic Equity Audit (`audit_*` shares) for a state.

    Compares State Baseline vs. Top 25% Gap Tracts vs. Double-Jeopardy Offline Deserts
    across rural share, poverty rate, no-internet share, and demographic shares, alongside
    BigQuery ML `zeroAuditColumnsVerified` hygiene verification.
    """
    code = _normalize_state(state_code)
    summary = _api_get(f"/api/v1/states/{code}/summary")
    bqml = summary.get("bqml") or {}
    return {
        "state_code": code,
        "state_name": (summary.get("meta") or {}).get("name", code),
        "dataset": (summary.get("meta") or {}).get("dataset"),
        "zero_audit_columns_verified": bqml.get("zeroAuditColumnsVerified"),
        "zero_leakage_columns_verified": bqml.get("zeroLeakageColumnsVerified"),
        "model_name": bqml.get("modelName"),
        "model_evaluation": bqml.get("evaluation"),
        "equity_audit": summary.get("equityAudit"),
        "summary": summary.get("summary"),
        "provenance": summary.get("provenance"),
    }


def get_county_track_decisions(
    state_code: str = "MS",
    county_name: str = "",
) -> dict[str, Any]:
    """Return county-level 3-track Option A vs. Option B recommendations and confidence scores."""
    code = _normalize_state(state_code)
    summary = _api_get(f"/api/v1/states/{code}/summary")
    decisions = summary.get("countyDecisions") or []
    needle = (county_name or "").strip().lower()
    if needle:
        decisions = [
            c for c in decisions if needle in str(c.get("countyName", "")).lower()
        ]
    return {
        "state_code": code,
        "state_name": (summary.get("meta") or {}).get("name", code),
        "county_filter": county_name.strip() or None,
        "counties": decisions,
    }


def inspect_tract_profile(state_code: str, census_tract_geoid: str) -> dict[str, Any]:
    """Inspect a single 11-character Census Tract GEOID (preserving leading zeros) with ML.EXPLAIN_PREDICT drivers."""
    code = _normalize_state(state_code)
    geoid = str(census_tract_geoid).strip()
    if len(geoid) != 11 or not geoid.isdigit():
        raise ValueError(
            f"census_tract_geoid must be an 11-digit string (preserve leading zeros); got {census_tract_geoid!r}"
        )
    return _api_get(f"/api/v1/states/{code}/tracts/{geoid}")


def evaluate_transit_drive_time(
    tract_geoid: str,
    origin_lat: float,
    origin_lng: float,
    destination_lat: float,
    destination_lng: float,
    destination_name: str = "Nearest Active Safety-Net Clinic",
    no_vehicle_pct: float = 0.0,
) -> dict[str, Any]:
    """Calculate real road distance, drive time, terrain detour ratio, and mobile-van guidance via Google Routes API."""
    raw = calculate_real_drive_time_and_road_distance(
        origin_lat=origin_lat,
        origin_lng=origin_lng,
        dest_lat=destination_lat,
        dest_lng=destination_lng,
        tract_geoid=tract_geoid,
        destination_name=destination_name,
        no_vehicle_share=no_vehicle_pct,
    )
    return json.loads(raw) if isinstance(raw, str) else raw


def build_bqml_intervention_plan(
    top_n: int = 15,
    county_name: str = "",
    wireline_subsidy_per_tract_usd: float = 0.0,
    tablet_kit_per_household_usd: float = 0.0,
    households_per_tablet_tract: int = 100,
) -> dict[str, Any]:
    """Directly query BigQuery `ML.EXPLAIN_PREDICT` via `agent/bq_tools.py` for ranked tract plans + audit."""
    from .bq_tools import build_intervention_plan

    return build_intervention_plan(
        top_n=top_n,
        county_name=county_name,
        wireline_subsidy_per_tract_usd=wireline_subsidy_per_tract_usd,
        tablet_kit_per_household_usd=tablet_kit_per_household_usd,
        households_per_tablet_tract=households_per_tablet_tract,
    )


def get_bqml_model_evaluation(state_code: str = "MS") -> dict[str, Any]:
    """Return BigQuery ML evaluation metrics, candidate leaderboard, global explainability, and hygiene proof.

    Prefers the shared REST API summary (zero extra credentials required) and falls back to
    direct BigQuery `agent/bq_tools.py` if the API is unavailable.
    """
    code = _normalize_state(state_code)
    try:
        summary = _api_get(f"/api/v1/states/{code}/summary")
        if summary.get("bqml"):
            return {
                "source": "shared_api",
                "state_code": code,
                "bqml": summary["bqml"],
            }
    except Exception:
        pass

    from .bq_tools import get_model_evaluation

    return {"source": "direct_bigquery", "state_code": code, **get_model_evaluation()}


# ---------------------------------------------------------------------------
# MCP Server registration
# ---------------------------------------------------------------------------

mcp = _BaseMCPServer(
    name="telehealth-budget-equity-mcp",
    instructions=(
        "MCP server for the A4I Telehealth Digital Connectivity, Budget Allocation, and "
        "Post-Output Equity Audit platform. Provides consistent, BigQuery ML-backed tools "
        "shared across the ADK Agent, Web Explorer, iOS, and Android apps."
    ),
)

mcp.tool()(list_available_states)
mcp.tool()(compute_budget_allocation)
mcp.tool()(get_post_output_equity_audit)
mcp.tool()(get_county_track_decisions)
mcp.tool()(inspect_tract_profile)
mcp.tool()(evaluate_transit_drive_time)
mcp.tool()(build_bqml_intervention_plan)
mcp.tool()(get_bqml_model_evaluation)


@mcp.resource("telehealth://states")
def states_resource() -> str:
    """JSON snapshot of discovered BigQuery states and intervention unit-cost catalog."""
    return json.dumps(list_available_states(), indent=2)


@mcp.resource("telehealth://states/{state_code}/equity-audit")
def equity_audit_resource(state_code: str) -> str:
    """JSON snapshot of a state's Post-Output Equity Audit (`audit_*` baseline vs Top 25% vs Double-Jeopardy)."""
    return json.dumps(get_post_output_equity_audit(state_code), indent=2)


if hasattr(mcp, "custom_route"):
    from starlette.responses import JSONResponse

    async def _health_response(_request: Any) -> Any:
        return JSONResponse(
            {
                "status": "ok",
                "server": "telehealth-budget-equity-mcp",
                "mcp_endpoint": "/mcp",
                "api_base_url": _api_base(),
                "tools": [
                    "list_available_states",
                    "compute_budget_allocation",
                    "get_post_output_equity_audit",
                    "get_county_track_decisions",
                    "inspect_tract_profile",
                    "evaluate_transit_drive_time",
                    "build_bqml_intervention_plan",
                    "get_bqml_model_evaluation",
                ],
                "resources": [
                    "telehealth://states",
                    "telehealth://states/{state_code}/equity-audit",
                ],
            }
        )

    mcp.custom_route("/", methods=["GET"])(_health_response)
    mcp.custom_route("/health", methods=["GET"])(_health_response)


def main() -> None:
    default_port = int(os.getenv("PORT") or os.getenv("MCP_PORT") or "8090")
    default_stateless = os.getenv("MCP_STATELESS_HTTP", "true").strip().lower() != "false"

    parser = argparse.ArgumentParser(description="Run the Telehealth Budget & Equity MCP Server.")
    parser.add_argument(
        "--transport",
        choices=["stdio", "streamable-http", "sse"],
        default=os.getenv("MCP_TRANSPORT", "stdio"),
        help="MCP transport mode (default: stdio)",
    )
    parser.add_argument("--host", default=os.getenv("MCP_HOST", "0.0.0.0"))
    parser.add_argument("--port", type=int, default=default_port)
    parser.add_argument(
        "--stateful",
        action="store_true",
        default=not default_stateless,
        help="Use stateful HTTP sessions instead of stateless HTTP (default: stateless for Cloud Run)",
    )
    args = parser.parse_args()

    if args.transport == "stdio":
        mcp.run(transport="stdio")
    elif args.transport == "streamable-http":
        mcp.run(
            transport="streamable-http",
            host=args.host,
            port=args.port,
            stateless_http=not args.stateful,
        )
    else:
        mcp.run(transport=args.transport, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
