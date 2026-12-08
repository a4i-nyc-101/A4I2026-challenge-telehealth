package com.a4i.telehealth.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.AttachMoney
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.Map
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.a4i.telehealth.ui.TelehealthViewModel
import com.a4i.telehealth.ui.components.StatePickerButton

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TelehealthApp(viewModel: TelehealthViewModel) {
    val state by viewModel.uiState.collectAsState()
    var selectedTab by rememberSaveable { mutableIntStateOf(0) }

    val tabs = listOf(
        "Overview" to Icons.Default.BarChart,
        "Map" to Icons.Default.Map,
        "Tracts" to Icons.AutoMirrored.Filled.List,
        "Budget" to Icons.Default.AttachMoney,
    )

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Telehealth Equity") },
                actions = {
                    if (state.states.isNotEmpty()) {
                        StatePickerButton(
                            states = state.states,
                            selectedCode = state.selectedStateCode,
                            onSelect = { viewModel.loadState(it) },
                        )
                    }
                },
            )
        },
        bottomBar = {
            NavigationBar {
                tabs.forEachIndexed { idx, (label, icon) ->
                    NavigationBarItem(
                        selected = selectedTab == idx,
                        onClick = { selectedTab = idx },
                        icon = { Icon(icon, contentDescription = label) },
                        label = { Text(label) },
                    )
                }
            }
        },
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
        ) {
            val overview = state.overview
            when {
                overview != null -> {
                    when (selectedTab) {
                        0 -> OverviewScreen(overview)
                        1 -> EquityMapScreen(
                            overview = overview,
                            mode = state.mapMode,
                            showFacilities = state.showFacilities,
                            showClosures = state.showClosures,
                            onModeChange = viewModel::setMapMode,
                            onToggleFacilities = viewModel::toggleFacilities,
                            onToggleClosures = viewModel::toggleClosures,
                            onSelectTract = viewModel::selectTractByGeoid,
                        )
                        2 -> TractListScreen(
                            tracts = state.filteredTracts,
                            searchQuery = state.searchQuery,
                            selectedTier = state.selectedTierFilter,
                            onlyDoubleJeopardy = state.onlyDoubleJeopardy,
                            onSearchChange = viewModel::updateSearch,
                            onTierChange = viewModel::selectTierFilter,
                            onToggleDoubleJeopardy = viewModel::toggleDoubleJeopardy,
                            onSelectTract = viewModel::selectTract,
                        )
                        else -> BudgetAuditScreen(
                            budgetUsd = state.budgetUsd,
                            ruralOnly = state.budgetRuralOnly,
                            plan = state.allocationPlan,
                            equityAudit = overview.equityAudit,
                            agentReply = state.agentReply,
                            agentSource = state.agentSource,
                            isAskingAgent = state.isAskingAgent,
                            onBudgetChange = viewModel::updateBudget,
                            onSelectTractGeoid = viewModel::selectTractByGeoid,
                            onAskAgent = viewModel::askAgent,
                        )
                    }
                }
                state.isLoading -> {
                    Column(
                        modifier = Modifier.align(Alignment.Center),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        CircularProgressIndicator()
                        Text("Loading BigQuery ML analytics...")
                    }
                }
                else -> {
                    Column(
                        modifier = Modifier
                            .align(Alignment.Center)
                            .padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text(state.errorMessage ?: "Unable to connect to Cloud Run API")
                        Button(onClick = { viewModel.bootstrap() }) {
                            Text("Retry")
                        }
                    }
                }
            }
        }

        state.selectedTract?.let { tract ->
            TractDetailBottomSheet(
                tract = tract,
                onDismiss = { viewModel.selectTract(null) },
            )
        }
    }
}
