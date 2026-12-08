"""Read-only Google-managed BigQuery remote MCP server integration for ADK."""

from __future__ import annotations

from typing import Final

import google.auth
import google.auth.transport.requests
from google.adk.tools.mcp_tool.mcp_session_manager import StreamableHTTPConnectionParams
from google.adk.tools.mcp_tool.mcp_toolset import McpToolset

from .config import BIGQUERY_MCP_URL, PROJECT_ID

# Strictly read-only tools from Google's managed BigQuery MCP server.
# Mutation/job-cancellation tools and write-capable execute_sql are excluded.
READONLY_BIGQUERY_MCP_TOOLS: Final[list[str]] = [
    "list_dataset_ids",
    "get_dataset_info",
    "list_table_ids",
    "get_table_info",
    "execute_sql_readonly",
]

_MCP_SCOPES: Final[list[str]] = [
    "https://www.googleapis.com/auth/cloud-platform",
]


def _bigquery_mcp_header_provider(_readonly_context: object = None) -> dict[str, str]:
    """Mints short-lived ADC headers for the Google BigQuery MCP endpoint.

    Read-only behavior is enforced by READONLY_BIGQUERY_MCP_TOOLS (execute_sql_readonly).
    Credentials are resolved via Application Default Credentials at request time
    and never logged, persisted, or exposed to the model context.
    """
    credentials, _ = google.auth.default(scopes=_MCP_SCOPES)
    if not credentials.valid or not credentials.token:
        credentials.refresh(google.auth.transport.requests.Request())
    return {
        "Authorization": f"Bearer {credentials.token}",
        "x-goog-user-project": PROJECT_ID,
    }


def create_bigquery_mcp_toolset() -> McpToolset:
    """Creates an ADK McpToolset connected to Google's managed BigQuery MCP server."""
    return McpToolset(
        connection_params=StreamableHTTPConnectionParams(
            url=BIGQUERY_MCP_URL,
            timeout=30.0,
        ),
        tool_filter=list(READONLY_BIGQUERY_MCP_TOOLS),
        tool_list_cache_ttl_seconds=300.0,
        header_provider=_bigquery_mcp_header_provider,
    )
