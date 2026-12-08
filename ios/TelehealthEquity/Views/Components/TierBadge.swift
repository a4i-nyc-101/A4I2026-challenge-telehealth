import SwiftUI
import UIKit

enum TierStyle {
    static func color(for tier: String) -> Color {
        switch tier {
        case "mobile_van": return Color(red: 0.86, green: 0.15, blue: 0.15)
        case "wireline_subsidy": return Color(red: 0.85, green: 0.47, blue: 0.02)
        case "tablet_kit": return Color(red: 0.15, green: 0.39, blue: 0.92)
        case "telehealth_kiosk": return Color(red: 0.49, green: 0.23, blue: 0.93)
        default: return Color(red: 0.05, green: 0.58, blue: 0.53)
        }
    }

    static func uiColor(for tier: String) -> UIColor {
        switch tier {
        case "mobile_van": return UIColor(red: 0.86, green: 0.15, blue: 0.15, alpha: 1)
        case "wireline_subsidy": return UIColor(red: 0.85, green: 0.47, blue: 0.02, alpha: 1)
        case "tablet_kit": return UIColor(red: 0.15, green: 0.39, blue: 0.92, alpha: 1)
        case "telehealth_kiosk": return UIColor(red: 0.49, green: 0.23, blue: 0.93, alpha: 1)
        default: return UIColor(red: 0.05, green: 0.58, blue: 0.53, alpha: 1)
        }
    }

    static func gapUIColor(for gap: Double) -> UIColor {
        switch gap {
        case ..<(-0.8): return UIColor(red: 0.06, green: 0.46, blue: 0.43, alpha: 1)
        case -0.8..<0.0: return UIColor(red: 0.37, green: 0.92, blue: 0.83, alpha: 1)
        case 0.0..<1.0: return UIColor(red: 0.99, green: 0.73, blue: 0.45, alpha: 1)
        case 1.0..<2.2: return UIColor(red: 0.98, green: 0.45, blue: 0.09, alpha: 1)
        default: return UIColor(red: 0.73, green: 0.11, blue: 0.11, alpha: 1)
        }
    }

    static func unservedUIColor(for share: Double) -> UIColor {
        switch share {
        case ..<0.10: return UIColor(red: 0.95, green: 0.96, blue: 0.98, alpha: 1)
        case 0.10..<0.20: return UIColor(red: 0.99, green: 0.90, blue: 0.54, alpha: 1)
        case 0.20..<0.35: return UIColor(red: 0.96, green: 0.62, blue: 0.04, alpha: 1)
        default: return UIColor(red: 0.86, green: 0.15, blue: 0.15, alpha: 1)
        }
    }

    static func label(for feature: String) -> String {
        LocalBudgetAllocator.featureLabels[feature] ?? feature.replacingOccurrences(of: "_", with: " ").capitalized
    }
}

struct TierBadge: View {
    let tier: String
    let text: String

    var body: some View {
        let accent = TierStyle.color(for: tier)
        Text(text)
            .font(.caption2.weight(.semibold))
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .foregroundStyle(accent)
            .background(accent.opacity(0.14), in: Capsule())
    }
}

struct KPICard: View {
    let title: String
    let value: String
    let subtitle: String
    let tint: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.caption.weight(.medium))
                .foregroundStyle(.secondary)
            Text(value)
                .font(.title2.weight(.bold))
                .foregroundStyle(tint)
                .minimumScaleFactor(0.7)
                .lineLimit(1)
            Text(subtitle)
                .font(.caption2)
                .foregroundStyle(.secondary)
                .lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
    }
}

struct StatePickerMenu: View {
    let viewModel: EquityViewModel

    var body: some View {
        Menu {
            ForEach(viewModel.states) { item in
                Button {
                    Task { await viewModel.loadState(code: item.code) }
                } label: {
                    if item.code == viewModel.selectedStateCode {
                        Label("\(item.name) (\(item.code))", systemImage: "checkmark")
                    } else {
                        Text("\(item.name) (\(item.code))")
                    }
                }
            }
        } label: {
            HStack(spacing: 4) {
                Image(systemName: "map")
                Text(viewModel.selectedStateCode)
                    .font(.subheadline.weight(.semibold))
                Image(systemName: "chevron.down")
                    .font(.caption2)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(Color.accentColor.opacity(0.12), in: Capsule())
        }
    }
}
