/**
 * BigQuery SQL queries and analytical post-processing for any state dataset
 * (`a4i_telehealth_<state>`).
 */

import { CONFIG, STATE_CATALOG, datasetNameForState } from './config.mjs';
import { runQuery } from './bigquery.mjs';

function assertSafeIdentifier(id, label) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error(`Invalid ${label}: ${id}`);
  }
  return id;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Evaluates the 3 Hackathon Track Lenses (Option A vs. Option B + Confidence 50-98%)
 * combining empirical rates, spatial distances, and BQML attributions when available.
 */
function evaluateThreeTracks(t, bqml) {
  const unserved = t.unserved_bsl_share ?? 0;
  const noNet = t.no_internet_share ?? 0;
  const cellOnly = t.cellular_only_share ?? 0;
  const noDev = t.no_device_share ?? 0;
  const noVeh = t.no_vehicle_rate ?? t.no_vehicle_share ?? 0;
  const uninsured = t.uninsured_adults_pct ?? 0;
  const poverty = t.poverty_rate ?? 0;
  const safetyKm = t.nearest_safety_net_km ?? 0;
  const closureKm = t.nearest_closure_km ?? 999;
  const predGap = bqml?.predicted_checkup_gap_pct_pts ?? t.checkup_gap_pct_pts ?? 0;

  // Map BQML local feature attributions if present
  const attr = {};
  for (const item of bqml?.top_feature_attributions || []) {
    attr[item.feature] = Math.abs(Number(item.attribution) || 0);
  }

  // Track 1 (After a closure): Option A = Virtual Triage Absorption | Option B = Urgent Post-Closure Physical Triage
  const closureProximity = closureKm <= 25 ? (25 - closureKm) / 25 : 0;
  const t1ScoreB =
    closureProximity * 1.35 +
    (unserved / 0.25) * 0.7 +
    (noVeh / 0.14) * 0.6 +
    Math.max(0, predGap) * 0.18 +
    (attr.unserved_bsl_share || 0) * 0.5;
  const t1ScoreA =
    (closureKm > 25 ? 0.9 : 0.25) +
    ((1 - unserved) * 0.8) +
    (cellOnly / 0.18) * 0.4 +
    ((1 - noVeh) * 0.35);
  const t1ProbB = t1ScoreB / (t1ScoreB + t1ScoreA || 1);
  const track1Choice = t1ProbB >= 0.5 ? 'B' : 'A';
  const track1Conf = Math.round(clamp(50 + Math.abs(t1ProbB - 0.5) * 96, 51, 98));

  // Track 2 (Grant cycle): Option A = Broadband Wireline Buildout | Option B = Cellular Tablet Loaner Kits
  const t2ScoreA =
    (unserved / 0.2) * 1.25 +
    ((t.isp_provider_count ?? 3) <= 2 ? 0.35 : 0) +
    (attr.unserved_bsl_share || 0) * 0.9;
  const t2ScoreB =
    ((cellOnly / 0.16) * 0.75 + (noDev / 0.11) * 0.75) * (unserved < 0.25 ? 1.15 : 0.65) +
    ((attr.cellular_only_share || 0) + (attr.no_device_share || 0)) * 0.9;
  const t2ProbA = t2ScoreA / (t2ScoreA + t2ScoreB || 1);
  const track2Choice = t2ProbA >= 0.5 ? 'A' : 'B';
  const track2Conf = Math.round(clamp(50 + Math.abs(t2ProbA - 0.5) * 96, 51, 98));

  // Track 3 (FQHC operating year): Option A = Fixed Telehealth Kiosks | Option B = Weekly Mobile Van ("Wheels")
  const t3ScoreB =
    (unserved / 0.22) * 0.9 +
    (noVeh / 0.13) * 0.85 +
    (safetyKm / 15) * 0.85 +
    (noNet / 0.18) * 0.5 +
    ((attr.no_vehicle_share || 0) + (attr.nearest_safety_net_km || 0)) * 0.8;
  const t3ScoreA =
    (safetyKm < 12 ? 0.85 : 0.25) +
    (uninsured / 0.16) * 0.6 +
    (poverty / 0.28) * 0.45 +
    ((1 - unserved) * 0.55) +
    (attr.uninsured_adults_pct || 0) * 0.6;
  const t3ProbB = t3ScoreB / (t3ScoreB + t3ScoreA || 1);
  const track3Choice = t3ProbB >= 0.5 ? 'B' : 'A';
  const track3Conf = Math.round(clamp(50 + Math.abs(t3ProbB - 0.5) * 96, 51, 98));

  return {
    track1_choice: track1Choice,
    track1_label: track1Choice === 'B' ? 'Option B: Post-Closure Physical Triage' : 'Option A: Virtual Care Absorption',
    track1_conf: track1Conf,
    track2_choice: track2Choice,
    track2_label: track2Choice === 'A' ? 'Option A: Wireline Broadband Buildout' : 'Option B: Cellular Tablet Loaner Kits',
    track2_conf: track2Conf,
    track3_choice: track3Choice,
    track3_label: track3Choice === 'B' ? 'Option B: Weekly Mobile Van (Wheels)' : 'Option A: FQHC / Library Telehealth Kiosk',
    track3_conf: track3Conf,
  };
}

function buildCountyDecisions(tracts) {
  const byCounty = new Map();
  for (const t of tracts) {
    if (!byCounty.has(t.county_name)) byCounty.set(t.county_name, []);
    byCounty.get(t.county_name).push(t);
  }

  const summarizeTrack = (rows, choiceKey, confKey, labelA, labelB) => {
    let popA = 0;
    let popB = 0;
    let countA = 0;
    let countB = 0;
    let weightedConfSum = 0;
    let totalPop = 0;

    for (const r of rows) {
      const pop = Math.max(1, r.total_population || 1);
      totalPop += pop;
      if (r[choiceKey] === 'A') {
        popA += pop;
        countA += 1;
      } else {
        popB += pop;
        countB += 1;
      }
      weightedConfSum += (r[confKey] || 50) * pop;
    }

    const winner = popA >= popB ? 'A' : 'B';
    const consensusShare = (winner === 'A' ? popA : popB) / (totalPop || 1);
    const avgTractConf = weightedConfSum / (totalPop || 1);
    // Combine tract-level attribution margin with within-county population consensus
    const confidence = Math.round(clamp(avgTractConf * 0.55 + consensusShare * 100 * 0.45, 51, 98));

    return {
      winner,
      recommendation: winner === 'A' ? labelA : labelB,
      confidence,
      tractsA: countA,
      tractsB: countB,
      consensusPct: Math.round(consensusShare * 100),
    };
  };

  return [...byCounty.entries()]
    .map(([countyName, rows]) => ({
      countyName,
      context: rows[0]?.rural_urban_context || 'Rural',
      tractCount: rows.length,
      totalPopulation: rows.reduce((s, r) => s + (r.total_population || 0), 0),
      avgActualGap: Number(mean(rows, (r) => r.checkup_gap_pct_pts).toFixed(2)),
      avgPredictedGap: Number(mean(rows, (r) => r.bqml_predicted_gap ?? r.checkup_gap_pct_pts).toFixed(2)),
      closuresWithin25km: Math.max(0, ...rows.map((r) => r.closures_within_25km || 0)),
      track1: summarizeTrack(
        rows,
        'track1_choice',
        'track1_conf',
        'Option A: Virtual Care Absorption',
        'Option B: Post-Closure Physical Triage'
      ),
      track2: summarizeTrack(
        rows,
        'track2_choice',
        'track2_conf',
        'Option A: Wireline Broadband Buildout',
        'Option B: Cellular Tablet Loaner Kits'
      ),
      track3: summarizeTrack(
        rows,
        'track3_choice',
        'track3_conf',
        'Option A: Telehealth Kiosks',
        'Option B: Weekly Mobile Van (Wheels)'
      ),
    }))
    .sort((a, b) => b.avgPredictedGap - a.avgPredictedGap);
}

const FEATURE_BARRIER_LABELS = {
  unserved_bsl_share: 'Unserved Broadband (<25/3 Mbps)',
  no_internet_share: 'No Home Internet',
  cellular_only_share: 'Cellular-Data-Only Households',
  no_device_share: 'No Home Computing Device',
  uninsured_adults_pct: 'Uninsured Adults',
  poverty_rate: 'Household Poverty',
  no_vehicle_share: 'Zero-Vehicle Isolation',
  nearest_safety_net_km: 'Distance to Safety-Net Clinic',
  rural_urban_context: 'Rural Geographic Isolation',
};

/**
 * Attribution-driven intervention matching aligned with Section 13 of the A4I notebook.
 * Combines live `ML.EXPLAIN_PREDICT` top feature attributions (when present) with
 * hard infrastructure and double-jeopardy guardrails.
 */
function classifyIntervention(t, bqml = null) {
  const unserved = t.unserved_bsl_share ?? 0;
  const noNet = t.no_internet_share ?? 0;
  const cellOnly = t.cellular_only_share ?? 0;
  const noDev = t.no_device_share ?? 0;
  const noVeh = t.no_vehicle_share ?? 0;
  const safetyNetKm = t.nearest_safety_net_km ?? 0;
  const closureKm = t.nearest_closure_km ?? 999;

  // Parse positive BQML local feature attributions pushing predicted checkup gap upward
  const signedAttrs = (bqml?.top_feature_attributions || [])
    .map((item) => ({
      feature: item.feature,
      attribution: Number(item.attribution) || 0,
    }))
    .sort((a, b) => b.attribution - a.attribution);
  const topPositiveAttr = signedAttrs.find((a) => a.attribution > 0) || null;
  const sumPos = (keys) =>
    signedAttrs
      .filter((a) => keys.includes(a.feature) && a.attribution > 0)
      .reduce((acc, a) => acc + a.attribution, 0);

  const wirelineAttr = sumPos(['unserved_bsl_share', 'no_internet_share']);
  const deviceAttr = sumPos(['no_device_share', 'cellular_only_share']);
  const physicalAttr = sumPos(['nearest_safety_net_km', 'no_vehicle_share']);

  const driverPrefix = topPositiveAttr
    ? `BQML top driver: ${FEATURE_BARRIER_LABELS[topPositiveAttr.feature] || topPositiveAttr.feature} (+${topPositiveAttr.attribution.toFixed(2)} pts). `
    : '';

  // Double-jeopardy offline desert: severe connectivity deficit + physical/transport isolation
  const isOfflineDesert =
    unserved >= 0.24 &&
    (noNet >= 0.15 || noDev >= 0.11) &&
    (safetyNetKm >= 15 || (closureKm <= 25 && noVeh >= 0.10) || (physicalAttr > 0 && noVeh >= 0.12));

  // Fallback empirical ranking when BQML attributions are unavailable or all non-positive
  const barrierCandidates = [
    { key: 'unserved_bsl_share', label: 'Unserved Broadband (<25/3 Mbps)', value: unserved, threshold: 0.15 },
    { key: 'no_internet_share', label: 'No Home Internet', value: noNet, threshold: 0.14 },
    { key: 'cellular_only_share', label: 'Cellular-Data-Only Households', value: cellOnly, threshold: 0.14 },
    { key: 'no_device_share', label: 'No Home Computing Device', value: noDev, threshold: 0.1 },
    { key: 'uninsured_adults_pct', label: 'Uninsured Adults', value: t.uninsured_adults_pct ?? 0, threshold: 0.14 },
    { key: 'poverty_rate', label: 'Household Poverty', value: t.poverty_rate ?? 0, threshold: 0.25 },
    { key: 'no_vehicle_share', label: 'Zero-Vehicle Isolation', value: noVeh, threshold: 0.1 },
  ].sort((a, b) => b.value / b.threshold - a.value / a.threshold);

  const primaryBarrier = topPositiveAttr
    ? FEATURE_BARRIER_LABELS[topPositiveAttr.feature] || topPositiveAttr.feature
    : barrierCandidates[0]?.label || 'Mixed Access Barriers';

  if (isOfflineDesert) {
    return {
      tier: 'mobile_van',
      label: 'Mobile Clinic Van & NEMT',
      shortLabel: 'Mobile Clinic Van',
      isDoubleJeopardy: true,
      primaryBarrier,
      rationale: `${driverPrefix}Double-jeopardy offline desert: ${(unserved * 100).toFixed(1)}% unserved BSLs and ${(noNet * 100).toFixed(1)}% without home internet, paired with ${safetyNetKm.toFixed(1)} km to nearest safety-net clinic${closureKm <= 25 ? ` and a 10-yr closure ${closureKm.toFixed(1)} km away` : ''}. Video-only care will fail without physical outreach.`,
    };
  }

  if (unserved >= 0.18 || (wirelineAttr > deviceAttr && wirelineAttr > 0 && unserved >= 0.14)) {
    return {
      tier: 'wireline_subsidy',
      label: 'Fixed-Broadband Last-Mile Subsidy',
      shortLabel: 'Wireline Subsidy',
      isDoubleJeopardy: false,
      primaryBarrier,
      rationale: `${driverPrefix}${(unserved * 100).toFixed(1)}% of locations lack 25/3 Mbps wireline broadband (${t.unserved_bsl_under_25_3_count} unserved BSLs, ${t.isp_provider_count} ISPs). Infrastructure buildout is needed before video visits can work reliably.`,
    };
  }

  if (
    unserved < 0.18 &&
    (cellOnly >= 0.14 ||
      noDev >= 0.09 ||
      (deviceAttr > wirelineAttr && deviceAttr > 0 && (cellOnly >= 0.10 || noDev >= 0.07)))
  ) {
    return {
      tier: 'tablet_kit',
      label: 'Cellular-Enabled Tablet Lending Kits',
      shortLabel: 'Cellular Tablet Kits',
      isDoubleJeopardy: false,
      primaryBarrier,
      rationale: `${driverPrefix}Adequate signal footprint (${(unserved * 100).toFixed(1)}% unserved BSLs), but ${(cellOnly * 100).toFixed(1)}% rely on cellular-only plans and ${(noDev * 100).toFixed(1)}% lack a computing device. Lending cellular tablets bridges the screen gap quickly.`,
    };
  }

  const effectiveGap = bqml?.predicted_checkup_gap_pct_pts ?? t.checkup_gap_pct_pts ?? 0;
  if (effectiveGap > 0.5 || t.checkup_gap_pct_pts > 0.5 || noNet >= 0.12 || (t.uninsured_adults_pct ?? 0) >= 0.15) {
    return {
      tier: 'telehealth_kiosk',
      label: 'Community Telehealth Kiosk (Library / FQHC)',
      shortLabel: 'Telehealth Kiosk',
      isDoubleJeopardy: false,
      primaryBarrier,
      rationale: `${driverPrefix}Checkup gap of ${t.checkup_gap_pct_pts >= 0 ? '+' : ''}${t.checkup_gap_pct_pts.toFixed(2)} pts with ${((t.uninsured_adults_pct ?? 0) * 100).toFixed(1)}% uninsured and ${(noNet * 100).toFixed(1)}% offline households. Placing assisted telehealth kiosks at local anchor sites lowers cost and digital literacy friction.`,
    };
  }

  return {
    tier: 'baseline_monitor',
    label: 'Baseline Monitoring & Navigation',
    shortLabel: 'Baseline Monitor',
    isDoubleJeopardy: false,
    primaryBarrier,
    rationale: `${driverPrefix}Performs near or above state checkup baseline (${t.checkup_gap_pct_pts >= 0 ? '+' : ''}${t.checkup_gap_pct_pts.toFixed(2)} pts) with moderate connectivity. Focus on preventive outreach and chronic-care navigation.`,
  };
}

function mean(arr, getter) {
  const vals = arr.map(getter).filter((v) => typeof v === 'number' && !Number.isNaN(v));
  if (!vals.length) return 0;
  return vals.reduce((acc, v) => acc + v, 0) / vals.length;
}

function buildEquityAudit(tracts) {
  if (!tracts.length) return null;
  const sortedByGap = [...tracts].sort((a, b) => (b.checkup_gap_pct_pts ?? 0) - (a.checkup_gap_pct_pts ?? 0));
  const topCount = Math.max(5, Math.ceil(tracts.length * 0.25));
  const topQuartile = sortedByGap.slice(0, topCount);
  const doubleJeopardy = tracts.filter((t) => t.is_double_jeopardy);

  const summarize = (group) => ({
    count: group.length,
    totalPopulation: group.reduce((s, t) => s + (t.total_population || 0), 0),
    ruralShare: group.length ? group.filter((t) => t.rural_urban_context === 'Rural').length / group.length : 0,
    avgCheckupGap: mean(group, (t) => t.checkup_gap_pct_pts),
    avgPovertyRate: mean(group, (t) => t.poverty_rate),
    avgNoVehicleRate: mean(group, (t) => t.no_vehicle_rate),
    avgNoInternetShare: mean(group, (t) => t.no_internet_share),
    avgUnservedBslShare: mean(group, (t) => t.unserved_bsl_share),
    auditBlackShare: mean(group, (t) => t.audit_black_share),
    auditHispanicShare: mean(group, (t) => t.audit_hispanic_share),
    auditWhiteShare: mean(group, (t) => t.audit_white_share),
    auditAsianShare: mean(group, (t) => t.audit_asian_share),
    auditIndigenousShare: mean(group, (t) => t.audit_indigenous_share),
  });

  return {
    note: 'Post-output Equity Audit: audit_* demographic columns are strictly excluded from barrier scoring and BigQuery ML training, and joined only after prioritization to evaluate distributional equity.',
    stateBaseline: summarize(tracts),
    topQuartileGap: summarize(topQuartile),
    doubleJeopardy: summarize(doubleJeopardy),
  };
}

/**
 * Optionally inspects if a trained `checkup_gap_model` exists in this state's dataset,
 * and if so fetches live `ML.EVALUATE`, `ML.GLOBAL_EXPLAIN`, and `ML.EXPLAIN_PREDICT` attributions.
 */
async function tryFetchBqmlBundle(project, dataset) {
  try {
    const evalSql = `
      SELECT
        ROUND(mean_absolute_error, 3) AS mae,
        ROUND(SQRT(mean_squared_error), 3) AS rmse,
        ROUND(r2_score, 3) AS r2_score,
        ROUND(explained_variance, 3) AS explained_variance
      FROM ML.EVALUATE(MODEL \`${project}.${dataset}.checkup_gap_model\`)
    `;

    const globalSql = `
      SELECT
        feature,
        ROUND(attribution, 3) AS attribution
      FROM ML.GLOBAL_EXPLAIN(MODEL \`${project}.${dataset}.checkup_gap_model\`)
      ORDER BY attribution DESC
    `;

    const explainSql = `
      SELECT
        census_tract_geoid,
        ROUND(predicted_checkup_gap_pct_pts, 2) AS predicted_checkup_gap_pct_pts,
        top_feature_attributions
      FROM ML.EXPLAIN_PREDICT(
        MODEL \`${project}.${dataset}.checkup_gap_model\`,
        (SELECT * FROM \`${project}.${dataset}.v_tract_training_features\`),
        STRUCT(4 AS top_k_features)
      )
    `;

    const featureInfoSql = `
      SELECT input AS feature_name
      FROM ML.FEATURE_INFO(MODEL \`${project}.${dataset}.checkup_gap_model\`)
      ORDER BY input
    `;

    const candidateSpecs = [
      { id: 'checkup_gap_model_elastic', family: 'LINEAR_REG (Elastic Net L1=0.1, L2=0.1)' },
      { id: 'checkup_gap_model_boosted_tree', family: 'BOOSTED_TREE_REGRESSOR (depth=2, sub=0.8, L2=1.0)' },
    ];

    const [evalRes, globalRes, explainRes, featureInfoRes, ...candSettled] = await Promise.all([
      runQuery(evalSql, { projectId: project }),
      runQuery(globalSql, { projectId: project }),
      runQuery(explainSql, { projectId: project }),
      runQuery(featureInfoSql, { projectId: project }),
      ...candidateSpecs.map((spec) =>
        runQuery(
          `
            SELECT
              ROUND(mean_absolute_error, 3) AS mae,
              ROUND(SQRT(mean_squared_error), 3) AS rmse,
              ROUND(r2_score, 3) AS r2_score,
              ROUND(explained_variance, 3) AS explained_variance
            FROM ML.EVALUATE(MODEL \`${project}.${dataset}.${spec.id}\`)
          `,
          { projectId: project }
        )
          .then((res) => (res.rows[0] ? { modelName: spec.id, family: spec.family, isProduction: false, ...res.rows[0] } : null))
          .catch(() => null)
      ),
    ]);

    const candidateModels = [
      ...(evalRes.rows[0]
        ? [
            {
              modelName: 'checkup_gap_model',
              family: 'LINEAR_REG (Ridge L2=0.1 — Production)',
              isProduction: true,
              ...evalRes.rows[0],
            },
          ]
        : []),
      ...candSettled.filter(Boolean),
    ].sort((a, b) => (a.rmse ?? 9999) - (b.rmse ?? 9999));

    const trainedFeatures = (featureInfoRes.rows || []).map((r) => r.feature_name);
    const auditColsPresent = trainedFeatures.filter((f) => f.startsWith('audit_'));
    const leakageCols = new Set([
      'routine_checkup_within_1yr_pct',
      'state_mean_checkup_pct',
      'satellite_only_bsl_count',
    ]);
    const leakageColsPresent = trainedFeatures.filter((f) => leakageCols.has(f));

    const perTract = new Map();
    for (const row of explainRes.rows) {
      perTract.set(row.census_tract_geoid, {
        predicted_checkup_gap_pct_pts: row.predicted_checkup_gap_pct_pts,
        top_feature_attributions: row.top_feature_attributions || [],
      });
    }

    return {
      modelName: `${dataset}.checkup_gap_model`,
      modelType: 'LINEAR_REG (Ridge L2=0.1, Stratified 80/20 CUSTOM split, ENABLE_GLOBAL_EXPLAIN=TRUE)',
      validationSplit: 'Deterministic stratified 80/20 CUSTOM split (is_eval by rural_urban_context)',
      evaluation: evalRes.rows[0] || null,
      candidateModels,
      globalExplain: globalRes.rows || [],
      trainedFeatures,
      zeroAuditColumnsVerified: auditColsPresent.length === 0,
      zeroLeakageColumnsVerified: leakageColsPresent.length === 0,
      excludedForHygiene: [
        'routine_checkup_within_1yr_pct (target leakage)',
        'state_mean_checkup_pct (target leakage)',
        'satellite_only_bsl_count (collinear duplicate)',
        'audit_* demographic shares (post-output Equity Audit only)',
      ],
      perTract,
    };
  } catch {
    return null;
  }
}

export async function fetchStateOverview(
  stateCode,
  { datasetOverride, includeGeometry = true, simplifyMeters = 0 } = {}
) {
  const project = assertSafeIdentifier(CONFIG.projectId, 'projectId');
  const dataset = assertSafeIdentifier(datasetOverride || datasetNameForState(stateCode), 'dataset');
  const fq = `${project}.${dataset}`;

  const safeSimplify = Number.isFinite(Number(simplifyMeters))
    ? Math.max(0, Math.min(2000, Math.round(Number(simplifyMeters))))
    : 0;
  const geomSelect = includeGeometry
    ? safeSimplify > 0
      ? `ST_ASGEOJSON(ST_SIMPLIFY(a.tract_geom, ${safeSimplify})) AS tract_geojson`
      : `ST_ASGEOJSON(a.tract_geom) AS tract_geojson`
    : `CAST(NULL AS STRING) AS tract_geojson`;

  const tractsSql = `
    WITH clinic_dist AS (
      SELECT
        a.census_tract_geoid,
        ROUND(MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom)) / 1000.0, 2) AS nearest_active_clinic_km,
        ROUND(
          MIN(IF(f.is_statutory_safety_net_clinic, ST_DISTANCE(ST_CENTROID(a.tract_geom), f.facility_geom), NULL)) / 1000.0,
          2
        ) AS nearest_safety_net_km
      FROM \`${fq}.acs_income_and_device_ownership\` AS a
      INNER JOIN \`${fq}.active_health_facilities_registry\` AS f
        ON a.state_code = f.state_code
      GROUP BY 1
    ),
    closure_dist AS (
      SELECT
        a.census_tract_geoid,
        ROUND(MIN(ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom)) / 1000.0, 2) AS nearest_closure_km,
        COUNTIF(ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom) <= 25000) AS closures_within_25km,
        ARRAY_AGG(
          STRUCT(c.facility_name, c.closure_year, c.prior_facility_type)
          ORDER BY ST_DISTANCE(ST_CENTROID(a.tract_geom), c.closure_geom) ASC
          LIMIT 1
        )[SAFE_OFFSET(0)] AS nearest_closure
      FROM \`${fq}.acs_income_and_device_ownership\` AS a
      LEFT JOIN \`${fq}.historical_facility_closures_10yr\` AS c
        ON a.state_code = c.state_code
      GROUP BY 1
    )
    SELECT
      u.census_tract_geoid,
      u.state_code,
      a.county_fips,
      a.county_name,
      b.rural_urban_context,
      u.measurement_year,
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
      a.assistance_rate,
      a.hh_wireline_broadband_count,
      a.hh_cellular_data_only_count,
      a.hh_no_internet_access_count,
      a.hh_no_computing_device_count,
      a.hh_no_vehicle_count,
      ROUND(SAFE_DIVIDE(a.hh_no_internet_access_count, a.total_households), 4) AS no_internet_share,
      ROUND(SAFE_DIVIDE(a.hh_cellular_data_only_count, a.total_households), 4) AS cellular_only_share,
      ROUND(SAFE_DIVIDE(a.hh_no_computing_device_count, a.total_households), 4) AS no_device_share,
      ROUND(SAFE_DIVIDE(a.hh_no_vehicle_count, a.total_households), 4) AS no_vehicle_share,
      ROUND(SAFE_DIVIDE(a.hh_wireline_broadband_count, a.total_households), 4) AS wireline_broadband_share,
      b.total_bsl_locations,
      b.unserved_bsl_under_25_3_count,
      b.underserved_bsl_25_3_to_100_20_count,
      b.fiber_bsl_count,
      b.cable_dsl_bsl_count,
      b.fixed_wireless_bsl_count,
      b.isp_provider_count,
      ROUND(SAFE_DIVIDE(b.unserved_bsl_under_25_3_count, b.total_bsl_locations), 4) AS unserved_bsl_share,
      ROUND(SAFE_DIVIDE(b.underserved_bsl_25_3_to_100_20_count, b.total_bsl_locations), 4) AS underserved_bsl_share,
      a.audit_black_share,
      a.audit_hispanic_share,
      a.audit_asian_share,
      a.audit_indigenous_share,
      a.audit_white_share,
      a.latitude,
      a.longitude,
      d.nearest_active_clinic_km,
      d.nearest_safety_net_km,
      cd.nearest_closure_km,
      cd.closures_within_25km,
      cd.nearest_closure.facility_name AS nearest_closure_name,
      cd.nearest_closure.closure_year AS nearest_closure_year,
      cd.nearest_closure.prior_facility_type AS nearest_closure_type,
      u.data_provenance AS cdc_provenance,
      a.data_provenance AS acs_provenance,
      b.data_provenance AS fcc_provenance,
      ${geomSelect}
    FROM \`${fq}.cdc_tract_health_utilization\` AS u
    INNER JOIN \`${fq}.acs_income_and_device_ownership\` AS a USING (census_tract_geoid)
    INNER JOIN \`${fq}.fcc_broadband_coverage_by_tract\` AS b USING (census_tract_geoid)
    LEFT JOIN clinic_dist AS d USING (census_tract_geoid)
    LEFT JOIN closure_dist AS cd USING (census_tract_geoid)
    ORDER BY u.checkup_gap_pct_pts DESC
  `;

  const facilitiesSql = `
    SELECT
      facility_npi,
      state_code,
      county_name,
      city,
      zip_code,
      facility_name,
      taxonomy_code,
      facility_type,
      hpsa_primary_care_score,
      is_statutory_safety_net_clinic,
      latitude,
      longitude,
      data_provenance
    FROM \`${fq}.active_health_facilities_registry\`
    ORDER BY is_statutory_safety_net_clinic DESC, hpsa_primary_care_score DESC
  `;

  const closuresSql = `
    SELECT
      closure_event_id,
      npi,
      state_code,
      county_name,
      city,
      facility_name,
      prior_facility_type,
      closure_year,
      closure_reason_or_status,
      latitude,
      longitude,
      data_provenance
    FROM \`${fq}.historical_facility_closures_10yr\`
    ORDER BY closure_year DESC
  `;

  const [tractsRes, facilitiesRes, closuresRes, bqmlBundle] = await Promise.all([
    runQuery(tractsSql, { projectId: project }),
    runQuery(facilitiesSql, { projectId: project }),
    runQuery(closuresSql, { projectId: project }),
    tryFetchBqmlBundle(project, dataset),
  ]);

  const tracts = [];
  const geoFeatures = [];

  for (const row of tractsRes.rows) {
    const { tract_geojson, ...props } = row;
    const bqml = bqmlBundle?.perTract?.get(props.census_tract_geoid) || null;
    const plan = classifyIntervention(props, bqml);
    const trackEval = evaluateThreeTracks(props, bqml);
    const predictedGap = bqml?.predicted_checkup_gap_pct_pts ?? null;
    const residual =
      predictedGap != null && props.checkup_gap_pct_pts != null
        ? Number((props.checkup_gap_pct_pts - predictedGap).toFixed(2))
        : null;

    const enriched = {
      ...props,
      intervention_tier: plan.tier,
      intervention_label: plan.label,
      intervention_short: plan.shortLabel,
      intervention_rationale: plan.rationale,
      primary_barrier: plan.primaryBarrier,
      is_double_jeopardy: plan.isDoubleJeopardy,
      bqml_predicted_gap: predictedGap,
      bqml_residual: residual,
      bqml_top_attributions: bqml?.top_feature_attributions ?? null,
      ...trackEval,
    };

    tracts.push(enriched);

    if (tract_geojson) {
      try {
        geoFeatures.push({
          type: 'Feature',
          id: props.census_tract_geoid,
          geometry: JSON.parse(tract_geojson),
          properties: enriched,
        });
      } catch {
        // Skip malformed geometry string if any
      }
    }
  }

  const ruralTracts = tracts.filter((t) => t.rural_urban_context === 'Rural');
  const urbanTracts = tracts.filter((t) => t.rural_urban_context !== 'Rural');
  const counties = [...new Set(tracts.map((t) => t.county_name))].sort();
  const safetyNetCount = facilitiesRes.rows.filter((f) => f.is_statutory_safety_net_clinic).length;

  const tierCounts = {};
  for (const t of tracts) {
    tierCounts[t.intervention_tier] = (tierCounts[t.intervention_tier] || 0) + 1;
  }

  const catalogMeta = STATE_CATALOG[stateCode] || {
    code: stateCode,
    name: stateCode,
    fips: tracts[0]?.census_tract_geoid?.slice(0, 2) || '',
    dataset,
    focusArea: `${counties.length} counties loaded from ${dataset}`,
    highlight: 'Dynamically discovered BigQuery state dataset',
  };

  const gapValues = tracts.map((t) => t.checkup_gap_pct_pts).filter((v) => typeof v === 'number');
  const minGap = gapValues.length ? Math.min(...gapValues) : 0;
  const maxGap = gapValues.length ? Math.max(...gapValues) : 0;

  return {
    meta: {
      ...catalogMeta,
      projectId: project,
      dataset,
      hasBqmlModel: Boolean(bqmlBundle),
      fetchedAt: new Date().toISOString(),
      bqBytesProcessed:
        tractsRes.totalBytesProcessed +
        facilitiesRes.totalBytesProcessed +
        closuresRes.totalBytesProcessed,
    },
    bqml: bqmlBundle
      ? {
          modelName: bqmlBundle.modelName,
          modelType: bqmlBundle.modelType,
          validationSplit: bqmlBundle.validationSplit,
          evaluation: bqmlBundle.evaluation,
          candidateModels: bqmlBundle.candidateModels,
          globalExplain: bqmlBundle.globalExplain,
          trainedFeatures: bqmlBundle.trainedFeatures,
          zeroAuditColumnsVerified: bqmlBundle.zeroAuditColumnsVerified,
          zeroLeakageColumnsVerified: bqmlBundle.zeroLeakageColumnsVerified,
          excludedForHygiene: bqmlBundle.excludedForHygiene,
        }
      : null,
    summary: {
      totalTracts: tracts.length,
      ruralTracts: ruralTracts.length,
      urbanTracts: urbanTracts.length,
      counties,
      stateMeanCheckupPct: tracts[0]?.state_mean_checkup_pct ?? 0,
      minCheckupGapPts: Number(minGap.toFixed(2)),
      maxCheckupGapPts: Number(maxGap.toFixed(2)),
      gapSpreadPts: Number((maxGap - minGap).toFixed(2)),
      avgUnservedBslShare: Number(mean(tracts, (t) => t.unserved_bsl_share).toFixed(4)),
      avgNoInternetShare: Number(mean(tracts, (t) => t.no_internet_share).toFixed(4)),
      avgNoDeviceShare: Number(mean(tracts, (t) => t.no_device_share).toFixed(4)),
      doubleJeopardyCount: tracts.filter((t) => t.is_double_jeopardy).length,
      activeFacilitiesCount: facilitiesRes.rows.length,
      safetyNetCount,
      closuresCount: closuresRes.rows.length,
      tierCounts,
    },
    provenance: {
      cdc: tracts[0]?.cdc_provenance || 'Empirical CDC PLACES (cwsq-ngmh)',
      acs: tracts[0]?.acs_provenance || 'US Census Bureau ACS 5-Year',
      fcc: tracts[0]?.fcc_provenance || '[Modeled] FCC BDC benchmarks',
      facilities: facilitiesRes.rows[0]?.data_provenance || 'CMS NPPES Type-2 Organizations + HRSA HPSA',
      closures: closuresRes.rows[0]?.data_provenance || 'UNC Sheps Center + Deactivated CMS Type-2 NPIs',
    },
    equityAudit: buildEquityAudit(tracts),
    countyDecisions: buildCountyDecisions(tracts),
    tracts,
    tractsGeoJson: includeGeometry
      ? {
          type: 'FeatureCollection',
          features: geoFeatures,
        }
      : null,
    facilities: facilitiesRes.rows,
    closures: closuresRes.rows,
  };
}
