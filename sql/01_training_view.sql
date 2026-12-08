-- Replace YOUR_PROJECT with your Google Cloud project ID.
-- Mississippi-only, tract-level training view.
-- Intentionally excludes target-defining checkup columns, all audit_* fields,
-- and satellite_only_bsl_count (exact duplicate of unserved BSL count).

CREATE OR REPLACE VIEW `YOUR_PROJECT.a4i_telehealth.v_tract_training_features` AS
WITH clinic_dist AS (
  SELECT
    a.census_tract_geoid,
    ROUND(
      MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom)) / 1000.0, 2
    ) AS nearest_active_clinic_km,
    ROUND(
      MIN(IF(
        f.is_statutory_safety_net_clinic,
        ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom),
        NULL
      )) / 1000.0, 2
    ) AS nearest_safety_net_km
  FROM `YOUR_PROJECT.a4i_telehealth.acs_income_and_device_ownership` AS a
  INNER JOIN `YOUR_PROJECT.a4i_telehealth.active_health_facilities_registry` AS f
    ON a.state_code = f.state_code
  WHERE a.state_code = 'MS'
  GROUP BY a.census_tract_geoid
)
SELECT
  u.census_tract_geoid,
  u.state_code,
  b.rural_urban_context,
  u.checkup_gap_pct_pts,

  ROUND(SAFE_DIVIDE(b.unserved_bsl_under_25_3_count, b.total_bsl_locations), 4)
    AS unserved_bsl_share,
  ROUND(SAFE_DIVIDE(a.hh_no_internet_access_count, a.total_households), 4)
    AS no_internet_share,
  ROUND(SAFE_DIVIDE(a.hh_cellular_data_only_count, a.total_households), 4)
    AS cellular_only_share,
  ROUND(SAFE_DIVIDE(a.hh_no_computing_device_count, a.total_households), 4)
    AS no_device_share,
  ROUND(SAFE_DIVIDE(a.hh_no_vehicle_count, a.total_households), 4)
    AS no_vehicle_share,
  a.poverty_rate,
  u.uninsured_adults_pct,
  u.diabetes_pct,
  u.hypertension_pct,
  u.disability_pct,
  d.nearest_active_clinic_km,
  d.nearest_safety_net_km
FROM `YOUR_PROJECT.a4i_telehealth.cdc_tract_health_utilization` AS u
INNER JOIN `YOUR_PROJECT.a4i_telehealth.acs_income_and_device_ownership` AS a
  USING (census_tract_geoid)
INNER JOIN `YOUR_PROJECT.a4i_telehealth.fcc_broadband_coverage_by_tract` AS b
  USING (census_tract_geoid)
INNER JOIN clinic_dist AS d
  USING (census_tract_geoid)
WHERE u.state_code = 'MS'
  AND a.state_code = 'MS'
  AND b.state_code = 'MS';
