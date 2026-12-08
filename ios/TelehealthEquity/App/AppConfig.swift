import Foundation

enum AppConfig {
    /// Default Cloud Run backend URL shared with the web explorer and Android app.
    /// Override via UserDefaults key `api_base_url` or process environment `API_BASE_URL`.
    static let defaultBaseURLString = "https://a4i-telehealth-viz-vxllwpvksq-uc.a.run.app"

    static var baseURL: URL {
        if let env = ProcessInfo.processInfo.environment["API_BASE_URL"],
           let url = URL(string: env.trimmingCharacters(in: .whitespacesAndNewlines)),
           url.scheme != nil {
            return url
        }
        if let saved = UserDefaults.standard.string(forKey: "api_base_url"),
           let url = URL(string: saved.trimmingCharacters(in: .whitespacesAndNewlines)),
           url.scheme != nil {
            return url
        }
        return URL(string: defaultBaseURLString)!
    }

    static let requestTimeoutSeconds: TimeInterval = 60
}
