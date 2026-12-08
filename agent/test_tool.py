"""Test suite / demonstration runner for BigQuery ML.EXPLAIN_PREDICT Tool."""

import json
from bq_explain_tool import BigQueryExplainPredictTool, explain_and_allocate_interventions


def test_tool_stub_mode():
    print("=== Testing Tool in Stub Mode ===")
    result_json = explain_and_allocate_interventions(state_code="MS", limit=3, force_stub=True)
    data = json.loads(result_json)
    
    assert data["success"] is True, "Expected success to be True"
    assert data["is_stub"] is True, "Expected is_stub to be True"
    assert len(data["plans"]) == 3, f"Expected 3 plans, got {len(data['plans'])}"
    
    for plan in data["plans"]:
        print(f"\n[Tract: {plan['census_tract_geoid']} | {plan['rural_urban_context']}]")
        print(f"  Predicted Checkup Gap: {plan['predicted_checkup_gap_pct_pts']:+.2f} pts")
        print(f"  Primary Barrier:       {plan['primary_barrier']}")
        print(f"  Recommended Plan:      {plan['recommended_intervention']}")
        print(f"  Intervention Tier:     {plan['intervention_tier']}")
        print(f"  Double-Jeopardy Risk:  {plan['double_jeopardy_risk']}")
        print(f"  Top Attributions:      {[f'{a['feature']} (+{a['attribution']:.2f})' for a in plan['top_feature_attributions']]}")
        print(f"  Rationale:             {plan['rationale']}")

    print("\n=== SQL Query Generated for BigQuery ===")
    print(data["query_executed"])
    print("\n All checks passed successfully!")


if __name__ == "__main__":
    test_tool_stub_mode()
