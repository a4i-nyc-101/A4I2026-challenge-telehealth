/**
 * Decision Intelligence & Policy Assistant engine for the web application.
 * Grounded live in BigQuery state datasets (`ML.EXPLAIN_PREDICT`, spatial facility/closure
 * distances, post-output `audit_*` Equity Audit, county 3-track Option A/B decisions,
 * and shared budget-constrained allocation memos).
 */

import { FEATURE_LABELS } from './allocation.mjs';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtPct(val, digits = 1) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return `${(Number(val) * 100).toFixed(digits)}%`;
}

function fmtPts(val, digits = 2) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const num = Number(val);
  return `${num >= 0 ? '+' : ''}${num.toFixed(digits)} pts`;
}

function fmtUsd(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return `$${Math.round(Number(val)).toLocaleString('en-US')}`;
}

function fmtCounty(name) {
  const s = String(name || '').trim();
  if (!s) return 'Unknown County';
  return /\b(County|Parish|Borough|Census Area|Municipality)\b/i.test(s) ? s : `${s} County`;
}

function effectiveGap(t) {
  const v = t?.bqml_predicted_gap ?? t?.checkup_gap_pct_pts;
  return typeof v === 'number' && !Number.isNaN(v) ? v : 0;
}

function parseBudgetUsd(prompt) {
  const mMatch = prompt.match(/\$\s*(\d+(?:\.\d+)?)\s*(m|million)\b/i);
  if (mMatch) return Math.round(Number(mMatch[1]) * 1_000_000);
  const kMatch = prompt.match(/\$\s*(\d+(?:\.\d+)?)\s*(k|thousand)\b/i);
  if (kMatch) return Math.round(Number(kMatch[1]) * 1_000);
  const rawMatch = prompt.match(/\$\s*(\d{1,3}(?:,\d{3})+|\d{5,9})/);
  if (rawMatch) return Number(rawMatch[1].replace(/,/g, ''));
  return 1_800_000;
}

function renderTractAuditHtml(t) {
  const attrs = Array.isArray(t.bqml_top_attributions) ? t.bqml_top_attributions : [];
  const attrRows = attrs.length
    ? attrs
        .map((a) => {
          const val = Number(a.attribution) || 0;
          const color = val >= 0 ? '#fda4af' : '#6ee7b7';
          const label = FEATURE_LABELS[a.feature] || String(a.feature || '').replace(/_/g, ' ');
          return `<li style="display:flex; justify-content:space-between; gap:8px;"><span>${escapeHtml(label)}</span><span style="font-family:monospace; font-weight:600; color:${color};">${val >= 0 ? '+' : ''}${val.toFixed(2)} pts</span></li>`;
        })
        .join('')
    : `<li style="color:#94a3b8;">Primary empirical barrier: ${escapeHtml(t.primary_barrier || 'Mixed access barriers')}</li>`;

  const djBanner = t.is_double_jeopardy
    ? `<div style="background:rgba(248,113,113,0.14); border:1px solid rgba(248,113,113,0.35); color:#fecaca; padding:6px 8px; border-radius:6px; font-size:11px;"><strong>⚠️ Double-Jeopardy Offline Desert:</strong> Severe wireline deficit combined with physical clinic/vehicle isolation. Video-only tablet kits are blocked by guardrail.</div>`
    : '';

  return `
    <div style="display:flex; flex-direction:column; gap:7px; font-size:11.5px;">
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #475569; padding-bottom:4px;">
        <strong style="color:#38bdf8;">Tract Audit: ${escapeHtml(t.census_tract_geoid)}</strong>
        <span style="font-size:10.5px; color:#94a3b8;">${escapeHtml(fmtCounty(t.county_name))} • ${escapeHtml(t.rural_urban_context || '')}</span>
      </div>
      ${djBanner}
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:5px 10px; background:rgba(15,23,42,0.55); border:1px solid #334155; padding:7px 9px; border-radius:6px; font-size:11px;">
        <div><strong>BQML Predicted Gap:</strong> <span style="color:#fb7185; font-weight:600;">${escapeHtml(fmtPts(t.bqml_predicted_gap))}</span></div>
        <div><strong>CDC Actual Gap:</strong> <span style="font-weight:600;">${escapeHtml(fmtPts(t.checkup_gap_pct_pts))}</span></div>
        <div><strong>Unserved BSLs:</strong> ${escapeHtml(fmtPct(t.unserved_bsl_share))}</div>
        <div><strong>No Device / Cell-Only:</strong> ${escapeHtml(fmtPct(t.no_device_share))} / ${escapeHtml(fmtPct(t.cellular_only_share))}</div>
        <div><strong>Zero-Vehicle / Poverty:</strong> ${escapeHtml(fmtPct(t.no_vehicle_rate ?? t.no_vehicle_share))} / ${escapeHtml(fmtPct(t.poverty_rate))}</div>
        <div><strong>Safety-Net / Closure:</strong> ${t.nearest_safety_net_km != null ? `${Number(t.nearest_safety_net_km).toFixed(1)} km` : '—'} / ${t.nearest_closure_km != null ? `${Number(t.nearest_closure_km).toFixed(1)} km` : '—'}</div>
      </div>
      <div>
        <div style="font-size:10px; text-transform:uppercase; letter-spacing:0.04em; color:#94a3b8; font-weight:600; margin-bottom:3px;">ML.EXPLAIN_PREDICT Feature Attributions</div>
        <ul style="list-style:none; margin:0; padding:6px 8px; background:rgba(15,23,42,0.45); border:1px solid #334155; border-radius:6px; display:flex; flex-direction:column; gap:3px; font-size:11px;">
          ${attrRows}
        </ul>
      </div>
      <div style="background:rgba(56,189,248,0.09); border:1px solid rgba(56,189,248,0.28); padding:7px 9px; border-radius:6px; font-size:11px;">
        <div style="color:#38bdf8; font-weight:600;">Matched Intervention: ${escapeHtml(t.intervention_label || t.intervention_short || 'Standard Care')}</div>
        <div style="color:#cbd5e1; margin-top:2px;">${escapeHtml(t.intervention_rationale || 'Prioritized from empirical CDC PLACES shortfall and FCC connectivity tiers.')}</div>
      </div>
      ${
        t.track1_label
          ? `<div style="font-size:10.5px; color:#94a3b8; display:flex; flex-direction:column; gap:2px;">
              <div><strong>Track 1 (Closure):</strong> ${escapeHtml(t.track1_label)} (${escapeHtml(t.track1_conf)}%)</div>
              <div><strong>Track 2 (Grant):</strong> ${escapeHtml(t.track2_label)} (${escapeHtml(t.track2_conf)}%)</div>
              <div><strong>Track 3 (FQHC):</strong> ${escapeHtml(t.track3_label)} (${escapeHtml(t.track3_conf)}%)</div>
            </div>`
          : ''
      }
    </div>
  `;
}

function renderCompareHtml(t1, t2) {
  const renderCol = (t, accentColor) => {
    const attrs = (t.bqml_top_attributions || []).slice(0, 2);
    const attrLines = attrs.length
      ? attrs
          .map(
            (a) =>
              `• ${escapeHtml(a.feature)}: <span style="color:${accentColor};">${Number(a.attribution) >= 0 ? '+' : ''}${Number(a.attribution).toFixed(2)} pts</span>`
          )
          .join('<br/>')
      : `• Primary barrier: <span style="color:${accentColor};">${escapeHtml(t.primary_barrier || 'Mixed')}</span>`;

    return `
      <div>
        <strong style="color:#f8fafc;">${escapeHtml(t.census_tract_geoid)}</strong>
        <div style="font-size:10px; color:#94a3b8; margin-bottom:3px;">${escapeHtml(fmtCounty(t.county_name))} (${escapeHtml(t.rural_urban_context)})</div>
        • Pred Gap: <strong style="color:#fb7185;">${escapeHtml(fmtPts(effectiveGap(t)))}</strong><br/>
        ${attrLines}<br/>
        • Unserved BSL: ${escapeHtml(fmtPct(t.unserved_bsl_share))} | No Device: ${escapeHtml(fmtPct(t.no_device_share))}<br/>
        • Action: <strong style="color:#f8fafc;">${escapeHtml(t.intervention_short || t.intervention_label)}</strong>
      </div>`;
  };

  return `
    <div style="display:flex; flex-direction:column; gap:7px; font-size:11.5px;">
      <div style="font-weight:600; color:#38bdf8;">Comparative ML.EXPLAIN_PREDICT Attribution Analysis</div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; font-size:11px; background:rgba(15,23,42,0.55); border:1px solid #334155; padding:8px; border-radius:6px;">
        ${renderCol(t1, '#fbbf24')}
        ${renderCol(t2, '#c084fc')}
      </div>
      <p style="font-size:11px; margin:0; color:#cbd5e1;">
        <strong>Why Different Care Pathways?</strong> ${escapeHtml(t1.census_tract_geoid)} is driven primarily by <em>${escapeHtml(t1.primary_barrier || 'infrastructure barriers')}</em> (${escapeHtml(t1.intervention_short)}), whereas ${escapeHtml(t2.census_tract_geoid)} is driven by <em>${escapeHtml(t2.primary_barrier || 'affordability/device barriers')}</em> (${escapeHtml(t2.intervention_short)}). Matching resources to each tract's top attribution avoids one-size-fits-all waste.
      </p>
    </div>
  `;
}

export function generateAssistantResponse({
  prompt,
  stateCode,
  selectedTract = null,
  selectedGeoid = null,
  countyFilter = null,
  stateData = null,
  allocateFn = null,
}) {
  const rawPrompt = String(prompt || '').trim();
  const p = rawPrompt.toLowerCase();
  const st = stateCode || stateData?.meta?.code || 'MS';
  const stateName = stateData?.meta?.name || st;
  const tracts = Array.isArray(stateData?.tracts) ? stateData.tracts : [];

  // Resolve full tract object if client passed only partial or selectedGeoid
  const resolveTract = (geoid) => tracts.find((t) => t.census_tract_geoid === geoid) || null;
  const activeTract =
    (selectedTract?.census_tract_geoid && resolveTract(selectedTract.census_tract_geoid)) ||
    (selectedGeoid && resolveTract(selectedGeoid)) ||
    selectedTract ||
    null;

  // 1. Explicit 11-digit Census Tract GEOID(s) mentioned in prompt
  const geoidMatches = [...new Set(rawPrompt.match(/\b\d{11}\b/g) || [])];
  if (geoidMatches.length >= 2 && tracts.length) {
    const t1 = resolveTract(geoidMatches[0]);
    const t2 = resolveTract(geoidMatches[1]);
    if (t1 && t2) {
      return { html: renderCompareHtml(t1, t2) };
    }
  }
  if (geoidMatches.length === 1 && tracts.length) {
    const found = resolveTract(geoidMatches[0]);
    if (found) {
      return { html: renderTractAuditHtml(found) };
    }
    return {
      html: `<p style="margin:0; font-size:11.5px;">Tract <code>${escapeHtml(geoidMatches[0])}</code> was not found in <strong>${escapeHtml(stateName)}</strong>. Switch states in the top bar or click <strong>Audit</strong> on any row in the priority list.</p>`,
    };
  }

  // 2. Grant Board Allocation Memo (uses live computeBudgetAllocation when available)
  if (p.includes('memo') || p.includes('grant') || p.includes('board') || p.includes('budget') || p.includes('allocate')) {
    if (stateData && typeof allocateFn === 'function') {
      const budgetUsd = parseBudgetUsd(rawPrompt);
      const ruralOnly = p.includes('rural only') || p.includes('only rural');
      const counties = countyFilter && countyFilter !== 'ALL' ? [countyFilter] : undefined;
      const plan = allocateFn(stateData, { budgetUsd, ruralOnly, counties });

      const tierItems = (plan.tierBreakdown || [])
        .map(
          (tb) =>
            `<li><strong>${escapeHtml(tb.label)}:</strong> ${tb.count} tract${tb.count === 1 ? '' : 's'} — <strong>${escapeHtml(fmtUsd(tb.subtotalUsd))}</strong> (${escapeHtml(fmtUsd(tb.unitCostUsd))}/tract)</li>`
        )
        .join('');

      return {
        memoMarkdown: plan.memoMarkdown,
        html: `
          <div style="display:flex; flex-direction:column; gap:6px; font-size:11.5px;">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #475569; padding-bottom:4px;">
              <strong style="color:#f8fafc;">MEMORANDUM: ${escapeHtml(stateName)} Digital Equity Allocation</strong>
              <button type="button" class="copy-memo-btn" style="background:#334155; color:#e2e8f0; border:1px solid #475569; border-radius:4px; padding:2px 7px; font-size:10px; cursor:pointer;">Copy Markdown</button>
            </div>
            <p style="font-size:10.5px; color:#94a3b8; margin:0;">
              <strong>TO:</strong> State Broadband &amp; Rural Health Oversight Board<br/>
              <strong>SOURCE:</strong> Live BigQuery ML (<code>${escapeHtml(stateData.meta?.dataset || 'a4i_telehealth')}.checkup_gap_model</code>)<br/>
              <strong>BUDGET:</strong> ${escapeHtml(fmtUsd(plan.spentUsd))} allocated of ${escapeHtml(fmtUsd(plan.budgetUsd))} (${escapeHtml(fmtUsd(plan.remainingUsd))} reserve)
            </p>
            <p style="font-size:11px; margin:0;">
              <strong>Executive Summary:</strong> Funds <strong>${plan.fundedTractCount}</strong> of ${plan.totalCandidateTracts} candidate tracts covering <strong>${Number(plan.fundedPopulation || 0).toLocaleString('en-US')}</strong> residents (<strong>${plan.fundedRuralPct}% rural</strong>, <strong>${plan.doubleJeopardyFunded}</strong> Double-Jeopardy offline deserts).
            </p>
            <ul style="padding-left:16px; margin:0; font-size:11px;">
              ${tierItems || '<li>No tracts fit within the selected budget constraint.</li>'}
            </ul>
            <p style="font-size:10.5px; color:#34d399; margin:0;">
              Guardrail: Double-Jeopardy offline deserts are routed to Mobile Clinic Vans &amp; NEMT rather than video-only tablet kits.
            </p>
          </div>
        `,
      };
    }
  }

  // 3. Double-Jeopardy / Offline Deserts / Video Visits Fail
  if (
    p.includes('double-jeopardy') ||
    p.includes('double jeopardy') ||
    p.includes('desert') ||
    p.includes('mobile van') ||
    p.includes('offline') ||
    p.includes('video visits fail') ||
    p.includes('video telehealth')
  ) {
    if (tracts.length) {
      const deserts = tracts
        .filter((t) => t.is_double_jeopardy)
        .sort((a, b) => effectiveGap(b) - effectiveGap(a));

      if (!deserts.length) {
        const topOffline = [...tracts]
          .sort((a, b) => (b.unserved_bsl_share || 0) - (a.unserved_bsl_share || 0))
          .slice(0, 4);
        return {
          html: `
            <div style="display:flex; flex-direction:column; gap:6px; font-size:11.5px;">
              <div style="font-weight:600; color:#fbbf24;">No Strict Double-Jeopardy Deserts Triggered in ${escapeHtml(stateName)}</div>
              <p style="margin:0; font-size:11px;">None of the ${tracts.length} tracts simultaneously breach all strict offline + physical-isolation thresholds. Highest wireline-deficit tracts:</p>
              <ul style="padding-left:16px; margin:0; font-size:11px;">
                ${topOffline.map((t) => `<li><strong>Tract ${escapeHtml(t.census_tract_geoid)}</strong> (${escapeHtml(fmtCounty(t.county_name))}): ${escapeHtml(fmtPct(t.unserved_bsl_share))} unserved BSLs, gap ${escapeHtml(fmtPts(effectiveGap(t)))}, matched to <em>${escapeHtml(t.intervention_short)}</em>.</li>`).join('')}
              </ul>
            </div>`,
        };
      }

      const counties = [...new Set(deserts.map((t) => t.county_name))];
      const items = deserts.slice(0, 5).map((t) => {
        const closureStr = t.nearest_closure_km != null ? `Closure ${Number(t.nearest_closure_km).toFixed(1)} km away. ` : '';
        return `<li><strong>Tract ${escapeHtml(t.census_tract_geoid)} (${escapeHtml(fmtCounty(t.county_name))})</strong>: ${closureStr}${escapeHtml(fmtPct(t.unserved_bsl_share))} unserved BSLs, ${escapeHtml(fmtPct(t.no_vehicle_rate ?? t.no_vehicle_share))} no-vehicle. Pred. shortfall: <strong>${escapeHtml(fmtPts(effectiveGap(t)))}</strong>.</li>`;
      });

      return {
        html: `
          <div style="display:flex; flex-direction:column; gap:6px; font-size:11.5px;">
            <div style="font-weight:600; color:#f87171;">⚠️ Clinical Action Alert: ${deserts.length} Double-Jeopardy Offline Desert${deserts.length === 1 ? '' : 's'} in ${escapeHtml(stateName)}</div>
            <p style="margin:0; font-size:11px;">Live BigQuery ML + spatial analysis flagged <strong>${deserts.length} census tract${deserts.length === 1 ? '' : 's'}</strong> across <strong>${escapeHtml(counties.join(', '))}</strong> where severe unserved broadband (&ge;24% BSLs &lt;25/3 Mbps) overlaps physical clinic/vehicle isolation:</p>
            <ul style="padding-left:16px; margin:0; font-size:11px;">${items.join('')}</ul>
            <div style="background:rgba(248,113,113,0.12); border:1px solid rgba(248,113,113,0.3); padding:7px 9px; border-radius:6px; font-size:11px;">
              <strong>Staff Directive:</strong> Do not rely on video-only tablet kits here. Dispatch <strong>Mobile Health Clinic Vans &amp; NEMT</strong> for in-person preventive care and deploy hardwired <strong>Public Library / FQHC Telehealth Kiosks</strong>.
            </div>
          </div>`,
      };
    }
  }

  // 4. Post-Output Demographic Equity Audit
  if (p.includes('equity') || p.includes('audit_') || (p.includes('audit') && !activeTract)) {
    const audit = stateData?.equityAudit;
    if (audit) {
      const base = audit.stateBaseline;
      const top = audit.topQuartileGap;
      const zeroVerified = stateData?.bqml?.zeroAuditColumnsVerified;
      return {
        html: `
          <div style="display:flex; flex-direction:column; gap:6px; font-size:11.5px;">
            <div style="font-weight:600; color:#10b981;">Post-Output Demographic Equity Audit (${escapeHtml(stateName)})</div>
            <p style="font-size:11px; margin:0;">
              ${zeroVerified ? 'Verified via <code>ML.FEATURE_INFO</code>: <strong>0 <code>audit_*</code> columns</strong> entered <code>CREATE MODEL</code>.' : 'Demographic <code>audit_*</code> shares are excluded from model training.'} Joined strictly post-prediction across top ${top.count} prioritized tracts vs. ${base.count}-tract baseline:
            </p>
            <table style="width:100%; border-collapse:collapse; font-size:11px; border:1px solid #334155;">
              <thead>
                <tr style="background:rgba(15,23,42,0.7); color:#94a3b8; text-align:left;">
                  <th style="padding:4px 6px;">Metric</th>
                  <th style="padding:4px 6px;">Top Prioritized (${top.count})</th>
                  <th style="padding:4px 6px;">State Baseline (${base.count})</th>
                </tr>
              </thead>
              <tbody>
                <tr style="border-top:1px solid #334155;"><td style="padding:4px 6px;">Rural Tract Share</td><td style="padding:4px 6px; font-weight:600; color:#34d399;">${escapeHtml(fmtPct(top.ruralShare))}</td><td style="padding:4px 6px;">${escapeHtml(fmtPct(base.ruralShare))}</td></tr>
                <tr style="border-top:1px solid #334155;"><td style="padding:4px 6px;">Avg Black Share (audit)</td><td style="padding:4px 6px; font-weight:600; color:#60a5fa;">${escapeHtml(fmtPct(top.auditBlackShare))}</td><td style="padding:4px 6px;">${escapeHtml(fmtPct(base.auditBlackShare))}</td></tr>
                <tr style="border-top:1px solid #334155;"><td style="padding:4px 6px;">Avg Hispanic Share (audit)</td><td style="padding:4px 6px; font-weight:600; color:#60a5fa;">${escapeHtml(fmtPct(top.auditHispanicShare))}</td><td style="padding:4px 6px;">${escapeHtml(fmtPct(base.auditHispanicShare))}</td></tr>
                <tr style="border-top:1px solid #334155;"><td style="padding:4px 6px;">Avg Poverty Rate</td><td style="padding:4px 6px; font-weight:600; color:#fb7185;">${escapeHtml(fmtPct(top.avgPovertyRate))}</td><td style="padding:4px 6px;">${escapeHtml(fmtPct(base.avgPovertyRate))}</td></tr>
                <tr style="border-top:1px solid #334155;"><td style="padding:4px 6px;">Avg Unserved BSL Share</td><td style="padding:4px 6px; font-weight:600; color:#fbbf24;">${escapeHtml(fmtPct(top.avgUnservedBslShare))}</td><td style="padding:4px 6px;">${escapeHtml(fmtPct(base.avgUnservedBslShare))}</td></tr>
              </tbody>
            </table>
            <p style="font-size:11px; color:#34d399; margin:0;">
              <strong>Audit Finding:</strong> Prioritized tracts carry an average checkup shortfall of <strong>${escapeHtml(fmtPts(top.avgCheckupGap))}</strong> (vs. ${escapeHtml(fmtPts(base.avgCheckupGap))} statewide) without demographic feature leakage.
            </p>
          </div>`,
      };
    }
  }

  // 5. Comparative Rural vs. Urban Tract Drivers
  if (p.includes('compare') || p.includes('rural vs') || p.includes('care pathways') || p.includes('vs urban')) {
    if (tracts.length) {
      const topRural = [...tracts]
        .filter((t) => t.rural_urban_context === 'Rural')
        .sort((a, b) => effectiveGap(b) - effectiveGap(a))[0];
      const topUrban = [...tracts]
        .filter((t) => t.rural_urban_context !== 'Rural')
        .sort((a, b) => effectiveGap(b) - effectiveGap(a))[0];
      if (topRural && topUrban) {
        return { html: renderCompareHtml(topRural, topUrban) };
      }
    }
  }

  // 6. BigQuery ML Model Evaluation & Candidate Leaderboard
  if (p.includes('model') || p.includes('r2') || p.includes('mae') || p.includes('rmse') || p.includes('bqml') || p.includes('candidate')) {
    const bqml = stateData?.bqml;
    if (bqml) {
      const ev = bqml.evaluation || {};
      const topGlobal = (bqml.globalExplain || [])
        .slice(0, 4)
        .map((g) => `<li><code>${escapeHtml(g.feature)}</code>: ${Number(g.attribution).toFixed(3)}</li>`)
        .join('');
      const candRows = (bqml.candidateModels || [])
        .map(
          (m) =>
            `<tr style="border-top:1px solid #334155;"><td style="padding:3px 5px; font-family:monospace;">${escapeHtml(m.modelName)}${m.isProduction ? ' ★' : ''}</td><td style="padding:3px 5px;">${m.rmse ?? '—'}</td><td style="padding:3px 5px;">${m.mae ?? '—'}</td><td style="padding:3px 5px;">${m.r2_score ?? '—'}</td></tr>`
        )
        .join('');

      return {
        html: `
          <div style="display:flex; flex-direction:column; gap:6px; font-size:11.5px;">
            <div style="font-weight:600; color:#38bdf8;">BigQuery ML Model Proof: <code>${escapeHtml(bqml.modelName)}</code></div>
            <div style="font-size:11px;">Held-out Metrics: <strong>R² = ${ev.r2_score ?? '—'}</strong> · <strong>MAE = ${ev.mae ?? '—'}</strong> · <strong>RMSE = ${ev.rmse ?? '—'}</strong></div>
            <div style="font-size:11px; color:#34d399;">Hygiene: ${bqml.zeroAuditColumnsVerified ? '✓ 0 audit_* columns' : '⚠ Check audit_*'} · ${bqml.zeroLeakageColumnsVerified ? '✓ 0 leakage columns' : '⚠ Check leakage'} (${(bqml.trainedFeatures || []).length} features)</div>
            ${topGlobal ? `<div><div style="font-size:10px; text-transform:uppercase; color:#94a3b8; font-weight:600;">ML.GLOBAL_EXPLAIN Top Drivers</div><ul style="padding-left:16px; margin:2px 0 0; font-size:11px;">${topGlobal}</ul></div>` : ''}
            ${candRows ? `<table style="width:100%; border-collapse:collapse; font-size:10.5px; border:1px solid #334155;"><tr style="color:#94a3b8; text-align:left;"><th style="padding:3px 5px;">Model</th><th style="padding:3px 5px;">RMSE</th><th style="padding:3px 5px;">MAE</th><th style="padding:3px 5px;">R²</th></tr>${candRows}</table>` : ''}
          </div>`,
      };
    }
  }

  // 7. County or 3-Track Decision Inquiry
  const countyList = stateData?.countyDecisions || [];
  const matchedCounty = countyList.find((c) =>
    p.includes(c.countyName.toLowerCase().replace(/\s+county$/i, ''))
  );
  if (matchedCounty || p.includes('track 1') || p.includes('track 2') || p.includes('track 3')) {
    const targets = matchedCounty ? [matchedCounty] : countyList.slice(0, 3);
    if (targets.length) {
      const cards = targets
        .map(
          (c) => `
            <div style="background:rgba(15,23,42,0.55); border:1px solid #334155; padding:7px 9px; border-radius:6px; font-size:11px;">
              <div style="font-weight:600; color:#f8fafc;">${escapeHtml(fmtCounty(c.countyName))} <span style="color:#94a3b8; font-weight:400;">(${c.tractCount} tracts • Avg Gap ${escapeHtml(fmtPts(c.avgPredictedGap))})</span></div>
              <div style="margin-top:3px; color:#cbd5e1; font-size:10.5px;">
                • <strong>Track 1:</strong> ${escapeHtml(c.track1.recommendation)} (${c.track1.confidence}%)<br/>
                • <strong>Track 2:</strong> ${escapeHtml(c.track2.recommendation)} (${c.track2.confidence}%)<br/>
                • <strong>Track 3:</strong> ${escapeHtml(c.track3.recommendation)} (${c.track3.confidence}%)
              </div>
            </div>`
        )
        .join('');
      return {
        html: `
          <div style="display:flex; flex-direction:column; gap:6px; font-size:11.5px;">
            <div style="font-weight:600; color:#38bdf8;">County 3-Track Option A vs. B Decisions (${escapeHtml(stateName)})</div>
            ${cards}
          </div>`,
      };
    }
  }

  // 8. Selected tract context inspection
  if (activeTract) {
    return { html: renderTractAuditHtml(activeTract) };
  }

  // 9. Default live state overview fallback
  if (tracts.length) {
    const topTract = [...tracts].sort((a, b) => effectiveGap(b) - effectiveGap(a))[0];
    const topGlobal = stateData?.bqml?.globalExplain?.[0];
    return {
      html: `
        <div style="display:flex; flex-direction:column; gap:6px; font-size:11.5px;">
          <p style="margin:0;">Regarding: <em>"${escapeHtml(rawPrompt)}"</em></p>
          <p style="margin:0;">Across <strong>${stateData.summary.totalTracts} tracts</strong> in <strong>${escapeHtml(stateName)}</strong> (<code>${escapeHtml(stateData.meta?.dataset)}</code>), the highest-risk tract is <strong>${escapeHtml(topTract.census_tract_geoid)}</strong> (${escapeHtml(fmtCounty(topTract.county_name))}, predicted gap <strong>${escapeHtml(fmtPts(effectiveGap(topTract)))}</strong>, matched to <strong>${escapeHtml(topTract.intervention_label)}</strong>).</p>
          ${topGlobal ? `<p style="margin:0;">Top statewide <code>ML.GLOBAL_EXPLAIN</code> driver: <strong>${escapeHtml(FEATURE_LABELS[topGlobal.feature] || topGlobal.feature)}</strong> (${Number(topGlobal.attribution).toFixed(3)}), with <strong>${stateData.summary.doubleJeopardyCount}</strong> Double-Jeopardy deserts and <strong>${stateData.summary.closuresCount}</strong> 10-year closures.</p>` : ''}
          <p style="margin:0; color:#38bdf8;">Ask about any 11-digit tract GEOID, a county name, model accuracy, equity audit, or a budget memo (e.g. "$2.5M grant memo").</p>
        </div>`,
    };
  }

  return {
    html: `
      <div style="display:flex; flex-direction:column; gap:6px; font-size:11.5px;">
        <p style="margin:0;">Regarding: <em>"${escapeHtml(rawPrompt)}"</em></p>
        <p style="margin:0;">Select a tract or click a quick scenario above (Double-Jeopardy Deserts, Compare Tract Drivers, Equity Audit, or Grant Memo) to inspect live BigQuery ML policy guidance for ${escapeHtml(stateName)}.</p>
      </div>`,
  };
}
