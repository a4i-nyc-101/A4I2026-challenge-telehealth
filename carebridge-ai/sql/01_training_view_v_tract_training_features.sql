-- 01_training_view_v_tract_training_features.sql
-- Leakage-free, collinearity-free, race-free feature view for Mississippi (65 tracts across 6 counties).
-- Replace `YOUR_GCP_PROJECT_ID` with your Google Cloud project ID before executing.
--
-- Deliberately excluded:
--   1. routine_checkup_within_1yr_pct & state_mean_checkup_pct (algebraic target leakage -> R^2 = 1.0)
--   2. satellite_only_bsl_count (100% collinear with unserved_bsl_under_25_3_count)
--   3. audit_black_share, audit_hispanic_share, audit_asian_share, audit_indigenous_share, audit_white_share
--      (protected demographic shares reserved strictly for post-allocation equity auditing)

CREATE OR REPLACE VIEW `YOUR_GCP_PROJECT_ID.a4i_telehealth.v_tract_training_features` AS
WITH clinic_dist AS (
  SELECT
    a.census_tract_geoid,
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
  GROUP BY 1
)
SELECT
  u.census_tract_geoid,
  u.state_code,
  b.rural_urban_context,
  u.checkup_gap_pct_pts,
  SAFE_DIVIDE(b.unserved_bsl_under_25_3_count, b.total_bsl_locations) AS unserved_bsl_share,
  SAFE_DIVIDE(a.hh_no_internet_access_count, a.total_households) AS no_internet_share,
  SAFE_DIVIDE(a.hh_cellular_data_only_count, a.total_households) AS cellular_only_share,
  SAFE_DIVIDE(a.hh_no_computing_device_count, a.total_households) AS no_device_share,
  SAFE_DIVIDE(a.hh_no_vehicle_count, a.total_households) AS no_vehicle_share,
  a.poverty_rate,
  u.uninsured_adults_pct,
  d.nearest_safety_net_km
FROM `YOUR_GCP_PROJECT_ID.a4i_telehealth.cdc_tract_health_utilization` AS u
INNER JOIN `YOUR_GCP_PROJECT_ID.a4i_telehealth.acs_income_and_device_ownership` AS a
  USING (census_tract_geoid)
INNER JOIN `YOUR_GCP_PROJECT_ID.a4i_telehealth.fcc_broadband_coverage_by_tract` AS b
  USING (census_tract_geoid)
INNER JOIN clinic_dist AS d
  USING (census_tract_geoid);
