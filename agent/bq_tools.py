"""BigQuery-backed custom tools aligned with Section 13 of the A4I Telehealth notebook.

Queries the unified 9-feature Section 13 `v_tract_training_features` view and
`checkup_gap_model` (`LINEAR_REG`, `l2_reg = 0.1`, `enable_global_explain = TRUE`)
from either multi-state datasets (`a4i_telehealth_<state>`) or single-state `a4i_telehealth`.
"""
import os
from google.cloud import bigquery
from .rules import recommend_intervention

PROJECT = os.getenv("GOOGLE_CLOUD_PROJECT") or os.getenv("GCP_PROJECT", "")
STATE = os.getenv("STATE_CODE", "MS").strip().upper()
DATASET = os.getenv("BQ_DATASET", f"a4i_telehealth_{STATE.lower()}")
MODEL = os.getenv("BQ_MODEL", "checkup_gap_model")
VIEW = os.getenv("BQ_TRAINING_VIEW", "v_tract_training_features")
LOCATION = os.getenv("A4I_LOCATION", "US")

LEAKAGE_OR_COLLINEAR_COLS = {
    "routine_checkup_within_1yr_pct",
    "state_mean_checkup_pct",
    "satellite_only_bsl_count",
}


def _client():
    if not PROJECT:
        raise RuntimeError(
            "Set GOOGLE_CLOUD_PROJECT (or GCP_PROJECT) before invoking BigQuery tools."
        )
    return bigquery.Client(project=PROJECT, location=LOCATION)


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
    """Predict and explain tract-level checkup gaps via ML.EXPLAIN_PREDICT, then match interventions.

    Dollar costs are optional. Zero means no verified unit-cost assumption was supplied.
    """
    if not 1 <= int(top_n) <= 150:
        return {"error": "top_n must be between 1 and 150."}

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
        nearest_safety_net_km,
        top_feature_attributions
      FROM ML.EXPLAIN_PREDICT(
        MODEL `{PROJECT}.{DATASET}.{MODEL}`,
        (SELECT * FROM `{PROJECT}.{DATASET}.{VIEW}`),
        STRUCT(4 AS top_k_features)
      )
    ),
    clinic_dist AS (
      SELECT
        a.census_tract_geoid,
        ROUND(MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom)) / 1000.0, 2)
          AS nearest_active_clinic_km
      FROM `{PROJECT}.{DATASET}.acs_income_and_device_ownership` AS a
      LEFT JOIN `{PROJECT}.{DATASET}.active_health_facilities_registry` AS f
        ON a.state_code = f.state_code
      WHERE a.state_code = @state
      GROUP BY a.census_tract_geoid
    ),
    closure_dist AS (
      SELECT
        a.census_tract_geoid,
        ROUND(MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom)) / 1000.0, 2)
          AS nearest_closure_km,
        COUNTIF(ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom) <= 25000)
          AS closures_within_25km
      FROM `{PROJECT}.{DATASET}.acs_income_and_device_ownership` AS a
      LEFT JOIN `{PROJECT}.{DATASET}.historical_facility_closures_10yr` AS c
        ON a.state_code = c.state_code
      WHERE a.state_code = @state
      GROUP BY a.census_tract_geoid
    )
    SELECT
      e.*,
      a.county_name,
      a.county_fips,
      a.total_population,
      u.diabetes_pct,
      u.hypertension_pct,
      u.disability_pct,
      cl.nearest_active_clinic_km,
      cd.nearest_closure_km,
      cd.closures_within_25km
    FROM explained AS e
    INNER JOIN `{PROJECT}.{DATASET}.acs_income_and_device_ownership` AS a
      USING (census_tract_geoid)
    INNER JOIN `{PROJECT}.{DATASET}.cdc_tract_health_utilization` AS u
      USING (census_tract_geoid)
    LEFT JOIN clinic_dist AS cl USING (census_tract_geoid)
    LEFT JOIN closure_dist AS cd USING (census_tract_geoid)
    WHERE a.state_code = @state
      AND (@county_name = '' OR LOWER(a.county_name) LIKE CONCAT('%', LOWER(@county_name), '%'))
    ORDER BY e.predicted_gap_pts DESC
    LIMIT @top_n
    """

    job_config = bigquery.QueryJobConfig(query_parameters=[
        bigquery.ScalarQueryParameter("state", "STRING", STATE),
        bigquery.ScalarQueryParameter("county_name", "STRING", (county_name or "").strip()),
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
        plans.append(row)

    # Post-output Equity Audit (Section 13 Trap 5): compare prioritized tracts vs. state baseline.
    audit_sql = f"""
      SELECT
        cohort,
        COUNT(*) AS tract_count,
        ROUND(AVG(IF(b.rural_urban_context = 'Rural', 1.0, 0.0)), 4) AS rural_share,
        ROUND(AVG(a.poverty_rate), 4) AS avg_poverty_rate,
        ROUND(AVG(a.no_vehicle_rate), 4) AS avg_no_vehicle_rate,
        ROUND(AVG(a.audit_black_share), 4) AS avg_black_share,
        ROUND(AVG(a.audit_hispanic_share), 4) AS avg_hispanic_share,
        ROUND(AVG(a.audit_asian_share), 4) AS avg_asian_share,
        ROUND(AVG(a.audit_indigenous_share), 4) AS avg_indigenous_share,
        ROUND(AVG(a.audit_white_share), 4) AS avg_white_share
      FROM (
        SELECT 'prioritized_tracts' AS cohort, geoid AS census_tract_geoid
        FROM UNNEST(@geoids) AS geoid
        UNION ALL
        SELECT 'state_baseline' AS cohort, census_tract_geoid
        FROM `{PROJECT}.{DATASET}.acs_income_and_device_ownership`
        WHERE state_code = @state
      ) AS c
      INNER JOIN `{PROJECT}.{DATASET}.acs_income_and_device_ownership` AS a
        USING (census_tract_geoid)
      INNER JOIN `{PROJECT}.{DATASET}.fcc_broadband_coverage_by_tract` AS b
        USING (census_tract_geoid)
      GROUP BY cohort
    """
    audit = {}
    if plans:
        audit_job = _client().query(
            audit_sql,
            job_config=bigquery.QueryJobConfig(query_parameters=[
                bigquery.ArrayQueryParameter("geoids", "STRING", [p["census_tract_geoid"] for p in plans]),
                bigquery.ScalarQueryParameter("state", "STRING", STATE),
            ]),
        )
        for audit_row in audit_job.result():
            rec = {k: _jsonable(v) for k, v in dict(audit_row.items()).items()}
            cohort = rec.pop("cohort")
            audit[cohort] = rec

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
        "county_filter": (county_name or "").strip() or None,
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
            "cdc_checkup": "Empirical CDC PLACES (cwsq-ngmh)",
            "acs_household_access": "Empirical US Census ACS 5-Year",
            "fcc_bsl_counts": "Modeled from FCC BDC benchmarks",
            "facilities": "CMS NPPES Type-2 organizations plus HRSA HPSA context",
            "closures": "UNC Sheps Center + deactivated CMS Type-2 NPIs",
        },
        "model_caveat": "Predictions are prioritization signals from a small state sample, not causal estimates or clinical advice.",
    }


CANDIDATE_MODELS = [
    ("checkup_gap_model", "LINEAR_REG (Ridge L2=0.1 — Production)"),
    ("checkup_gap_model_elastic", "LINEAR_REG (Elastic Net L1=0.1, L2=0.1)"),
    ("checkup_gap_model_boosted_tree", "BOOSTED_TREE_REGRESSOR (depth=2, sub=0.8, L2=1.0)"),
]


def get_model_evaluation() -> dict:
    """Return ML.EVALUATE metrics, candidate model leaderboard, ML.GLOBAL_EXPLAIN, and hygiene checks."""
    client = _client()
    eval_sql = f"""
      SELECT
        ROUND(mean_absolute_error, 3) AS mae,
        ROUND(SQRT(mean_squared_error), 3) AS rmse,
        ROUND(r2_score, 3) AS r2_score,
        ROUND(explained_variance, 3) AS explained_variance
      FROM ML.EVALUATE(MODEL `{PROJECT}.{DATASET}.{MODEL}`)
    """
    global_sql = f"""
      SELECT feature, ROUND(attribution, 3) AS attribution
      FROM ML.GLOBAL_EXPLAIN(MODEL `{PROJECT}.{DATASET}.{MODEL}`)
      ORDER BY attribution DESC
    """
    feature_sql = f"""
      SELECT input AS feature_name
      FROM ML.FEATURE_INFO(MODEL `{PROJECT}.{DATASET}.{MODEL}`)
      ORDER BY input
    """

    eval_rows = [{k: _jsonable(v) for k, v in dict(r.items()).items()} for r in client.query(eval_sql).result()]
    global_rows = [{k: _jsonable(v) for k, v in dict(r.items()).items()} for r in client.query(global_sql).result()]
    trained_features = [str(r["feature_name"]) for r in client.query(feature_sql).result()]

    audit_violations = [f for f in trained_features if f.startswith("audit_")]
    leakage_violations = [f for f in trained_features if f in LEAKAGE_OR_COLLINEAR_COLS]

    # Optional candidate comparison (auto-detects trained challenger models on the same 80/20 split)
    candidate_leaderboard = []
    for model_id, family in CANDIDATE_MODELS:
        if model_id == MODEL and eval_rows:
            candidate_leaderboard.append({
                "model_name": model_id,
                "family": family,
                "is_production": True,
                **eval_rows[0],
            })
            continue
        try:
            cand_sql = f"""
              SELECT
                ROUND(mean_absolute_error, 3) AS mae,
                ROUND(SQRT(mean_squared_error), 3) AS rmse,
                ROUND(r2_score, 3) AS r2_score,
                ROUND(explained_variance, 3) AS explained_variance
              FROM ML.EVALUATE(MODEL `{PROJECT}.{DATASET}.{model_id}`)
            """
            cand_rows = list(client.query(cand_sql).result())
            if cand_rows:
                rec = {k: _jsonable(v) for k, v in dict(cand_rows[0].items()).items()}
                candidate_leaderboard.append({
                    "model_name": model_id,
                    "family": family,
                    "is_production": model_id == MODEL,
                    **rec,
                })
        except Exception:
            # Candidate model not trained in this dataset yet; skip cleanly.
            pass
    candidate_leaderboard.sort(key=lambda r: float(r.get("rmse") or 9999))

    return {
        "model": f"{PROJECT}.{DATASET}.{MODEL}",
        "validation_split": "Deterministic stratified 80/20 CUSTOM split (`is_eval` by rural_urban_context)",
        "metrics": eval_rows,
        "candidate_models": candidate_leaderboard,
        "global_explain": global_rows,
        "hygiene_check": {
            "trained_features": trained_features,
            "zero_audit_columns_verified": len(audit_violations) == 0,
            "zero_leakage_or_collinear_verified": len(leakage_violations) == 0,
            "audit_violations": audit_violations,
            "leakage_violations": leakage_violations,
        },
    }


def inspect_state_data() -> dict:
    """Return row counts for the five source tables in the active state dataset."""
    tables = [
        "cdc_tract_health_utilization",
        "acs_income_and_device_ownership",
        "fcc_broadband_coverage_by_tract",
        "active_health_facilities_registry",
        "historical_facility_closures_10yr",
    ]
    counts = {}
    client = _client()
    for table in tables:
        q = f"SELECT COUNT(*) AS n FROM `{PROJECT}.{DATASET}.{table}` WHERE state_code = @state"
        result = next(iter(client.query(
            q,
            job_config=bigquery.QueryJobConfig(
                query_parameters=[bigquery.ScalarQueryParameter("state", "STRING", STATE)]
            ),
        ).result()))
        counts[table] = int(result["n"])
    return {"project": PROJECT, "dataset": DATASET, "state": STATE, "row_counts": counts}


# Backwards-compatible alias for earlier MS-only tool callers
inspect_ms_data = inspect_state_data
