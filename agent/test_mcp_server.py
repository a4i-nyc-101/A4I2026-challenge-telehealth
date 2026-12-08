"""Verification script for the Budget & Equity MCP server and ADK root_agent.

Runs both:
  1. Direct Python tool verification against the local web API (`http://localhost:8080`).
  2. Live MCP protocol handshake (`initialize`, `tools/list`, `tools/call`) over stdio
     spawning `python -m agent.mcp_server`.
  3. ADK `agent.root_agent` import & toolset registration check.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


async def test_mcp_stdio_roundtrip() -> None:
    env = dict(os.environ)
    env.setdefault("TELEHEALTH_API_BASE_URL", "http://localhost:8080")
    server_params = StdioServerParameters(
        command=sys.executable,
        args=["-m", "agent.mcp_server", "--transport", "stdio"],
        cwd=str(REPO_ROOT),
        env=env,
    )

    async with stdio_client(server_params) as (read_stream, write_stream):
        async with ClientSession(read_stream, write_stream) as session:
            await session.initialize()

            tools_result = await session.list_tools()
            tool_names = sorted(t.name for t in tools_result.tools)
            print("MCP tools discovered:", tool_names)
            expected = {
                "list_available_states",
                "compute_budget_allocation",
                "get_post_output_equity_audit",
                "get_county_track_decisions",
                "inspect_tract_profile",
                "evaluate_transit_drive_time",
                "build_bqml_intervention_plan",
                "get_bqml_model_evaluation",
            }
            missing = expected - set(tool_names)
            assert not missing, f"Missing MCP tools: {missing}"

            # Test live budget allocation over MCP
            alloc_res = await session.call_tool(
                "compute_budget_allocation",
                arguments={"state_code": "MS", "budget_usd": 1_800_000, "rural_only": False},
            )
            alloc_text = "".join(
                getattr(c, "text", "") for c in (alloc_res.content or [])
            )
            alloc_data = json.loads(alloc_text)
            assert alloc_data["fundedTractCount"] > 0, "Expected >0 funded tracts"
            assert alloc_data["spentUsd"] <= 1_800_000, "Spent USD exceeded budget"
            print(
                f"MCP compute_budget_allocation(MS, $1.8M): "
                f"{alloc_data['fundedTractCount']} tracts, ${alloc_data['spentUsd']:,.0f} spent"
            )

            # Test live post-output equity audit over MCP
            audit_res = await session.call_tool(
                "get_post_output_equity_audit",
                arguments={"state_code": "MS"},
            )
            audit_text = "".join(
                getattr(c, "text", "") for c in (audit_res.content or [])
            )
            audit_data = json.loads(audit_text)
            assert audit_data["zero_audit_columns_verified"] is True
            assert audit_data["equity_audit"]["stateBaseline"]["count"] > 0
            print(
                f"MCP get_post_output_equity_audit(MS): "
                f"zero_audit_columns_verified={audit_data['zero_audit_columns_verified']}, "
                f"baseline={audit_data['equity_audit']['stateBaseline']['count']} tracts"
            )

            # Test Google Maps Routes tool over MCP
            route_res = await session.call_tool(
                "evaluate_transit_drive_time",
                arguments={
                    "tract_geoid": "28133950100",
                    "origin_lat": 33.565,
                    "origin_lng": -90.551,
                    "destination_lat": 33.743,
                    "destination_lng": -90.724,
                    "no_vehicle_pct": 0.18,
                },
            )
            route_text = "".join(
                getattr(c, "text", "") for c in (route_res.content or [])
            )
            route_data = json.loads(route_text)
            assert route_data["drive_time_minutes"] > 0
            print(
                f"MCP evaluate_transit_drive_time: "
                f"{route_data['drive_time_minutes']} min (is_stub={route_data.get('is_stub')})"
            )


def test_adk_agent_import() -> None:
    import agent

    assert hasattr(agent.agent, "root_agent"), "agent.agent.root_agent must exist"
    ra = agent.agent.root_agent
    assert ra.name == "telehealth_budget_equity_agent"
    assert len(ra.tools) >= 1
    print(f"ADK root_agent imported cleanly: {ra.name} (model={ra.model}, tools={len(ra.tools)})")


if __name__ == "__main__":
    test_adk_agent_import()
    asyncio.run(test_mcp_stdio_roundtrip())
    print("All MCP server & ADK agent checks passed!")
