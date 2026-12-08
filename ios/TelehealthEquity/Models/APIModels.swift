import Foundation

// MARK: - /api/states

struct StatesConfigResponse: Codable, Sendable {
    let apiVersion: String?
    let projectId: String
    let bqLocation: String
    let datasetPrefix: String
    let defaultState: String
    let states: [StateCatalogItem]
    let tierCatalog: [String: TierCatalogItem]?
    let featureLabels: [String: String]?
}

struct StateCatalogItem: Codable, Identifiable, Hashable, Sendable {
    let code: String
    let name: String
    /// Leading-zero FIPS preserved strictly as String (e.g. "01", "06").
    let fips: String
    let dataset: String
    let focusArea: String
    let highlight: String
    let loaded: Bool
    let isDefault: Bool

    var id: String { code }
}

struct TierCatalogItem: Codable, Sendable {
    let id: String
    let label: String
    let shortLabel: String
    let color: String
    let unitCostUsd: Double
}

// MARK: - /api/states/:code/data

struct StateOverviewResponse: Codable, Sendable {
    let meta: StateMeta
    let bqml: BQMLInfo?
    let summary: StateSummary
    let provenance: ProvenanceInfo
    let equityAudit: EquityAudit?
    let countyDecisions: [CountyDecision]
    let tracts: [TractRecord]?
    let tractsGeoJson: GeoJSONFeatureCollection?
    let facilities: [FacilityRecord]
    let closures: [ClosureRecord]

    /// Unified tract list whether the server returned `tracts` directly or embedded inside `tractsGeoJson`.
    var resolvedTracts: [TractRecord] {
        if let tracts, !tracts.isEmpty {
            return tracts
        }
        return tractsGeoJson?.features.map(\.properties) ?? []
    }
}

struct StateMeta: Codable, Sendable {
    let code: String
    let name: String
    let fips: String
    let dataset: String
    let focusArea: String
    let highlight: String
    let center: [Double]?
    let zoom: Double?
    let projectId: String
    let hasBqmlModel: Bool
    let fetchedAt: String
    let bqBytesProcessed: Int64?
}

struct BQMLInfo: Codable, Sendable {
    let modelName: String
    let modelType: String
    let evaluation: BQMLEvaluation?
    let globalExplain: [FeatureAttribution]
    let trainedFeatures: [String]
    let zeroAuditColumnsVerified: Bool
    let zeroLeakageColumnsVerified: Bool?
    let excludedForHygiene: [String]?
}

struct BQMLEvaluation: Codable, Sendable {
    let mae: Double?
    let rmse: Double?
    let r2_score: Double?
    let explained_variance: Double?
}

struct FeatureAttribution: Codable, Identifiable, Hashable, Sendable {
    let feature: String
    let attribution: Double

    var id: String { feature }
}

struct StateSummary: Codable, Sendable {
    let totalTracts: Int
    let ruralTracts: Int
    let urbanTracts: Int
    let counties: [String]
    let stateMeanCheckupPct: Double
    let minCheckupGapPts: Double
    let maxCheckupGapPts: Double
    let gapSpreadPts: Double
    let avgUnservedBslShare: Double
    let avgNoInternetShare: Double
    let avgNoDeviceShare: Double
    let doubleJeopardyCount: Int
    let activeFacilitiesCount: Int
    let safetyNetCount: Int
    let closuresCount: Int
    let tierCounts: [String: Int]
}

struct ProvenanceInfo: Codable, Sendable {
    let cdc: String
    let acs: String
    let fcc: String
    let facilities: String
    let closures: String
}

struct EquityAudit: Codable, Sendable {
    let note: String
    let stateBaseline: EquityGroupSummary
    let topQuartileGap: EquityGroupSummary
    let doubleJeopardy: EquityGroupSummary
}

struct EquityGroupSummary: Codable, Sendable {
    let count: Int
    let totalPopulation: Int
    let ruralShare: Double
    let avgCheckupGap: Double
    let avgPovertyRate: Double
    let avgNoVehicleRate: Double
    let avgNoInternetShare: Double
    let avgUnservedBslShare: Double
    let auditBlackShare: Double
    let auditHispanicShare: Double
    let auditWhiteShare: Double
    let auditAsianShare: Double
    let auditIndigenousShare: Double
}

struct CountyDecision: Codable, Identifiable, Sendable {
    let countyName: String
    let context: String
    let tractCount: Int
    let totalPopulation: Int
    let avgActualGap: Double
    let avgPredictedGap: Double
    let closuresWithin25km: Int
    let track1: TrackSummary
    let track2: TrackSummary
    let track3: TrackSummary

    var id: String { countyName }
}

struct TrackSummary: Codable, Sendable {
    let winner: String
    let recommendation: String
    let confidence: Int
    let tractsA: Int
    let tractsB: Int
    let consensusPct: Int
}

struct TractRecord: Codable, Identifiable, Hashable, Sendable {
    /// 11-character GEOID kept strictly as String to preserve leading-zero state FIPS.
    let census_tract_geoid: String
    let state_code: String
    let county_fips: String
    let county_name: String
    let rural_urban_context: String
    let total_population: Int?
    let total_households: Int?
    let median_household_income: Double?
    let routine_checkup_within_1yr_pct: Double?
    let state_mean_checkup_pct: Double?
    let checkup_gap_pct_pts: Double
    let uninsured_adults_pct: Double?
    let diabetes_pct: Double?
    let hypertension_pct: Double?
    let disability_pct: Double?
    let poverty_rate: Double?
    let no_vehicle_rate: Double?
    let no_internet_share: Double?
    let cellular_only_share: Double?
    let no_device_share: Double?
    let no_vehicle_share: Double?
    let wireline_broadband_share: Double?
    let unserved_bsl_share: Double?
    let unserved_bsl_under_25_3_count: Int?
    let isp_provider_count: Int?
    let latitude: Double?
    let longitude: Double?
    let nearest_active_clinic_km: Double?
    let nearest_safety_net_km: Double?
    let nearest_closure_km: Double?
    let closures_within_25km: Int?
    let nearest_closure_name: String?
    let nearest_closure_year: Int?
    let intervention_tier: String
    let intervention_label: String
    let intervention_short: String
    let intervention_rationale: String
    let primary_barrier: String
    let is_double_jeopardy: Bool
    let bqml_predicted_gap: Double?
    let bqml_residual: Double?
    let bqml_top_attributions: [FeatureAttribution]?
    let track1_choice: String
    let track1_label: String
    let track1_conf: Int
    let track2_choice: String
    let track2_label: String
    let track2_conf: Int
    let track3_choice: String
    let track3_label: String
    let track3_conf: Int

    var id: String { census_tract_geoid }

    var effectiveGap: Double {
        bqml_predicted_gap ?? checkup_gap_pct_pts
    }
}

struct FacilityRecord: Codable, Identifiable, Sendable {
    let facility_npi: String
    let state_code: String
    let county_name: String?
    let city: String?
    let facility_name: String
    let facility_type: String?
    let hpsa_primary_care_score: Double?
    let is_statutory_safety_net_clinic: Bool
    let latitude: Double?
    let longitude: Double?

    var id: String { facility_npi }
}

struct ClosureRecord: Codable, Identifiable, Sendable {
    let closure_event_id: String
    let facility_name: String
    let county_name: String?
    let city: String?
    let prior_facility_type: String?
    let closure_year: Int?
    let closure_reason_or_status: String?
    let latitude: Double?
    let longitude: Double?

    var id: String { closure_event_id }
}

// MARK: - POST /api/v1/states/:code/allocate

struct AllocationRequest: Codable, Sendable {
    let budgetUsd: Double
    let ruralOnly: Bool
}

struct AllocationPlanResponse: Codable, Sendable {
    let stateCode: String?
    let stateName: String?
    let budgetUsd: Double
    let spentUsd: Double
    let remainingUsd: Double
    let fundedTractCount: Int
    let totalCandidateTracts: Int
    let fundedPopulation: Int
    let fundedRuralPct: Int
    let doubleJeopardyFunded: Int
    let tierBreakdown: [TierAllocationBreakdown]
    let fundedTracts: [FundedTractItem]
    let memoMarkdown: String
}

struct TierAllocationBreakdown: Codable, Identifiable, Sendable {
    let tier: String
    let label: String
    let shortLabel: String
    let unitCostUsd: Double
    let count: Int
    let subtotalUsd: Double

    var id: String { tier }
}

struct FundedTractItem: Codable, Identifiable, Sendable {
    let census_tract_geoid: String
    let county_name: String
    let rural_urban_context: String
    let total_population: Int
    let checkup_gap_pct_pts: Double
    let bqml_predicted_gap: Double?
    let intervention_tier: String
    let intervention_label: String
    let is_double_jeopardy: Bool
    let top_driver: String
    let unit_cost_usd: Double

    var id: String { census_tract_geoid }
}

// MARK: - POST /api/v1/chat (Budget & Equity ADK/MCP Agent)

struct AgentChatRequest: Codable, Sendable {
    let prompt: String
    let stateCode: String
    let budgetUsd: Double?
    let ruralOnly: Bool?
    let selectedGeoid: String?
}

struct AgentChatResponse: Codable, Sendable {
    let response: String?
    let responseText: String?
    let agentSource: String?
    let memoMarkdown: String?
    let stateCode: String?
    let grounded: Bool?
    let ok: Bool?
}
