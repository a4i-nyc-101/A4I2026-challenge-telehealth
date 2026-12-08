"""BigQuery-backed custom tools for Mississippi Track 2."""
import json
import os
from google.cloud import bigquery
from .rules import recommend_intervention

PROJECT = os.environ["GOOGLE_CLOUD_PROJECT"]
DATASET = os.getenv("BQ_DATASET", "a4i_telehealth")
MODEL = os.getenv("BQ_MODEL", "checkup_gap_model")
VIEW = os.getenv("BQ_TRAINING_VIEW", "v_tract_training_features")
STATE = os.getenv("STATE_CODE", "MS")

def _client():
    return bigquery.Client(project=PROJECT, location="US")

def _jsonable(value):
    if hasattr(value, "item"):
        try:
            return value.item()
        except Exception:
            pass
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value

def build_intervention_plan(
    top_n: int = 15,
    county_name: str = "",
    wireline_subsidy_per_tract_usd: float = 0,
    tablet_kit_per_household_usd: float = 0,
    households_per_tablet_tract: int = 100,
) -> dict:
    """Predict and explain tract-level gaps, then match broadband/device interventions.

    Dollar costs are optional. Zero means no verified unit-cost assumption was supplied.
    """
    if not 1 <= int(top_n) <= 65:
        return {"error": "top_n must be between 1 and 65 for the Mississippi starter pack."}

    sql = f"""
    WITH explained AS (
      SELECT
        census_tract_geoid,
        rural_urban_context,
        checkup_gap_pct_pts AS actual_gap_pts,
        predicted_checkup_gap_pct_pts AS predicted_gap_pts,
        unserved_bsl_share,
        no_internet_share,
        cellular_only_share,
        no_device_share,
        no_vehicle_share,
        poverty_rate,
        uninsured_adults_pct,
        diabetes_pct,
        hypertension_pct,
        nearest_active_clinic_km,
        nearest_safety_net_km,
        top_feature_attributions
      FROM ML.EXPLAIN_PREDICT(
        MODEL `{PROJECT}.{DATASET}.{MODEL}`,
        (SELECT * FROM `{PROJECT}.{DATASET}.{VIEW}`),
        STRUCT(5 AS top_k_features)
      )
    ),
    closure_dist AS (
      SELECT
        a.census_tract_geoid,
        ROUND(MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom)) / 1000.0, 2)
          AS nearest_closure_km
      FROM `{PROJECT}.{DATASET}.acs_income_and_device_ownership` a
      LEFT JOIN `{PROJECT}.{DATASET}.historical_facility_closures_10yr` c
        ON a.state_code = c.state_code
      WHERE a.state_code = @state
      GROUP BY a.census_tract_geoid
    ),
    joined AS (
      SELECT
        e.*,
        cd.nearest_closure_km,
        a.audit_black_share,
        a.audit_hispanic_share,
        a.audit_asian_share,
        a.audit_indigenous_share,
        a.audit_white_share
      FROM explained e
      LEFT JOIN closure_dist cd USING (census_tract_geoid)
      LEFT JOIN `{PROJECT}.{DATASET}.acs_income_and_device_ownership` a
        USING (census_tract_geoid)
    )
    SELECT * FROM joined
    WHERE (@county_name = '' OR CAST(census_tract_geoid AS STRING) IN (
      SELECT census_tract_geoid FROM `{PROJECT}.{DATASET}.{VIEW}`
      WHERE LOWER(CAST(census_tract_geoid AS STRING)) LIKE CONCAT('%', LOWER(@county_name), '%')
    ))
    ORDER BY predicted_gap_pts DESC
    LIMIT @top_n
    """
    # county_name filtering is intentionally not inferred from a field not guaranteed
    # by the source contract; use blank for statewide ranking.
    if county_name:
        return {
            "error": "County filtering is not enabled in this starter because the provided source contract does not guarantee a county-name column. Use statewid
e ranking or add a validated county mapping."
        }

    job_config = bigquery.QueryJobConfig(query_parameters=[
        bigquery.ScalarQueryParameter("state", "STRING", STATE),
        bigquery.ScalarQueryParameter("county_name", "STRING", ""),
        bigquery.ScalarQueryParameter("top_n", "INT64", int(top_n)),
    ])
    rows = list(_client().query(sql, job_config=job_config).result())

    plans = []
    for rank, r in enumerate(rows, start=1):
        row = {k: _jsonable(v) for k, v in dict(r.items()).items()}
        attributions = row.get("top_feature_attributions")
        if attributions is not None:
            row["top_feature_attributions"] = [
                {k: _jsonable(v) for k, v in dict(x).items()} if hasattr(x, "items") else str(x)
                for x in attributions
            ]
        decision = recommend_intervention(row)
        row["rank"] = rank
        row.update(decision)
        row.pop("audit_black_share", None)
        row.pop("audit_hispanic_share", None)
        row.pop("audit_asian_share", None)
        row.pop("audit_indigenous_share", None)
        row.pop("audit_white_share", None)
        plans.append(row)

    # Post-output audit: descriptive representation for the selected tracts.
    audit_sql = f"""
      SELECT
        COUNT(*) AS prioritized_tracts,
        AVG(a.audit_black_share) AS avg_black_share,
        AVG(a.audit_hispanic_share) AS avg_hispanic_share,
        AVG(a.audit_asian_share) AS avg_asian_share,
        AVG(a.audit_indigenous_share) AS avg_indigenous_share,
        AVG(a.audit_white_share) AS avg_white_share
      FROM `{PROJECT}.{DATASET}.acs_income_and_device_ownership` a
      JOIN UNNEST(@geoids) AS geoid
        ON a.census_tract_geoid = geoid
    """
    audit = {}
    if plans:
        audit_job = _client().query(
            audit_sql,
            job_config=bigquery.QueryJobConfig(query_parameters=[
                bigquery.ArrayQueryParameter("geoids", "STRING", [p["census_tract_geoid"] for p in plans])
            ])
        )
        audit_row = next(iter(audit_job.result()))
        audit = {k: _jsonable(v) for k, v in dict(audit_row.items()).items()}

    costs_supplied = wireline_subsidy_per_tract_usd > 0 or tablet_kit_per_household_usd > 0
    if costs_supplied:
        for p in plans:
            if p["intervention"] == "WIRELINE_LAST_MILE":
                p["illustrative_cost_usd"] = float(wireline_subsidy_per_tract_usd)
            elif p["intervention"] == "CELLULAR_TABLET_KITS":
                p["illustrative_cost_usd"] = float(tablet_kit_per_household_usd) * int(households_per_tablet_tract)
            elif p["intervention"] == "PHASED_WIRELINE_PLUS_DEVICE_SUPPORT":
                p["illustrative_cost_usd"] = (
                    float(wireline_subsidy_per_tract_usd)
                    + float(tablet_kit_per_household_usd) * int(households_per_tablet_tract)
                )
            else:
                p["illustrative_cost_usd"] = None

    return {
        "state": STATE,
        "track": "Track 2 — This Grant Cycle",
        "dataset": f"{PROJECT}.{DATASET}",
        "model": f"{PROJECT}.{DATASET}.{MODEL}",
        "ranked_tracts": plans,
        "post_output_equity_audit": audit,
        "costs_supplied": costs_supplied,
        "budget_note": (
            "Costs are based only on user-supplied assumptions; they are not verified program prices."
            if costs_supplied else
            "No unit costs were supplied. This is a ranked intervention plan, not a dollar allocation."
        ),
        "data_provenance": {
            "cdc_checkup": "Empirical CDC PLACES",
            "acs_household_access": "Empirical US Census ACS",
            "fcc_bsl_counts": "Modeled from FCC BDC benchmarks",
            "facilities": "CMS NPPES Type-2 organizations plus HRSA context",
        },
        "model_caveat": "Predictions are prioritization signals from a small state sample, not causal estimates or clinical advice.",
    }

def get_model_evaluation() -> dict:
    """Return the model evaluation metrics from BigQuery ML."""
    sql = f"SELECT * FROM ML.EVALUATE(MODEL `{PROJECT}.{DATASET}.{MODEL}`)"
    rows = list(_client().query(sql).result())
    return {"metrics": [{k: _jsonable(v) for k, v in dict(r.items()).items()} for r in rows]}

def inspect_ms_data() -> dict:
    """Return row counts for the five Mississippi source tables."""
    tables = [
        "cdc_tract_health_utilization",
        "acs_income_and_device_ownership",
        "fcc_broadband_coverage_by_tract",
        "active_health_facilities_registry",
        "historical_facility_closures_10yr",
    ]
    counts = {}
    for table in tables:
        q = f"SELECT COUNT(*) AS n FROM `{PROJECT}.{DATASET}.{table}` WHERE state_code = @state"
        # Facility and closure tables also carry state_code per challenge contract.
        result = next(iter(_client().query(
            q, job_config=bigquery.QueryJobConfig(
                query_parameters=[bigquery.ScalarQueryParameter("state", "STRING", STATE)]
            )
        ).result()))
        counts[table] = int(result["n"])
    return {"project": PROJECT, "dataset": DATASET, "state": STATE, "row_counts": counts}
