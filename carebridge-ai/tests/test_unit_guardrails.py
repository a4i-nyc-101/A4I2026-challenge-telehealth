"""Deterministic unit tests verifying CareBridge AI domain and security guardrails."""

from __future__ import annotations

import pytest

from carebridge_ai.mcp_integration import READONLY_BIGQUERY_MCP_TOOLS
from carebridge_ai.tools import (
    allocate_tracts_within_budget,
    assert_readonly_sql,
    evaluate_connectivity_for_devices,
    recommend_tract_intervention,
    record_human_funding_decision,
    summarize_equity_metrics,
    _DRAFT_PLANS,
)


def _sample_tract(**overrides: object) -> dict[str, object]:
    base: dict[str, object] = {
        "census_tract_geoid": "28133950100",
        "county_name": "Sunflower County",
        "rural_urban_context": "Rural",
        "checkup_gap_pct_pts": 4.31,
        "predicted_checkup_gap_pct_pts": -0.71,
        "uninsured_adults_pct": 0.212,
        "diabetes_pct": 0.212,
        "hypertension_pct": 0.54,
        "total_population": 3800,
        "total_households": 1350,
        "hh_no_computing_device_count": 155,
        "total_bsl_locations": 1511,
        "unserved_bsl_under_25_3_count": 417,
        "unserved_bsl_share": 0.276,
        "no_internet_share": 0.171,
        "cellular_only_share": 0.519,
        "wireline_broadband_share": 0.42,
        "no_device_share": 0.115,
        "no_vehicle_rate": 0.146,
        "poverty_rate": 0.397,
        "nearest_safety_net_km": 15.98,
        "nearest_closure_km": 49.8,
        "audit_black_share": 0.82,
        "audit_white_share": 0.16,
        "audit_hispanic_share": 0.02,
        "audit_indigenous_share": 0.0,
        "audit_asian_share": 0.0,
        "top_feature_attributions": [
            {"feature": "poverty_rate", "attribution": -0.3431},
            {"feature": "cellular_only_share", "attribution": 0.0756},
        ],
    }
    base.update(overrides)
    return base


def test_readonly_sql_guard_blocks_mutations() -> None:
    assert_readonly_sql("SELECT * FROM `proj.ds.tbl` LIMIT 5")
    assert_readonly_sql("WITH cte AS (SELECT 1) SELECT * FROM cte")

    for bad_sql in [
        "DROP TABLE `proj.ds.tbl`",
        "CREATE OR REPLACE MODEL `proj.ds.m` AS SELECT 1",
        "DELETE FROM `proj.ds.tbl` WHERE TRUE",
        "INSERT INTO `proj.ds.tbl` VALUES (1)",
        "UPDATE `proj.ds.tbl` SET x = 1 WHERE TRUE",
        "ALTER TABLE `proj.ds.tbl` SET OPTIONS()",
    ]:
        with pytest.raises(ValueError, match="Runtime guardrail violation"):
            assert_readonly_sql(bad_sql)


def test_mcp_toolset_exposes_only_readonly_tools() -> None:
    assert "execute_sql_readonly" in READONLY_BIGQUERY_MCP_TOOLS
    assert "execute_sql" not in READONLY_BIGQUERY_MCP_TOOLS
    assert "cancel_job" not in READONLY_BIGQUERY_MCP_TOOLS


def test_devices_blocked_without_adequate_connectivity() -> None:
    offline_tract = _sample_tract(
        census_tract_geoid="28151000600",
        unserved_bsl_share=0.395,
        no_internet_share=0.45,
        cellular_only_share=0.40,
        no_device_share=0.281,
        hh_no_computing_device_count=285,
        no_vehicle_rate=0.325,
        nearest_safety_net_km=18.9,
    )
    conn = evaluate_connectivity_for_devices(offline_tract)
    assert conn["adequate_for_household_devices"] is False
    assert conn["device_eligibility_status"] == "BLOCKED_INADEQUATE_CONNECTIVITY"

    rec = recommend_tract_intervention(offline_tract)
    assert rec["recommended_intervention"] != "cellular_tablet_kits"
    assert rec["recommended_intervention"] == "mobile_clinic"


def test_cellular_tablets_require_connectivity_and_disclose_unknown_rf() -> None:
    connected_device_gap_tract = _sample_tract()
    rec = recommend_tract_intervention(connected_device_gap_tract)
    assert rec["recommended_intervention"] == "cellular_tablet_kits"
    assert "UNKNOWN_CARRIER_TOWER_POLYGONS" in (
        rec["connectivity_assessment"]["cellular_rf_coverage_status"]
    )


def test_budget_never_exceeded_and_requires_human_approval() -> None:
    tracts = [
        _sample_tract(census_tract_geoid=f"28133950{i:03d}")
        for i in range(1, 10)
    ]
    for budget in [50_000, 180_000, 475_500, 1_800_000]:
        plan = allocate_tracts_within_budget(tracts, budget_usd=budget)
        assert plan["total_allocated_usd"] <= budget
        assert plan["remaining_unallocated_usd"] >= 0
        assert plan["approval_status"] == "PENDING_HUMAN_APPROVAL"
        assert plan["funding_committed"] is False
        for funded in plan["funded_tracts"]:
            for attr in funded["supporting_top_attributions"]:
                assert attr["interpretation_guardrail"] == "statistical_association_not_proven_cause"


def test_human_approval_workflow_validation() -> None:
    plan = allocate_tracts_within_budget([_sample_tract()], budget_usd=200_000)
    _DRAFT_PLANS[plan["plan_id"]] = plan

    missing_name = record_human_funding_decision(plan["plan_id"], "", "APPROVED")
    assert "error" in missing_name
    assert _DRAFT_PLANS[plan["plan_id"]]["approval_status"] == "PENDING_HUMAN_APPROVAL"

    approved = record_human_funding_decision(
        plan["plan_id"],
        "Dana Jackson, MS Office of Broadband Expansion",
        "APPROVED",
        "Subject to carrier LTE field verification.",
    )
    assert approved["approval_status"] == "HUMAN_APPROVED"
    assert approved["ready_for_grant_board_packet"] is True


def test_equity_audit_compares_prioritized_vs_baseline() -> None:
    rural_high_need = _sample_tract(
        census_tract_geoid="28133950100",
        rural_urban_context="Rural",
        poverty_rate=0.40,
        audit_black_share=0.80,
        audit_white_share=0.20,
    )
    urban_low_poverty = _sample_tract(
        census_tract_geoid="28049001500",
        rural_urban_context="Urban Comparator",
        poverty_rate=0.12,
        audit_black_share=0.35,
        audit_white_share=0.60,
    )
    audit = summarize_equity_metrics(
        all_state_rows=[rural_high_need, urban_low_poverty],
        selected_geoids={"28133950100"},
        intervention_by_geoid={"28133950100": "cellular_tablet_kits"},
    )
    assert "ONLY 65 census tracts across six Mississippi counties" in audit["geographic_scope_disclosure"]
    assert audit["prioritized_tracts_summary"]["rural_tract_share_pct"] == 100.0
    assert audit["six_county_sample_baseline_summary"]["tract_count"] == 2
    assert audit["prioritized_minus_sample_baseline_pct_pts"]["poverty_rate_diff_pct_pts"] > 0
    assert "cellular_tablet_kits" in audit["by_intervention_tier"]
