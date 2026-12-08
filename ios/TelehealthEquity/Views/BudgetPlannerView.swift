import SwiftUI

struct BudgetPlannerView: View {
    @Bindable var viewModel: EquityViewModel
    @FocusState private var isPromptFocused: Bool

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        budgetControlCard
                        if let plan = viewModel.allocationPlan {
                            allocationSummaryCard(plan)
                            fundedTractsCard(plan)
                        }
                        if let audit = viewModel.overview?.equityAudit {
                            equityAuditCard(audit)
                        }
                        equityAgentCard
                            .id("agentCardBottom")
                    }
                    .padding()
                }
                .scrollDismissesKeyboard(.interactively)
                .background(Color(.systemGroupedBackground))
                .onChange(of: viewModel.agentReply) { _, newValue in
                    guard newValue != nil else { return }
                    withAnimation {
                        proxy.scrollTo("agentCardBottom", anchor: .bottom)
                    }
                }
                .onChange(of: viewModel.isAskingAgent) { _, asking in
                    guard asking else { return }
                    withAnimation {
                        proxy.scrollTo("agentCardBottom", anchor: .bottom)
                    }
                }
            }
            .navigationTitle("Budget & Equity")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    if let memo = viewModel.allocationPlan?.memoMarkdown {
                        ShareLink(item: memo) {
                            Label("Share Memo", systemImage: "square.and.arrow.up")
                        }
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    StatePickerMenu(viewModel: viewModel)
                }
            }
        }
    }

    private var budgetControlCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Grant Budget")
                    .font(.headline)
                Spacer()
                Text("$\(Int(viewModel.budgetUsd).formatted())")
                    .font(.title3.weight(.bold).monospacedDigit())
                    .foregroundStyle(Color.accentColor)
            }

            Slider(value: $viewModel.budgetUsd, in: 250_000...5_000_000, step: 50_000) { editing in
                if !editing {
                    Task { await viewModel.recomputeBudget() }
                }
            }

            Toggle("Rural tracts only", isOn: $viewModel.budgetRuralOnly)
                .onChange(of: viewModel.budgetRuralOnly) { _, _ in
                    Task { await viewModel.recomputeBudget() }
                }
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private func allocationSummaryCard(_ plan: AllocationPlanResponse) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Allocation Summary")
                .font(.headline)
            HStack(spacing: 12) {
                summaryMetric("Allocated", "$\(Int(plan.spentUsd).formatted())")
                summaryMetric("Tracts Funded", "\(plan.fundedTractCount)")
                summaryMetric("Residents", plan.fundedPopulation.formatted())
            }
            Text("\(plan.fundedRuralPct)% rural · \(plan.doubleJeopardyFunded) Double-Jeopardy deserts · $\(Int(plan.remainingUsd).formatted()) unspent")
                .font(.caption)
                .foregroundStyle(.secondary)

            if !plan.tierBreakdown.isEmpty {
                Divider()
                ForEach(plan.tierBreakdown) { row in
                    HStack {
                        TierBadge(tier: row.tier, text: row.shortLabel)
                        Text("×\(row.count)")
                            .font(.caption.weight(.semibold))
                        Spacer()
                        Text("$\(Int(row.subtotalUsd).formatted())")
                            .font(.caption.weight(.bold).monospacedDigit())
                    }
                }
            }
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private func summaryMetric(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption2).foregroundStyle(.secondary)
            Text(value).font(.subheadline.weight(.bold).monospacedDigit())
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func fundedTractsCard(_ plan: AllocationPlanResponse) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Top Funded Tracts")
                .font(.headline)
            ForEach(plan.fundedTracts.prefix(8)) { item in
                Button {
                    viewModel.selectTract(byGeoid: item.census_tract_geoid)
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Tract \(item.census_tract_geoid) · \(item.county_name)")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.primary)
                            Text(item.top_driver)
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                        Spacer()
                        Text("$\(Int(item.unit_cost_usd).formatted())")
                            .font(.caption.weight(.bold).monospacedDigit())
                            .foregroundStyle(.primary)
                    }
                    .padding(.vertical, 4)
                }
                Divider()
            }
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private func equityAuditCard(_ audit: EquityAudit) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Post-Output Equity Audit")
                .font(.headline)
            Text(audit.note)
                .font(.caption2)
                .foregroundStyle(.secondary)

            auditRow("Rural Share", base: audit.stateBaseline.ruralShare, top: audit.topQuartileGap.ruralShare, dj: audit.doubleJeopardy.ruralShare)
            auditRow("Poverty Rate", base: audit.stateBaseline.avgPovertyRate, top: audit.topQuartileGap.avgPovertyRate, dj: audit.doubleJeopardy.avgPovertyRate)
            auditRow("No Internet", base: audit.stateBaseline.avgNoInternetShare, top: audit.topQuartileGap.avgNoInternetShare, dj: audit.doubleJeopardy.avgNoInternetShare)
            auditRow("Black Pop Share", base: audit.stateBaseline.auditBlackShare, top: audit.topQuartileGap.auditBlackShare, dj: audit.doubleJeopardy.auditBlackShare)
            auditRow("Hispanic Pop Share", base: audit.stateBaseline.auditHispanicShare, top: audit.topQuartileGap.auditHispanicShare, dj: audit.doubleJeopardy.auditHispanicShare)
            auditRow("White Pop Share", base: audit.stateBaseline.auditWhiteShare, top: audit.topQuartileGap.auditWhiteShare, dj: audit.doubleJeopardy.auditWhiteShare)
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private func auditRow(_ label: String, base: Double, top: Double, dj: Double) -> some View {
        HStack {
            Text(label)
                .font(.caption)
                .frame(width: 118, alignment: .leading)
            Spacer()
            Text(String(format: "State %.0f%%", base * 100))
                .font(.caption2.monospacedDigit())
                .foregroundStyle(.secondary)
            Text(String(format: "Top25 %.0f%%", top * 100))
                .font(.caption2.weight(.semibold).monospacedDigit())
            Text(String(format: "DJ %.0f%%", dj * 100))
                .font(.caption2.weight(.bold).monospacedDigit())
                .foregroundStyle(.red)
        }
    }

    private var equityAgentCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Budget & Equity Agent")
                    .font(.headline)
                Spacer()
                if let src = viewModel.agentSource {
                    Text(src == "adk-mcp" ? "ADK + MCP" : "BQ Grounded")
                        .font(.caption2.weight(.semibold))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Color.accentColor.opacity(0.15), in: Capsule())
                        .foregroundStyle(Color.accentColor)
                }
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    quickPromptButton("Double-Jeopardy") {
                        await viewModel.askAgent(prompt: "Which tracts are double-jeopardy offline deserts?")
                    }
                    quickPromptButton("Equity Audit") {
                        await viewModel.askAgent(prompt: "Run post-output Equity Audit on audit_* demographic shares.")
                    }
                    quickPromptButton("Board Memo") {
                        await viewModel.askAgent(prompt: "Draft a $\(Int(viewModel.budgetUsd)) grant allocation memo.")
                    }
                }
            }

            HStack(spacing: 8) {
                TextField("Ask about budget, tracts, or equity…", text: $viewModel.agentPrompt)
                    .textFieldStyle(.roundedBorder)
                    .font(.subheadline)
                    .autocorrectionDisabled(true)
                    .textInputAutocapitalization(.sentences)
                    .submitLabel(.send)
                    .focused($isPromptFocused)
                    .onSubmit {
                        isPromptFocused = false
                        Task { await viewModel.askAgent() }
                    }
                Button {
                    isPromptFocused = false
                    Task { await viewModel.askAgent() }
                } label: {
                    if viewModel.isAskingAgent {
                        ProgressView().controlSize(.small)
                    } else {
                        Image(systemName: "paperplane.fill")
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(viewModel.isAskingAgent || viewModel.agentPrompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }

            if viewModel.isAskingAgent {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Consulting ADK + MCP Policy Agent…")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(.tertiarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 10))
            } else if let reply = viewModel.agentReply {
                formattedReplyView(reply)
                    .font(.caption)
                    .foregroundStyle(.primary)
                    .textSelection(.enabled)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(.tertiarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 10))
            }
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    @ViewBuilder
    private func formattedReplyView(_ reply: String) -> some View {
        if let attributed = try? AttributedString(
            markdown: reply,
            options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        ) {
            Text(attributed)
        } else {
            Text(reply)
        }
    }

    private func quickPromptButton(_ title: String, action: @escaping () async -> Void) -> some View {
        Button(title) {
            isPromptFocused = false
            Task { await action() }
        }
        .font(.caption2.weight(.semibold))
        .buttonStyle(.bordered)
        .controlSize(.small)
        .disabled(viewModel.isAskingAgent)
    }
}
