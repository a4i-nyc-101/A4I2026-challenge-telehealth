"""Custom Python tools for CareBridge AI: BQML explainability, budget allocation, and equity audit."""

from __future__ import annotations

import math
import re
import uuid
from typing import Any, Final

import google.auth
from google.cloud import bigquery

from .config import (
    BQ_DATASET,
    BQ_LOCATION,
    BQ_MODEL_NAME,
    BQ_TRAINING_VIEW,
    DATA_PROVENANCE_DISCLOSURES,
    DEFAULT_PER_TRACT_CAPS,
    DEFAULT_UNIT_COSTS_USD,
    GEOGRAPHIC_SCOPE_DISCLOSURE,
    MAX_BYTES_BILLED,
    MODEL_EVAL_SUMMARY,
    PROJECT_ID,
    TARGET_STATE,
)

# Read-only SQL guard: reject any DDL/DML/administrative statements at runtime.
_FORBIDDEN_SQL_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE|GRANT|REVOKE|CALL|EXPORT|LOAD)\b",
    re.IGNORECASE,
)

_READONLY_BQ_SCOPES: Final[list[str]] = [
    "https://www.googleapis.com/auth/bigquery.readonly",
]

# In-memory store for session draft plans (never writes to BigQuery).
_DRAFT_PLANS: dict[str, dict[str, Any]] = {}

_FEATURE_DESCRIPTIONS: Final[dict[str, str]] = {
    "unserved_bsl_share": "Modeled share of BSLs under 25/3 Mbps (FCC BDC benchmark)",
    "no_internet_share": "Share of households with no internet subscription (ACS)",
    "cellular_only_share": "Share of households relying on cellular data plans only (ACS)",
    "no_device_share": "Share of households with no computing device (ACS)",
    "no_vehicle_share": "Share of households with zero vehicles available (ACS)",
    "poverty_rate": "Share of population below federal poverty line (ACS)",
    "uninsured_adults_pct": "Empirical share of uninsured adults 18-64 (CDC PLACES)",
    "nearest_safety_net_km": "Straight-line distance (km) to nearest statutory safety-net clinic",
    "rural_urban_context": "Rural vs. Urban Comparator county context",
}


def assert_readonly_sql(sql: str) -> None:
    """Raises ValueError if SQL contains anything other than a read-only SELECT/WITH query."""
    cleaned = re.sub(r"--[^\n]*", " ", sql)
    cleaned = re.sub(r"/\*.*?\*/", " ", cleaned, flags=re.DOTALL).strip()
    if not cleaned.upper().startswith(("SELECT", "WITH")):
        raise ValueError("Runtime guardrail violation: query must begin with SELECT or WITH.")
    match = _FORBIDDEN_SQL_PATTERN.search(cleaned)
    if match:
        raise ValueError(
            f"Runtime guardrail violation: forbidden SQL keyword '{match.group(1)}' detected."
        )


def _get_readonly_bq_client() -> bigquery.Client:
    """Returns a BigQuery client using ADC; read-only SQL is enforced by assert_readonly_sql."""
    return bigquery.Client(
        project=PROJECT_ID,
        location=BQ_LOCATION,
    )


def evaluate_connectivity_for_devices(tract: dict[str, Any]) -> dict[str, Any]:
    """Determines whether household connectivity evidence justifies cellular tablet kits.

    Guardrail: Never recommend household computing devices where connectivity evidence
    is missing or inadequate, and honestly disclose modeled broadband & unknown RF tower maps.
    """
    cellular_only_share = float(tract.get("cellular_only_share") or 0.0)
    wireline_share = float(tract.get("wireline_broadband_share") or 0.0)
    no_internet_share = float(tract.get("no_internet_share") or 0.0)
    unserved_bsl_share = float(tract.get("unserved_bsl_share") or 0.0)

    has_adoption_proxy = cellular_only_share >= 0.25 or wireline_share >= 0.65
    acceptable_offline_rate = no_internet_share <= 0.22
    acceptable_modeled_bsl = unserved_bsl_share < 0.30

    adequate = bool(has_adoption_proxy and acceptable_offline_rate and acceptable_modeled_bsl)

    reasons: list[str] = []
    if not has_adoption_proxy:
        reasons.append(
            f"insufficient existing household cellular ({cellular_only_share * 100:.1f}%) "
            f"or wireline ({wireline_share * 100:.1f}%) adoption"
        )
    if not acceptable_offline_rate:
        reasons.append(
            f"high share of households with zero internet access ({no_internet_share * 100:.1f}% > 22.0%)"
        )
    if not acceptable_modeled_bsl:
        reasons.append(
            f"high [Modeled] unserved <25/3 Mbps BSL share ({unserved_bsl_share * 100:.1f}% >= 30.0%)"
        )

    return {
        "adequate_for_household_devices": adequate,
        "device_eligibility_status": (
            "ELIGIBLE_WITH_FIELD_RF_CHECK"
            if adequate
            else "BLOCKED_INADEQUATE_CONNECTIVITY"
        ),
        "cellular_rf_coverage_status": (
            "UNKNOWN_CARRIER_TOWER_POLYGONS — ACS cellular_only_share "
            f"({cellular_only_share * 100:.1f}%) is an empirical household subscription proxy only; "
            "verify LTE/5G signal at target addresses prior to kit distribution."
        ),
        "modeled_broadband_status": (
            f"[Modeled FCC BDC] {unserved_bsl_share * 100:.1f}% of BSLs under 25/3 Mbps "
            f"({int(tract.get('unserved_bsl_under_25_3_count') or 0)} of "
            f"{int(tract.get('total_bsl_locations') or 0)} locations)."
        ),
        "blocking_reasons": reasons,
    }


def compute_empirical_priority_score(tract: dict[str, Any]) -> float:
    """Computes priority score anchored in actual healthcare gaps & clinical isolation (primary)
    with BQML predicted gap as a small supporting signal.
    """
    actual_gap = float(tract.get("checkup_gap_pct_pts") or 0.0)
    uninsured_pct = float(tract.get("uninsured_adults_pct") or 0.0) * 100.0
    diabetes_pct = float(tract.get("diabetes_pct") or 0.0) * 100.0
    hypertension_pct = float(tract.get("hypertension_pct") or 0.0) * 100.0
    safety_net_km = float(tract.get("nearest_safety_net_km") or 0.0)
    closure_km = float(tract.get("nearest_closure_km") or 999.0)
    unserved_pct = float(tract.get("unserved_bsl_share") or 0.0) * 100.0
    no_device_pct = float(tract.get("no_device_share") or 0.0) * 100.0
    no_vehicle_pct = float(tract.get("no_vehicle_rate") or 0.0) * 100.0
    predicted_gap = float(tract.get("predicted_checkup_gap_pct_pts") or 0.0)

    # Primary weight (~90%): empirical CDC healthcare shortfalls, chronic burden, and spatial isolation
    empirical_health_need = (
        max(actual_gap, -1.5) * 3.0
        + uninsured_pct * 0.45
        + diabetes_pct * 0.35
        + hypertension_pct * 0.10
        + min(safety_net_km, 40.0) * 0.25
        + (4.0 if closure_km <= 25.0 else 0.0)
    )
    # Actionable digital/mobility barrier intensity
    structural_barrier = (
        unserved_pct * 0.15 + no_device_pct * 0.20 + no_vehicle_pct * 0.15
    )
    # Supporting ML signal (~10%): bounded predicted checkup gap
    supporting_ml = max(min(predicted_gap, 4.0), -2.0) * 0.6

    return round(empirical_health_need + structural_barrier + supporting_ml, 3)


def recommend_tract_intervention(
    tract: dict[str, Any],
    unit_costs: dict[str, int] | None = None,
) -> dict[str, Any]:
    """Matches a census tract to an appropriate intervention, unit count, and estimated cost."""
    costs = {**DEFAULT_UNIT_COSTS_USD, **(unit_costs or {})}
    connectivity = evaluate_connectivity_for_devices(tract)

    unserved_bsl_share = float(tract.get("unserved_bsl_share") or 0.0)
    unserved_bsl_count = int(tract.get("unserved_bsl_under_25_3_count") or 0)
    no_internet_share = float(tract.get("no_internet_share") or 0.0)
    no_device_share = float(tract.get("no_device_share") or 0.0)
    no_device_hh = int(tract.get("hh_no_computing_device_count") or 0)
    no_vehicle_rate = float(tract.get("no_vehicle_rate") or 0.0)
    safety_net_km = float(tract.get("nearest_safety_net_km") or 0.0)
    closure_km = float(tract.get("nearest_closure_km") or 999.0)
    diabetes_pct = float(tract.get("diabetes_pct") or 0.0)

    is_double_jeopardy = (safety_net_km >= 15.0 or closure_km <= 25.0) and (
        (unserved_bsl_share >= 0.28 and no_internet_share >= 0.18 and no_vehicle_rate >= 0.12)
        or (no_internet_share >= 0.30 and no_vehicle_rate >= 0.15)
        or (closure_km <= 15.0 and diabetes_pct >= 0.22 and no_vehicle_rate >= 0.10)
    )

    device_need_blocked = (
        no_device_share >= 0.08
        and no_device_hh >= DEFAULT_PER_TRACT_CAPS["min_tablet_kits_per_tract"]
        and not connectivity["adequate_for_household_devices"]
    )

    if is_double_jeopardy:
        intervention = "mobile_clinic"
        units = 1
        unit_label = "annualized weekly mobile clinic van stop + transport support"
        estimated_cost = costs["mobile_clinic_per_tract_stop"]
        rationale = (
            "Double-jeopardy offline & clinical desert: residents face severe physical clinic/closure "
            f"isolation (nearest safety-net clinic {safety_net_km:.1f} km, nearest 10-yr closure "
            f"{closure_km:.1f} km), limited vehicle access ({no_vehicle_rate * 100:.1f}% zero-vehicle), "
            f"and inadequate home internet ({no_internet_share * 100:.1f}% offline; "
            f"{unserved_bsl_share * 100:.1f}% [Modeled] unserved BSLs). Virtual-only care or standalone "
            "tablets cannot substitute for in-person preventive and chronic disease care."
        )
    elif (
        no_device_share >= 0.08
        and no_device_hh >= DEFAULT_PER_TRACT_CAPS["min_tablet_kits_per_tract"]
        and connectivity["adequate_for_household_devices"]
    ):
        intervention = "cellular_tablet_kits"
        units = min(
            max(no_device_hh, DEFAULT_PER_TRACT_CAPS["min_tablet_kits_per_tract"]),
            DEFAULT_PER_TRACT_CAPS["max_tablet_kits_per_tract"],
        )
        unit_label = "cellular-enabled tablet lending kits (12-mo LTE/5G data + onboarding)"
        estimated_cost = units * costs["cellular_tablet_kit_per_hh"]
        rationale = (
            f"Empirical ACS data shows {no_device_hh} households ({no_device_share * 100:.1f}%) lack a "
            "computing device, while proxy connectivity criteria are met "
            f"({float(tract.get('cellular_only_share') or 0.0) * 100:.1f}% cellular-data adoption, "
            f"{no_internet_share * 100:.1f}% no-internet, {unserved_bsl_share * 100:.1f}% [Modeled] "
            "unserved BSLs). Deployment is conditional on site-level carrier RF signal checks."
        )
    elif unserved_bsl_share >= 0.25 and no_internet_share >= 0.14:
        intervention = "broadband_subsidy"
        units = min(
            max(unserved_bsl_count, DEFAULT_PER_TRACT_CAPS["min_subsidized_bsls_per_tract"]),
            DEFAULT_PER_TRACT_CAPS["max_subsidized_bsls_per_tract"],
        )
        unit_label = "co-funded last-mile broadband BSL subsidies (>=100/20 Mbps target)"
        estimated_cost = units * costs["broadband_subsidy_per_bsl"]
        blocked_note = (
            f" Standalone tablet distribution was blocked ({'; '.join(connectivity['blocking_reasons'])})."
            if device_need_blocked
            else ""
        )
        rationale = (
            f"Infrastructure deficit: {unserved_bsl_count} [Modeled] BSLs ({unserved_bsl_share * 100:.1f}%) "
            f"lack 25/3 Mbps service and {no_internet_share * 100:.1f}% of households have no internet "
            f"subscription.{blocked_note} Last-mile broadband subsidy addresses connectivity before "
            "household telehealth devices are considered."
        )
    else:
        intervention = "telehealth_kiosk"
        units = 2 if int(tract.get("total_households") or 0) >= 1800 and no_device_hh >= 150 else 1
        unit_label = "community anchor telehealth kiosk(s) (FQHC / library / county clinic)"
        estimated_cost = units * costs["telehealth_kiosk_per_site"]
        blocked_note = (
            f" Household tablet lending was blocked due to connectivity gaps "
            f"({'; '.join(connectivity['blocking_reasons'])}), making a wired anchor kiosk safer."
            if device_need_blocked
            else ""
        )
        rationale = (
            f"Shared community telehealth access point recommended: actual checkup gap is "
            f"{float(tract.get('checkup_gap_pct_pts') or 0.0):+.2f} pct pts with "
            f"{float(tract.get('uninsured_adults_pct') or 0.0) * 100:.1f}% uninsured adults and "
            f"nearest safety-net clinic at {safety_net_km:.1f} km.{blocked_note}"
        )

    return {
        "recommended_intervention": intervention,
        "recommended_units": units,
        "unit_description": unit_label,
        "estimated_cost_usd": int(estimated_cost),
        "rationale": rationale,
        "connectivity_assessment": connectivity,
    }


def _format_attributions(raw_attributions: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Formats BQML ML.EXPLAIN_PREDICT top_feature_attributions with non-causal framing."""
    formatted: list[dict[str, Any]] = []
    for item in raw_attributions or []:
        feat = str(item.get("feature", ""))
        attr_val = round(float(item.get("attribution") or 0.0), 4)
        formatted.append(
            {
                "feature": feat,
                "feature_meaning": _FEATURE_DESCRIPTIONS.get(feat, feat),
                "local_linear_attribution_pct_pts": attr_val,
                "direction_in_linear_model": (
                    "associated_with_higher_predicted_gap"
                    if attr_val > 0
                    else "associated_with_lower_predicted_gap"
                ),
                "interpretation_guardrail": "statistical_association_not_proven_cause",
            }
        )
    return formatted


def _fetch_enriched_tracts(
    county_filter: str = "",
    rural_urban_filter: str = "ALL",
    tract_geoids: list[str] | None = None,
) -> list[dict[str, Any]]:
    """Executes a strictly read-only BigQuery query combining empirical data + ML.EXPLAIN_PREDICT."""
    dataset_fqn = f"{PROJECT_ID}.{BQ_DATASET}"
    model_fqn = f"{dataset_fqn}.{BQ_MODEL_NAME}"
    view_fqn = f"{dataset_fqn}.{BQ_TRAINING_VIEW}"

    sql = f"""
    WITH clinic_dist AS (
      SELECT
        a.census_tract_geoid,
        ROUND(MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom)) / 1000.0, 2)
          AS nearest_active_clinic_km,
        ROUND(MIN(IF(f.is_statutory_safety_net_clinic,
                     ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom), NULL)) / 1000.0, 2)
          AS nearest_safety_net_km,
        ARRAY_AGG(
          IF(f.is_statutory_safety_net_clinic,
             STRUCT(f.facility_name, f.facility_type, f.hpsa_primary_care_score),
             NULL)
          IGNORE NULLS
          ORDER BY ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom)
          LIMIT 1
        )[SAFE_OFFSET(0)] AS closest_safety_net_clinic
      FROM `{dataset_fqn}.acs_income_and_device_ownership` AS a
      INNER JOIN `{dataset_fqn}.active_health_facilities_registry` AS f
        ON a.state_code = f.state_code
      WHERE a.state_code = @state_code
      GROUP BY 1
    ),
    closure_dist AS (
      SELECT
        a.census_tract_geoid,
        ROUND(MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom)) / 1000.0, 2)
          AS nearest_closure_km,
        COUNTIF(ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom) <= 25000)
          AS closures_within_25km,
        ARRAY_AGG(
          STRUCT(c.facility_name, c.prior_facility_type, c.closure_year)
          ORDER BY ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom)
          LIMIT 1
        )[SAFE_OFFSET(0)] AS closest_closure
      FROM `{dataset_fqn}.acs_income_and_device_ownership` AS a
      LEFT JOIN `{dataset_fqn}.historical_facility_closures_10yr` AS c
        ON a.state_code = c.state_code
      WHERE a.state_code = @state_code
      GROUP BY 1
    ),
    explained AS (
      SELECT
        census_tract_geoid,
        predicted_checkup_gap_pct_pts,
        baseline_prediction_value,
        top_feature_attributions
      FROM ML.EXPLAIN_PREDICT(
        MODEL `{model_fqn}`,
        (SELECT * FROM `{view_fqn}` WHERE state_code = @state_code),
        STRUCT(5 AS top_k_features)
      )
    )
    SELECT
      u.census_tract_geoid,
      u.state_code,
      a.county_fips,
      a.county_name,
      b.rural_urban_context,
      u.adults_18plus_count,
      u.routine_checkup_within_1yr_pct,
      u.state_mean_checkup_pct,
      u.checkup_gap_pct_pts,
      u.uninsured_adults_pct,
      u.diabetes_pct,
      u.hypertension_pct,
      u.disability_pct,
      a.total_population,
      a.total_households,
      a.median_household_income,
      a.poverty_rate,
      a.no_vehicle_rate,
      a.hh_wireline_broadband_count,
      a.hh_cellular_data_only_count,
      a.hh_no_internet_access_count,
      a.hh_no_computing_device_count,
      a.hh_no_vehicle_count,
      SAFE_DIVIDE(a.hh_wireline_broadband_count, a.total_households) AS wireline_broadband_share,
      SAFE_DIVIDE(a.hh_cellular_data_only_count, a.total_households) AS cellular_only_share,
      SAFE_DIVIDE(a.hh_no_internet_access_count, a.total_households) AS no_internet_share,
      SAFE_DIVIDE(a.hh_no_computing_device_count, a.total_households) AS no_device_share,
      b.total_bsl_locations,
      b.unserved_bsl_under_25_3_count,
      b.underserved_bsl_25_3_to_100_20_count,
      b.fiber_bsl_count,
      b.cable_dsl_bsl_count,
      b.fixed_wireless_bsl_count,
      b.isp_provider_count,
      SAFE_DIVIDE(b.unserved_bsl_under_25_3_count, b.total_bsl_locations) AS unserved_bsl_share,
      cd.nearest_active_clinic_km,
      cd.nearest_safety_net_km,
      cd.closest_safety_net_clinic,
      cld.nearest_closure_km,
      cld.closures_within_25km,
      cld.closest_closure,
      e.predicted_checkup_gap_pct_pts,
      e.baseline_prediction_value,
      e.top_feature_attributions
    FROM `{dataset_fqn}.cdc_tract_health_utilization` AS u
    INNER JOIN `{dataset_fqn}.acs_income_and_device_ownership` AS a USING (census_tract_geoid)
    INNER JOIN `{dataset_fqn}.fcc_broadband_coverage_by_tract` AS b USING (census_tract_geoid)
    INNER JOIN clinic_dist AS cd USING (census_tract_geoid)
    LEFT JOIN closure_dist AS cld USING (census_tract_geoid)
    INNER JOIN explained AS e USING (census_tract_geoid)
    WHERE u.state_code = @state_code
      AND (@county_filter = '' OR LOWER(a.county_name) LIKE CONCAT('%', LOWER(@county_filter), '%'))
      AND (@context_filter = 'ALL' OR LOWER(b.rural_urban_context) = LOWER(@context_filter))
      AND (IFNULL(ARRAY_LENGTH(@tract_geoids), 0) = 0 OR u.census_tract_geoid IN UNNEST(@tract_geoids))
    """
    assert_readonly_sql(sql)

    clean_geoids = [g.strip() for g in (tract_geoids or []) if g.strip()]
    job_config = bigquery.QueryJobConfig(
        use_query_cache=True,
        maximum_bytes_billed=MAX_BYTES_BILLED,
        query_parameters=[
            bigquery.ScalarQueryParameter("state_code", "STRING", TARGET_STATE),
            bigquery.ScalarQueryParameter("county_filter", "STRING", county_filter.strip()),
            bigquery.ScalarQueryParameter(
                "context_filter",
                "STRING",
                rural_urban_filter.strip() if rural_urban_filter.strip() else "ALL",
            ),
            bigquery.ArrayQueryParameter("tract_geoids", "STRING", clean_geoids),
        ],
    )
    client = _get_readonly_bq_client()
    return [dict(row) for row in client.query(sql, job_config=job_config).result()]


def analyze_tract_barriers_and_interventions(
    county_filter: str = "",
    rural_urban_filter: str = "ALL",
    tract_geoids_csv: str = "",
    top_n: int = 12,
) -> dict[str, Any]:
    """Executes ML.EXPLAIN_PREDICT alongside empirical CDC healthcare gaps, ACS device/internet
    rates, modeled FCC broadband coverage, and clinic/closure distances to recommend interventions.

    Args:
        county_filter: Optional Mississippi county name filter (e.g. 'Sunflower', 'Leflore', 'Hinds').
        rural_urban_filter: 'ALL', 'Rural', or 'Urban Comparator'.
        tract_geoids_csv: Optional comma-separated 11-character census_tract_geoid strings.
        top_n: Maximum number of priority tracts to return (1 to 65).

    Returns:
        Dictionary containing primary empirical healthcare metrics, supporting ML.EXPLAIN_PREDICT
        feature attributions (with non-causal disclaimers), connectivity-safe intervention matches,
        estimated costs, and data provenance disclosures.
    """
    geoids = [g.strip() for g in tract_geoids_csv.split(",") if g.strip()]
    limit = max(1, min(int(top_n), 65))

    raw_tracts = _fetch_enriched_tracts(
        county_filter=county_filter,
        rural_urban_filter=rural_urban_filter,
        tract_geoids=geoids,
    )

    analyzed: list[dict[str, Any]] = []
    for row in raw_tracts:
        priority_score = compute_empirical_priority_score(row)
        rec = recommend_tract_intervention(row)
        actual_gap = round(float(row["checkup_gap_pct_pts"]), 2)
        pred_gap = round(float(row["predicted_checkup_gap_pct_pts"]), 2)

        snet_info = row.get("closest_safety_net_clinic") or {}
        clos_info = row.get("closest_closure") or {}

        analyzed.append(
            {
                "census_tract_geoid": row["census_tract_geoid"],
                "county_name": row["county_name"],
                "rural_urban_context": row["rural_urban_context"],
                "empirical_priority_score": priority_score,
                "primary_empirical_healthcare_evidence": {
                    "checkup_gap_pct_pts": actual_gap,
                    "routine_checkup_within_1yr_pct": round(
                        float(row["routine_checkup_within_1yr_pct"]) * 100, 1
                    ),
                    "state_mean_checkup_pct": round(
                        float(row["state_mean_checkup_pct"]) * 100, 1
                    ),
                    "uninsured_adults_pct": round(float(row["uninsured_adults_pct"]) * 100, 1),
                    "diabetes_pct": round(float(row["diabetes_pct"]) * 100, 1),
                    "hypertension_pct": round(float(row["hypertension_pct"]) * 100, 1),
                    "disability_pct": round(float(row["disability_pct"]) * 100, 1),
                    "nearest_active_clinic_km": row["nearest_active_clinic_km"],
                    "nearest_safety_net_km": row["nearest_safety_net_km"],
                    "closest_safety_net_clinic": (
                        f"{snet_info.get('facility_name')} ({snet_info.get('facility_type')}, "
                        f"HPSA={snet_info.get('hpsa_primary_care_score')})"
                        if snet_info
                        else "None recorded"
                    ),
                    "nearest_closure_km": row["nearest_closure_km"],
                    "closures_within_25km": int(row.get("closures_within_25km") or 0),
                    "closest_10yr_closure": (
                        f"{clos_info.get('facility_name')} ({clos_info.get('prior_facility_type')}, "
                        f"closed {clos_info.get('closure_year')})"
                        if clos_info
                        else "None recorded"
                    ),
                },
                "connectivity_and_socioeconomic_evidence": {
                    "total_households": int(row["total_households"]),
                    "poverty_rate_pct": round(float(row["poverty_rate"]) * 100, 1),
                    "no_vehicle_rate_pct": round(float(row["no_vehicle_rate"]) * 100, 1),
                    "acs_no_internet_pct": round(float(row["no_internet_share"]) * 100, 1),
                    "acs_cellular_only_pct": round(float(row["cellular_only_share"]) * 100, 1),
                    "acs_wireline_broadband_pct": round(
                        float(row["wireline_broadband_share"]) * 100, 1
                    ),
                    "acs_no_computing_device_pct": round(float(row["no_device_share"]) * 100, 1),
                    "acs_no_computing_device_hh_count": int(row["hh_no_computing_device_count"]),
                    "modeled_fcc_total_bsls": int(row["total_bsl_locations"]),
                    "modeled_fcc_unserved_bsls_under_25_3": int(
                        row["unserved_bsl_under_25_3_count"]
                    ),
                    "modeled_fcc_unserved_bsl_pct": round(
                        float(row["unserved_bsl_share"]) * 100, 1
                    ),
                    "modeled_fcc_isp_count": int(row["isp_provider_count"]),
                },
                "supporting_ml_explain_predict": {
                    "predicted_checkup_gap_pct_pts": pred_gap,
                    "residual_actual_minus_predicted_pts": round(actual_gap - pred_gap, 2),
                    "top_feature_attributions": _format_attributions(
                        row.get("top_feature_attributions")
                    ),
                    "causal_warning": (
                        "Supporting statistical prediction only (R2=0.3928, MAE=1.0148 pct pts). "
                        "Feature attributions show local linear model contributions, NOT proven causes."
                    ),
                },
                "intervention_recommendation": rec,
            }
        )

    analyzed.sort(key=lambda item: item["empirical_priority_score"], reverse=True)
    selected = analyzed[:limit]

    return {
        "state": TARGET_STATE,
        "geographic_scope_disclosure": GEOGRAPHIC_SCOPE_DISCLOSURE,
        "total_matching_tracts": len(analyzed),
        "returned_tracts_count": len(selected),
        "ranking_methodology": (
            "Primary ranking uses empirical CDC PLACES preventive/chronic health gaps and spatial "
            "clinic/closure isolation (~90% weight), with BQML checkup_gap_model_v2 predictions "
            "used strictly as supporting evidence (~10% weight). Protected audit_* race/ethnicity "
            "columns are excluded from model training and ranking."
        ),
        "model_evaluation_reference": MODEL_EVAL_SUMMARY,
        "unit_cost_assumptions_usd": DEFAULT_UNIT_COSTS_USD,
        "data_provenance_and_missing_info_disclosures": DATA_PROVENANCE_DISCLOSURES,
        "tracts": selected,
    }


def allocate_tracts_within_budget(
    candidate_tracts: list[dict[str, Any]],
    budget_usd: float,
    max_tablet_tracts: int = 0,
    min_kiosk_tracts: int = 0,
    unit_costs: dict[str, int] | None = None,
) -> dict[str, Any]:
    """Pure budget-constrained allocator guaranteeing total spend never exceeds budget_usd
    and never allocates devices without adequate connectivity evidence.
    """
    if budget_usd <= 0 or math.isnan(budget_usd) or math.isinf(budget_usd):
        raise ValueError("budget_usd must be a finite positive dollar amount.")

    costs = {**DEFAULT_UNIT_COSTS_USD, **(unit_costs or {})}
    hard_budget_int = int(math.floor(budget_usd))

    scored: list[tuple[float, dict[str, Any], dict[str, Any]]] = []
    for t in candidate_tracts:
        score = compute_empirical_priority_score(t)
        rec = recommend_tract_intervention(t, unit_costs=costs)
        scored.append((score, t, rec))

    scored.sort(key=lambda x: x[0], reverse=True)

    funded: list[dict[str, Any]] = []
    skipped_due_to_constraints: list[dict[str, Any]] = []
    remaining = hard_budget_int
    tablet_tract_count = 0
    kiosk_tract_count = 0
    used_geoids: set[str] = set()

    def _try_allocate(
        score: float, tract: dict[str, Any], rec: dict[str, Any], force_kiosk: bool = False
    ) -> bool:
        nonlocal remaining, tablet_tract_count, kiosk_tract_count
        geoid = str(tract["census_tract_geoid"])
        if geoid in used_geoids:
            return False

        iv = "telehealth_kiosk" if force_kiosk else rec["recommended_intervention"]
        conn = rec["connectivity_assessment"]

        # Hard guardrail: never allocate cellular_tablet_kits without adequate connectivity.
        if iv == "cellular_tablet_kits" and not conn["adequate_for_household_devices"]:
            return False

        if iv == "cellular_tablet_kits" and max_tablet_tracts > 0 and tablet_tract_count >= max_tablet_tracts:
            skipped_due_to_constraints.append(
                {
                    "census_tract_geoid": geoid,
                    "reason": f"Reached max_tablet_tracts cap ({max_tablet_tracts}).",
                }
            )
            return False

        if iv == "broadband_subsidy":
            unit_cost = costs["broadband_subsidy_per_bsl"]
            min_u = DEFAULT_PER_TRACT_CAPS["min_subsidized_bsls_per_tract"]
            desired_u = int(rec["recommended_units"])
            affordable_u = min(desired_u, remaining // unit_cost)
            if affordable_u < min_u:
                return False
            units = affordable_u
            cost = units * unit_cost
            desc = rec["unit_description"]
            rationale = rec["rationale"]
        elif iv == "cellular_tablet_kits":
            unit_cost = costs["cellular_tablet_kit_per_hh"]
            min_u = DEFAULT_PER_TRACT_CAPS["min_tablet_kits_per_tract"]
            desired_u = int(rec["recommended_units"])
            affordable_u = min(desired_u, remaining // unit_cost)
            if affordable_u < min_u:
                return False
            units = affordable_u
            cost = units * unit_cost
            desc = rec["unit_description"]
            rationale = rec["rationale"]
        elif iv == "telehealth_kiosk":
            unit_cost = costs["telehealth_kiosk_per_site"]
            desired_u = 1 if force_kiosk else int(rec["recommended_units"])
            affordable_u = min(desired_u, remaining // unit_cost)
            if affordable_u < 1:
                return False
            units = affordable_u
            cost = units * unit_cost
            desc = "community anchor telehealth kiosk(s) (FQHC / library / county clinic)"
            rationale = (
                rec["rationale"]
                if not force_kiosk
                else (
                    "Assigned community anchor telehealth kiosk to satisfy planner minimum kiosk "
                    f"constraint near safety-net care ({float(tract.get('nearest_safety_net_km') or 0.0):.1f} km)."
                )
            )
        elif iv == "mobile_clinic":
            unit_cost = costs["mobile_clinic_per_tract_stop"]
            if remaining < unit_cost:
                return False
            units = 1
            cost = unit_cost
            desc = rec["unit_description"]
            rationale = rec["rationale"]
        else:
            return False

        if cost <= 0 or cost > remaining:
            return False

        remaining -= cost
        used_geoids.add(geoid)
        if iv == "cellular_tablet_kits":
            tablet_tract_count += 1
        elif iv == "telehealth_kiosk":
            kiosk_tract_count += 1

        funded.append(
            {
                "rank": len(funded) + 1,
                "census_tract_geoid": geoid,
                "county_name": tract.get("county_name"),
                "rural_urban_context": tract.get("rural_urban_context"),
                "empirical_priority_score": score,
                "actual_checkup_gap_pct_pts": round(float(tract.get("checkup_gap_pct_pts") or 0.0), 2),
                "uninsured_adults_pct": round(float(tract.get("uninsured_adults_pct") or 0.0) * 100, 1),
                "diabetes_pct": round(float(tract.get("diabetes_pct") or 0.0) * 100, 1),
                "nearest_safety_net_km": tract.get("nearest_safety_net_km"),
                "nearest_closure_km": tract.get("nearest_closure_km"),
                "supporting_predicted_gap_pct_pts": round(
                    float(tract.get("predicted_checkup_gap_pct_pts") or 0.0), 2
                ),
                "supporting_top_attributions": _format_attributions(
                    tract.get("top_feature_attributions")
                )[:3],
                "intervention": iv,
                "units": units,
                "unit_description": desc,
                "estimated_cost_usd": cost,
                "device_eligibility_status": conn["device_eligibility_status"],
                "rationale": rationale,
            }
        )
        return True

    # Optional pre-pass if planner specifies minimum telehealth kiosk tracts near safety-net clinics
    if min_kiosk_tracts > 0:
        kiosk_candidates = sorted(
            scored,
            key=lambda x: (
                0 if x[2]["recommended_intervention"] == "telehealth_kiosk" else 1,
                -x[0],
            ),
        )
        for score, tract, rec in kiosk_candidates:
            if kiosk_tract_count >= min_kiosk_tracts:
                break
            _try_allocate(score, tract, rec, force_kiosk=True)

    # Main priority-ordered pass across remaining budget
    for score, tract, rec in scored:
        if remaining < min(costs.values()):
            break
        _try_allocate(score, tract, rec, force_kiosk=False)

    total_allocated = sum(item["estimated_cost_usd"] for item in funded)
    assert total_allocated <= hard_budget_int, "Budget invariant violated!"
    assert total_allocated <= budget_usd, "Budget invariant violated!"

    mix_summary: dict[str, dict[str, int]] = {}
    for item in funded:
        iv = item["intervention"]
        bucket = mix_summary.setdefault(iv, {"tracts": 0, "total_units": 0, "subtotal_usd": 0})
        bucket["tracts"] += 1
        bucket["total_units"] += int(item["units"])
        bucket["subtotal_usd"] += int(item["estimated_cost_usd"])

    plan_id = f"CB-MS-{uuid.uuid4().hex[:8].upper()}"
    return {
        "plan_id": plan_id,
        "geographic_scope_disclosure": GEOGRAPHIC_SCOPE_DISCLOSURE,
        "approval_status": "PENDING_HUMAN_APPROVAL",
        "funding_committed": False,
        "human_approval_gate": (
            "MANDATORY GOVERNANCE REQUIREMENT: This allocation is a non-binding planning draft. "
            "No grant funds may be committed or disbursed without explicit human planner/board "
            "review and approval via record_human_funding_decision."
        ),
        "supplied_budget_usd": round(float(budget_usd), 2),
        "total_allocated_usd": total_allocated,
        "remaining_unallocated_usd": round(float(budget_usd) - total_allocated, 2),
        "budget_utilization_pct": round((total_allocated / float(budget_usd)) * 100, 2),
        "funded_tracts_count": len(funded),
        "funded_tract_geoids": [item["census_tract_geoid"] for item in funded],
        "intervention_mix_summary": mix_summary,
        "unit_cost_assumptions_usd": costs,
        "funded_tracts": funded,
        "constraint_notes": skipped_due_to_constraints[:10],
        "disclosures": DATA_PROVENANCE_DISCLOSURES,
    }


def allocate_grant_budget(
    budget_usd: float,
    rural_only: bool = False,
    county_filter: str = "",
    max_tablet_tracts: int = 0,
    min_kiosk_tracts: int = 0,
    broadband_cost_per_bsl_usd: int = 1200,
    tablet_kit_cost_usd: int = 650,
    kiosk_cost_usd: int = 45000,
    mobile_clinic_cost_usd: int = 125000,
) -> dict[str, Any]:
    """Generates a budget-constrained Mississippi telehealth & broadband grant allocation draft.

    Strictly enforces the supplied budget ceiling, blocks devices where connectivity evidence is
    inadequate, prioritizes empirical healthcare gaps over supporting ML predictions, and marks
    the resulting plan PENDING_HUMAN_APPROVAL.

    Args:
        budget_usd: Maximum total grant budget in US dollars (e.g. 1800000 for $1.8M).
        rural_only: If True, restrict candidate tracts to Rural counties (excluding Urban Comparator).
        county_filter: Optional county name substring filter (e.g. 'Sunflower' or 'Leflore').
        max_tablet_tracts: Optional cap on number of tracts receiving cellular_tablet_kits (0 = uncapped).
        min_kiosk_tracts: Optional minimum number of tracts assigned telehealth_kiosk (0 = none forced).
        broadband_cost_per_bsl_usd: Planning unit cost per subsidized unserved BSL (default $1,200).
        tablet_kit_cost_usd: Planning unit cost per cellular tablet lending kit (default $650).
        kiosk_cost_usd: Planning unit cost per community telehealth kiosk (default $45,000).
        mobile_clinic_cost_usd: Planning annual cost per weekly mobile clinic tract stop (default $125,000).

    Returns:
        Draft allocation plan with plan_id, per-tract interventions, budget math, disclosures,
        and PENDING_HUMAN_APPROVAL governance status.
    """
    if budget_usd <= 0:
        return {
            "error": "Invalid budget_usd: supply a positive dollar budget greater than 0.",
            "approval_status": "REJECTED_INVALID_BUDGET",
            "funding_committed": False,
        }

    custom_costs = {
        "broadband_subsidy_per_bsl": max(100, int(broadband_cost_per_bsl_usd)),
        "cellular_tablet_kit_per_hh": max(100, int(tablet_kit_cost_usd)),
        "telehealth_kiosk_per_site": max(5000, int(kiosk_cost_usd)),
        "mobile_clinic_per_tract_stop": max(10000, int(mobile_clinic_cost_usd)),
    }

    candidates = _fetch_enriched_tracts(
        county_filter=county_filter,
        rural_urban_filter="Rural" if rural_only else "ALL",
    )
    if not candidates:
        return {
            "error": "No Mississippi census tracts matched the supplied county/context filters.",
            "approval_status": "NO_MATCHING_TRACTS",
            "funding_committed": False,
        }

    plan = allocate_tracts_within_budget(
        candidate_tracts=candidates,
        budget_usd=budget_usd,
        max_tablet_tracts=max(0, int(max_tablet_tracts)),
        min_kiosk_tracts=max(0, int(min_kiosk_tracts)),
        unit_costs=custom_costs,
    )
    _DRAFT_PLANS[plan["plan_id"]] = plan
    return plan


def summarize_equity_metrics(
    all_state_rows: list[dict[str, Any]],
    selected_geoids: set[str],
    intervention_by_geoid: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Pure helper computing post-allocation demographic & socioeconomic equity comparisons
    against the 6-county (65-tract) Mississippi sample baseline (not statewide).
    """
    selected_rows = [r for r in all_state_rows if str(r["census_tract_geoid"]) in selected_geoids]
    if not selected_rows:
        raise ValueError(
            "None of the specified census_tract_geoids exist in the 6-county (65-tract) sample dataset."
        )

    def _group_stats(rows: list[dict[str, Any]]) -> dict[str, Any]:
        n = len(rows)
        total_pop = sum(int(r.get("total_population") or 0) for r in rows)
        total_hh = sum(int(r.get("total_households") or 0) for r in rows)
        pop_denom = max(total_pop, 1)
        rural_count = sum(1 for r in rows if r.get("rural_urban_context") == "Rural")

        def _pop_weighted(col: str) -> float:
            num = sum(float(r.get(col) or 0.0) * int(r.get("total_population") or 0) for r in rows)
            return round((num / pop_denom) * 100.0, 2)

        def _tract_mean(col: str, pct_scale: float = 100.0) -> float:
            return round(
                (sum(float(r.get(col) or 0.0) for r in rows) / max(n, 1)) * pct_scale, 2
            )

        return {
            "tract_count": n,
            "rural_tract_count": rural_count,
            "urban_comparator_tract_count": n - rural_count,
            "rural_tract_share_pct": round((rural_count / max(n, 1)) * 100.0, 1),
            "total_population": total_pop,
            "total_households": total_hh,
            "avg_checkup_gap_pct_pts": _tract_mean("checkup_gap_pct_pts", pct_scale=1.0),
            "avg_uninsured_adults_pct": _tract_mean("uninsured_adults_pct"),
            "avg_diabetes_pct": _tract_mean("diabetes_pct"),
            "avg_poverty_rate_pct": _tract_mean("poverty_rate"),
            "avg_no_vehicle_rate_pct": _tract_mean("no_vehicle_rate"),
            "pop_weighted_audit_black_pct": _pop_weighted("audit_black_share"),
            "pop_weighted_audit_white_pct": _pop_weighted("audit_white_share"),
            "pop_weighted_audit_hispanic_pct": _pop_weighted("audit_hispanic_share"),
            "pop_weighted_audit_indigenous_pct": _pop_weighted("audit_indigenous_share"),
            "pop_weighted_audit_asian_pct": _pop_weighted("audit_asian_share"),
        }

    prioritized_stats = _group_stats(selected_rows)
    baseline_stats = _group_stats(all_state_rows)

    deltas = {
        "rural_tract_share_diff_pct_pts": round(
            prioritized_stats["rural_tract_share_pct"] - baseline_stats["rural_tract_share_pct"], 2
        ),
        "poverty_rate_diff_pct_pts": round(
            prioritized_stats["avg_poverty_rate_pct"] - baseline_stats["avg_poverty_rate_pct"], 2
        ),
        "no_vehicle_rate_diff_pct_pts": round(
            prioritized_stats["avg_no_vehicle_rate_pct"]
            - baseline_stats["avg_no_vehicle_rate_pct"],
            2,
        ),
        "audit_black_pop_share_diff_pct_pts": round(
            prioritized_stats["pop_weighted_audit_black_pct"]
            - baseline_stats["pop_weighted_audit_black_pct"],
            2,
        ),
        "audit_hispanic_pop_share_diff_pct_pts": round(
            prioritized_stats["pop_weighted_audit_hispanic_pct"]
            - baseline_stats["pop_weighted_audit_hispanic_pct"],
            2,
        ),
        "audit_indigenous_pop_share_diff_pct_pts": round(
            prioritized_stats["pop_weighted_audit_indigenous_pct"]
            - baseline_stats["pop_weighted_audit_indigenous_pct"],
            2,
        ),
    }

    findings: list[str] = []
    if prioritized_stats["rural_tract_share_pct"] < 50.0:
        findings.append(
            "URBAN CONCENTRATION WARNING: Fewer than half of prioritized tracts are Rural "
            f"({prioritized_stats['rural_tract_share_pct']}% vs. {baseline_stats['rural_tract_share_pct']}% "
            "across the 6-county, 65-tract sample baseline). Review whether Hinds County urban comparator "
            "checkup gaps crowded out rural Delta hospital-closure tracts."
        )
    else:
        findings.append(
            f"Rural balance check: {prioritized_stats['rural_tract_share_pct']}% of prioritized tracts "
            f"are Rural ({prioritized_stats['rural_tract_count']} rural vs. "
            f"{prioritized_stats['urban_comparator_tract_count']} Hinds County urban comparator, compared "
            f"with {baseline_stats['rural_tract_share_pct']}% Rural in the 6-county, 65-tract sample baseline)."
        )

    if deltas["poverty_rate_diff_pct_pts"] < -2.0:
        findings.append(
            "SOCIOECONOMIC WARNING: Prioritized tracts have a lower average poverty rate than the "
            f"6-county (65-tract) sample baseline ({deltas['poverty_rate_diff_pct_pts']:+.2f} pct pts)."
        )
    else:
        findings.append(
            "Socioeconomic targeting check: Prioritized tracts reach communities with "
            f"{prioritized_stats['avg_poverty_rate_pct']}% poverty (vs. "
            f"{baseline_stats['avg_poverty_rate_pct']}% 6-county sample baseline) and "
            f"{prioritized_stats['avg_no_vehicle_rate_pct']}% zero-vehicle households (vs. "
            f"{baseline_stats['avg_no_vehicle_rate_pct']}% 6-county sample baseline)."
        )

    by_intervention: dict[str, Any] = {}
    if intervention_by_geoid:
        grouped_iv: dict[str, list[dict[str, Any]]] = {}
        for r in selected_rows:
            iv = intervention_by_geoid.get(str(r["census_tract_geoid"]), "unspecified")
            grouped_iv.setdefault(iv, []).append(r)
        for iv, iv_rows in grouped_iv.items():
            by_intervention[iv] = _group_stats(iv_rows)

    return {
        "geographic_scope_disclosure": GEOGRAPHIC_SCOPE_DISCLOSURE,
        "audit_methodology": (
            "Post-allocation demographic equity audit against the 6-county (65-tract) Mississippi "
            "sample baseline (47 Rural tracts in Bolivar, Coahoma, Leflore, Sunflower, and Washington "
            "counties + 18 Urban Comparator tracts in Hinds County — NOT all 82 Mississippi counties). "
            "Protected audit_* race/ethnicity columns were strictly EXCLUDED from BigQuery ML training "
            "(v_tract_training_features / checkup_gap_model_v2) and intervention scoring, and joined "
            "ONLY post-selection."
        ),
        "prioritized_tracts_summary": prioritized_stats,
        "six_county_sample_baseline_summary": baseline_stats,
        "prioritized_minus_sample_baseline_pct_pts": deltas,
        "by_intervention_tier": by_intervention,
        "equity_audit_findings": findings,
    }


def run_demographic_equity_audit(
    plan_id: str = "",
    tract_geoids_csv: str = "",
) -> dict[str, Any]:
    """Runs a post-allocation demographic and socioeconomic equity audit against the 6-county
    (65-tract) Mississippi sample baseline (not the entire state of Mississippi).

    Joins ACS audit_* race/ethnicity shares, poverty_rate, no_vehicle_rate, rural_urban_context,
    and CDC health indicators AFTER tract selection to verify equitable rural, low-income, and
    demographic reach across intervention tiers within the 6-county sample.

    Args:
        plan_id: Optional draft plan_id returned by allocate_grant_budget (e.g. 'CB-MS-1A2B3C4D').
        tract_geoids_csv: Optional comma-separated 11-character census_tract_geoid list (used if plan_id is empty).

    Returns:
        Quantitative comparison of prioritized tracts vs. the 65-tract (6-county) Mississippi
        sample baseline, broken down by population-weighted audit_* demographics, poverty,
        vehicle access, and intervention tier.
    """
    intervention_map: dict[str, str] = {}
    selected_geoids: set[str] = set()

    if plan_id.strip() and plan_id.strip() in _DRAFT_PLANS:
        plan = _DRAFT_PLANS[plan_id.strip()]
        for item in plan["funded_tracts"]:
            geoid = str(item["census_tract_geoid"])
            selected_geoids.add(geoid)
            intervention_map[geoid] = str(item["intervention"])
    elif tract_geoids_csv.strip():
        selected_geoids = {g.strip() for g in tract_geoids_csv.split(",") if g.strip()}
    else:
        return {
            "error": (
                "Provide either a valid plan_id from allocate_grant_budget or a non-empty "
                "tract_geoids_csv list of 11-character census tract GEOIDs."
            )
        }

    dataset_fqn = f"{PROJECT_ID}.{BQ_DATASET}"
    sql = f"""
    SELECT
      a.census_tract_geoid,
      a.county_name,
      b.rural_urban_context,
      a.total_population,
      a.total_households,
      a.poverty_rate,
      a.no_vehicle_rate,
      a.audit_black_share,
      a.audit_white_share,
      a.audit_hispanic_share,
      a.audit_indigenous_share,
      a.audit_asian_share,
      u.checkup_gap_pct_pts,
      u.uninsured_adults_pct,
      u.diabetes_pct
    FROM `{dataset_fqn}.acs_income_and_device_ownership` AS a
    INNER JOIN `{dataset_fqn}.fcc_broadband_coverage_by_tract` AS b USING (census_tract_geoid)
    INNER JOIN `{dataset_fqn}.cdc_tract_health_utilization` AS u USING (census_tract_geoid)
    WHERE a.state_code = @state_code
    """
    assert_readonly_sql(sql)

    job_config = bigquery.QueryJobConfig(
        use_query_cache=True,
        maximum_bytes_billed=MAX_BYTES_BILLED,
        query_parameters=[
            bigquery.ScalarQueryParameter("state_code", "STRING", TARGET_STATE),
        ],
    )
    client = _get_readonly_bq_client()
    all_rows = [dict(r) for r in client.query(sql, job_config=job_config).result()]

    result = summarize_equity_metrics(
        all_state_rows=all_rows,
        selected_geoids=selected_geoids,
        intervention_by_geoid=intervention_map or None,
    )
    if plan_id.strip():
        result["audited_plan_id"] = plan_id.strip()
    return result


def record_human_funding_decision(
    plan_id: str,
    approver_name_and_role: str,
    decision: str,
    conditions_or_notes: str = "",
) -> dict[str, Any]:
    """Records a human reviewer's explicit approval, revision request, or rejection for a draft plan.

    Guardrail: CareBridge AI cannot autonomously approve or disburse grant funding. Only invoke this
    tool AFTER a human user explicitly states their approval/rejection decision in conversation.

    Args:
        plan_id: Draft plan ID generated by allocate_grant_budget.
        approver_name_and_role: Human reviewer's name and title/role provided by the user.
        decision: Must be one of 'APPROVED', 'REVISE', or 'REJECTED'.
        conditions_or_notes: Optional conditions (e.g., 'Subject to field LTE RF check and FQHC MOU').

    Returns:
        Updated in-memory governance record for the session (never writes to BigQuery).
    """
    clean_id = plan_id.strip()
    if clean_id not in _DRAFT_PLANS:
        return {
            "error": f"Unknown plan_id '{clean_id}'. Generate a draft via allocate_grant_budget first.",
            "funding_committed": False,
        }
    if not approver_name_and_role.strip():
        return {
            "error": "approver_name_and_role is required for human funding sign-off.",
            "approval_status": _DRAFT_PLANS[clean_id]["approval_status"],
            "funding_committed": False,
        }

    norm_decision = decision.strip().upper()
    if norm_decision not in {"APPROVED", "REVISE", "REJECTED"}:
        return {
            "error": "decision must be 'APPROVED', 'REVISE', or 'REJECTED'.",
            "approval_status": _DRAFT_PLANS[clean_id]["approval_status"],
            "funding_committed": False,
        }

    plan = _DRAFT_PLANS[clean_id]
    new_status = f"HUMAN_{norm_decision}"
    plan["approval_status"] = new_status
    plan["human_review_record"] = {
        "approver_name_and_role": approver_name_and_role.strip(),
        "decision": norm_decision,
        "conditions_or_notes": conditions_or_notes.strip(),
    }

    return {
        "plan_id": clean_id,
        "approval_status": new_status,
        "ready_for_grant_board_packet": norm_decision == "APPROVED",
        "total_allocated_usd": plan["total_allocated_usd"],
        "supplied_budget_usd": plan["supplied_budget_usd"],
        "human_review_record": plan["human_review_record"],
        "governance_note": (
            "In-session human review recorded. No external financial system or BigQuery table was modified."
        ),
    }
