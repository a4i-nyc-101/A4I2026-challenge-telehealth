"""Live read-only integration tests against BigQuery, ML.EXPLAIN_PREDICT, MCP, and ADK Web."""

from __future__ import annotations

import json
import urllib.request

import pytest

from carebridge_ai.mcp_integration import create_bigquery_mcp_toolset
from carebridge_ai.tools import (
    allocate_grant_budget,
    analyze_tract_barriers_and_interventions,
    run_demographic_equity_audit,
)


def test_live_ml_explain_predict_and_barrier_analysis() -> None:
    result = analyze_tract_barriers_and_interventions(
        rural_urban_filter="Rural",
        top_n=5,
    )
    assert result["state"] == "MS"
    assert result["total_matching_tracts"] == 47
    assert len(result["tracts"]) == 5

    first = result["tracts"][0]
    assert len(first["census_tract_geoid"]) == 11
    assert "checkup_gap_pct_pts" in first["primary_empirical_healthcare_evidence"]
    assert len(first["supporting_ml_explain_predict"]["top_feature_attributions"]) >= 3
    assert first["intervention_recommendation"]["recommended_intervention"] in {
        "broadband_subsidy",
        "cellular_tablet_kits",
        "telehealth_kiosk",
        "mobile_clinic",
    }


def test_live_budget_allocation_and_equity_audit() -> None:
    budget = 1_800_000.0
    plan = allocate_grant_budget(
        budget_usd=budget,
        rural_only=True,
        max_tablet_tracts=5,
        min_kiosk_tracts=2,
    )
    assert plan["approval_status"] == "PENDING_HUMAN_APPROVAL"
    assert plan["funding_committed"] is False
    assert 0 < plan["total_allocated_usd"] <= budget
    assert plan["funded_tracts_count"] >= 5

    # Verify zero devices assigned where connectivity was blocked
    for tract in plan["funded_tracts"]:
        if tract["intervention"] == "cellular_tablet_kits":
            assert tract["device_eligibility_status"] == "ELIGIBLE_WITH_FIELD_RF_CHECK"

    audit = run_demographic_equity_audit(plan_id=plan["plan_id"])
    assert audit["audited_plan_id"] == plan["plan_id"]
    assert audit["six_county_sample_baseline_summary"]["tract_count"] == 65
    assert "ONLY 65 census tracts across six Mississippi counties" in audit["geographic_scope_disclosure"]
    assert audit["prioritized_tracts_summary"]["rural_tract_share_pct"] == 100.0


@pytest.mark.asyncio
async def test_live_bigquery_mcp_toolset_readonly() -> None:
    toolset = create_bigquery_mcp_toolset()
    try:
        tools = await toolset.get_tools()
        names = {t.name for t in tools}
        assert "execute_sql_readonly" in names
        assert "list_table_ids" in names
        assert "execute_sql" not in names
    finally:
        await toolset.close()


def test_live_adk_web_server_conversation() -> None:
    with urllib.request.urlopen("http://127.0.0.1:8080/list-apps", timeout=10) as resp:
        apps = json.loads(resp.read().decode())
    assert "carebridge_ai" in apps

    # Create a session on the live ADK web server
    req = urllib.request.Request(
        "http://127.0.0.1:8080/apps/carebridge_ai/users/demo_planner/sessions/demo_session_1",
        data=b"{}",
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as s_resp:
        session = json.loads(s_resp.read().decode())
    assert session["id"] == "demo_session_1"

    # Run a live multi-tool budget + equity prompt through ADK web /run
    run_payload = json.dumps(
        {
            "appName": "carebridge_ai",
            "userId": "demo_planner",
            "sessionId": "demo_session_1",
            "newMessage": {
                "role": "user",
                "parts": [
                    {
                        "text": (
                            "Propose a $600,000 rural Mississippi grant allocation across broadband "
                            "subsidies, cellular tablet kits, kiosks, or mobile clinics, and run "
                            "the demographic equity audit on your draft."
                        )
                    }
                ],
            },
        }
    ).encode("utf-8")
    run_req = urllib.request.Request(
        "http://127.0.0.1:8080/run",
        data=run_payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(run_req, timeout=90) as r_resp:
        events = json.loads(r_resp.read().decode())

    assert isinstance(events, list) and len(events) > 0
    final_texts = [
        part.get("text", "")
        for ev in events
        for part in (ev.get("content", {}) or {}).get("parts", [])
        if part.get("text")
    ]
    combined_reply = "\n".join(final_texts)
    assert len(combined_reply) > 100
    assert "APPROVAL" in combined_reply.upper() or "PENDING" in combined_reply.upper()
