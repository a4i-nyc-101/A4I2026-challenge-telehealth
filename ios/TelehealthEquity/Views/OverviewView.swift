import SwiftUI

struct OverviewView: View {
    let viewModel: EquityViewModel

    private let columns = [
        GridItem(.flexible(), spacing: 10),
        GridItem(.flexible(), spacing: 10),
    ]

    var body: some View {
        NavigationStack {
            Group {
                if let overview = viewModel.overview {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 16) {
                            headerBanner(overview)
                            kpiGrid(overview)
                            if let bqml = overview.bqml {
                                bqmlCard(bqml)
                            }
                            countyDecisionSection(overview.countyDecisions)
                            provenanceCard(overview.provenance)
                        }
                        .padding()
                    }
                    .background(Color(.systemGroupedBackground))
                    .refreshable {
                        await viewModel.loadState(code: viewModel.selectedStateCode)
                    }
                } else if viewModel.isLoadingStates || viewModel.isLoadingOverview {
                    ProgressView("Loading BigQuery ML analytics...")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if let error = viewModel.errorMessage {
                    ContentUnavailableView {
                        Label("Unable to Reach Cloud Run API", systemImage: "wifi.exclamationmark")
                    } description: {
                        Text(error)
                    } actions: {
                        Button("Retry") {
                            Task {
                                if viewModel.states.isEmpty {
                                    await viewModel.bootstrap()
                                } else {
                                    await viewModel.loadState(code: viewModel.selectedStateCode)
                                }
                            }
                        }
                        .buttonStyle(.borderedProminent)
                    }
                } else {
                    ProgressView("Loading BigQuery ML analytics...")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .navigationTitle("Telehealth Equity")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    StatePickerMenu(viewModel: viewModel)
                }
            }
        }
    }

    private func headerBanner(_ overview: StateOverviewResponse) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("\(overview.meta.name) (FIPS \(overview.meta.fips))")
                    .font(.headline)
                Spacer()
                if overview.meta.hasBqmlModel {
                    Label("BQML Live", systemImage: "sparkles")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.green)
                }
            }
            Text(overview.meta.focusArea)
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Text(overview.meta.highlight)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private func kpiGrid(_ overview: StateOverviewResponse) -> some View {
        let s = overview.summary
        return LazyVGrid(columns: columns, spacing: 10) {
            KPICard(
                title: "Census Tracts",
                value: "\(s.totalTracts)",
                subtitle: "\(s.ruralTracts) rural · \(s.urbanTracts) urban",
                tint: .primary
            )
            KPICard(
                title: "Double Jeopardy",
                value: "\(s.doubleJeopardyCount)",
                subtitle: "Offline + isolated deserts",
                tint: .red
            )
            KPICard(
                title: "Unserved <25/3",
                value: String(format: "%.1f%%", s.avgUnservedBslShare * 100),
                subtitle: String(format: "%.1f%% no home internet", s.avgNoInternetShare * 100),
                tint: .orange
            )
            KPICard(
                title: "Safety-Net / Closures",
                value: "\(s.safetyNetCount) / \(s.closuresCount)",
                subtitle: "\(s.activeFacilitiesCount) active Type-2 clinics",
                tint: .blue
            )
        }
    }

    private func bqmlCard(_ bqml: BQMLInfo) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("BigQuery ML Explainability")
                    .font(.headline)
                Spacer()
                if bqml.zeroAuditColumnsVerified {
                    Label("0 audit_* cols", systemImage: "checkmark.shield.fill")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.green)
                }
            }

            if let eval = bqml.evaluation {
                HStack(spacing: 12) {
                    metricPill(label: "R²", value: eval.r2_score.map { String(format: "%.3f", $0) } ?? "—")
                    metricPill(label: "MAE", value: eval.mae.map { String(format: "%.2f", $0) } ?? "—")
                    metricPill(label: "RMSE", value: eval.rmse.map { String(format: "%.2f", $0) } ?? "—")
                }
            }

            if !bqml.globalExplain.isEmpty {
                Divider()
                Text("Global Feature Drivers (ML.GLOBAL_EXPLAIN)")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                let maxVal = max(0.01, bqml.globalExplain.map { abs($0.attribution) }.max() ?? 1)
                ForEach(bqml.globalExplain.prefix(5)) { item in
                    HStack(spacing: 8) {
                        Text(TierStyle.label(for: item.feature))
                            .font(.caption)
                            .frame(width: 145, alignment: .leading)
                            .lineLimit(1)
                        GeometryReader { geo in
                            RoundedRectangle(cornerRadius: 4)
                                .fill(Color.accentColor)
                                .frame(width: max(6, geo.size.width * CGFloat(abs(item.attribution) / maxVal)))
                        }
                        .frame(height: 8)
                        Text(String(format: "%.2f", item.attribution))
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(.secondary)
                            .frame(width: 36, alignment: .trailing)
                    }
                }
            }
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private func metricPill(label: String, value: String) -> some View {
        VStack(spacing: 2) {
            Text(label).font(.caption2).foregroundStyle(.secondary)
            Text(value).font(.subheadline.weight(.bold).monospacedDigit())
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(Color(.tertiarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 8))
    }

    private func countyDecisionSection(_ counties: [CountyDecision]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("County 3-Track Decisions")
                .font(.headline)
            ForEach(counties) { county in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(county.countyName)
                            .font(.subheadline.weight(.semibold))
                        Spacer()
                        Text(String(format: "Pred %+.2f pts", county.avgPredictedGap))
                            .font(.caption.weight(.bold).monospacedDigit())
                            .foregroundStyle(county.avgPredictedGap > 0 ? .red : .teal)
                    }
                    Text("\(county.context) · \(county.tractCount) tracts · Pop \(county.totalPopulation.formatted())")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                    Divider()
                    trackLine("Track 1", county.track1)
                    trackLine("Track 2", county.track2)
                    trackLine("Track 3", county.track3)
                }
                .padding(12)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
            }
        }
    }

    private func trackLine(_ name: String, _ summary: TrackSummary) -> some View {
        HStack {
            Text(name)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(.secondary)
                .frame(width: 52, alignment: .leading)
            Text(summary.recommendation)
                .font(.caption)
                .lineLimit(1)
            Spacer()
            Text("\(summary.confidence)%")
                .font(.caption2.weight(.semibold).monospacedDigit())
                .foregroundStyle(.secondary)
        }
    }

    private func provenanceCard(_ p: ProvenanceInfo) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Data Provenance")
                .font(.subheadline.weight(.semibold))
            Text("• Health: \(p.cdc)").font(.caption2).foregroundStyle(.secondary)
            Text("• Broadband: \(p.fcc)").font(.caption2).foregroundStyle(.secondary)
            Text("• Facilities: \(p.facilities)").font(.caption2).foregroundStyle(.secondary)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
    }
}
