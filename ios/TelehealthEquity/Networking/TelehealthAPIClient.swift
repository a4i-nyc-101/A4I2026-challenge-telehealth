import Foundation

enum APIError: LocalizedError {
    case invalidResponse
    case httpStatus(Int, String)

    var errorDescription: String? {
        switch self {
        case .invalidResponse:
            return "Invalid server response."
        case let .httpStatus(code, message):
            return "HTTP \(code): \(message)"
        }
    }
}

/// Async/await HTTP client for the shared Cloud Run Telehealth Equity API.
/// Supports HTTP caching (URLCache + ETag), gzip decompression (automatic via URLSession),
/// and transparent compatibility with both `/api/*` and `/api/v1/*` deployments.
actor TelehealthAPIClient {
    private let baseURL: URL
    private let session: URLSession
    private let decoder: JSONDecoder

    init(baseURL: URL = AppConfig.baseURL) {
        self.baseURL = baseURL
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = AppConfig.requestTimeoutSeconds
        config.timeoutIntervalForResource = AppConfig.requestTimeoutSeconds * 2
        config.requestCachePolicy = .useProtocolCachePolicy
        config.urlCache = URLCache(
            memoryCapacity: 16 * 1024 * 1024,
            diskCapacity: 64 * 1024 * 1024,
            diskPath: "telehealth_api_cache"
        )
        self.session = URLSession(configuration: config)
        self.decoder = JSONDecoder()
    }

    func fetchStates() async throws -> StatesConfigResponse {
        var components = URLComponents(url: baseURL.appendingPathComponent("api/states"), resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "platform", value: "ios")]
        var req = URLRequest(url: components.url!)
        req.setValue("ios", forHTTPHeaderField: "X-Client-Platform")
        return try await perform(req)
    }

    func fetchStateOverview(
        stateCode: String,
        includeGeometry: Bool = true,
        simplifyGeometry: Bool = true
    ) async throws -> StateOverviewResponse {
        let code = stateCode.uppercased()
        var components = URLComponents(
            url: baseURL.appendingPathComponent("api/states/\(code)/data"),
            resolvingAgainstBaseURL: false
        )!
        var items: [URLQueryItem] = []
        if !includeGeometry {
            items.append(URLQueryItem(name: "includeGeometry", value: "0"))
        } else if simplifyGeometry {
            items.append(URLQueryItem(name: "simplify", value: "1"))
        }
        if !items.isEmpty {
            components.queryItems = items
        }
        var req = URLRequest(url: components.url!)
        req.setValue("ios", forHTTPHeaderField: "X-Client-Platform")
        return try await perform(req)
    }

    /// Calls `POST /api/v1/states/:code/allocate` when available on the server, falling back
    /// to an identical local calculation if pointing at an older Cloud Run revision.
    func allocateBudget(
        stateCode: String,
        budgetUsd: Double,
        ruralOnly: Bool,
        fallbackData: StateOverviewResponse
    ) async -> AllocationPlanResponse {
        let code = stateCode.uppercased()
        let url = baseURL.appendingPathComponent("api/v1/states/\(code)/allocate")
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("ios", forHTTPHeaderField: "X-Client-Platform")
        req.httpBody = try? JSONEncoder().encode(AllocationRequest(budgetUsd: budgetUsd, ruralOnly: ruralOnly))

        if let remote: AllocationPlanResponse = try? await perform(req) {
            return remote
        }
        return LocalBudgetAllocator.allocate(stateData: fallbackData, budgetUsd: budgetUsd, ruralOnly: ruralOnly)
    }

    /// Calls `POST /api/v1/chat` (ADK + Budget/Equity MCP agent when configured, else live BigQuery grounded engine).
    func askEquityAgent(
        prompt: String,
        stateCode: String,
        budgetUsd: Double,
        ruralOnly: Bool,
        selectedGeoid: String? = nil
    ) async throws -> AgentChatResponse {
        let url = baseURL.appendingPathComponent("api/v1/chat")
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("ios", forHTTPHeaderField: "X-Client-Platform")
        req.httpBody = try JSONEncoder().encode(
            AgentChatRequest(
                prompt: prompt,
                stateCode: stateCode.uppercased(),
                budgetUsd: budgetUsd,
                ruralOnly: ruralOnly,
                selectedGeoid: selectedGeoid
            )
        )
        return try await perform(req)
    }

    private func perform<T: Decodable>(_ request: URLRequest) async throws -> T {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw APIError.invalidResponse
        }
        guard (200...299).contains(http.statusCode) else {
            let msg = String(data: data, encoding: .utf8) ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw APIError.httpStatus(http.statusCode, msg)
        }
        return try decoder.decode(T.self, from: data)
    }
}

enum LocalBudgetAllocator {
    static let unitCosts: [String: Double] = [
        "mobile_van": 165_000,
        "wireline_subsidy": 140_000,
        "tablet_kit": 65_000,
        "telehealth_kiosk": 85_000,
        "baseline_monitor": 25_000,
    ]

    static let featureLabels: [String: String] = [
        "poverty_rate": "Household poverty rate",
        "rural_urban_context": "Rural vs. urban context",
        "unserved_bsl_share": "Unserved broadband (<25/3 Mbps)",
        "uninsured_adults_pct": "Uninsured adult share",
        "no_vehicle_share": "Zero-vehicle isolation",
        "no_device_share": "No home computing device",
        "cellular_only_share": "Cellular-data-only households",
        "nearest_safety_net_km": "Distance to safety-net clinic",
        "no_internet_share": "No home internet subscription",
    ]

    static func allocate(
        stateData: StateOverviewResponse,
        budgetUsd: Double,
        ruralOnly: Bool
    ) -> AllocationPlanResponse {
        let candidates = stateData.resolvedTracts
            .filter { !ruralOnly || $0.rural_urban_context == "Rural" }
            .sorted { $0.effectiveGap > $1.effectiveGap }

        var spent: Double = 0
        var funded: [FundedTractItem] = []
        var breakdownMap: [String: TierAllocationBreakdown] = [:]

        for tract in candidates {
            let cost = unitCosts[tract.intervention_tier] ?? 100_000
            if spent + cost > budgetUsd { continue }
            spent += cost

            let topAttr = tract.bqml_top_attributions?
                .max(by: { abs($0.attribution) < abs($1.attribution) })
            let driver: String
            if let topAttr {
                let label = featureLabels[topAttr.feature] ?? topAttr.feature
                let sign = topAttr.attribution >= 0 ? "+" : ""
                driver = "\(label) (\(sign)\(String(format: "%.2f", topAttr.attribution)) pts)"
            } else {
                driver = tract.primary_barrier
            }

            funded.append(
                FundedTractItem(
                    census_tract_geoid: tract.census_tract_geoid,
                    county_name: tract.county_name,
                    rural_urban_context: tract.rural_urban_context,
                    total_population: tract.total_population ?? 0,
                    checkup_gap_pct_pts: tract.checkup_gap_pct_pts,
                    bqml_predicted_gap: tract.bqml_predicted_gap,
                    intervention_tier: tract.intervention_tier,
                    intervention_label: tract.intervention_label,
                    is_double_jeopardy: tract.is_double_jeopardy,
                    top_driver: driver,
                    unit_cost_usd: cost
                )
            )

            if let existing = breakdownMap[tract.intervention_tier] {
                breakdownMap[tract.intervention_tier] = TierAllocationBreakdown(
                    tier: existing.tier,
                    label: existing.label,
                    shortLabel: existing.shortLabel,
                    unitCostUsd: existing.unitCostUsd,
                    count: existing.count + 1,
                    subtotalUsd: existing.subtotalUsd + cost
                )
            } else {
                breakdownMap[tract.intervention_tier] = TierAllocationBreakdown(
                    tier: tract.intervention_tier,
                    label: tract.intervention_label,
                    shortLabel: tract.intervention_short,
                    unitCostUsd: cost,
                    count: 1,
                    subtotalUsd: cost
                )
            }
        }

        let fundedPop = funded.reduce(0) { $0 + $1.total_population }
        let ruralCount = funded.filter { $0.rural_urban_context == "Rural" }.count
        let ruralPct = funded.isEmpty ? 0 : Int(round(Double(ruralCount) / Double(funded.count) * 100))
        let djCount = funded.filter(\.is_double_jeopardy).count
        let r2Text = stateData.bqml?.evaluation?.r2_score.map { String(format: "%.3f", $0) } ?? "N/A"

        let topLines = funded.prefix(8).enumerated().map { idx, item in
            let gap = item.bqml_predicted_gap ?? item.checkup_gap_pct_pts
            let sign = gap >= 0 ? "+" : ""
            return "\(idx + 1). Tract \(item.census_tract_geoid) (\(item.county_name), \(item.rural_urban_context)) — Predicted Gap: \(sign)\(String(format: "%.2f", gap)) pts | Driver: \(item.top_driver) -> \(item.intervention_label) ($\(Int(item.unit_cost_usd).formatted()))"
        }

        let memo = """
        # Grant Board Allocation Memo — \(stateData.meta.name)

        **Budget Allocated:** $\(Int(spent).formatted()) of $\(Int(budgetUsd).formatted()) (\(funded.count) priority tracts covering \(fundedPop.formatted()) residents, \(ruralPct)% rural, \(djCount) Double-Jeopardy offline deserts)
        **Model Hygiene:** `\(stateData.meta.dataset).checkup_gap_model` (R² = \(r2Text); 0 `audit_*` demographic features in training)

        ## Top Funded Priority Tracts
        \(topLines.isEmpty ? "_No tracts fit within the selected budget._" : topLines.joined(separator: "\n"))
        """

        return AllocationPlanResponse(
            stateCode: stateData.meta.code,
            stateName: stateData.meta.name,
            budgetUsd: budgetUsd,
            spentUsd: spent,
            remainingUsd: budgetUsd - spent,
            fundedTractCount: funded.count,
            totalCandidateTracts: candidates.count,
            fundedPopulation: fundedPop,
            fundedRuralPct: ruralPct,
            doubleJeopardyFunded: djCount,
            tierBreakdown: breakdownMap.values.sorted { $0.subtotalUsd > $1.subtotalUsd },
            fundedTracts: funded,
            memoMarkdown: memo
        )
    }
}
