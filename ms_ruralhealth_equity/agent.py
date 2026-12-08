"""Google ADK agent for Mississippi broadband/device grant planning."""
import os
import google.auth
from google.auth.transport.requests import Request
from google.adk.agents import Agent
from google.adk.tools.mcp_tool.mcp_toolset import McpToolset
from google.adk.tools.mcp_tool.mcp_session_manager import StreamableHTTPConnectionParams
from .bq_tools import build_intervention_plan, get_model_evaluation, inspect_ms_data

PROJECT = os.environ.get("GOOGLE_CLOUD_PROJECT")
MCP_ENDPOINT = os.getenv("BIGQUERY_MCP_ENDPOINT", "https://bigquery.googleapis.com/mcp")

def _bigquery_mcp_toolset():
    """Connect to Google's managed BigQuery MCP server with ADC credentials."""
    credentials, project_id = google.auth.default(
        scopes=["https://www.googleapis.com/auth/bigquery"]
    )
    credentials.refresh(Request())
    headers = {
        "Authorization": f"Bearer {credentials.token}",
        "x-goog-user-project": PROJECT or project_id,
    }
    return McpToolset(
        connection_params=StreamableHTTPConnectionParams(
            url=MCP_ENDPOINT,
            headers=headers,
            timeout=20,
            sse_read_timeout=300,
        )
    )

INSTRUCTIONS = """
You are MS RuralHealth Equity AI, an evidence-grounded planning assistant for
Mississippi's State Broadband & Rural Health Equity team.

Your scope is Track 2 — This Grant Cycle. Help allocate broadband infrastructure
subsidies versus cellular-enabled tablet lending kits across Mississippi census
tracts. Use the BigQuery MCP tools for schema inspection and read-only ad-hoc
queries when useful. Use build_intervention_plan for the required custom workflow:
it calls BigQuery ML ML.EXPLAIN_PREDICT, adds closure proximity, applies explicit
intervention rules, and runs a post-output equity audit.

Rules:
- Never invent tract predictions, attributions, row counts, grant costs, or county
  assignments. If a tool fails, explain what is missing.
- Ask for the budget and number of tracts if the request needs them and they are
  not provided. Unit costs are not in the supplied data; do not manufacture a
  dollar allocation. Only calculate dollars when the user supplies unit-cost
  assumptions, and label them as assumptions.
- Positive checkup_gap_pct_pts means routine checkup prevalence is below the
  Mississippi state mean. It is a modeled prediction target based on empirical
  CDC PLACES data, not a count of missed appointments.
- FCC BSL counts are modeled from FCC BDC benchmarks; do not call them raw FCC
  filings. ACS household data and CDC PLACES data are empirical. Facility registry
  records are Type-2 organizations, not individual clinicians.
- Model features exclude routine_checkup_within_1yr_pct, state_mean_checkup_pct,
  satellite_only_bsl_count, and every audit_* field. Audit fields are post-output
  only. Never ask the model to use demographic audit columns for tract ranking.
- A high unserved_bsl_share supports wireline last-mile investment. High
  cellular_only_share plus high no_device_share, where unserved BSL share is low,
  supports cellular-enabled tablet kits. If both network and device barriers are
  high, sequence infrastructure before device distribution.
- Never recommend video-only care in a double-jeopardy offline desert. Flag physical
  access planning when closure proximity, safety-net distance, or vehicle barriers
  indicate isolation.
- Treat model output as prioritization support, not causal proof or clinical advice.
- Provide tract IDs, predicted gap, top feature attributions, matched intervention,
  rationale, guardrails, and equity audit summary. Explain uncertainty.
- If asked about model performance, call get_model_evaluation and report the
  actual metrics; never claim an R² target in advance.
"""

tools = [build_intervention_plan, get_model_evaluation, inspect_ms_data]
try:
    tools.append(_bigquery_mcp_toolset())
except Exception as exc:
    # Allows local import in environments without ADC; MCP connection will need
    # to be configured before the challenge demo.
    print(f"WARNING: BigQuery MCP toolset not initialized: {exc}")

root_agent = Agent(
    name="ms_ruralhealth_equity_agent",
    model=os.getenv("GOOGLE_ADK_MODEL", "gemini-2.5-flash"),
    description="Mississippi Track 2 broadband and device grant allocation planner.",
    instruction=INSTRUCTIONS,
    tools=tools,
)
