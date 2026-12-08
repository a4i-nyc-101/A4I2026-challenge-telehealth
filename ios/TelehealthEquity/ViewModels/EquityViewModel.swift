import Foundation
import Observation

enum MapLayerMode: String, CaseIterable, Identifiable {
    case interventionTier = "Intervention Tier"
    case predictedGap = "Predicted Gap"
    case unservedBroadband = "Unserved Broadband"

    var id: String { rawValue }
}

@MainActor
@Observable
final class EquityViewModel {
    private let api: TelehealthAPIClient

    var states: [StateCatalogItem] = []
    var selectedStateCode: String = "MS"
    var overview: StateOverviewResponse?
    var allocationPlan: AllocationPlanResponse?

    var isLoadingStates = true
    var isLoadingOverview = false
    var errorMessage: String?

    // Filters & Controls
    var searchText = ""
    var selectedTierFilter: String? = nil
    var onlyDoubleJeopardy = false
    var mapMode: MapLayerMode = .interventionTier
    var showFacilities = true
    var showClosures = true
    var selectedTract: TractRecord? = nil

    // Budget Planner & Equity Agent
    var budgetUsd: Double = 1_800_000
    var budgetRuralOnly = false
    var agentPrompt = ""
    var agentReply: String? = nil
    var agentSource: String? = nil
    var isAskingAgent = false

    init(api: TelehealthAPIClient = TelehealthAPIClient()) {
        self.api = api
    }

    var filteredTracts: [TractRecord] {
        guard let overview else { return [] }
        return overview.resolvedTracts
            .filter { tract in
                if onlyDoubleJeopardy && !tract.is_double_jeopardy { return false }
                if let tier = selectedTierFilter, tract.intervention_tier != tier { return false }
                if !searchText.isEmpty {
                    let q = searchText.lowercased()
                    let hit = tract.census_tract_geoid.lowercased().contains(q)
                        || tract.county_name.lowercased().contains(q)
                        || tract.intervention_short.lowercased().contains(q)
                        || tract.primary_barrier.lowercased().contains(q)
                    if !hit { return false }
                }
                return true
            }
            .sorted { $0.effectiveGap > $1.effectiveGap }
    }

    func bootstrap() async {
        guard overview == nil else {
            isLoadingStates = false
            return
        }
        isLoadingStates = true
        errorMessage = nil
        do {
            let config = try await api.fetchStates()
            self.states = config.states
            self.selectedStateCode = config.defaultState
            await loadState(code: config.defaultState)
            isLoadingStates = false
        } catch is CancellationError {
            // Keep loading state true if SwiftUI cancels & immediately restarts `.task`
            return
        } catch {
            self.errorMessage = error.localizedDescription
            isLoadingStates = false
        }
    }

    func loadState(code: String) async {
        selectedStateCode = code
        isLoadingOverview = true
        errorMessage = nil
        selectedTract = nil
        agentReply = nil
        agentSource = nil
        do {
            let data = try await api.fetchStateOverview(stateCode: code, includeGeometry: true, simplifyGeometry: true)
            self.overview = data
            await recomputeBudget()
            isLoadingOverview = false
        } catch is CancellationError {
            return
        } catch {
            self.errorMessage = error.localizedDescription
            isLoadingOverview = false
        }
    }

    func recomputeBudget() async {
        guard let overview else { return }
        allocationPlan = await api.allocateBudget(
            stateCode: selectedStateCode,
            budgetUsd: budgetUsd,
            ruralOnly: budgetRuralOnly,
            fallbackData: overview
        )
    }

    func selectTract(byGeoid geoid: String) {
        selectedTract = overview?.resolvedTracts.first { $0.census_tract_geoid == geoid }
    }

    func askAgent(prompt: String? = nil) async {
        guard !isAskingAgent else { return }
        let text = (prompt ?? agentPrompt).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        let requestedState = selectedStateCode
        if prompt == nil {
            agentPrompt = ""
        }
        isAskingAgent = true
        do {
            let res = try await api.askEquityAgent(
                prompt: text,
                stateCode: requestedState,
                budgetUsd: budgetUsd,
                ruralOnly: budgetRuralOnly,
                selectedGeoid: selectedTract?.census_tract_geoid
            )
            if selectedStateCode == requestedState {
                agentReply = res.responseText ?? res.memoMarkdown ?? res.response ?? "No response returned."
                agentSource = res.agentSource
            }
        } catch is CancellationError {
            // Keep UI clean if task is cancelled
        } catch {
            if selectedStateCode == requestedState {
                agentReply = "Agent error: \(error.localizedDescription)"
                agentSource = nil
            }
        }
        isAskingAgent = false
    }
}
