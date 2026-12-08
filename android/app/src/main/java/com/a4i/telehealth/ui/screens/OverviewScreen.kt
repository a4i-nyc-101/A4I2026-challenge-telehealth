package com.a4i.telehealth.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.a4i.telehealth.data.model.BqmlInfo
import com.a4i.telehealth.data.model.CountyDecision
import com.a4i.telehealth.data.model.StateOverviewResponse
import com.a4i.telehealth.data.model.TrackSummary
import com.a4i.telehealth.domain.BudgetAllocator
import com.a4i.telehealth.ui.components.KpiCard
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs

@Composable
fun OverviewScreen(overview: StateOverviewResponse) {
    val s = overview.summary
    val numFmt = NumberFormat.getIntegerInstance(Locale.US)

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 12.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                shape = RoundedCornerShape(14.dp),
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(
                            "${overview.meta.name} (FIPS ${overview.meta.fips})",
                            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                        )
                        if (overview.meta.hasBqmlModel) {
                            Text(
                                "BQML Live",
                                style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold),
                                color = Color(0xFF15803D),
                            )
                        }
                    }
                    Text(overview.meta.focusArea, style = MaterialTheme.typography.bodySmall, color = Color(0xFF475569))
                    Text(overview.meta.highlight, style = MaterialTheme.typography.labelSmall, color = Color(0xFF64748B))
                }
            }
        }

        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard(
                    title = "Census Tracts",
                    value = "${s.totalTracts}",
                    subtitle = "${s.ruralTracts} rural · ${s.urbanTracts} urban",
                    tint = Color(0xFF0F172A),
                    modifier = Modifier.weight(1f),
                )
                KpiCard(
                    title = "Double Jeopardy",
                    value = "${s.doubleJeopardyCount}",
                    subtitle = "Offline + isolated",
                    tint = Color(0xFFDC2626),
                    modifier = Modifier.weight(1f),
                )
            }
        }

        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard(
                    title = "Unserved <25/3",
                    value = String.format(Locale.US, "%.1f%%", s.avgUnservedBslShare * 100),
                    subtitle = String.format(Locale.US, "%.1f%% no home internet", s.avgNoInternetShare * 100),
                    tint = Color(0xFFD97706),
                    modifier = Modifier.weight(1f),
                )
                KpiCard(
                    title = "Safety-Net / Closures",
                    value = "${s.safetyNetCount} / ${s.closuresCount}",
                    subtitle = "${s.activeFacilitiesCount} active clinics",
                    tint = Color(0xFF2563EB),
                    modifier = Modifier.weight(1f),
                )
            }
        }

        overview.bqml?.let { bqml ->
            item { BqmlCard(bqml) }
        }

        item {
            Text(
                "County 3-Track Decisions",
                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                modifier = Modifier.padding(top = 4.dp),
            )
        }

        items(overview.countyDecisions, key = { it.countyName }) { county ->
            CountyDecisionCard(county, numFmt)
        }

        item {
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                shape = RoundedCornerShape(14.dp),
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Data Provenance", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                    Text("• Health: ${overview.provenance.cdc}", style = MaterialTheme.typography.bodySmall, color = Color(0xFF64748B))
                    Text("• Broadband: ${overview.provenance.fcc}", style = MaterialTheme.typography.bodySmall, color = Color(0xFF64748B))
                    Text("• Facilities: ${overview.provenance.facilities}", style = MaterialTheme.typography.bodySmall, color = Color(0xFF64748B))
                }
            }
        }
    }
}

@Composable
private fun BqmlCard(bqml: BqmlInfo) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(14.dp),
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("BigQuery ML Explainability", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                if (bqml.zeroAuditColumnsVerified) {
                    Text(
                        "0 audit_* cols ✓",
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                        color = Color(0xFF15803D),
                    )
                }
            }

            bqml.evaluation?.let { eval ->
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MetricBox("R²", eval.r2Score?.let { String.format(Locale.US, "%.3f", it) } ?: "—", Modifier.weight(1f))
                    MetricBox("MAE", eval.mae?.let { String.format(Locale.US, "%.2f", it) } ?: "—", Modifier.weight(1f))
                    MetricBox("RMSE", eval.rmse?.let { String.format(Locale.US, "%.2f", it) } ?: "—", Modifier.weight(1f))
                }
            }

            if (bqml.globalExplain.isNotEmpty()) {
                HorizontalDivider()
                Text("Global Feature Drivers (ML.GLOBAL_EXPLAIN)", style = MaterialTheme.typography.labelMedium, color = Color(0xFF64748B))
                val maxVal = bqml.globalExplain.maxOfOrNull { abs(it.attribution) }?.coerceAtLeast(0.01) ?: 1.0
                bqml.globalExplain.take(5).forEach { item ->
                    val frac = (abs(item.attribution) / maxVal).toFloat().coerceIn(0.05f, 1f)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            BudgetAllocator.featureLabel(item.feature),
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.width(145.dp),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(8.dp)
                                .background(Color(0xFFE2E8F0), RoundedCornerShape(4.dp)),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(frac)
                                    .height(8.dp)
                                    .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(4.dp)),
                            )
                        }
                        Text(
                            String.format(Locale.US, "%.2f", item.attribution),
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFF475569),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun MetricBox(label: String, value: String, modifier: Modifier) {
    Column(
        modifier = modifier
            .background(Color(0xFFF1F5F9), RoundedCornerShape(8.dp))
            .padding(vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(label, style = MaterialTheme.typography.labelSmall, color = Color(0xFF64748B))
        Text(value, style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
    }
}

@Composable
private fun CountyDecisionCard(county: CountyDecision, numFmt: NumberFormat) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(14.dp),
    ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(county.countyName, style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
                Text(
                    String.format(Locale.US, "Pred %+.2f pts", county.avgPredictedGap),
                    style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold),
                    color = if (county.avgPredictedGap > 0) Color(0xFFDC2626) else Color(0xFF0D9488),
                )
            }
            Text(
                "${county.context} · ${county.tractCount} tracts · Pop ${numFmt.format(county.totalPopulation)}",
                style = MaterialTheme.typography.bodySmall,
                color = Color(0xFF64748B),
            )
            HorizontalDivider()
            TrackSummaryRow("Track 1", county.track1)
            TrackSummaryRow("Track 2", county.track2)
            TrackSummaryRow("Track 3", county.track3)
        }
    }
}

@Composable
private fun TrackSummaryRow(title: String, summary: TrackSummary) {
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            title,
            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
            color = Color(0xFF64748B),
            modifier = Modifier.width(56.dp),
        )
        Text(
            summary.recommendation,
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.weight(1f),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text("${summary.confidence}%", style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold))
    }
}
