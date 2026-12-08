-- 04_demographic_equity_audit.sql
-- Post-allocation demographic and socioeconomic equity audit.
-- Compares prioritized tracts against the 6-county (65-tract) Mississippi sample baseline
-- (47 Rural Delta tracts + 18 Hinds County Urban Comparator tracts — NOT all 82 MS counties).
-- Protected audit_* columns are excluded from training and joined strictly post-selection.
-- Replace `YOUR_GCP_PROJECT_ID` and supply your prioritized GEOIDs in `prioritized_tracts`.

WITH prioritized_tracts AS (
  SELECT census_tract_geoid
  FROM UNNEST([
    '28151000600',
    '28133950100',
    '28083950300'
  ]) AS census_tract_geoid
),
base AS (
  SELECT
    a.census_tract_geoid,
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
    u.diabetes_pct,
    IF(p.census_tract_geoid IS NOT NULL, 'Prioritized Tracts', '6-County Sample Baseline (65 Tracts)')
      AS cohort
  FROM `YOUR_GCP_PROJECT_ID.a4i_telehealth.acs_income_and_device_ownership` AS a
  INNER JOIN `YOUR_GCP_PROJECT_ID.a4i_telehealth.fcc_broadband_coverage_by_tract` AS b USING (census_tract_geoid)
  INNER JOIN `YOUR_GCP_PROJECT_ID.a4i_telehealth.cdc_tract_health_utilization` AS u USING (census_tract_geoid)
  LEFT JOIN prioritized_tracts AS p USING (census_tract_geoid)
  WHERE a.state_code = 'MS'
)
SELECT
  cohort,
  COUNT(*) AS tracts,
  COUNTIF(rural_urban_context = 'Rural') AS rural_tracts,
  SUM(total_population) AS total_population,
  ROUND(AVG(poverty_rate) * 100, 2) AS avg_poverty_pct,
  ROUND(AVG(no_vehicle_rate) * 100, 2) AS avg_no_vehicle_pct,
  ROUND(SAFE_DIVIDE(SUM(audit_black_share * total_population), SUM(total_population)) * 100, 2)
    AS pop_weighted_audit_black_pct,
  ROUND(SAFE_DIVIDE(SUM(audit_white_share * total_population), SUM(total_population)) * 100, 2)
    AS pop_weighted_audit_white_pct,
  ROUND(SAFE_DIVIDE(SUM(audit_hispanic_share * total_population), SUM(total_population)) * 100, 2)
    AS pop_weighted_audit_hispanic_pct,
  ROUND(SAFE_DIVIDE(SUM(audit_indigenous_share * total_population), SUM(total_population)) * 100, 2)
    AS pop_weighted_audit_indigenous_pct,
  ROUND(SAFE_DIVIDE(SUM(audit_asian_share * total_population), SUM(total_population)) * 100, 2)
    AS pop_weighted_audit_asian_pct
FROM (
  SELECT * FROM base WHERE cohort = 'Prioritized Tracts'
  UNION ALL
  SELECT * REPLACE ('6-County Sample Baseline (65 Tracts)' AS cohort) FROM base
)
GROUP BY 1
ORDER BY 1;
