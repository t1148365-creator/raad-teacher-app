import Foundation
import SwiftUI
import UIKit
import WebKit

@MainActor
final class AppStore: ObservableObject {
    @Published var shareItem: ShareItem?
    @Published var reloadToken = 0

    private var snapshots: [String: [String: String]] = [:]
    private var webViews: [ProgramKind: WKWebView] = [:]
    private var coordinators: [ProgramKind: WebCoordinator] = [:]
    private var backupWorkItem: DispatchWorkItem?

    init() {
        loadSnapshots()
    }

    func webView(for kind: ProgramKind) -> WKWebView {
        if let existing = webViews[kind] {
            return existing
        }

        let coordinator = WebCoordinator(kind: kind, store: self)
        coordinators[kind] = coordinator

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.allowsInlineMediaPlayback = true
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
        configuration.setURLSchemeHandler(LocalSchemeHandler(), forURLScheme: "raadteacher")

        let controller = WKUserContentController()
        controller.add(coordinator, name: "raadBridge")
        controller.addUserScript(
            WKUserScript(
                source: BridgeScript.make(program: kind.rawValue, snapshotJSON: snapshotJSON(for: kind)),
                injectionTime: .atDocumentStart,
                forMainFrameOnly: false
            )
        )
        configuration.userContentController = controller

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = coordinator
        webView.uiDelegate = coordinator
        webView.allowsBackForwardNavigationGestures = false
        webView.isInspectable = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        coordinator.webView = webView
        webViews[kind] = webView

        if let url = URL(string: "raadteacher://local/\(kind.resourceName).html") {
            webView.load(URLRequest(url: url))
        }
        return webView
    }

    func snapshotJSON(for kind: ProgramKind) -> String {
        let object = snapshots[kind.rawValue] ?? [:]
        guard let data = try? JSONSerialization.data(withJSONObject: object),
              let text = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return text
    }

    func storageSet(program: String, key: String, value: String) {
        var values = snapshots[program] ?? [:]
        values[key] = value
        snapshots[program] = values
        persistSnapshots()
        scheduleDocumentsBackup()
    }

    func storageRemove(program: String, key: String) {
        var values = snapshots[program] ?? [:]
        values.removeValue(forKey: key)
        snapshots[program] = values
        persistSnapshots()
        scheduleDocumentsBackup()
    }

    func storageClear(program: String) {
        snapshots[program] = [:]
        persistSnapshots()
        scheduleDocumentsBackup()
    }

    func share(items: [Any]) {
        shareItem = ShareItem(items: items)
    }

    func shareFile(data: Data, filename: String) {
        let safeName = Self.safeFilename(filename)
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("RaadTeacherShares", isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let url = directory.appendingPathComponent(safeName)
        do {
            try data.write(to: url, options: .atomic)
            share(items: [url])
        } catch {
            showAlert(title: "تعذرت المشاركة", message: error.localizedDescription)
        }
    }

    func exportBackup() {
        do {
            let data = try combinedBackupData()
            let formatter = DateFormatter()
            formatter.dateFormat = "yyyy-MM-dd-HHmm"
            shareFile(data: data, filename: "RaadTeacher-backup-\(formatter.string(from: Date())).json")
        } catch {
            showAlert(title: "تعذر التصدير", message: error.localizedDescription)
        }
    }

    func importBackup(from url: URL) throws {
        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed { url.stopAccessingSecurityScopedResource() }
        }
        let data = try Data(contentsOf: url)
        guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              object["app"] as? String == "RaadTeacher",
              let programs = object["programs"] as? [String: Any] else {
            throw NSError(
                domain: "RaadTeacher",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "هذا الملف ليس نسخة احتياطية من RaadTeacher."]
            )
        }

        var imported: [String: [String: String]] = [:]
        for kind in ProgramKind.allCases {
            let raw = programs[kind.rawValue] as? [String: Any] ?? [:]
            var values: [String: String] = [:]
            for (key, value) in raw {
                if let text = value as? String {
                    values[key] = text
                }
            }
            imported[kind.rawValue] = values
        }
        snapshots = imported
        persistSnapshots()
        writeDocumentsBackup()
        webViews.removeAll()
        coordinators.removeAll()
        reloadToken += 1
    }

    func showAlert(title: String, message: String) {
        guard let presenter = Self.topViewController() else { return }
        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "حسنًا", style: .default))
        presenter.present(alert, animated: true)
    }

    static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.first?.windows.first
        var controller = window?.rootViewController
        while let presented = controller?.presentedViewController {
            controller = presented
        }
        return controller
    }

    static func safeFilename(_ name: String) -> String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let invalid = CharacterSet(charactersIn: "/\\?%*|\"<>:")
        let cleaned = trimmed.components(separatedBy: invalid).joined(separator: "-")
        return cleaned.isEmpty ? "RaadTeacher-file" : cleaned
    }

    private var supportDirectory: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let directory = base.appendingPathComponent("RaadTeacher", isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory
    }

    private var snapshotsURL: URL {
        supportDirectory.appendingPathComponent("web-storage.json")
    }

    private func loadSnapshots() {
        guard let data = try? Data(contentsOf: snapshotsURL),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            snapshots = [:]
            return
        }
        var loaded: [String: [String: String]] = [:]
        for (program, raw) in object {
            guard let values = raw as? [String: Any] else { continue }
            loaded[program] = values.compactMapValues { $0 as? String }
        }
        snapshots = loaded
    }

    private func persistSnapshots() {
        guard let data = try? JSONSerialization.data(withJSONObject: snapshots, options: [.sortedKeys]) else {
            return
        }
        try? data.write(to: snapshotsURL, options: .atomic)
    }

    private func combinedBackupData() throws -> Data {
        let object: [String: Any] = [
            "app": "RaadTeacher",
            "version": 1,
            "exportedAt": ISO8601DateFormatter().string(from: Date()),
            "programs": snapshots
        ]
        return try JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted, .sortedKeys])
    }

    private func scheduleDocumentsBackup() {
        backupWorkItem?.cancel()
        let work = DispatchWorkItem { [weak self] in
            Task { @MainActor in
                self?.writeDocumentsBackup()
            }
        }
        backupWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0, execute: work)
    }

    private func writeDocumentsBackup() {
        guard let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first,
              let data = try? combinedBackupData() else {
            return
        }
        let url = documents.appendingPathComponent("RaadTeacher-backup.json")
        try? data.write(to: url, options: .atomic)
    }
}

struct ProgramWebView: UIViewRepresentable {
    @EnvironmentObject private var store: AppStore
    let kind: ProgramKind

    func makeUIView(context: Context) -> WKWebView {
        store.webView(for: kind)
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

final class LocalSchemeHandler: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        let name = url.deletingPathExtension().lastPathComponent
        guard ["generator", "sijilli"].contains(name),
              let fileURL = Bundle.main.url(forResource: name, withExtension: "html"),
              let data = try? Data(contentsOf: fileURL) else {
            let response = HTTPURLResponse(
                url: url,
                statusCode: 404,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "text/plain; charset=utf-8"]
            )!
            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(Data("Not found".utf8))
            urlSchemeTask.didFinish()
            return
        }
        let response = URLResponse(
            url: url,
            mimeType: "text/html",
            expectedContentLength: data.count,
            textEncodingName: "utf-8"
        )
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}
