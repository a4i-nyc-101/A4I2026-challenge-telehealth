package com.a4i.telehealth.domain

import com.a4i.telehealth.data.model.AllocationPlanResponse
import com.a4i.telehealth.data.model.FundedTractItem
import com.a4i.telehealth.data.model.StateOverviewResponse
import com.a4i.telehealth.data.model.TierAllocationBreakdown
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

object BudgetAllocator {
    val unitCosts: Map<String, Double> = mapOf(
        "mobile_van" to 165_000.0,
        "wireline_subsidy" to 140_000.0,
        "tablet_kit" to 65_000.0,
        "telehealth_kiosk" to 85_000.0,
        "baseline_monitor" to 25_000.0,
    )

    val featureLabels: Map<String, String> = mapOf(
        "poverty_rate" to "Household poverty rate",
        "rural_urban_context" to "Rural vs. urban context",
        "unserved_bsl_share" to "Unserved broadband (<25/3 Mbps)",
        "uninsured_adults_pct" to "Uninsured adult share",
        "no_vehicle_share" to "Zero-vehicle isolation",
        "no_device_share" to "No home computing device",
        "cellular_only_share" to "Cellular-data-only households",
        "nearest_safety_net_km" to "Distance to safety-net clinic",
        "no_internet_share" to "No home internet subscription",
    )

    fun featureLabel(key: String): String =
        featureLabels[key] ?: key.replace('_', ' ').replaceFirstChar { it.uppercase() }

    fun allocate(
        stateData: StateOverviewResponse,
        budgetUsd: Double,
        ruralOnly: Boolean = false,
    ): AllocationPlanResponse {
        val candidates = stateData.resolvedTracts
            .filter { !ruralOnly || it.ruralUrbanContext == "Rural" }
            .sortedByDescending { it.effectiveGap }

        var spent = 0.0
        val funded = mutableListOf<FundedTractItem>()
        val breakdown = linkedMapOf<String, TierAllocationBreakdown>()

        for (tract in candidates) {
            val cost = unitCosts[tract.interventionTier] ?: 100_000.0
            if (spent + cost > budgetUsd) continue
            spent += cost

            val topAttr = tract.bqmlTopAttributions?.maxByOrNull { abs(it.attribution) }
            val driver = if (topAttr != null) {
                val sign = if (topAttr.attribution >= 0) "+" else ""
                "${featureLabel(topAttr.feature)} ($sign${String.format(Locale.US, "%.2f", topAttr.attribution)} pts)"
            } else {
                tract.primaryBarrier
            }

            funded.add(
                FundedTractItem(
                    censusTractGeoid = tract.censusTractGeoid,
                    countyName = tract.countyName,
                    ruralUrbanContext = tract.ruralUrbanContext,
                    totalPopulation = tract.totalPopulation ?: 0,
                    checkupGapPctPts = tract.checkupGapPctPts,
                    bqmlPredictedGap = tract.bqmlPredictedGap,
                    interventionTier = tract.interventionTier,
                    interventionLabel = tract.interventionLabel,
                    isDoubleJeopardy = tract.isDoubleJeopardy,
                    topDriver = driver,
                    unitCostUsd = cost,
                )
            )

            val prev = breakdown[tract.interventionTier]
            breakdown[tract.interventionTier] = if (prev != null) {
                prev.copy(count = prev.count + 1, subtotalUsd = prev.subtotalUsd + cost)
            } else {
                TierAllocationBreakdown(
                    tier = tract.interventionTier,
                    label = tract.interventionLabel,
                    shortLabel = tract.interventionShort.ifBlank { tract.interventionTier },
                    unitCostUsd = cost,
                    count = 1,
                    subtotalUsd = cost,
                )
            }
        }

        val numFmt = NumberFormat.getIntegerInstance(Locale.US)
        val fundedPop = funded.sumOf { it.totalPopulation }
        val ruralCount = funded.count { it.ruralUrbanContext == "Rural" }
        val ruralPct = if (funded.isEmpty()) 0 else ((ruralCount.toDouble() / funded.size) * 100).roundToInt()
        val djCount = funded.count { it.isDoubleJeopardy }
        val r2 = stateData.bqml?.evaluation?.r2Score?.let { String.format(Locale.US, "%.3f", it) } ?: "N/A"

        val topLines = funded.take(8).mapIndexed { idx, item ->
            val gap = item.bqmlPredictedGap ?: item.checkupGapPctPts
            val sign = if (gap >= 0) "+" else ""
            "${idx + 1}. Tract ${item.censusTractGeoid} (${item.countyName}, ${item.ruralUrbanContext}) — " +
                "Predicted Gap: $sign${String.format(Locale.US, "%.2f", gap)} pts | Driver: ${item.topDriver} -> " +
                "${item.interventionLabel} ($${numFmt.format(item.unitCostUsd.toLong())})"
        }

        val memo = buildString {
            appendLine("# Grant Board Allocation Memo — ${stateData.meta.name}")
            appendLine()
            appendLine(
                "**Budget Allocated:** $${numFmt.format(spent.toLong())} of $${numFmt.format(budgetUsd.toLong())} " +
                    "(${funded.size} priority tracts covering ${numFmt.format(fundedPop)} residents, " +
                    "$ruralPct% rural, $djCount Double-Jeopardy offline deserts)"
            )
            appendLine(
                "**Model Hygiene:** `${stateData.meta.dataset}.checkup_gap_model` " +
                    "(R² = $r2; 0 `audit_*` demographic features in training)"
            )
            appendLine()
            appendLine("## Top Funded Priority Tracts")
            if (topLines.isEmpty()) {
                appendLine("_No tracts fit within the selected budget._")
            } else {
                topLines.forEach { appendLine(it) }
            }
        }

        return AllocationPlanResponse(
            stateCode = stateData.meta.code,
            stateName = stateData.meta.name,
            budgetUsd = budgetUsd,
            spentUsd = spent,
            remainingUsd = budgetUsd - spent,
            fundedTractCount = funded.size,
            totalCandidateTracts = candidates.size,
            fundedPopulation = fundedPop,
            fundedRuralPct = ruralPct,
            doubleJeopardyFunded = djCount,
            tierBreakdown = breakdown.values.sortedByDescending { it.subtotalUsd },
            fundedTracts = funded,
            memoMarkdown = memo,
        )
    }
}
