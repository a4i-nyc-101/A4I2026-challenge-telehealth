-- 03_explain_predict_and_spatial_barriers.sql
-- Read-only analytical query executed by CareBridge AI's custom Python tool.
-- Combines empirical CDC PLACES utilization, ACS household connectivity/device/vehicle counts,
-- modeled FCC BDC broadband tiers, ST_DISTANCE clinic/closure proximity, and ML.EXPLAIN_PREDICT.
-- Replace `YOUR_GCP_PROJECT_ID` with your Google Cloud project ID.

WITH clinic_dist AS (
  SELECT
    a.census_tract_geoid,
    ROUND(MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom)) / 1000.0, 2)
      AS nearest_active_clinic_km,
    ROUND(
      MIN(
        IF(
          f.is_statutory_safety_net_clinic,
          ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom),
          NULL
        )
      ) / 1000.0,
      2
    ) AS nearest_safety_net_km
  FROM `YOUR_GCP_PROJECT_ID.a4i_telehealth.acs_income_and_device_ownership` AS a
  INNER JOIN `YOUR_GCP_PROJECT_ID.a4i_telehealth.active_health_facilities_registry` AS f
    ON a.state_code = f.state_code
  WHERE a.state_code = 'MS'
  GROUP BY 1
),
closure_dist AS (
  SELECT
    a.census_tract_geoid,
    ROUND(MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom)) / 1000.0, 2)
      AS nearest_closure_km,
    COUNTIF(ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom) <= 25000)
      AS closures_within_25km
  FROM `YOUR_GCP_PROJECT_ID.a4i_telehealth.acs_income_and_device_ownership` AS a
  LEFT JOIN `YOUR_GCP_PROJECT_ID.a4i_telehealth.historical_facility_closures_10yr` AS c
    ON a.state_code = c.state_code
  WHERE a.state_code = 'MS'
  GROUP BY 1
),
explained AS (
  SELECT
    census_tract_geoid,
    predicted_checkup_gap_pct_pts,
    baseline_prediction_value,
    top_feature_attributions
  FROM ML.EXPLAIN_PREDICT(
    MODEL `YOUR_GCP_PROJECT_ID.a4i_telehealth.checkup_gap_model_v2`,
    (SELECT * FROM `YOUR_GCP_PROJECT_ID.a4i_telehealth.v_tract_training_features` WHERE state_code = 'MS'),
    STRUCT(5 AS top_k_features)
  )
)
SELECT
  u.census_tract_geoid,
  a.county_name,
  b.rural_urban_context,
  ROUND(u.checkup_gap_pct_pts, 2) AS actual_checkup_gap_pct_pts,
  ROUND(e.predicted_checkup_gap_pct_pts, 2) AS supporting_predicted_gap_pct_pts,
  ROUND(u.uninsured_adults_pct * 100, 1) AS uninsured_adults_pct,
  ROUND(u.diabetes_pct * 100, 1) AS diabetes_pct,
  ROUND(SAFE_DIVIDE(b.unserved_bsl_under_25_3_count, b.total_bsl_locations) * 100, 1)
    AS modeled_unserved_bsl_pct,
  ROUND(SAFE_DIVIDE(a.hh_no_internet_access_count, a.total_households) * 100, 1)
    AS acs_no_internet_pct,
  ROUND(SAFE_DIVIDE(a.hh_cellular_data_only_count, a.total_households) * 100, 1)
    AS acs_cellular_only_pct,
  ROUND(SAFE_DIVIDE(a.hh_no_computing_device_count, a.total_households) * 100, 1)
    AS acs_no_device_pct,
  ROUND(a.no_vehicle_rate * 100, 1) AS no_vehicle_pct,
  cd.nearest_active_clinic_km,
  cd.nearest_safety_net_km,
  cld.nearest_closure_km,
  cld.closures_within_25km,
  e.top_feature_attributions
FROM `YOUR_GCP_PROJECT_ID.a4i_telehealth.cdc_tract_health_utilization` AS u
INNER JOIN `YOUR_GCP_PROJECT_ID.a4i_telehealth.acs_income_and_device_ownership` AS a USING (census_tract_geoid)
INNER JOIN `YOUR_GCP_PROJECT_ID.a4i_telehealth.fcc_broadband_coverage_by_tract` AS b USING (census_tract_geoid)
INNER JOIN clinic_dist AS cd USING (census_tract_geoid)
LEFT JOIN closure_dist AS cld USING (census_tract_geoid)
INNER JOIN explained AS e USING (census_tract_geoid)
ORDER BY u.checkup_gap_pct_pts DESC;
