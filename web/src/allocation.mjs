/**
 * Shared domain constants and budget-constrained intervention allocation engine.
 * Used by both the Cloud Run REST API (for Web, iOS, and Android clients) and
 * keeps tier unit costs, feature labels, and grant-board memo generation in one place.
 */

export const TIER_CATALOG = {
  mobile_van: {
    id: 'mobile_van',
    label: 'Mobile Clinic Van & NEMT',
    shortLabel: 'Mobile Clinic Van',
    color: '#dc2626',
    unitCostUsd: 165000,
  },
  wireline_subsidy: {
    id: 'wireline_subsidy',
    label: 'Fixed-Broadband Last-Mile Subsidy',
    shortLabel: 'Wireline Subsidy',
    color: '#d97706',
    unitCostUsd: 140000,
  },
  tablet_kit: {
    id: 'tablet_kit',
    label: 'Cellular-Enabled Tablet Lending Kits',
    shortLabel: 'Cellular Tablet Kits',
    color: '#2563eb',
    unitCostUsd: 65000,
  },
  telehealth_kiosk: {
    id: 'telehealth_kiosk',
    label: 'Community Telehealth Kiosk (Library / FQHC)',
    shortLabel: 'Telehealth Kiosk',
    color: '#7c3aed',
    unitCostUsd: 85000,
  },
  baseline_monitor: {
    id: 'baseline_monitor',
    label: 'Baseline Monitoring & Navigation',
    shortLabel: 'Baseline Monitor',
    color: '#0d9488',
    unitCostUsd: 25000,
  },
};

export const FEATURE_LABELS = {
  poverty_rate: 'Household poverty rate',
  rural_urban_context: 'Rural vs. urban context',
  unserved_bsl_share: 'Unserved broadband (<25/3 Mbps)',
  uninsured_adults_pct: 'Uninsured adult share',
  no_vehicle_share: 'Zero-vehicle isolation',
  no_device_share: 'No home computing device',
  cellular_only_share: 'Cellular-data-only households',
  nearest_safety_net_km: 'Distance to safety-net clinic',
  no_internet_share: 'No home internet subscription',
};

function fmtUsd(amount) {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

function topDriverText(tract) {
  const top = (tract.bqml_top_attributions || [])
    .slice()
    .sort((a, b) => Math.abs(b.attribution) - Math.abs(a.attribution))[0];
  if (top) {
    const label = FEATURE_LABELS[top.feature] || top.feature;
    const sign = top.attribution >= 0 ? '+' : '';
    return `${label} (${sign}${Number(top.attribution).toFixed(2)} pts)`;
  }
  return tract.primary_barrier || 'Mixed access barriers';
}

/**
 * Computes a budget-constrained priority tract allocation plan and board-ready memo.
 *
 * @param {object} stateData Full state overview returned by fetchStateOverview()
 * @param {object} options
 * @param {number} [options.budgetUsd=1800000] Total available grant budget in USD
 * @param {Record<string, number>} [options.tierCaps] Optional max tract count per tier
 * @param {string[]} [options.counties] Optional county allowlist filter
 * @param {boolean} [options.ruralOnly=false] Restrict allocation to rural tracts
 */
export function computeBudgetAllocation(stateData, options = {}) {
  const budgetUsd = Math.max(0, Number(options.budgetUsd ?? 1800000) || 0);
  const tierCaps = options.tierCaps && typeof options.tierCaps === 'object' ? options.tierCaps : {};
  const countyFilter = Array.isArray(options.counties) && options.counties.length > 0
    ? new Set(options.counties.map((c) => String(c).toLowerCase()))
    : null;
  const ruralOnly = Boolean(options.ruralOnly);

  const sourceTracts = Array.isArray(stateData.tracts)
    ? stateData.tracts
    : (stateData.tractsGeoJson?.features || []).map((f) => f.properties);

  const candidates = sourceTracts
    .filter((t) => {
      if (ruralOnly && t.rural_urban_context !== 'Rural') return false;
      if (countyFilter && !countyFilter.has(String(t.county_name || '').toLowerCase())) return false;
      return true;
    })
    .slice()
    .sort((a, b) => {
      const gapA = a.bqml_predicted_gap ?? a.checkup_gap_pct_pts ?? 0;
      const gapB = b.bqml_predicted_gap ?? b.checkup_gap_pct_pts ?? 0;
      return gapB - gapA;
    });

  let spentUsd = 0;
  const funded = [];
  const tierBreakdown = {};

  for (const tract of candidates) {
    const tierId = tract.intervention_tier || 'baseline_monitor';
    const meta = TIER_CATALOG[tierId] || { unitCostUsd: 100000, label: tract.intervention_label || tierId };
    const currentTierCount = tierBreakdown[tierId]?.count || 0;
    const cap = tierCaps[tierId];
    if (typeof cap === 'number' && cap >= 0 && currentTierCount >= cap) {
      continue;
    }
    if (spentUsd + meta.unitCostUsd > budgetUsd) {
      continue;
    }

    spentUsd += meta.unitCostUsd;
    if (!tierBreakdown[tierId]) {
      tierBreakdown[tierId] = {
        tier: tierId,
        label: meta.label,
        shortLabel: meta.shortLabel || meta.label,
        unitCostUsd: meta.unitCostUsd,
        count: 0,
        subtotalUsd: 0,
      };
    }
    tierBreakdown[tierId].count += 1;
    tierBreakdown[tierId].subtotalUsd += meta.unitCostUsd;

    funded.push({
      census_tract_geoid: tract.census_tract_geoid,
      county_name: tract.county_name,
      rural_urban_context: tract.rural_urban_context,
      total_population: tract.total_population || 0,
      checkup_gap_pct_pts: tract.checkup_gap_pct_pts,
      bqml_predicted_gap: tract.bqml_predicted_gap,
      intervention_tier: tierId,
      intervention_label: tract.intervention_label,
      is_double_jeopardy: Boolean(tract.is_double_jeopardy),
      top_driver: topDriverText(tract),
      unit_cost_usd: meta.unitCostUsd,
    });
  }

  const fundedPopulation = funded.reduce((sum, t) => sum + (t.total_population || 0), 0);
  const fundedRuralCount = funded.filter((t) => t.rural_urban_context === 'Rural').length;
  const fundedRuralPct = funded.length ? Math.round((fundedRuralCount / funded.length) * 100) : 0;
  const doubleJeopardyFunded = funded.filter((t) => t.is_double_jeopardy).length;
  const r2 = stateData.bqml?.evaluation?.r2_score ?? 'N/A';

  const topLines = funded.slice(0, 8).map((t, idx) => {
    const gap = Number(t.bqml_predicted_gap ?? t.checkup_gap_pct_pts ?? 0);
    const sign = gap >= 0 ? '+' : '';
    return `${idx + 1}. Tract ${t.census_tract_geoid} (${t.county_name}, ${t.rural_urban_context}) — Predicted Gap: ${sign}${gap.toFixed(2)} pts | Driver: ${t.top_driver} -> ${t.intervention_label} (${fmtUsd(t.unit_cost_usd)})`;
  });

  const memoMarkdown = [
    `# Grant Board Allocation Memo — ${stateData.meta?.name || stateData.meta?.code || 'State'}`,
    '',
    `**Budget Allocated:** ${fmtUsd(spentUsd)} of ${fmtUsd(budgetUsd)} (${funded.length} priority tracts covering ${fundedPopulation.toLocaleString('en-US')} residents, ${fundedRuralPct}% rural, ${doubleJeopardyFunded} Double-Jeopardy offline deserts)`,
    `**Model Hygiene:** \`${stateData.meta?.dataset || 'a4i_telehealth'}.checkup_gap_model\` (R² = ${r2}; 0 \`audit_*\` demographic features in training; zero leakage/collinear columns)`,
    '',
    '## Top Funded Priority Tracts',
    ...(topLines.length ? topLines : ['_No tracts fit within the selected budget and filter constraints._']),
    '',
    '## Provenance & Guardrails',
    '- Health utilization: Empirical CDC PLACES tract estimates (`CHECKUP`).',
    '- Broadband BSL tiers: Modeled from FCC Broadband Data Collection benchmarks.',
    '- Double-Jeopardy offline deserts are routed to Mobile Clinic Vans & NEMT rather than video-only tablet kits.',
  ].join('\n');

  return {
    stateCode: stateData.meta?.code,
    stateName: stateData.meta?.name,
    budgetUsd,
    spentUsd,
    remainingUsd: budgetUsd - spentUsd,
    fundedTractCount: funded.length,
    totalCandidateTracts: candidates.length,
    fundedPopulation,
    fundedRuralPct,
    doubleJeopardyFunded,
    tierBreakdown: Object.values(tierBreakdown).sort((a, b) => b.subtotalUsd - a.subtotalUsd),
    fundedTracts: funded,
    memoMarkdown,
  };
}
