import SwiftUI

struct RootTabView: View {
    @Bindable var viewModel: EquityViewModel

    var body: some View {
        TabView {
            OverviewView(viewModel: viewModel)
                .tabItem {
                    Label("Overview", systemImage: "chart.bar.doc.horizontal")
                }

            EquityMapView(viewModel: viewModel)
                .tabItem {
                    Label("Map", systemImage: "map.fill")
                }

            TractListView(viewModel: viewModel)
                .tabItem {
                    Label("Tracts", systemImage: "list.bullet.rectangle.portrait")
                }

            BudgetPlannerView(viewModel: viewModel)
                .tabItem {
                    Label("Budget & Equity", systemImage: "dollarsign.circle")
                }
        }
        .sheet(item: $viewModel.selectedTract) { tract in
            TractDetailSheet(tract: tract)
        }
    }
}
