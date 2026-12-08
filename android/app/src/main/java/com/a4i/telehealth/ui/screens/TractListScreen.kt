package com.a4i.telehealth.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.a4i.telehealth.data.model.TractRecord
import com.a4i.telehealth.domain.BudgetAllocator
import com.a4i.telehealth.ui.components.DoubleJeopardyBadge
import com.a4i.telehealth.ui.components.TierBadge
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs

@Composable
fun TractListScreen(
    tracts: List<TractRecord>,
    searchQuery: String,
    selectedTier: String?,
    onlyDoubleJeopardy: Boolean,
    onSearchChange: (String) -> Unit,
    onTierChange: (String?) -> Unit,
    onToggleDoubleJeopardy: () -> Unit,
    onSelectTract: (TractRecord) -> Unit,
) {
    val tiers = listOf(
        null to "All",
        "mobile_van" to "Mobile Van",
        "wireline_subsidy" to "Wireline",
        "tablet_kit" to "Tablets",
        "telehealth_kiosk" to "Kiosk",
    )

    Column(modifier = Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = searchQuery,
            onValueChange = onSearchChange,
            placeholder = { Text("Search GEOID, county, or barrier") },
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
        )

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            FilterChip(
                selected = onlyDoubleJeopardy,
                onClick = onToggleDoubleJeopardy,
                label = { Text("Double Jeopardy") },
            )
            tiers.forEach { (id, label) ->
                FilterChip(
                    selected = selectedTier == id,
                    onClick = { onTierChange(id) },
                    label = { Text(label) },
                )
            }
        }

        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(tracts, key = { it.censusTractGeoid }) { tract ->
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onSelectTract(tract) },
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    shape = RoundedCornerShape(14.dp),
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.Top,
                        ) {
                            Column {
                                Text(
                                    "Tract ${tract.censusTractGeoid}",
                                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold),
                                )
                                Text(
                                    "${tract.countyName} · ${tract.ruralUrbanContext}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Color(0xFF64748B),
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    String.format(Locale.US, "%+.2f pts", tract.effectiveGap),
                                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold),
                                    color = if (tract.effectiveGap > 0) Color(0xFFDC2626) else Color(0xFF0D9488),
                                )
                                Text(
                                    if (tract.bqmlPredictedGap != null) "BQML pred" else "CDC gap",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Color(0xFF64748B),
                                )
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            TierBadge(tract.interventionTier, tract.interventionShort.ifBlank { tract.interventionTier })
                            if (tract.isDoubleJeopardy) DoubleJeopardyBadge()
                        }

                        Text(
                            tract.primaryBarrier,
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFF475569),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TractDetailBottomSheet(
    tract: TractRecord,
    onDismiss: () -> Unit,
) {
    val numFmt = NumberFormat.getIntegerInstance(Locale.US)
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                "Tract ${tract.censusTractGeoid}",
                style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
            )
            Text(
                "${tract.countyName}, ${tract.stateCode} · ${tract.ruralUrbanContext} · Pop ${numFmt.format(tract.totalPopulation ?: 0)}",
                style = MaterialTheme.typography.bodySmall,
                color = Color(0xFF64748B),
            )

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TierBadge(tract.interventionTier, tract.interventionLabel.ifBlank { tract.interventionShort })
                if (tract.isDoubleJeopardy) DoubleJeopardyBadge()
            }

            Text(tract.interventionRationale, style = MaterialTheme.typography.bodyMedium, color = Color(0xFF334155))

            val attrs = tract.bqmlTopAttributions.orEmpty()
            if (attrs.isNotEmpty()) {
                HorizontalDivider()
                Text("Local Drivers (ML.EXPLAIN_PREDICT)", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                val maxAbs = attrs.maxOfOrNull { abs(it.attribution) }?.coerceAtLeast(0.01) ?: 1.0
                attrs.forEach { item ->
                    val frac = (abs(item.attribution) / maxAbs).toFloat().coerceIn(0.06f, 1f)
                    val color = if (item.attribution >= 0) Color(0xFFDC2626) else Color(0xFF0D9488)
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(BudgetAllocator.featureLabel(item.feature), style = MaterialTheme.typography.bodySmall)
                            Text(
                                String.format(Locale.US, "%+.2f pts", item.attribution),
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                                color = color,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(8.dp)
                                .background(Color(0xFFE2E8F0), RoundedCornerShape(4.dp)),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(frac)
                                    .height(8.dp)
                                    .background(color, RoundedCornerShape(4.dp)),
                            )
                        }
                    }
                }
            }

            HorizontalDivider()
            Text("3-Track Decision Lenses", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
            DetailRow("Track 1", "${tract.track1Label} (${tract.track1Conf}%)")
            DetailRow("Track 2", "${tract.track2Label} (${tract.track2Conf}%)")
            DetailRow("Track 3", "${tract.track3Label} (${tract.track3Conf}%)")

            HorizontalDivider()
            Text("Connectivity & Spatial Access", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
            DetailRow("Unserved Broadband (<25/3)", fmtPct(tract.unservedBslShare))
            DetailRow("No Home Internet", fmtPct(tract.noInternetShare))
            DetailRow("Cellular-Only Households", fmtPct(tract.cellularOnlyShare))
            DetailRow("No Computing Device", fmtPct(tract.noDeviceShare))
            DetailRow("Zero-Vehicle Households", fmtPct(tract.noVehicleRate))
            DetailRow("Nearest Safety-Net Clinic", fmtKm(tract.nearestSafetyNetKm))
            DetailRow("Nearest 10-Yr Closure", fmtKm(tract.nearestClosureKm))
            Box(modifier = Modifier.height(20.dp))
        }
    }
}

@Composable
private fun DetailRow(label: String, value: String) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = Color(0xFF64748B))
        Text(value, style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold))
    }
}

private fun fmtPct(v: Double?): String = v?.let { String.format(Locale.US, "%.1f%%", it * 100) } ?: "—"
private fun fmtKm(v: Double?): String = v?.let { String.format(Locale.US, "%.1f km", it) } ?: "—"
