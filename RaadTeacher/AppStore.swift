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
    private var persistWorkItem: DispatchWorkItem?
    private let persistQueue = DispatchQueue(label: "com.raad.teacher.persist", qos: .utility)

    init() {
        loadSnapshots()
        // Share/download copies (which can contain grades) must not
        // linger in tmp across sessions; iOS only purges them lazily.
        DispatchQueue.global(qos: .utility).async {
            for folder in ["RaadTeacherShares", "RaadTeacherDownloads"] {
                try? FileManager.default.removeItem(
                    at: FileManager.default.temporaryDirectory
                        .appendingPathComponent(folder, isDirectory: true)
                )
            }
        }
        // Flush any debounced write before the app leaves the foreground,
        // so the last grades typed are never lost on close.
        NotificationCenter.default.addObserver(
            forName: UIApplication.willResignActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            // Synchronous: a Task might not run before termination.
            MainActor.assumeIsolated { self?.flushPersist() }
        }
        NotificationCenter.default.addObserver(
            forName: UIApplication.willTerminateNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.flushPersist() }
        }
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
        #if DEBUG
        webView.isInspectable = true
        #endif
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

    /// iOS killed the web content process (white screen). Drop the dead
    /// web view and let SwiftUI rebuild it with a fresh storage snapshot,
    /// so no grades typed since it was created are rolled back.
    func recoverWebView(kind: ProgramKind) {
        flushPersist()
        if let dead = webViews.removeValue(forKey: kind) {
            dead.configuration.userContentController
                .removeScriptMessageHandler(forName: "raadBridge")
            dead.navigationDelegate = nil
            dead.uiDelegate = nil
        }
        coordinators.removeValue(forKey: kind)
        reloadToken += 1
    }

    func share(items: [Any]) {
        shareItem = ShareItem(items: items)
    }

    func shareFile(data: Data, filename: String) {
        let safeName = Self.safeFilename(filename)
        // Unique folder per share so same-named files never overwrite
        // each other while a share sheet is open.
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("RaadTeacherShares", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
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
            formatter.locale = Locale(identifier: "en_US_POSIX")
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
        // A real backup is far below this; refuse absurd files instead
        // of loading them whole into memory.
        if let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
           size > 64 * 1024 * 1024 {
            throw NSError(
                domain: "RaadTeacher",
                code: 4,
                userInfo: [NSLocalizedDescriptionKey: "ملف النسخة الاحتياطية كبير جدًا ولا يمكن أن يكون نسخة صحيحة."]
            )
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

        // A real export always contains both programs with string
        // values. Anything else is rejected whole, so a partial or
        // hand-edited file can never silently wipe one program.
        var imported: [String: [String: String]] = [:]
        for kind in ProgramKind.allCases {
            guard let raw = programs[kind.rawValue] as? [String: Any] else {
                throw NSError(
                    domain: "RaadTeacher",
                    code: 2,
                    userInfo: [NSLocalizedDescriptionKey: "النسخة الاحتياطية ناقصة: قسم \(kind.title) غير موجود."]
                )
            }
            var values: [String: String] = [:]
            for (key, value) in raw {
                guard let text = value as? String else {
                    throw NSError(
                        domain: "RaadTeacher",
                        code: 3,
                        userInfo: [NSLocalizedDescriptionKey: "النسخة الاحتياطية تالفة: قيمة غير نصية في قسم \(kind.title)."]
                    )
                }
                values[key] = text
            }
            imported[kind.rawValue] = values
        }
        // Keep the pre-import state recoverable: importing the wrong
        // file must not be irreversible.
        preservePreImportState()
        snapshots = imported
        flushPersist()
        writeDocumentsBackup()
        for webView in webViews.values {
            webView.configuration.userContentController
                .removeScriptMessageHandler(forName: "raadBridge")
            webView.navigationDelegate = nil
            webView.uiDelegate = nil
        }
        webViews.removeAll()
        coordinators.removeAll()
        reloadToken += 1
    }

    func showAlert(title: String, message: String) {
        guard let presenter = Self.topViewController(),
              presenter.presentedViewController == nil else { return }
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
        var cleaned = trimmed.components(separatedBy: invalid).joined(separator: "-")
        // "." and ".." would point at a directory, not a file.
        cleaned = cleaned.trimmingCharacters(in: CharacterSet(charactersIn: ". "))
        if cleaned.isEmpty { return "RaadTeacher-file" }
        // Stay well under the 255-BYTE filename limit (Arabic names
        // are 2 bytes per character, so counting characters is not
        // enough), keeping the extension so the share sheet still
        // knows the file type.
        if cleaned.utf8.count > 180 {
            var ext = (cleaned as NSString).pathExtension
            if ext.utf8.count > 16 { ext = "" }
            let base = ext.isEmpty ? cleaned : (cleaned as NSString).deletingPathExtension
            let budget = ext.isEmpty ? 180 : 179 - ext.utf8.count
            var truncated = ""
            var used = 0
            for character in base {
                let width = String(character).utf8.count
                if used + width > budget { break }
                truncated.append(character)
                used += width
            }
            if truncated.isEmpty { truncated = "RaadTeacher-file" }
            cleaned = truncated + (ext.isEmpty ? "" : ".\(ext)")
        }
        return cleaned
    }

    private func preservePreImportState() {
        guard !snapshots.isEmpty,
              let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first,
              let data = try? combinedBackupData() else {
            return
        }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd-HHmmss"
        let url = documents.appendingPathComponent(
            "RaadTeacher-pre-import-\(formatter.string(from: Date())).json"
        )
        try? data.write(to: url, options: .atomic)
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

    private var snapshotsBackupURL: URL {
        supportDirectory.appendingPathComponent("web-storage.json.bak")
    }

    /// Parses a storage file. Returns nil only when the file is missing or
    /// corrupt; a valid empty object is a real (cleared) state, not damage.
    nonisolated private static func parseSnapshots(at url: URL) -> [String: [String: String]]? {
        guard let data = try? Data(contentsOf: url),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return nil
        }
        // Strict: this file is only ever written by the app with
        // string values. Anything else is corruption, and returning
        // a silently-pruned state would let the next write overwrite
        // both the main file and the good .bak with the pruned copy.
        var loaded: [String: [String: String]] = [:]
        for (program, raw) in object {
            guard let values = raw as? [String: Any] else { return nil }
            var strings: [String: String] = [:]
            for (key, value) in values {
                guard let text = value as? String else { return nil }
                strings[key] = text
            }
            loaded[program] = strings
        }
        return loaded
    }

    private func loadSnapshots() {
        let fm = FileManager.default
        if let loaded = Self.parseSnapshots(at: snapshotsURL) {
            snapshots = loaded
            // Make sure a .bak exists from the first launch after upgrade.
            if !fm.fileExists(atPath: snapshotsBackupURL.path) {
                persistSnapshots()
            }
            return
        }
        // Main file missing or corrupt: recover from the last good copy.
        if let recovered = Self.parseSnapshots(at: snapshotsBackupURL) {
            snapshots = recovered
            if fm.fileExists(atPath: snapshotsURL.path) {
                quarantineCorruptFile(at: snapshotsURL)
            }
            persistSnapshots() // restore the main file from the backup
            return
        }
        // Both unreadable. Preserve whatever is there under a dated name
        // instead of silently overwriting it with an empty state.
        if fm.fileExists(atPath: snapshotsURL.path) {
            quarantineCorruptFile(at: snapshotsURL)
        }
        if fm.fileExists(atPath: snapshotsBackupURL.path) {
            quarantineCorruptFile(at: snapshotsBackupURL)
        }
        snapshots = [:]
    }

    private func quarantineCorruptFile(at url: URL) {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd-HHmmss"
        var name = "\(url.lastPathComponent)-corrupt-\(formatter.string(from: Date())).json"
        var destination = supportDirectory.appendingPathComponent(name)
        if FileManager.default.fileExists(atPath: destination.path) {
            name = "\(url.lastPathComponent)-corrupt-\(formatter.string(from: Date()))-\(UUID().uuidString.prefix(8)).json"
            destination = supportDirectory.appendingPathComponent(name)
        }
        try? FileManager.default.moveItem(at: url, to: destination)
    }

    /// Debounced write on a background queue: typing grades no longer
    /// rewrites the whole file on the main thread with every keystroke.
    private func persistSnapshots() {
        guard let data = try? JSONSerialization.data(withJSONObject: snapshots, options: [.sortedKeys]) else {
            return
        }
        let main = snapshotsURL
        let backup = snapshotsBackupURL
        persistWorkItem?.cancel()
        let work = DispatchWorkItem {
            Self.writeSnapshots(data, to: main, backup: backup)
        }
        persistWorkItem = work
        persistQueue.asyncAfter(deadline: .now() + 0.4, execute: work)
    }

    /// Synchronous write of the latest state; called when the app leaves
    /// the foreground, on import, and before web-view recovery.
    func flushPersist() {
        persistWorkItem?.cancel()
        persistWorkItem = nil
        guard let data = try? JSONSerialization.data(withJSONObject: snapshots, options: [.sortedKeys]) else {
            return
        }
        let main = snapshotsURL
        let backup = snapshotsBackupURL
        persistQueue.sync {
            Self.writeSnapshots(data, to: main, backup: backup)
        }
    }

    nonisolated private static func writeSnapshots(_ data: Data, to main: URL, backup: URL) {
        // Keep the previous good file as .bak before replacing it; never
        // copy a corrupt main over a good backup.
        if parseSnapshots(at: main) != nil,
           let current = try? Data(contentsOf: main) {
            try? current.write(to: backup, options: .atomic)
        }
        do {
            try data.write(to: main, options: .atomic)
            // Backup now mirrors the newest good state, so recovery
            // after corruption loses nothing.
            try? data.write(to: backup, options: .atomic)
        } catch {
            // Main write failed; .bak still holds the previous good state.
        }
    }

    private func combinedBackupData() throws -> Data {
        // Always include both programs, even one never opened yet:
        // import rightly rejects a backup missing a section, so an
        // export containing only the used program would be a backup
        // that can never be restored.
        var programs: [String: [String: String]] = [:]
        for kind in ProgramKind.allCases {
            programs[kind.rawValue] = snapshots[kind.rawValue] ?? [:]
        }
        let object: [String: Any] = [
            "app": "RaadTeacher",
            "version": 1,
            "exportedAt": ISO8601DateFormatter().string(from: Date()),
            "programs": programs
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
