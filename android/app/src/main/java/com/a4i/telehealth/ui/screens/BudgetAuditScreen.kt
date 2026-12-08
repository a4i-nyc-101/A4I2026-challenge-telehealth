package com.a4i.telehealth.ui.screens

import android.content.Intent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.a4i.telehealth.data.model.AllocationPlanResponse
import com.a4i.telehealth.data.model.EquityAudit
import com.a4i.telehealth.ui.components.TierBadge
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.roundToInt

@Composable
fun BudgetAuditScreen(
    budgetUsd: Double,
    ruralOnly: Boolean,
    plan: AllocationPlanResponse?,
    equityAudit: EquityAudit?,
    agentReply: String? = null,
    agentSource: String? = null,
    isAskingAgent: Boolean = false,
    onBudgetChange: (Double, Boolean) -> Unit,
    onSelectTractGeoid: (String) -> Unit,
    onAskAgent: (String) -> Unit = {},
) {
    val context = LocalContext.current
    val numFmt = NumberFormat.getIntegerInstance(Locale.US)
    var promptInput by remember { mutableStateOf("") }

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
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Grant Budget", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold))
                        Text(
                            "$${numFmt.format(budgetUsd.toLong())}",
                            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                    Slider(
                        value = budgetUsd.toFloat(),
                        onValueChange = { raw ->
                            val snapped = ((raw / 50_000f).roundToInt() * 50_000).toDouble()
                            onBudgetChange(snapped, ruralOnly)
                        },
                        valueRange = 250_000f..5_000_000f,
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Rural tracts only", style = MaterialTheme.typography.bodyMedium)
                        Switch(checked = ruralOnly, onCheckedChange = { onBudgetChange(budgetUsd, it) })
                    }
                    plan?.let { p ->
                        Button(
                            onClick = {
                                val intent = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_SUBJECT, "Telehealth Allocation Memo — ${p.stateName ?: ""}")
                                    putExtra(Intent.EXTRA_TEXT, p.memoMarkdown)
                                }
                                context.startActivity(Intent.createChooser(intent, "Share Grant Board Memo"))
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("Share Board Memo")
                        }
                    }
                }
            }
        }

        plan?.let { p ->
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    shape = RoundedCornerShape(14.dp),
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Allocation Summary", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            SummaryStat("Allocated", "$${numFmt.format(p.spentUsd.toLong())}")
                            SummaryStat("Tracts", "${p.fundedTractCount}")
                            SummaryStat("Residents", numFmt.format(p.fundedPopulation))
                        }
                        Text(
                            "${p.fundedRuralPct}% rural · ${p.doubleJeopardyFunded} Double-Jeopardy · $${numFmt.format(p.remainingUsd.toLong())} unspent",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFF64748B),
                        )
                        HorizontalDivider()
                        p.tierBreakdown.forEach { row ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    TierBadge(row.tier, row.shortLabel)
                                    Text("×${row.count}", style = MaterialTheme.typography.labelMedium)
                                }
                                Text(
                                    "$${numFmt.format(row.subtotalUsd.toLong())}",
                                    style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold),
                                )
                            }
                        }
                    }
                }
            }

            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    shape = RoundedCornerShape(14.dp),
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Top Funded Tracts", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                        p.fundedTracts.take(8).forEach { item ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onSelectTractGeoid(item.censusTractGeoid) }
                                    .padding(vertical = 4.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        "Tract ${item.censusTractGeoid} · ${item.countyName}",
                                        style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold),
                                    )
                                    Text(
                                        item.topDriver,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = Color(0xFF64748B),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                Text(
                                    "$${numFmt.format(item.unitCostUsd.toLong())}",
                                    style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold),
                                )
                            }
                            HorizontalDivider()
                        }
                    }
                }
            }
        }

        equityAudit?.let { audit ->
            item {
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    shape = RoundedCornerShape(14.dp),
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Post-Output Equity Audit", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                        Text(audit.note, style = MaterialTheme.typography.bodySmall, color = Color(0xFF64748B))
                        AuditRow("Rural Share", audit.stateBaseline.ruralShare, audit.topQuartileGap.ruralShare, audit.doubleJeopardy.ruralShare)
                        AuditRow("Poverty Rate", audit.stateBaseline.avgPovertyRate, audit.topQuartileGap.avgPovertyRate, audit.doubleJeopardy.avgPovertyRate)
                        AuditRow("No Internet", audit.stateBaseline.avgNoInternetShare, audit.topQuartileGap.avgNoInternetShare, audit.doubleJeopardy.avgNoInternetShare)
                        AuditRow("Black Share", audit.stateBaseline.auditBlackShare, audit.topQuartileGap.auditBlackShare, audit.doubleJeopardy.auditBlackShare)
                        AuditRow("Hispanic Share", audit.stateBaseline.auditHispanicShare, audit.topQuartileGap.auditHispanicShare, audit.doubleJeopardy.auditHispanicShare)
                        AuditRow("White Share", audit.stateBaseline.auditWhiteShare, audit.topQuartileGap.auditWhiteShare, audit.doubleJeopardy.auditWhiteShare)
                    }
                }
            }
        }

        item {
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                shape = RoundedCornerShape(14.dp),
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Budget & Equity Agent", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
                        agentSource?.let { src ->
                            Text(
                                if (src == "adk-mcp") "ADK + MCP" else "BQ Grounded",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedButton(
                            onClick = { onAskAgent("Which tracts are double-jeopardy offline deserts?") },
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Deserts", maxLines = 1)
                        }
                        OutlinedButton(
                            onClick = { onAskAgent("Run post-output Equity Audit on audit_* demographic shares.") },
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Equity", maxLines = 1)
                        }
                        OutlinedButton(
                            onClick = { onAskAgent("Draft a $${budgetUsd.toLong()} grant allocation memo.") },
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Memo", maxLines = 1)
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        OutlinedTextField(
                            value = promptInput,
                            onValueChange = { promptInput = it },
                            placeholder = { Text("Ask about budget, tracts, or equity…") },
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                        )
                        Button(
                            onClick = {
                                val text = promptInput.trim()
                                if (text.isNotEmpty()) {
                                    promptInput = ""
                                    onAskAgent(text)
                                }
                            },
                            enabled = !isAskingAgent && promptInput.isNotBlank(),
                        ) {
                            if (isAskingAgent) {
                                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                            } else {
                                Text("Ask")
                            }
                        }
                    }
                    agentReply?.let { reply ->
                        HorizontalDivider()
                        Text(reply, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}

@Composable
private fun SummaryStat(label: String, value: String) {
    Column {
        Text(label, style = MaterialTheme.typography.labelSmall, color = Color(0xFF64748B))
        Text(value, style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold))
    }
}

@Composable
private fun AuditRow(label: String, base: Double, top: Double, dj: Double) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1.2f))
        Text(String.format(Locale.US, "State %.0f%%", base * 100), style = MaterialTheme.typography.labelSmall, color = Color(0xFF64748B))
        Text(String.format(Locale.US, "Top25 %.0f%%", top * 100), style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold))
        Text(String.format(Locale.US, "DJ %.0f%%", dj * 100), style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold), color = Color(0xFFDC2626))
    }
}
