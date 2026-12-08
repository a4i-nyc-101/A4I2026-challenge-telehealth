import SwiftUI

struct TractDetailSheet: View {
    let tract: TractRecord
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    headerCard
                    rationaleCard
                    if let attrs = tract.bqml_top_attributions, !attrs.isEmpty {
                        attributionCard(attrs)
                    }
                    tracksCard
                    metricsCard
                }
                .padding()
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Tract \(tract.census_tract_geoid)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }

    private var headerCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("\(tract.county_name), \(tract.state_code)")
                    .font(.headline)
                Spacer()
                Text(tract.rural_urban_context)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
            }
            HStack(spacing: 8) {
                TierBadge(tier: tract.intervention_tier, text: tract.intervention_label)
                if tract.is_double_jeopardy {
                    Text("Double Jeopardy")
                        .font(.caption2.weight(.bold))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .foregroundStyle(.white)
                        .background(Color.red, in: Capsule())
                }
            }
            HStack(spacing: 16) {
                statBlock("Predicted Gap", tract.bqml_predicted_gap.map { String(format: "%+.2f pts", $0) } ?? "—")
                statBlock("Empirical Gap", String(format: "%+.2f pts", tract.checkup_gap_pct_pts))
                statBlock("Population", (tract.total_population ?? 0).formatted())
            }
            .padding(.top, 4)
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private func statBlock(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption2).foregroundStyle(.secondary)
            Text(value).font(.subheadline.weight(.bold).monospacedDigit())
        }
    }

    private var rationaleCard: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Matched Intervention Rationale")
                .font(.subheadline.weight(.semibold))
            Text(tract.intervention_rationale)
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private func attributionCard(_ attrs: [FeatureAttribution]) -> some View {
        let maxAbs = max(0.01, attrs.map { abs($0.attribution) }.max() ?? 1)
        return VStack(alignment: .leading, spacing: 10) {
            Text("Local Drivers (ML.EXPLAIN_PREDICT)")
                .font(.subheadline.weight(.semibold))
            ForEach(attrs) { item in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(TierStyle.label(for: item.feature))
                            .font(.caption)
                        Spacer()
                        Text(String(format: "%+.2f pts", item.attribution))
                            .font(.caption.weight(.semibold).monospacedDigit())
                            .foregroundStyle(item.attribution >= 0 ? .red : .teal)
                    }
                    GeometryReader { geo in
                        RoundedRectangle(cornerRadius: 4)
                            .fill(item.attribution >= 0 ? Color.red.opacity(0.8) : Color.teal.opacity(0.8))
                            .frame(width: max(8, geo.size.width * CGFloat(abs(item.attribution) / maxAbs)))
                    }
                    .frame(height: 8)
                }
            }
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private var tracksCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("3-Track Decision Lenses")
                .font(.subheadline.weight(.semibold))
            trackRow("Track 1", tract.track1_label, tract.track1_conf)
            trackRow("Track 2", tract.track2_label, tract.track2_conf)
            trackRow("Track 3", tract.track3_label, tract.track3_conf)
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private func trackRow(_ title: String, _ label: String, _ conf: Int) -> some View {
        HStack {
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(.secondary).frame(width: 54, alignment: .leading)
            Text(label).font(.caption)
            Spacer()
            Text("\(conf)%").font(.caption.weight(.bold).monospacedDigit())
        }
    }

    private var metricsCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Connectivity & Spatial Access")
                .font(.subheadline.weight(.semibold))
            metricRow("Unserved Broadband (<25/3)", pct(tract.unserved_bsl_share))
            metricRow("No Home Internet", pct(tract.no_internet_share))
            metricRow("Cellular-Only Households", pct(tract.cellular_only_share))
            metricRow("No Computing Device", pct(tract.no_device_share))
            metricRow("Zero-Vehicle Households", pct(tract.no_vehicle_rate))
            metricRow("Uninsured Adults", pct(tract.uninsured_adults_pct))
            metricRow("Nearest Safety-Net Clinic", km(tract.nearest_safety_net_km))
            metricRow("Nearest 10-Yr Closure", km(tract.nearest_closure_km))
        }
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
    }

    private func metricRow(_ label: String, _ value: String) -> some View {
        HStack {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Spacer()
            Text(value).font(.caption.weight(.semibold).monospacedDigit())
        }
    }

    private func pct(_ value: Double?) -> String {
        guard let value else { return "—" }
        return String(format: "%.1f%%", value * 100)
    }

    private func km(_ value: Double?) -> String {
        guard let value else { return "—" }
        return String(format: "%.1f km", value)
    }
}
