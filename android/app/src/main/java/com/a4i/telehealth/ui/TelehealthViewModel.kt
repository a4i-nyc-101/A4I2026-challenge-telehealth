package com.a4i.telehealth.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.a4i.telehealth.data.api.TelehealthApiClient
import com.a4i.telehealth.data.model.AllocationPlanResponse
import com.a4i.telehealth.data.model.StateCatalogItem
import com.a4i.telehealth.data.model.StateOverviewResponse
import com.a4i.telehealth.data.model.TractRecord
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class MapLayerMode(val label: String) {
    INTERVENTION_TIER("Tier"),
    PREDICTED_GAP("Pred Gap"),
    UNSERVED_BROADBAND("Unserved"),
}

data class EquityUiState(
    val states: List<StateCatalogItem> = emptyList(),
    val selectedStateCode: String = "MS",
    val overview: StateOverviewResponse? = null,
    val allocationPlan: AllocationPlanResponse? = null,
    val isLoading: Boolean = false,
    val errorMessage: String? = null,
    val searchQuery: String = "",
    val selectedTierFilter: String? = null,
    val onlyDoubleJeopardy: Boolean = false,
    val mapMode: MapLayerMode = MapLayerMode.INTERVENTION_TIER,
    val showFacilities: Boolean = true,
    val showClosures: Boolean = true,
    val selectedTract: TractRecord? = null,
    val budgetUsd: Double = 1_800_000.0,
    val budgetRuralOnly: Boolean = false,
    val agentReply: String? = null,
    val agentSource: String? = null,
    val isAskingAgent: Boolean = false,
) {
    val filteredTracts: List<TractRecord>
        get() {
            val all = overview?.resolvedTracts.orEmpty()
            val q = searchQuery.trim().lowercase()
            return all
                .filter { t ->
                    if (onlyDoubleJeopardy && !t.isDoubleJeopardy) return@filter false
                    if (selectedTierFilter != null && t.interventionTier != selectedTierFilter) return@filter false
                    if (q.isNotEmpty()) {
                        val hit = t.censusTractGeoid.lowercase().contains(q) ||
                            t.countyName.lowercase().contains(q) ||
                            t.interventionShort.lowercase().contains(q) ||
                            t.primaryBarrier.lowercase().contains(q)
                        if (!hit) return@filter false
                    }
                    true
                }
                .sortedByDescending { it.effectiveGap }
        }
}

class TelehealthViewModel(application: Application) : AndroidViewModel(application) {
    private val api = TelehealthApiClient(cacheDir = application.cacheDir)

    private val _uiState = MutableStateFlow(EquityUiState(isLoading = true))
    val uiState: StateFlow<EquityUiState> = _uiState.asStateFlow()

    init {
        bootstrap()
    }

    fun bootstrap() {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true, errorMessage = null) }
            try {
                val cfg = api.fetchStates()
                _uiState.update {
                    it.copy(
                        states = cfg.states,
                        selectedStateCode = cfg.defaultState,
                    )
                }
                loadState(cfg.defaultState)
            } catch (e: Exception) {
                _uiState.update { it.copy(isLoading = false, errorMessage = e.message ?: "Network error") }
            }
        }
    }

    fun loadState(code: String) {
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    selectedStateCode = code,
                    isLoading = true,
                    errorMessage = null,
                    selectedTract = null,
                )
            }
            try {
                val data = api.fetchStateOverview(code, includeGeometry = true, simplifyGeometry = true)
                val current = _uiState.value
                val plan = api.allocateBudget(code, current.budgetUsd, current.budgetRuralOnly, data)
                _uiState.update {
                    it.copy(
                        overview = data,
                        allocationPlan = plan,
                        isLoading = false,
                    )
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(isLoading = false, errorMessage = e.message ?: "Failed to load state") }
            }
        }
    }

    fun updateSearch(query: String) = _uiState.update { it.copy(searchQuery = query) }
    fun selectTierFilter(tier: String?) = _uiState.update { it.copy(selectedTierFilter = tier) }
    fun toggleDoubleJeopardy() = _uiState.update { it.copy(onlyDoubleJeopardy = !it.onlyDoubleJeopardy) }
    fun setMapMode(mode: MapLayerMode) = _uiState.update { it.copy(mapMode = mode) }
    fun toggleFacilities() = _uiState.update { it.copy(showFacilities = !it.showFacilities) }
    fun toggleClosures() = _uiState.update { it.copy(showClosures = !it.showClosures) }
    fun selectTract(tract: TractRecord?) = _uiState.update { it.copy(selectedTract = tract) }

    fun selectTractByGeoid(geoid: String) {
        val found = _uiState.value.overview?.resolvedTracts?.firstOrNull { it.censusTractGeoid == geoid }
        _uiState.update { it.copy(selectedTract = found) }
    }

    fun updateBudget(budgetUsd: Double, ruralOnly: Boolean = _uiState.value.budgetRuralOnly) {
        _uiState.update { it.copy(budgetUsd = budgetUsd, budgetRuralOnly = ruralOnly) }
        val overview = _uiState.value.overview ?: return
        val code = _uiState.value.selectedStateCode
        viewModelScope.launch {
            val plan = api.allocateBudget(code, budgetUsd, ruralOnly, overview)
            _uiState.update { it.copy(allocationPlan = plan) }
        }
    }

    fun askAgent(prompt: String) {
        val trimmed = prompt.trim()
        if (trimmed.isEmpty()) return
        val current = _uiState.value
        viewModelScope.launch {
            _uiState.update { it.copy(isAskingAgent = true) }
            try {
                val res = api.askEquityAgent(
                    prompt = trimmed,
                    stateCode = current.selectedStateCode,
                    budgetUsd = current.budgetUsd,
                    ruralOnly = current.budgetRuralOnly,
                    selectedGeoid = current.selectedTract?.censusTractGeoid,
                )
                _uiState.update {
                    it.copy(
                        agentReply = res.responseText ?: res.memoMarkdown ?: res.response ?: "No response returned.",
                        agentSource = res.agentSource,
                        isAskingAgent = false,
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        agentReply = "Agent error: ${e.message ?: "Unable to reach server"}",
                        agentSource = null,
                        isAskingAgent = false,
                    )
                }
            }
        }
    }
}
