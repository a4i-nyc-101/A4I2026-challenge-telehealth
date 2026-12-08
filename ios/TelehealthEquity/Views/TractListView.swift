import SwiftUI

struct TractListView: View {
    @Bindable var viewModel: EquityViewModel

    private let tiers: [(id: String?, label: String)] = [
        (nil, "All"),
        ("mobile_van", "Mobile Van"),
        ("wireline_subsidy", "Wireline"),
        ("tablet_kit", "Tablets"),
        ("telehealth_kiosk", "Kiosk"),
    ]

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                filterBar
                List(viewModel.filteredTracts) { tract in
                    Button {
                        viewModel.selectedTract = tract
                    } label: {
                        TractRow(tract: tract)
                    }
                    .buttonStyle(.plain)
                }
                .listStyle(.insetGrouped)
            }
            .navigationTitle("Priority Tracts")
            .searchable(text: $viewModel.searchText, prompt: "Search GEOID, county, or barrier")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    StatePickerMenu(viewModel: viewModel)
                }
            }
        }
    }

    private var filterBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                Toggle("Double Jeopardy", isOn: $viewModel.onlyDoubleJeopardy)
                    .toggleStyle(.button)
                    .tint(.red)
                    .font(.caption.weight(.semibold))

                ForEach(tiers, id: \.label) { item in
                    let selected = viewModel.selectedTierFilter == item.id
                    Button(item.label) {
                        viewModel.selectedTierFilter = item.id
                    }
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(selected ? Color.accentColor : Color(.secondarySystemGroupedBackground), in: Capsule())
                    .foregroundStyle(selected ? .white : .primary)
                }
            }
            .padding(.horizontal)
            .padding(.vertical, 8)
        }
        .background(Color(.systemGroupedBackground))
    }
}

private struct TractRow: View {
    let tract: TractRecord

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Tract \(tract.census_tract_geoid)")
                        .font(.subheadline.weight(.semibold).monospacedDigit())
                    Text("\(tract.county_name) · \(tract.rural_urban_context)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text(String(format: "%+.2f pts", tract.effectiveGap))
                        .font(.subheadline.weight(.bold).monospacedDigit())
                        .foregroundStyle(tract.effectiveGap > 0 ? .red : .teal)
                    Text(tract.bqml_predicted_gap != nil ? "BQML pred" : "CDC gap")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }

            HStack(spacing: 6) {
                TierBadge(tier: tract.intervention_tier, text: tract.intervention_short)
                if tract.is_double_jeopardy {
                    Text("Double Jeopardy")
                        .font(.caption2.weight(.semibold))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .foregroundStyle(.white)
                        .background(Color.red, in: Capsule())
                }
            }

            Text(tract.primary_barrier)
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
        .padding(.vertical, 4)
    }
}
