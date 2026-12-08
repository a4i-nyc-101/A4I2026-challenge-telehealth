import SwiftUI

@main
struct TelehealthEquityApp: App {
    @State private var viewModel = EquityViewModel()

    var body: some Scene {
        WindowGroup {
            RootTabView(viewModel: viewModel)
                .task {
                    await viewModel.bootstrap()
                }
        }
    }
}
