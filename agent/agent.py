"""Google ADK root agent for Telehealth Budget Allocation & Equity Auditing (`agent/agent.py`).

Wires Gemini (`gemini-2.5-flash` by default) to:
  1. Custom Budget & Equity MCP Server (`agent/mcp_server.py`) via `McpToolset`
     (Streamable HTTP when `BUDGET_EQUITY_MCP_URL` is set, otherwise automatic local stdio).
  2. Optional Google-managed BigQuery MCP server (`https://bigquery.googleapis.com/mcp`)
     when Application Default Credentials (ADC) are available.
  3. Direct Python fallback tools if MCP initialization is disabled (`USE_MCP_TOOLSET=false`).
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from google.adk.agents import Agent
from google.adk.tools.mcp_tool.mcp_session_manager import (
    StdioConnectionParams,
    StreamableHTTPConnectionParams,
)
from google.adk.tools.mcp_tool.mcp_toolset import McpToolset
from mcp import StdioServerParameters

from .mcp_server import (
    compute_budget_allocation,
    evaluate_transit_drive_time,
    get_bqml_model_evaluation,
    get_county_track_decisions,
    get_post_output_equity_audit,
    inspect_tract_profile,
    list_available_states,
)

load_dotenv()

REPO_ROOT = Path(__file__).resolve().parent.parent
PROJECT = os.getenv("GOOGLE_CLOUD_PROJECT") or os.getenv("GCP_PROJECT", "")
BIGQUERY_MCP_ENDPOINT = os.getenv("BIGQUERY_MCP_ENDPOINT", "https://bigquery.googleapis.com/mcp")
BUDGET_EQUITY_MCP_URL = os.getenv("BUDGET_EQUITY_MCP_URL", "").strip()
USE_MCP_TOOLSET = os.getenv("USE_MCP_TOOLSET", "true").strip().lower() != "false"


def _budget_equity_mcp_toolset() -> McpToolset:
    """Connect to the local or remote Budget & Equity MCP server (`agent/mcp_server.py`)."""
    if BUDGET_EQUITY_MCP_URL:
        return McpToolset(
            connection_params=StreamableHTTPConnectionParams(
                url=BUDGET_EQUITY_MCP_URL,
                timeout=20.0,
                sse_read_timeout=300.0,
            )
        )

    env = dict(os.environ)
    env.setdefault("TELEHEALTH_API_BASE_URL", "http://localhost:8080")
    return McpToolset(
        connection_params=StdioConnectionParams(
            server_params=StdioServerParameters(
                command=sys.executable,
                args=["-m", "agent.mcp_server", "--transport", "stdio"],
                cwd=str(REPO_ROOT),
                env=env,
            ),
            timeout=20.0,
        )
    )


def _bigquery_mcp_toolset() -> McpToolset:
    """Connect to Google's managed BigQuery MCP server with auto-refreshing ADC tokens."""
    import google.auth
    from google.auth.transport.requests import Request

    credentials, project_id = google.auth.default(
        scopes=["https://www.googleapis.com/auth/bigquery"]
    )
    credentials.refresh(Request())
    quota_project = PROJECT or project_id

    def _auth_headers(_ctx: Any = None) -> dict[str, str]:
        if not credentials.valid or not credentials.token:
            credentials.refresh(Request())
        headers = {"Authorization": f"Bearer {credentials.token}"}
        if quota_project:
            headers["x-goog-user-project"] = quota_project
        return headers

    return McpToolset(
        connection_params=StreamableHTTPConnectionParams(
            url=BIGQUERY_MCP_ENDPOINT,
            headers=_auth_headers(),
            timeout=20.0,
            sse_read_timeout=300.0,
        ),
        header_provider=_auth_headers,
    )


INSTRUCTIONS = """
You are the A4I Telehealth & Digital Connectivity Equity Planning Agent, serving State
Broadband and Rural Health teams across Web, iOS, and Android.

Your core job is to connect **Budget Allocation** and **Post-Output Demographic Equity Audits**
to live BigQuery ML (`checkup_gap_model`, `ML.EXPLAIN_PREDICT`) predictions across all loaded
states (`MS`, `AL`, `CA`, `GA`, `NY`, `TX`, and any newly discovered `a4i_telehealth_<xx>` state).

Tool usage guide:
- Use `list_available_states` to discover loaded states and shared intervention unit-cost catalog.
- Use `compute_budget_allocation` for budget-constrained allocation plans (`budget_usd`,
  `rural_only`, `counties`, `tier_caps`) and board-ready memos. Always report allocated USD,
  unspent reserve, funded tract count, resident reach, Double-Jeopardy coverage, and tier split.
- Use `get_post_output_equity_audit` to evaluate State Baseline vs. Top 25% Gap vs.
  Double-Jeopardy Offline Deserts across rural share, poverty, no-internet, and `audit_*`
  demographic shares, and verify `zero_audit_columns_verified`.
- Use `inspect_tract_profile` for any 11-digit tract GEOID (always preserve leading zeros as a
  string, e.g., `01...`, `06...`).
- Use `get_county_track_decisions` for Track 1 / Track 2 / Track 3 Option A vs. Option B rollups.
- Use `evaluate_transit_drive_time` when asked for real road distance or drive time vs.
  straight-line distance.
- Use `get_bqml_model_evaluation` for held-out `R²`, `MAE`, `RMSE`, candidate model leaderboard,
  `ML.GLOBAL_EXPLAIN`, and `ML.FEATURE_INFO` zero-`audit_*` / zero-leakage verification.

Strict guardrails:
1. Never invent tract IDs, metrics, attributions, or dollar totals; always ground in tool outputs.
2. Clearly distinguish empirical sources (CDC PLACES checkups, US Census ACS, CMS NPPES Type-2
   organizations + UNC Sheps closures) from modeled FCC BDC broadband location tiers.
3. Explicitly note that `audit_*` demographic columns are NEVER passed into `CREATE MODEL` and
   are joined strictly post-output for distributional fairness evaluation.
4. Never recommend video-only telehealth or tablet-only kits in Double-Jeopardy Offline Deserts;
   always prioritize Mobile Clinic Vans & NEMT or hardwired Community Telehealth Kiosks.
5. Keep responses concise, structured, and actionable for both desktop analysts and mobile screens.
"""


def build_tools() -> list[Any]:
    tools: list[Any] = []
    if USE_MCP_TOOLSET:
        try:
            tools.append(_budget_equity_mcp_toolset())
        except Exception as exc:
            print(f"WARNING: Budget & Equity MCP toolset unavailable, falling back to direct tools: {exc}")
            tools.extend([
                list_available_states,
                compute_budget_allocation,
                get_post_output_equity_audit,
                get_county_track_decisions,
                inspect_tract_profile,
                evaluate_transit_drive_time,
                get_bqml_model_evaluation,
            ])
    else:
        tools.extend([
            list_available_states,
            compute_budget_allocation,
            get_post_output_equity_audit,
            get_county_track_decisions,
            inspect_tract_profile,
            evaluate_transit_drive_time,
            get_bqml_model_evaluation,
        ])

    try:
        tools.append(_bigquery_mcp_toolset())
    except Exception as exc:
        print(f"INFO: Google-managed BigQuery MCP toolset skipped (ADC not configured): {exc}")

    return tools


root_agent = Agent(
    name="telehealth_budget_equity_agent",
    model=os.getenv("GOOGLE_ADK_MODEL", "gemini-2.5-flash"),
    description="Multi-state Telehealth Budget Allocation & Post-Output Equity Audit planning agent.",
    instruction=INSTRUCTIONS,
    tools=build_tools(),
)
