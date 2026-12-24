import Foundation
import SwiftUI
import UIKit
import WebKit

@MainActor
final class AppStore: ObservableObject {
    @Published var shareItem: ShareItem?
    @Published var reloadToken = 0
    /// True from tapping export until its share sheet finishes, so
    /// import cannot run underneath and the exported file can never
    /// be a stale pre-import snapshot presented after the import.
    @Published var exportInFlight = false
    /// True while a backup import is being read/parsed off the main
    /// thread, so export and a second import cannot race it.
    @Published var importInFlight = false
    /// Program currently on screen (nil on home); the other program's
    /// web view is the one released under memory pressure.
    @Published var activeKind: ProgramKind?

    /// Largest backup import will accept. Export warns above this
    /// instead of silently producing a file that cannot be restored.
    /// 128 MiB is already far beyond a real register/settings
    /// backup; the old 256 MiB meant parsing a file whose JSON
    /// object graph could get the app killed for memory on import,
    /// i.e. a backup that looks restorable but is not.
    static let maxBackupBytes = 128 * 1024 * 1024
    /// Per-program storage cap in UTF-16 code units, enforced by
    /// the bridge script (which reads this same constant) and
    /// re-checked on import before anything is touched. Two full
    /// programs of Arabic text serialize to roughly 100 MB, under
    /// the import limit with headroom for JSON escaping.
    static let maxProgramStorageUnits = 25_000_000
    /// Whether the telegram publish key is saved on this device.
    /// Status only — the value itself is never published to the UI.
    @Published private(set) var publishKeySaved = false
    /// Persistent save-failure notices: set while the failure
    /// lasts and cleared by the next success, so the home screen
    /// and program bar keep showing them instead of relying on a
    /// single alert that can be missed or dismissed.
    @Published private(set) var persistFailureMessage: String?
    @Published private(set) var documentsBackupFailureMessage: String?
    var saveFailureMessage: String? {
        persistFailureMessage ?? documentsBackupFailureMessage
    }

    private var snapshots: [String: [String: String]] = [:]
    private var webViews: [ProgramKind: WKWebView] = [:]
    private var coordinators: [ProgramKind: WebCoordinator] = [:]
    private var backupWorkItem: DispatchWorkItem?
    private var persistWorkItem: DispatchWorkItem?
    /// Monotonic persist generation: a debounced write's completion
    /// must not clear (or raise) the failure banner after a newer
    /// synchronous flush has already reported its own result.
    private var persistGeneration = 0
    private let persistQueue = DispatchQueue(label: "com.raad.teacher.persist", qos: .utility)
    /// Heavy backup work (export serialization, Documents backup,
    /// import parsing) runs here so flushPersist — a synchronous
    /// call from the main thread — never waits behind it. This
    /// serial queue is also the automatic-backup lock: every
    /// Documents/pre-import write is captured and enqueued on the
    /// main actor in order and executed here one at a time, so an
    /// older automatic copy can never land after a newer one.
    private let backupQueue = DispatchQueue(label: "com.raad.teacher.backup", qos: .utility)
    /// Base64 snapshot per program, refreshed on the persist queue
    /// whenever state is written, so opening a program never has to
    /// serialize (and base64) a potentially huge snapshot on the
    /// main thread. Guarded by its own lock: written off-main,
    /// read on main.
    private let snapshotCache = SnapshotCache()
    /// A persist/Documents failure is alerted once per episode, not
    /// on every keystroke, and re-armed by the next success.
    private var persistErrorAlertShown = false
    private var documentsBackupErrorAlertShown = false
    /// The presented share sheet's completion/cleanup, so a sheet
    /// dismissed without its completion handler (which would leave
    /// exportInFlight and the page's share promise stuck until the
    /// watchdog) can still be settled from SwiftUI's onDismiss.
    private var activeShareBox: ShareCompletionBox?
    private var activeShareCleanup: (() -> Void)?

    /// Both programs publish to raad's own Cloudflare worker with
    /// the same telegram access key, stored in localStorage under
    /// this name (the generator since 1.3.3, Sijilli since 1.2.2).
    /// It is one credential for one device, so the shell keeps the
    /// two snapshots in step instead of letting each program hold
    /// its own copy: entered once in either program it works in
    /// both, a 401 in either clears both, and the home-screen clear
    /// really clears it. It stays in the native snapshots on this
    /// device but is stripped from every backup file that can be
    /// shared or browsed in Files. The key itself never ships in
    /// the app; raad enters it on the device.
    static let publishKeyStorageKey = "raad-telegram-publish-key"
    /// Optional user-provided Gemini API key used only inside
    /// `lesson-plan` on this device. Like the Telegram publish key,
    /// it stays in native snapshots on this device and is strictly
    /// stripped from every backup file that can be shared or browsed.
    static let geminiKeyStorageKey = "raad-gemini-api-key"
    static let secretStorageKeys: Set<String> = [publishKeyStorageKey, geminiKeyStorageKey]
    /// Transient cross-app handoff payloads must never ride along in
    /// exported or imported backup files.
    static let transientStorageKeys: Set<String> = ["raad-cross-app-intent-v1"]
    private var pendingGeneratorIntentJSON: String?

    init() {
        loadSnapshots()
        // An upgrade from a build where only the generator could
        // publish leaves the key in one snapshot; mirror it before
        // the cache warms, so the first Sijilli publish does not ask
        // for a key that is already on this device.
        if reconcilePublishKey() {
            persistSnapshots()
        }
        publishKeySaved = Self.hasPublishKey(in: snapshots)
        // Warm the snapshot cache off the main thread; opening a
        // program before this lands falls back to computing once.
        let loaded = snapshots
        let cache = snapshotCache
        let persist = persistQueue
        persist.async {
            cache.update(from: loaded)
        }
        // The three program pages (~11.7 MB of HTML) are read once, in
        // the background and only after the first frame, so opening a
        // program does not begin with an 11 MB read on the main thread.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
            ProgramResourceCache.shared.prewarm(
                ProgramKind.allCases.map(\.resourceName)
            )
        }
        // 1.0.18-r1: the bridge expression for each program is escaped
        // here, once, after the first frame, on a background queue.
        // The generator snapshot is the whole bank (~6 MB of JSON), so
        // escaping it on the main thread at open time would freeze the
        // push animation; warmed ahead of time, the first open only
        // pays the string copy into the user script. Nothing is stored
        // if the data changed while this ran.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) {
            persist.async {
                cache.warmLiterals { BridgeScript.snapshotLiteral($0) }
            }
        }
        // Share/download copies (which can contain grades) must not
        // linger in tmp across sessions; iOS only purges them lazily.
        // Only entries from before this launch are removed, so a share
        // created in the first moments can never be deleted under its
        // own share sheet by this cleanup.
        let launchCutoff = Date()
        DispatchQueue.global(qos: .utility).async {
            let fm = FileManager.default
            for folder in ["RaadTeacherShares", "RaadTeacherDownloads"] {
                let directory = fm.temporaryDirectory
                    .appendingPathComponent(folder, isDirectory: true)
                guard let entries = try? fm.contentsOfDirectory(
                    at: directory, includingPropertiesForKeys: [.contentModificationDateKey]
                ) else { continue }
                for entry in entries {
                    let modified = (try? entry.resourceValues(
                        forKeys: [.contentModificationDateKey]
                    ))?.contentModificationDate
                    if modified == nil || modified! < launchCutoff {
                        try? fm.removeItem(at: entry)
                    }
                }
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
            MainActor.assumeIsolated {
                self?.flushPersist()
                self?.flushDocumentsBackup()
            }
        }
        NotificationCenter.default.addObserver(
            forName: UIApplication.willTerminateNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.flushPersist()
                self?.flushDocumentsBackup()
            }
        }
        // Both programs stay alive for instant switching, but under
        // memory pressure the hidden one(s) are released instead of
        // risking the whole app. Its data is in the native snapshot,
        // so it rebuilds fresh when opened again; only transient
        // in-page state (scroll, an ungenerated draft) is lost, which
        // a jetsam kill would lose anyway along with the visible one.
        NotificationCenter.default.addObserver(
            forName: UIApplication.didReceiveMemoryWarningNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.releaseInactiveWebViews() }
        }
    }

    private func releaseInactiveWebViews() {
        // On Home both programs are hidden, so both can go; inside
        // a program only the hidden one is released.
        guard webViews.count > 1 || (activeKind == nil && !webViews.isEmpty) else { return }
        flushPersist()
        for kind in ProgramKind.allCases where kind != activeKind {
            teardownWebView(kind: kind)
        }
        // No reloadToken bump: that would also rebuild the visible
        // program and lose its in-page state for no reason. The
        // released program is recreated by webView(for:) on open.
    }

    private func teardownWebView(kind: ProgramKind) {
        if let dead = webViews.removeValue(forKey: kind) {
            dead.stopLoading()
            dead.configuration.userContentController
                .removeScriptMessageHandler(forName: "raadBridge")
            dead.navigationDelegate = nil
            dead.uiDelegate = nil
        }
        coordinators.removeValue(forKey: kind)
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
        // Full bridge (with the storage snapshot) only in the main
        // frame: subframes such as the print-preview and PDF iframes
        // must not each receive a copy of the grades/settings.
        // Subframes get a print-only script instead.
        controller.addUserScript(
            WKUserScript(
                source: BridgeScript.make(
                    program: kind.rawValue,
                    snapshotExpression: snapshotExpression(for: kind)
                ),
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
        )
        // Font provider for sijilli and the generator: defines
        // __raadRequestFont/__raadFontCss over the shared fonts.css
        // this shell serves (see FontProviderScript below). Main
        // frame only, like the bridge; print subframes receive the
        // cached @font-face CSS as a string from their program.
        controller.addUserScript(
            WKUserScript(
                source: FontProviderScript.source,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
        )
        controller.addUserScript(
            WKUserScript(
                source: BridgeScript.subframePrint,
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

    /// Cached snapshot JSON for the bridge script. Every path
    /// that tears a web view down (recovery, memory release,
    /// import) flushes first, and flushing refreshes this cache,
    /// so a rebuilt program never rolls back to older data. The
    /// synchronous fallback only runs before the first persist.
    ///
    /// 1.0.18: the cache holds the JSON text itself, not its base64.
    /// The bridge used to run atob + a per-byte loop + TextDecoder
    /// before the page's own scripts ran; the same text now reaches it
    /// as a verified string literal (see BridgeScript.snapshotLiteral),
    /// 25% smaller and parsed in one step.
    private func snapshotJSON(for kind: ProgramKind) -> String {
        if let cached = snapshotCache.value(for: kind.rawValue) {
            return cached
        }
        let object = snapshots[kind.rawValue] ?? [:]
        let data = (try? JSONSerialization.data(withJSONObject: object)) ?? Data("{}".utf8)
        let json = String(data: data, encoding: .utf8) ?? "{}"
        snapshotCache.set(json, for: kind.rawValue)
        return json
    }

    /// The bridge expression for this program's snapshot, memoized per
    /// version of the data.
    ///
    /// 1.0.18-r1: `BridgeScript.make` used to escape the snapshot into
    /// a string literal on every call, i.e. on the main thread each
    /// time a web view is (re)created — after a memory warning or a
    /// teardown, even when the data had not changed. Now the escaping
    /// is kept with the cached JSON and reused until the data changes;
    /// the first build after a change still pays it exactly as before.
    private func snapshotExpression(for kind: ProgramKind) -> String {
        let json = snapshotJSON(for: kind)
        return snapshotCache.literal(for: kind.rawValue, json: json) {
            BridgeScript.snapshotLiteral($0)
        }
    }

    func storageSet(program: String, key: String, value: String) {
        var values = snapshots[program] ?? [:]
        values[key] = value
        snapshots[program] = values
        if key == Self.publishKeyStorageKey {
            mirrorPublishKey(value, from: program)
        }
        refreshPublishKeySaved()
        persistSnapshots(delay: ["lkht-session-v1", "lkht-scroll-v1"].contains(key) ? 2.0 : 0.4)
        scheduleDocumentsBackup()
    }

    func storageRemove(program: String, key: String) {
        var values = snapshots[program] ?? [:]
        values.removeValue(forKey: key)
        snapshots[program] = values
        if key == Self.publishKeyStorageKey {
            // The worker refused this key (or raad cleared it): the
            // other program must not keep publishing with it, or
            // re-save it over the removal on its next write.
            mirrorPublishKey(nil, from: program)
        }
        refreshPublishKeySaved()
        persistSnapshots()
        scheduleDocumentsBackup()
    }

    /// Puts the same publish key (or its absence) into the other
    /// program's snapshot and into its live page when one is open.
    /// Only a real difference is pushed, so the page's own bridge
    /// message for the pushed write finds both sides already equal
    /// and the mirroring stops instead of ping-ponging.
    private func mirrorPublishKey(_ value: String?, from program: String) {
        for kind in ProgramKind.allCases where kind.rawValue != program {
            let current = snapshots[kind.rawValue]?[Self.publishKeyStorageKey]
            guard current != value else { continue }
            var values = snapshots[kind.rawValue] ?? [:]
            if let value {
                values[Self.publishKeyStorageKey] = value
            } else {
                values.removeValue(forKey: Self.publishKeyStorageKey)
            }
            snapshots[kind.rawValue] = values
            pushPublishKey(to: kind)
        }
    }

    /// Hands a live page the publish key the snapshots hold now.
    /// Called when the other program saves or loses the key, and
    /// again when a page finishes loading, because a web view
    /// created moments earlier can carry a snapshot captured
    /// before the key landed. The value travels base64, never as
    /// script text, and it is never logged.
    func pushPublishKey(to kind: ProgramKind) {
        guard let webView = webViews[kind] else { return }
        let key = Self.publishKeyStorageKey
        if let value = snapshots[kind.rawValue]?[key], !value.isEmpty {
            let encoded = Data(value.utf8).base64EncodedString()
            webView.evaluateJavaScript(
                "try { var raw = atob(\"\(encoded)\"); var bytes = new Uint8Array(raw.length); "
                + "for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i); "
                + "var value = new TextDecoder(\"utf-8\").decode(bytes); "
                + "if (localStorage.getItem(\"\(key)\") !== value) localStorage.setItem(\"\(key)\", value); } catch (e) {}"
            )
        } else {
            webView.evaluateJavaScript(
                "try { if (localStorage.getItem(\"\(key)\") !== null) localStorage.removeItem(\"\(key)\"); "
                + "if (window.indexedDB && typeof window.indexedDB.deleteDatabase === \"function\") window.indexedDB.deleteDatabase(\"raad-telegram-publish\"); } catch (e) {}"
            )
        }
    }

    func routeCrossAppIntent(sanitizedPayload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: sanitizedPayload),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        pendingGeneratorIntentJSON = json
        activeKind = .generator
        if webViews[.generator] != nil, coordinators[.generator]?.hasFinishedLocalPage == true {
            deliverPendingIntentIfReady(for: .generator)
        }
    }

    func deliverPendingIntentIfReady(for kind: ProgramKind) {
        guard kind == .generator,
              let json = pendingGeneratorIntentJSON,
              let webView = webViews[.generator] else {
            return
        }
        pendingGeneratorIntentJSON = nil
        let encoded = Data(json.utf8).base64EncodedString()
        webView.evaluateJavaScript(
            "(function(){try{"
            + "var raw=atob(\"\(encoded)\");"
            + "var bytes=new Uint8Array(raw.length);"
            + "for(var i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);"
            + "var payload=JSON.parse(new TextDecoder(\"utf-8\").decode(bytes));"
            + "if(typeof window.__raadReceiveIntent===\"function\"){window.__raadReceiveIntent(payload);return true;}"
            + "window.__raadPendingIntent=payload;return true;"
            + "}catch(e){return false;}})();"
        )
    }

    /// One key for both programs after loading. The generator wins
    /// a disagreement: until 1.0.13 it was the only program that
    /// could hold a key, so its copy is the one raad actually used.
    /// Returns whether anything changed.
    private func reconcilePublishKey() -> Bool {
        func usable(_ value: String?) -> String? {
            guard let value,
                  !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            else { return nil }
            return value
        }
        let key = Self.publishKeyStorageKey
        let chosen = usable(snapshots[ProgramKind.generator.rawValue]?[key])
            ?? usable(snapshots[ProgramKind.sijilli.rawValue]?[key])
            ?? usable(snapshots[ProgramKind.lessonPlan.rawValue]?[key])
        var changed = false
        for kind in ProgramKind.allCases {
            guard snapshots[kind.rawValue]?[key] != chosen else { continue }
            // Do not invent a section for a program never opened
            // just to hold nothing.
            if chosen == nil, snapshots[kind.rawValue] == nil { continue }
            var values = snapshots[kind.rawValue] ?? [:]
            if let chosen {
                values[key] = chosen
            } else {
                values.removeValue(forKey: key)
            }
            snapshots[kind.rawValue] = values
            changed = true
        }
        return changed
    }

    private func refreshPublishKeySaved() {
        // Guarded: this runs on every storage write, and an
        // unchanged @Published assignment would still re-render
        // the shell on every keystroke.
        let saved = Self.hasPublishKey(in: snapshots)
        if saved != publishKeySaved { publishKeySaved = saved }
    }

    /// A whitespace-only value is not a saved key. Either program
    /// counts, even though mirroring keeps the two in step.
    nonisolated private static func hasPublishKey(
        in snapshots: [String: [String: String]]
    ) -> Bool {
        ProgramKind.allCases.contains { kind in
            let value = snapshots[kind.rawValue]?[publishKeyStorageKey] ?? ""
            return !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }

    /// Clears the publish key at raad's request from the home
    /// screen. Returns whether the clear was persisted; on failure
    /// the key is still gone from this session and the persistent
    /// save banner is up, but it may reappear after relaunch until
    /// the clear is repeated. Both web views are torn down either
    /// way so no in-page copy can keep publishing (or re-save the
    /// key) after the clear; their data is in the snapshots, which
    /// the flush above just wrote.
    @discardableResult
    func clearPublishKey() -> Bool {
        guard publishKeySaved else { return true }
        for kind in ProgramKind.allCases {
            snapshots[kind.rawValue]?
                .removeValue(forKey: Self.publishKeyStorageKey)
        }
        refreshPublishKeySaved()
        let persisted = flushPersist()
        scheduleDocumentsBackup()
        for kind in ProgramKind.allCases {
            teardownWebView(kind: kind)
        }
        return persisted
    }

    func storageClear(program: String) {
        // A full clear (neither program calls it today) must not be
        // one accidental tap away from losing a whole register:
        // preserve the pre-clear state first, like a pre-import
        // copy. Captured by value, written on the backup queue; a
        // failure here does not block the clear the page asked for,
        // and the Documents daily/previous copies still apply.
        if let existing = snapshots[program], !existing.isEmpty {
            let captured = snapshots
            backupQueue.async {
                try? Self.preservePreImportState(from: captured)
            }
        }
        // A program clearing its own storage must not take the
        // device's secret keys (publish key / Gemini API key) with it;
        // the bridge keeps them in the page the same way.
        var kept: [String: String] = [:]
        for secretKey in Self.secretStorageKeys {
            if let value = snapshots[program]?[secretKey] {
                kept[secretKey] = value
            }
        }
        snapshots[program] = kept
        refreshPublishKeySaved()
        persistSnapshots()
        scheduleDocumentsBackup()
    }

    /// iOS killed the web content process (white screen). Drop the dead
    /// web view and let SwiftUI rebuild it with a fresh storage snapshot,
    /// so no grades typed since it was created are rolled back.
    func recoverWebView(kind: ProgramKind) {
        flushPersist()
        teardownWebView(kind: kind)
        reloadToken += 1
    }

    /// Presents the share sheet, or refuses if one is already up (or
    /// an alert / file picker is): replacing shareItem under a
    /// presented sheet loses the first share silently. The
    /// completion always runs exactly once — completed, aborted by
    /// the user, or refused/failed — so callers waiting on it (the
    /// navigator.share promise, the export busy flag) never hang.
    func share(
        items: [Any],
        onComplete: ((Bool, Bool) -> Void)? = nil,
        cleanup: (() -> Void)? = nil
    ) {
        share(
            items: items,
            box: ShareCompletionBox(handler: onComplete),
            cleanup: cleanup,
            retried: false
        )
    }

    private func share(
        items: [Any],
        box: ShareCompletionBox,
        cleanup: (() -> Void)?,
        retried: Bool
    ) {
        let presenter = Self.topViewController()
        guard shareItem == nil,
              !(presenter is UIAlertController),
              !(presenter is UIDocumentPickerViewController) else {
            // A share requested from an alert's own button (oversize
            // export) or right after a JS alert closes arrives while
            // that alert is still dismissing; retry once after it is
            // gone instead of refusing a legitimate share.
            if !retried, let presenter, presenter.isBeingDismissed {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
                    guard let self else {
                        cleanup?()
                        box.call(completed: false, aborted: false)
                        return
                    }
                    self.share(items: items, box: box, cleanup: cleanup, retried: true)
                }
            } else {
                // Never presented: the temporary copy can go now.
                cleanup?()
                box.call(completed: false, aborted: false)
            }
            return
        }
        shareItem = ShareItem(items: items, completion: box, cleanup: cleanup)
        activeShareBox = box
        activeShareCleanup = cleanup
        // Backstop: if the sheet's completion somehow never arrives,
        // settle waiters instead of leaving them (and the export
        // buttons) stuck until relaunch. The sheet itself is left
        // alone; a late real completion is ignored by the box.
        // Cleanup is NOT run here: the sheet may still be open and
        // need its file. The launch/hourly prune catches leftovers.
        DispatchQueue.main.asyncAfter(deadline: .now() + 900) {
            box.call(completed: false, aborted: true)
        }
        pruneTemporaryShares()
    }

    /// SwiftUI dismissed the share sheet. Normally the activity
    /// completion handler runs first and this is a no-op; if the
    /// sheet vanished without it, settle the waiters (export busy
    /// flag, navigator.share promise) as aborted and remove the
    /// temporary copy instead of leaving them stuck until the
    /// watchdog. The short delay lets a late completion handler
    /// win, so a share that really completed is never reported
    /// as cancelled, and its file is not deleted under it.
    func handleShareSheetDismissed() {
        let box = activeShareBox
        let cleanup = activeShareCleanup
        activeShareBox = nil
        activeShareCleanup = nil
        guard let box else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
            guard !box.isDone else { return }
            box.call(completed: false, aborted: true)
            cleanup?()
        }
    }

    /// Share/download copies (which can contain grades) accumulate
    /// within a session too, not only across launches. Anything over
    /// an hour old cannot still be in use: a share sheet is modal.
    private func pruneTemporaryShares() {
        let cutoff = Date().addingTimeInterval(-3600)
        DispatchQueue.global(qos: .utility).async {
            let fm = FileManager.default
            for folder in ["RaadTeacherShares", "RaadTeacherDownloads"] {
                let directory = fm.temporaryDirectory
                    .appendingPathComponent(folder, isDirectory: true)
                guard let entries = try? fm.contentsOfDirectory(
                    at: directory, includingPropertiesForKeys: [.contentModificationDateKey]
                ) else { continue }
                for entry in entries {
                    let modified = (try? entry.resourceValues(
                        forKeys: [.contentModificationDateKey]
                    ))?.contentModificationDate
                    if let modified, modified < cutoff {
                        try? fm.removeItem(at: entry)
                    }
                }
            }
        }
    }

    func shareFile(
        data: Data,
        filename: String,
        onComplete: ((Bool, Bool) -> Void)? = nil
    ) {
        let safeName = Self.safeFilename(filename)
        // Unique folder per share so same-named files never overwrite
        // each other while a share sheet is open.
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("RaadTeacherShares", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        let url = directory.appendingPathComponent(safeName)
        // Write off the main thread: an exported backup can be tens
        // of megabytes and must not freeze the home screen.
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let result = Result { () throws -> Void in
                try FileManager.default.createDirectory(
                    at: directory, withIntermediateDirectories: true
                )
                try data.write(to: url, options: .atomic)
            }
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard let self else {
                        try? FileManager.default.removeItem(at: directory)
                        onComplete?(false, false)
                        return
                    }
                    switch result {
                    case .success:
                        // Delete this share's folder as soon as its
                        // sheet really finishes, instead of leaving
                        // a grades copy in tmp until the next launch
                        // or hourly prune.
                        self.share(items: [url], onComplete: onComplete) {
                            try? FileManager.default.removeItem(at: directory)
                        }
                    case .failure(let error):
                        try? FileManager.default.removeItem(at: directory)
                        self.showAlert(
                            title: "تعذرت المشاركة",
                            message: error.localizedDescription
                        )
                        onComplete?(false, false)
                    }
                }
            }
        }
    }

    func exportBackup() {
        guard !exportInFlight, !importInFlight else { return }
        exportInFlight = true
        // Serialize off the main thread: the generator section can
        // hold uploaded files, and pretty-printing it must not
        // freeze the home screen.
        let captured = snapshots
        backupQueue.async { [weak self] in
            let result = Result { try Self.combinedBackupData(from: captured) }
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard let self else { return }
                    switch result {
                    case .success(let data):
                        let formatter = DateFormatter()
                        formatter.locale = Locale(identifier: "en_US_POSIX")
                        formatter.dateFormat = "yyyy-MM-dd-HHmm"
                        let filename = "RaadTeacher-backup-\(formatter.string(from: Date())).json"
                        if data.count > Self.maxBackupBytes {
                            // Never hand over a backup import would
                            // refuse without saying so first.
                            self.confirmOversizeExport(data: data, filename: filename)
                        } else {
                            self.shareFile(data: data, filename: filename) { [weak self] completed, aborted in
                                self?.exportInFlight = false
                                if !completed, !aborted {
                                    // Refused (another sheet/dialog
                                    // was up): the buttons are free
                                    // again, and the tap is not
                                    // swallowed silently.
                                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                                        self?.showAlert(
                                            title: "تعذر فتح المشاركة",
                                            message: "أغلق أي قائمة مفتوحة ثم صدّر النسخة من جديد."
                                        )
                                    }
                                }
                            }
                        }
                    case .failure(let error):
                        self.exportInFlight = false
                        self.showAlert(title: "تعذر التصدير", message: error.localizedDescription)
                    }
                }
            }
        }
    }

    private func confirmOversizeExport(data: Data, filename: String) {
        guard let presenter = Self.topViewController(),
              !(presenter is UIAlertController),
              !(presenter is UIActivityViewController),
              !(presenter is UIDocumentPickerViewController) else {
            // Never leave the backup buttons frozen behind a
            // dialog that could not be shown, and say so once the
            // blocking dialog has had a chance to go away.
            exportInFlight = false
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
                self?.showAlert(
                    title: "تعذر التصدير",
                    message: "أغلق أي قائمة مفتوحة ثم صدّر النسخة من جديد."
                )
            }
            return
        }
        let alert = UIAlertController(
            title: "نسخة كبيرة جدًا",
            message: "حجم النسخة أكبر من حد الاستيراد في التطبيق، فقد لا يمكن استعادتها منه. قلّل الملفات المرفوعة في مولّد الأسئلة ثم صدّر من جديد، أو شاركها رغم ذلك لحفظها خارج التطبيق.",
            preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: "إلغاء", style: .cancel) { [weak self] _ in
            self?.exportInFlight = false
        })
        alert.addAction(UIAlertAction(title: "مشاركة رغم ذلك", style: .default) { [weak self] _ in
            guard let self else { return }
            self.shareFile(data: data, filename: filename) { [weak self] completed, aborted in
                self?.exportInFlight = false
                if !completed, !aborted {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                        self?.showAlert(
                            title: "تعذر فتح المشاركة",
                            message: "أغلق أي قائمة مفتوحة ثم صدّر النسخة من جديد."
                        )
                    }
                }
            }
        })
        presenter.present(alert, animated: true)
    }

    /// Reads, parses, and validates the backup off the main thread
    /// (a large backup must not freeze the home screen), preserves
    /// the pre-import state, then applies on the main actor.
    func importBackup(from url: URL) async throws {
        // An export in flight holds a pre-import snapshot; letting
        // both run could present that stale file as the backup
        // after the import replaced the data.
        guard !exportInFlight, !importInFlight else {
            throw NSError(
                domain: "RaadTeacher",
                code: 5,
                userInfo: [NSLocalizedDescriptionKey: "انتظر انتهاء العملية الحالية ثم استورد."]
            )
        }
        importInFlight = true
        defer { importInFlight = false }
        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed { url.stopAccessingSecurityScopedResource() }
        }
        var captured = snapshots
        var imported = try await Self.readBackupOffMain(
            from: url, preserving: captured, queue: backupQueue
        )
        // A program page could write storage while the import was
        // parsing. The pre-import copy must include those writes
        // too, so re-preserve until the state stops moving.
        while snapshots != captured {
            captured = snapshots
            try await Self.preserveOffMain(captured, queue: backupQueue)
        }
        // Semantic-emptiness check, still before anything is
        // touched: a backup whose programs hold only empty values
        // ("", "{}", "[]", "null", …) must not wipe real data just
        // because its sections are present. Restoring it onto an
        // already-empty device stays allowed. The publish key does
        // not count as content on either side.
        if Self.isSemanticallyEmpty(imported),
           !Self.isSemanticallyEmpty(snapshots) {
            throw NSError(
                domain: "RaadTeacher",
                code: 9,
                userInfo: [NSLocalizedDescriptionKey: "هذه النسخة فارغة، فلم تُستبدل بياناتك الحالية. اختر نسخة فيها بيانات."]
            )
        }
        // Backups deliberately exclude secret device keys (see
        // combinedBackupData), so keep the keys already on this device
        // instead of forcing re-entry after every import. A hand-crafted
        // backup must not plant secret keys either: strip every key in
        // secretStorageKeys, then restore this device's own keys.
        let existingPublishKey = ProgramKind.allCases
            .compactMap { snapshots[$0.rawValue]?[Self.publishKeyStorageKey] }
            .first { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        let existingGeminiKey = snapshots[ProgramKind.lessonPlan.rawValue]?[Self.geminiKeyStorageKey]
            .flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
        // Importing an older v1.0.13 backup (which only has sijilli and
        // generator) must not wipe existing lesson-plan data on device.
        if imported[ProgramKind.lessonPlan.rawValue] == nil {
            imported[ProgramKind.lessonPlan.rawValue] = snapshots[ProgramKind.lessonPlan.rawValue] ?? [:]
        }
        for kind in ProgramKind.allCases {
            for excludedKey in Self.secretStorageKeys.union(Self.transientStorageKeys) {
                imported[kind.rawValue]?.removeValue(forKey: excludedKey)
            }
            if let existingPublishKey {
                imported[kind.rawValue]?[Self.publishKeyStorageKey] = existingPublishKey
            }
        }
        if let existingGeminiKey {
            var lp = imported[ProgramKind.lessonPlan.rawValue] ?? [:]
            lp[Self.geminiKeyStorageKey] = existingGeminiKey
            imported[ProgramKind.lessonPlan.rawValue] = lp
        }
        // Apply and persist as one step. If the persist fails, roll
        // the in-memory state back to the pre-import state and
        // persist that instead: the import either lands whole or
        // not at all, and the still-open program pages (not torn
        // down on this path) stay consistent with the data. The
        // pre-import copy in Files remains as a second way back.
        let previous = snapshots
        snapshots = imported
        refreshPublishKeySaved()
        guard flushPersist() else {
            snapshots = previous
            refreshPublishKeySaved()
            let rolledBack = flushPersist()
            throw NSError(
                domain: "RaadTeacher",
                code: 10,
                userInfo: [NSLocalizedDescriptionKey: rolledBack
                    ? "تعذر حفظ النسخة المستوردة، فبقيت بياناتك السابقة كما هي. حرّر مساحة في الهاتف ثم استورد من جديد."
                    : "تعذر حفظ النسخة المستوردة وتعذر إعادة حفظ بياناتك السابقة؛ نسخة ما قبل الاستيراد محفوظة في الملفات. حرّر مساحة في الهاتف ثم أعد فتح التطبيق."]
            )
        }
        writeDocumentsBackup()
        for kind in ProgramKind.allCases {
            teardownWebView(kind: kind)
        }
        reloadToken += 1
    }

    nonisolated private static func readBackupOffMain(
        from url: URL,
        preserving captured: [String: [String: String]],
        queue: DispatchQueue
    ) async throws -> [String: [String: String]] {
        try await withCheckedThrowingContinuation { continuation in
            queue.async {
                continuation.resume(with: Result {
                    let imported = try parseBackupFile(at: url)
                    // Keep the pre-import state recoverable:
                    // importing the wrong file must not be
                    // irreversible. Throws before anything changes.
                    try preservePreImportState(from: captured)
                    return imported
                })
            }
        }
    }

    nonisolated private static func preserveOffMain(
        _ captured: [String: [String: String]],
        queue: DispatchQueue
    ) async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            queue.async {
                continuation.resume(with: Result {
                    try preservePreImportState(from: captured)
                })
            }
        }
    }

    nonisolated private static func parseBackupFile(
        at url: URL
    ) throws -> [String: [String: String]] {
        // A real backup is far below this; refuse absurd files instead
        // of loading them whole into memory.
        let fileSize = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize)
            ?? (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue
        if let size = fileSize, size > maxBackupBytes {
            throw NSError(
                domain: "RaadTeacher",
                code: 4,
                userInfo: [NSLocalizedDescriptionKey: "ملف النسخة الاحتياطية كبير جدًا ولا يمكن أن يكون نسخة صحيحة."]
            )
        }
        // Coordinated read: a backup picked from iCloud Drive may
        // be a placeholder or mid-sync; NSFileCoordinator lets the
        // file provider materialize the current version first.
        // Runs on the backup queue, so blocking here is fine.
        var coordinatedData: Data?
        var coordinationError: NSError?
        NSFileCoordinator(filePresenter: nil).coordinate(
            readingItemAt: url, options: [], error: &coordinationError
        ) { target in
            coordinatedData = try? Data(contentsOf: target)
        }
        if let coordinationError { throw coordinationError }
        guard let data = coordinatedData else {
            throw NSError(
                domain: "RaadTeacher",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "تعذر قراءة ملف النسخة الاحتياطية."]
            )
        }
        guard data.count <= maxBackupBytes,
              let object = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              object["app"] as? String == "RaadTeacher" else {
            throw NSError(
                domain: "RaadTeacher",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "هذا الملف ليس نسخة احتياطية من RaadTeacher."]
            )
        }
        // JSONSerialization turns `true` into NSNumber 1.0, so the
        // version check must exclude booleans explicitly or a
        // hand-made {"version": true} file would pass as version 1.
        guard let versionNumber = object["version"] as? NSNumber,
              CFGetTypeID(versionNumber) != CFBooleanGetTypeID(),
              versionNumber.doubleValue == 1,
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
        // Unknown sections are rejected too: silently dropping a
        // section the user believes was restored is worse than
        // refusing the file.
        let allowedSections = Set(ProgramKind.allCases.map(\.rawValue))
        guard programs.keys.allSatisfy({ allowedSections.contains($0) }) else {
            throw NSError(
                domain: "RaadTeacher",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: "النسخة الاحتياطية فيها قسم غير معروف، فلم تُستبدل بياناتك."]
            )
        }
        let requiredSections: Set<ProgramKind> = [.sijilli, .generator]
        var imported: [String: [String: String]] = [:]
        for kind in ProgramKind.allCases {
            guard let sectionValue = programs[kind.rawValue] else {
                if requiredSections.contains(kind) {
                    throw NSError(
                        domain: "RaadTeacher",
                        code: 2,
                        userInfo: [NSLocalizedDescriptionKey: "النسخة الاحتياطية ناقصة: قسم \(kind.title) غير موجود."]
                    )
                }
                continue
            }
            guard let raw = sectionValue as? [String: Any] else {
                throw NSError(
                    domain: "RaadTeacher",
                    code: 2,
                    userInfo: [NSLocalizedDescriptionKey: "النسخة الاحتياطية تالفة: قسم \(kind.title) بصيغة غير صحيحة."]
                )
            }
            var values: [String: String] = [:]
            var storageUnits = 0
            for (key, value) in raw {
                guard let text = value as? String else {
                    throw NSError(
                        domain: "RaadTeacher",
                        code: 3,
                        userInfo: [NSLocalizedDescriptionKey: "النسخة الاحتياطية تالفة: قيمة غير نصية في قسم \(kind.title)."]
                    )
                }
                storageUnits += key.utf16.count + text.utf16.count
                values[key] = text
            }
            // Same cap the bridge enforces live: importing more
            // than the program may hold would leave it unable to
            // save anything new. Checked here, before any data is
            // touched, and rejected whole.
            guard storageUnits <= maxProgramStorageUnits else {
                throw NSError(
                    domain: "RaadTeacher",
                    code: 3,
                    userInfo: [NSLocalizedDescriptionKey: "قسم \(kind.title) في النسخة أكبر من حد التخزين في التطبيق، فلم تُستبدل بياناتك."]
                )
            }
            imported[kind.rawValue] = values
        }
        return imported
    }

    /// Whether a stored value carries no real content: blank,
    /// "null", or a JSON container/string that is empty all the
    /// way down ("{}", "[]", "[{}]", "\"\""). "0" and "false" are
    /// content. Used only to decide what must be preserved or
    /// refused — never to delete anything by itself.
    nonisolated private static func isSemanticallyEmptyValue(_ text: String) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || trimmed == "null" { return true }
        guard let first = trimmed.first, "[{\"".contains(first),
              let data = trimmed.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(
                  with: data, options: [.allowFragments]
              ) else {
            return false
        }
        return isSemanticallyEmptyJSON(object)
    }

    nonisolated private static func isSemanticallyEmptyJSON(_ object: Any) -> Bool {
        switch object {
        case is NSNull:
            return true
        case let text as String:
            return text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        case let array as [Any]:
            return array.allSatisfy(isSemanticallyEmptyJSON)
        case let dict as [String: Any]:
            return dict.values.allSatisfy(isSemanticallyEmptyJSON)
        default:
            return false
        }
    }

    /// Whether both programs together hold no real content. The
    /// publish key never counts: a state with only the key has
    /// nothing a backup could preserve (backups strip the key).
    nonisolated private static func isSemanticallyEmpty(
        _ snapshots: [String: [String: String]]
    ) -> Bool {
        for (_, values) in snapshots {
            for (key, value) in values {
                if secretStorageKeys.contains(key) || transientStorageKeys.contains(key) {
                    continue
                }
                if !isSemanticallyEmptyValue(value) { return false }
            }
        }
        return true
    }

    /// Returns whether the alert was actually presented, so a
    /// failure alert dropped under another alert can be retried
    /// on the next failure instead of being marked as shown.
    @discardableResult
    func showAlert(title: String, message: String) -> Bool {
        // Presenting on top of another alert (or a share sheet /
        // file picker) fails silently in UIKit; drop this one
        // instead of pretending it was shown, so callers that
        // retry (save-failure alerts) are not marked as shown.
        guard let presenter = Self.topViewController(),
              !(presenter is UIAlertController),
              !(presenter is UIActivityViewController),
              !(presenter is UIDocumentPickerViewController) else { return false }
        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "حسنًا", style: .default))
        presenter.present(alert, animated: true)
        return true
    }

    /// Save failures must never be silent: the teacher would keep
    /// typing grades that vanish on close. The banner stays up
    /// for the whole episode (cleared by the next success); the
    /// interrupting alert still fires only once per episode, and
    /// is re-armed if it could not be presented.
    private func reportPersistFailure(_ error: Error) {
        let banner =
            "تعذر حفظ البيانات: آخر التغييرات قد لا تبقى بعد إغلاق التطبيق. حرّر مساحة في الهاتف ثم عدّل أي خانة لإعادة الحفظ."
        if persistFailureMessage != banner { persistFailureMessage = banner }
        guard !persistErrorAlertShown else { return }
        if showAlert(
            title: "تعذر حفظ البيانات",
            message: "آخر التغييرات قد لا تبقى بعد إغلاق التطبيق. حرّر مساحة في الهاتف ثم عدّل أي خانة لإعادة الحفظ. (\(error.localizedDescription))"
        ) {
            persistErrorAlertShown = true
        }
    }

    private func reportDocumentsBackupFailure(_ error: Error) {
        let banner =
            "تعذرت النسخة الاحتياطية التلقائية: نسخة الملفات لم تُحدَّث. حرّر مساحة في الهاتف، وصدّر نسخة يدويًا من الرئيسية احتياطًا."
        if documentsBackupFailureMessage != banner { documentsBackupFailureMessage = banner }
        guard !documentsBackupErrorAlertShown else { return }
        if showAlert(
            title: "تعذرت النسخة الاحتياطية التلقائية",
            message: "نسخة الملفات الاحتياطية لم تُحدَّث. حرّر مساحة في الهاتف، وصدّر نسخة يدويًا من الرئيسية احتياطًا. (\(error.localizedDescription))"
        ) {
            documentsBackupErrorAlertShown = true
        }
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

    nonisolated static func safeFilename(_ name: String) -> String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        var invalid = CharacterSet(charactersIn: "/\\?%*|\"<>:")
        invalid.formUnion(.controlCharacters)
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

    /// Saves the current state before an import replaces it. Throws
    /// on any failure so the import aborts instead of silently
    /// becoming irreversible. Kept in Documents on purpose: the
    /// user restores it through the same file picker, so it must
    /// stay visible in Files (it contains no publish key).
    nonisolated private static func preservePreImportState(
        from snapshots: [String: [String: String]]
    ) throws {
        // Nothing real to preserve (a publish key alone does not
        // count; backups strip it anyway).
        guard !isSemanticallyEmpty(snapshots) else { return }
        guard let documents = FileManager.default.urls(
            for: .documentDirectory, in: .userDomainMask
        ).first else {
            throw NSError(
                domain: "RaadTeacher",
                code: 6,
                userInfo: [NSLocalizedDescriptionKey: "تعذر حفظ نسخة ما قبل الاستيراد، فلم تُستبدل بياناتك الحالية."]
            )
        }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd-HHmmss"
        // UUID suffix: two imports in the same second must not
        // overwrite each other's only way back.
        let url = documents.appendingPathComponent(
            "RaadTeacher-pre-import-\(formatter.string(from: Date()))-\(UUID().uuidString.prefix(8)).json"
        )
        do {
            let data = try combinedBackupData(from: snapshots)
            try data.write(to: url, options: .atomic)
        } catch {
            throw NSError(
                domain: "RaadTeacher",
                code: 6,
                userInfo: [NSLocalizedDescriptionKey: "تعذر حفظ نسخة ما قبل الاستيراد، فلم تُستبدل بياناتك الحالية. \(error.localizedDescription)"]
            )
        }
        // Keep only the newest few: every import otherwise leaves a
        // full copy of both programs in Documents forever.
        let fm = FileManager.default
        guard let entries = try? fm.contentsOfDirectory(
            at: documents, includingPropertiesForKeys: [.contentModificationDateKey]
        ) else { return }
        let preImports = entries
            .filter { $0.lastPathComponent.hasPrefix("RaadTeacher-pre-import-") }
            .sorted {
                let a = (try? $0.resourceValues(forKeys: [.contentModificationDateKey]))?
                    .contentModificationDate ?? .distantPast
                let b = (try? $1.resourceValues(forKeys: [.contentModificationDateKey]))?
                    .contentModificationDate ?? .distantPast
                return a > b
            }
        for stale in preImports.dropFirst(3) {
            try? fm.removeItem(at: stale)
        }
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
        // Unknown sections are corruption too: this file only ever
        // holds the two programs, so anything else means falling
        // back to the .bak instead of carrying junk forward forever.
        let allowed = Set(ProgramKind.allCases.map(\.rawValue))
        guard object.keys.allSatisfy({ allowed.contains($0) }) else { return nil }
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
            // An empty object is never a state this app writes for
            // real data (a cleared program is {"sijilli":{}}), so
            // {} beside a non-empty .bak is damage, not a clear:
            // recover from the .bak instead of adopting the empty
            // state and mirroring it over the good copy.
            if loaded.isEmpty,
               let recovered = Self.parseSnapshots(at: snapshotsBackupURL),
               !recovered.isEmpty {
                quarantineCorruptFile(at: snapshotsURL)
                snapshots = recovered
                persistSnapshots()
                return
            }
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
    /// Failures are surfaced (once per episode), never swallowed.
    private func persistSnapshots(delay: TimeInterval = 0.4) {
        // Capture the value (copy-on-write) and serialize on the
        // background queue: serializing the whole snapshot,
        // generator uploads included, on the main thread with every
        // keystroke made grade entry stutter.
        let captured = snapshots
        let main = snapshotsURL
        let backup = snapshotsBackupURL
        persistWorkItem?.cancel()
        persistGeneration += 1
        let generation = persistGeneration
        let cache = snapshotCache
        let work = DispatchWorkItem { [weak self] in
            let result = Result { () throws -> Void in
                let data = try JSONSerialization.data(
                    withJSONObject: captured, options: [.sortedKeys]
                )
                try Self.writeSnapshots(data, to: main, backup: backup)
            }
            // Cache reflects in-memory state even if the disk write
            // failed, so a rebuilt program shows the latest data.
            cache.update(from: captured)
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard let self, generation == self.persistGeneration else { return }
                    switch result {
                    case .success:
                        self.persistErrorAlertShown = false
                        if self.persistFailureMessage != nil { self.persistFailureMessage = nil }
                    case .failure(let error):
                        self.reportPersistFailure(error)
                    }
                }
            }
        }
        persistWorkItem = work
        persistQueue.asyncAfter(deadline: .now() + delay, execute: work)
    }

    /// Synchronous write of the latest state; called when the app leaves
    /// the foreground, on import, and before web-view recovery.
    /// Returns whether the write landed, so import can roll back
    /// and the publish-key clear can report honestly.
    @discardableResult
    func flushPersist() -> Bool {
        persistWorkItem?.cancel()
        persistWorkItem = nil
        persistGeneration += 1
        let captured = snapshots
        let main = snapshotsURL
        let backup = snapshotsBackupURL
        var failure: Error?
        let cache = snapshotCache
        persistQueue.sync {
            do {
                let data = try JSONSerialization.data(
                    withJSONObject: captured, options: [.sortedKeys]
                )
                try Self.writeSnapshots(data, to: main, backup: backup)
            } catch {
                failure = error
            }
            cache.update(from: captured)
        }
        if let failure {
            reportPersistFailure(failure)
            return false
        }
        persistErrorAlertShown = false
        if persistFailureMessage != nil { persistFailureMessage = nil }
        return true
    }

    /// Writes the newest state to the main file, then mirrors it to
    /// .bak. No re-parse of the existing file: the data was just
    /// serialized by us, the write is atomic, and if it fails the
    /// .bak still holds the previous good state untouched. A .bak
    /// failure after a good main write is reported too, since
    /// recovery would then fall back to older data.
    nonisolated private static func writeSnapshots(
        _ data: Data, to main: URL, backup: URL
    ) throws {
        try data.write(to: main, options: .atomic)
        do {
            try data.write(to: backup, options: .atomic)
        } catch {
            throw NSError(
                domain: "RaadTeacher",
                code: 7,
                userInfo: [NSLocalizedDescriptionKey: "حُفظت البيانات لكن تعذر تحديث النسخة الاحتياطية الداخلية. \(error.localizedDescription)"]
            )
        }
    }

    nonisolated private static func combinedBackupData(
        from snapshots: [String: [String: String]]
    ) throws -> Data {
        // Always include all programs, even one never opened yet:
        // export stays complete and restorable across all 3 apps.
        var programs: [String: [String: String]] = [:]
        for kind in ProgramKind.allCases {
            var values = snapshots[kind.rawValue] ?? [:]
            // Never let device credentials or transient cross-app intents
            // ride along in a file meant to be shared or saved in Files.
            for excludedKey in secretStorageKeys.union(transientStorageKeys) {
                values.removeValue(forKey: excludedKey)
            }
            programs[kind.rawValue] = values
        }
        let object: [String: Any] = [
            "app": "RaadTeacher",
            "version": 1,
            "exportedAt": ISO8601DateFormatter().string(from: Date()),
            "programs": programs
        ]
        return try JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted, .sortedKeys])
    }

    /// Start the pending Documents backup now instead of waiting
    /// out its 1-second debounce when the app leaves the
    /// foreground, so the Files recovery copy is not stale by the
    /// last edit if the app never reopens before the certificate
    /// expires. The write itself stays on the backup queue.
    private func flushDocumentsBackup() {
        backupWorkItem?.cancel()
        backupWorkItem = nil
        writeDocumentsBackup()
    }

    private func scheduleDocumentsBackup() {
        backupWorkItem?.cancel()
        // No unstructured Task inside the work item: cancelling the
        // item before it runs must really cancel the write, not
        // leave a Task that fires afterwards. The item is scheduled
        // on the main queue, so assuming main-actor isolation is
        // sound here.
        let work = DispatchWorkItem { [weak self] in
            MainActor.assumeIsolated {
                self?.writeDocumentsBackup()
            }
        }
        backupWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0, execute: work)
    }

    private func writeDocumentsBackup() {
        let captured = snapshots
        backupQueue.async { [weak self] in
            let result = Result { try Self.writeDocumentsBackup(from: captured) }
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard let self else { return }
                    switch result {
                    case .success:
                        self.documentsBackupErrorAlertShown = false
                        if self.documentsBackupFailureMessage != nil { self.documentsBackupFailureMessage = nil }
                    case .failure(let error):
                        self.reportDocumentsBackupFailure(error)
                    }
                }
            }
        }
    }

    /// Conscious decision (reviewed 1.0.7): this backup stays
    /// visible in Files via UIFileSharingEnabled. It is the
    /// recovery path if the 7-day AltStore certificate expires or
    /// the app is deleted, and the telegram publish key is stripped
    /// from it (combinedBackupData). The privacy cost is that
    /// anyone with the unlocked phone can see grades in Files;
    /// removing it would risk losing the grades entirely.
    nonisolated private static func writeDocumentsBackup(
        from snapshots: [String: [String: String]]
    ) throws {
        guard let documents = FileManager.default.urls(
            for: .documentDirectory, in: .userDomainMask
        ).first else {
            throw NSError(
                domain: "RaadTeacher",
                code: 8,
                userInfo: [NSLocalizedDescriptionKey: "تعذر الوصول إلى مجلد المستندات."]
            )
        }
        let data = try combinedBackupData(from: snapshots)
        let url = documents.appendingPathComponent("RaadTeacher-backup.json")
        let previousURL = documents.appendingPathComponent(
            "RaadTeacher-backup-previous.json"
        )
        // A transition to a completely empty state (accidental
        // clear, wrong empty import, or a start from corrupt
        // storage) must not silently replace the only recent
        // Documents copy: preserve the existing non-empty backup
        // as the previous copy first, whatever its age, and abort
        // the overwrite if that preservation fails. An intentional
        // clear still updates the main backup to empty afterwards.
        var preservedExistingForEmpty = false
        if isSemanticallyEmpty(snapshots),
           FileManager.default.fileExists(atPath: url.path) {
            let existingData = try Data(contentsOf: url)
            if backupDataHasContent(existingData) {
                try existingData.write(to: previousURL, options: .atomic)
                preservedExistingForEmpty = true
            }
        }
        // Keep the previous copy once it is an hour old, so an
        // accidental clear (or a start from corrupt storage) cannot
        // overwrite the only Documents backup with an empty state
        // and leave nothing to restore from. A previous-copy failure
        // must not block updating the main backup, so it is
        // reported only after the main write succeeds.
        var previousFailure: Error?
        if !preservedExistingForEmpty,
           let modified = (try? url.resourceValues(
                forKeys: [.contentModificationDateKey]
            ))?.contentModificationDate,
           modified < Date().addingTimeInterval(-3600) {
            do {
                let previous = try Data(contentsOf: url)
                try previous.write(to: previousURL, options: .atomic)
            } catch {
                previousFailure = error
            }
        }
        // One dated copy per day (the state before that day's first
        // write), newest 7 kept, so an accidental clear cannot
        // overwrite every recoverable copy within the same day.
        // Skipped for very large backups so seven copies cannot
        // fill the phone; main + previous still apply then.
        var dailyFailure: Error?
        let fm = FileManager.default
        let dayFormatter = DateFormatter()
        dayFormatter.locale = Locale(identifier: "en_US_POSIX")
        dayFormatter.dateFormat = "yyyy-MM-dd"
        let daily = documents.appendingPathComponent(
            "RaadTeacher-daily-\(dayFormatter.string(from: Date())).json"
        )
        let existingSize = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        if !fm.fileExists(atPath: daily.path),
           fm.fileExists(atPath: url.path),
           existingSize <= 32 * 1024 * 1024 {
            do {
                try fm.copyItem(at: url, to: daily)
                let all = try fm.contentsOfDirectory(
                    at: documents, includingPropertiesForKeys: nil
                )
                .filter { $0.lastPathComponent.hasPrefix("RaadTeacher-daily-") }
                .sorted { $0.lastPathComponent > $1.lastPathComponent }
                for old in all.dropFirst(7) {
                    try? fm.removeItem(at: old)
                }
            } catch {
                dailyFailure = error
            }
        }
        try data.write(to: url, options: .atomic)
        if let previousFailure { throw previousFailure }
        if let dailyFailure { throw dailyFailure }
    }

    /// Whether an existing Documents backup actually holds program
    /// data. A corrupt file returns false so it never replaces a
    /// good previous copy; the main write then proceeds and the
    /// daily/previous copies remain the recovery path. Semantically
    /// empty values ("{}", "[]", …) are not content either: such a
    /// file must not displace a previous copy that has real data.
    nonisolated private static func backupDataHasContent(_ data: Data) -> Bool {
        guard let object = try? JSONSerialization.jsonObject(with: data)
                as? [String: Any],
              let programs = object["programs"] as? [String: Any] else {
            return false
        }
        var state: [String: [String: String]] = [:]
        for (program, raw) in programs {
            guard let values = raw as? [String: Any] else { return false }
            var strings: [String: String] = [:]
            for (key, value) in values {
                guard let text = value as? String else { return false }
                strings[key] = text
            }
            state[program] = strings
        }
        return !isSemanticallyEmpty(state)
    }
}

/// Thread-safe snapshot cache (JSON text): written on the persist
/// queue, read on the main thread when a program opens.
///
/// 1.0.18-r1: each entry also keeps the bridge expression built from
/// that JSON (`literal(for:json:build:)`). Rebuilding a web view after
/// a memory warning used to re-escape the whole snapshot on the main
/// thread even though the bytes had not changed since the last build;
/// now the expression is built once per version of the data.
final class SnapshotCache {
    private struct Entry {
        let json: String
        var literal: String?
    }

    private let lock = NSLock()
    private var entries: [String: Entry] = [:]

    func value(for key: String) -> String? {
        lock.lock()
        defer { lock.unlock() }
        return entries[key]?.json
    }

    func set(_ value: String, for key: String) {
        lock.lock()
        entries[key] = Entry(json: value, literal: nil)
        lock.unlock()
    }

    /// The bridge expression for `json`, built once per version of the
    /// data and reused by every later rebuild of that web view.
    ///
    /// Deliberately built here, on first use, and not inside
    /// `update(from:)`: update runs on every debounced persist (every
    /// 0.4 s while grades are typed), so escaping the snapshot there
    /// would repeat multi-megabyte work dozens of times a minute for a
    /// value that is only read when a web view is created. The build
    /// runs outside the lock; the result is stored only if the cached
    /// JSON is still the one it was built from, so a concurrent
    /// persist can never pin an expression to newer data.
    func literal(for key: String, json: String, build: (String) -> String) -> String {
        lock.lock()
        if let entry = entries[key], entry.json == json, let literal = entry.literal {
            lock.unlock()
            return literal
        }
        lock.unlock()
        let literal = build(json)
        lock.lock()
        if let entry = entries[key], entry.json == json {
            entries[key] = Entry(json: json, literal: literal)
        } else if entries[key] == nil {
            entries[key] = Entry(json: json, literal: literal)
        }
        lock.unlock()
        return literal
    }

    /// Builds the bridge expression for every cached program, so the
    /// first open of a program does not pay the escaping on the main
    /// thread either. Runs on a background queue once after launch.
    /// Safe at any time: each entry is stored only if its JSON is
    /// still the one the expression was built from.
    func warmLiterals(build: (String) -> String) {
        lock.lock()
        let pending = entries.map { ($0.key, $0.value.json) }
        lock.unlock()
        for (key, json) in pending {
            _ = literal(for: key, json: json, build: build)
        }
    }

    func update(from snapshots: [String: [String: String]]) {
        var encoded: [String: String] = [:]
        for kind in ProgramKind.allCases {
            let object = snapshots[kind.rawValue] ?? [:]
            if let data = try? JSONSerialization.data(withJSONObject: object),
               let json = String(data: data, encoding: .utf8) {
                encoded[kind.rawValue] = json
            }
        }
        guard !encoded.isEmpty else { return }
        lock.lock()
        for (key, value) in encoded {
            // Same text as before: the cached bridge expression still
            // matches the data, so keep it.
            if let entry = entries[key], entry.json == value { continue }
            entries[key] = Entry(json: value, literal: nil)
        }
        lock.unlock()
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

/// Cache of the three program pages (1.0.18 performance round).
///
/// `generator.html` is ~11 MB and the other two add ~0.9 MB, but the
/// bytes never change inside a build. Until now every creation of a
/// program web view read them again — synchronously, inside
/// `WKURLSchemeHandler.start`, i.e. on the main thread and in the
/// middle of the push animation into the program. One background read
/// per launch is enough; every later open (and every rebuild after a
/// memory warning) is served from here.
///
/// The bytes served are exactly the bundle bytes: same name check,
/// same 404 for anything else, same MIME type, same 200 flow.
final class ProgramResourceCache {
    static let shared = ProgramResourceCache()

    private let cache = NSCache<NSString, NSData>()
    private let queue = DispatchQueue(
        label: "raadteacher.program-resources",
        qos: .userInitiated
    )
    private let lock = NSLock()
    /// Callbacks waiting on a read that is already running, so two
    /// requests for the same page never read the file twice.
    private var waiters: [String: [(Data?) -> Void]] = [:]
    private var loading: Set<String> = []

    private init() {
        // ~11.7 MB of pages today; the limit leaves room for a rebuild
        // and still lets the system drop the cache under pressure.
        cache.totalCostLimit = 32 * 1024 * 1024
        cache.countLimit = 4
    }

    static let allowedNames: Set<String> = Set(ProgramKind.allCases.map(\.resourceName))

    /// Resident bytes only: no disk access, safe to call on main.
    func cachedData(for name: String) -> Data? {
        guard let object = cache.object(forKey: name as NSString) else { return nil }
        return object as Data
    }

    /// Calls back on the main queue with the same bytes the bundle
    /// holds, reading them off the main thread on the first request.
    func data(for name: String, completion: @escaping (Data?) -> Void) {
        if let cached = cachedData(for: name) {
            completion(cached)
            return
        }
        lock.lock()
        waiters[name, default: []].append(completion)
        lock.unlock()
        startRead(name)
    }

    /// Reads the pages before the first tap, so opening a program does
    /// not begin with a disk read. Called once at launch.
    func prewarm(_ names: [String]) {
        for name in names where cachedData(for: name) == nil {
            startRead(name)
        }
    }

    private func startRead(_ name: String) {
        lock.lock()
        let alreadyReading = loading.contains(name)
        if !alreadyReading { loading.insert(name) }
        lock.unlock()
        guard !alreadyReading else { return }

        queue.async { [weak self] in
            guard let self else { return }
            let data = ProgramResourceCache.readFromBundle(name)
            if let data {
                self.cache.setObject(
                    data as NSData,
                    forKey: name as NSString,
                    cost: data.count
                )
            }
            self.lock.lock()
            self.loading.remove(name)
            let pending = self.waiters.removeValue(forKey: name) ?? []
            self.lock.unlock()
            guard !pending.isEmpty else { return }
            DispatchQueue.main.async {
                for callback in pending { callback(data) }
            }
        }
    }

    private static func readFromBundle(_ name: String) -> Data? {
        guard allowedNames.contains(name),
              let fileURL = Bundle.main.url(forResource: name, withExtension: "html") else {
            return nil
        }
        return try? Data(contentsOf: fileURL)
    }
}

/// The font-provider half of the shared fonts.css contract:
/// LocalSchemeHandler serves the stylesheet, this script defines
/// __raadRequestFont/__raadFontCss for the programs that ask
/// (sijilli, generator) so their open fonts load for the UI and
/// their print/PDF/export documents instead of falling back to
/// Tahoma. Injected at document start in the main frame only.
private enum FontProviderScript {
    static let source = #"""
        (function () {
          "use strict";
          // Font provider for the programs (sijilli and the generator ask for
          // it; the lesson plan loads ./fonts.css itself). The shell owns the
          // shared fonts.css (raadteacher://local/fonts.css, 34 faces for the
          // seven open families); this script is the missing half of that
          // contract:
          //   __raadRequestFont(id) -> Promise<boolean>: loads ./fonts.css,
          //     waits for the chosen family, and caches its @font-face CSS
          //     with the woff2 files inlined as data URIs (falling back to
          //     the remote Google Fonts URLs if a fetch fails), publishes it
          //     in #raad-fonts, and fires "raad-font-loaded" so a sheet
          //     prebuilt with the Tahoma fallback is rebuilt.
          //   __raadFontCss() -> string: that cached CSS for the last
          //     requested family, for print/PDF/export documents that cannot
          //     resolve ./fonts.css themselves. "" until a request succeeds.
          // Offline the woff2 files cannot arrive (they live on Google
          // Fonts), so everything degrades to the Tahoma/Arial fallback in
          // each program's font stack and no request ever hangs: every wait
          // below has a timeout and failures resolve false for a later retry.
          if (window.__raadFontProviderInstalled) return;
          if (typeof window.__raadRequestFont === "function" &&
              typeof window.__raadFontCss === "function") return;
          window.__raadFontProviderInstalled = true;

          var FAMILIES = {
            cairo: "Cairo",
            tajawal: "Tajawal",
            rubik: "Rubik",
            almarai: "Almarai",
            ibmplex: "IBM Plex Sans Arabic",
            amiri: "Amiri",
            noto: "Noto Naskh Arabic"
          };
          var cssById = {};
          var pendingById = {};
          var lastId = "";
          var sheetPromise = null;

          function withTimeout(promise, ms, fallback) {
            return Promise.race([
              promise,
              new Promise(function (resolve) {
                setTimeout(function () { resolve(fallback); }, ms);
              })
            ]);
          }

          function ensureStylesheet() {
            if (sheetPromise) return sheetPromise;
            sheetPromise = new Promise(function (resolve) {
              var existing = document.querySelector(
                'link[rel="stylesheet"][href$="fonts.css"]');
              if (existing) {
                if (existing.sheet) { resolve(true); return; }
                var done = false;
                var finish = function (ok) {
                  if (!done) { done = true; resolve(ok); }
                };
                existing.addEventListener("load", function () { finish(true); });
                existing.addEventListener("error", function () { finish(false); });
                setTimeout(function () { finish(!!existing.sheet); }, 4000);
                return;
              }
              var link = document.createElement("link");
              link.id = "raad-fonts-css";
              link.rel = "stylesheet";
              link.href = "./fonts.css";
              link.onload = function () { resolve(true); };
              link.onerror = function () { resolve(false); };
              (document.head || document.documentElement).appendChild(link);
              setTimeout(function () { resolve(!!link.sheet); }, 4000);
            }).then(function (ok) {
              if (!ok) sheetPromise = null;
              return ok;
            });
            return sheetPromise;
          }

          function familyRules(family) {
            var rules = [];
            var seen = {};
            try {
              for (var i = 0; i < document.styleSheets.length; i++) {
                var sheet = document.styleSheets[i];
                if (!sheet.href || sheet.href.indexOf("fonts.css") === -1) continue;
                var list = null;
                try { list = sheet.cssRules; } catch (e) { continue; }
                if (!list) continue;
                for (var j = 0; j < list.length; j++) {
                  var rule = list[j];
                  if (rule.type !== 5) continue; // CSSRule.FONT_FACE_RULE
                  var name = (rule.style.getPropertyValue("font-family") || "")
                    .replace(/["']/g, "").trim();
                  if (name !== family || seen[rule.cssText]) continue;
                  seen[rule.cssText] = true;
                  rules.push(rule);
                }
              }
            } catch (e) { /* no readable sheet: caller falls back */ }
            return rules;
          }

          function buildCss(family) {
            var rules = familyRules(family);
            if (!rules.length) return Promise.resolve("");
            return Promise.all(rules.map(function (rule) {
              var text = rule.cssText;
              var src = rule.style.getPropertyValue("src") || "";
              var match = src.match(/url\(["']?([^"')]+)["']?\)/);
              var url = match ? match[1] : "";
              if (!url || url.indexOf("data:") === 0) return Promise.resolve(text);
              return fetch(url).then(function (response) {
                if (!response.ok) throw new Error("font fetch failed");
                return response.blob();
              }).then(function (blob) {
                return new Promise(function (resolve, reject) {
                  var reader = new FileReader();
                  reader.onload = function () { resolve(String(reader.result)); };
                  reader.onerror = reject;
                  reader.readAsDataURL(blob);
                });
              }).then(function (dataUri) {
                if (dataUri.indexOf("data:font/woff2") !== 0) {
                  dataUri = dataUri.replace(/^data:[^;,]*/, "data:font/woff2");
                }
                return text.replace(url, dataUri);
              }).catch(function () {
                return text; // remote URL: print/export still works online
              });
            })).then(function (parts) { return parts.join("\n"); });
          }

          function publishCss() {
            var css = (lastId && cssById[lastId]) || "";
            if (!css) return;
            var el = document.getElementById("raad-fonts");
            if (!el) {
              el = document.createElement("style");
              el.id = "raad-fonts";
              (document.head || document.documentElement).appendChild(el);
            }
            if (el.textContent !== css) el.textContent = css;
          }

          window.__raadRequestFont = function (id) {
            id = String(id || "");
            var family = FAMILIES[id];
            if (!family) return Promise.resolve(false);
            lastId = id;
            if (cssById[id]) {
              publishCss();
              return Promise.resolve(true);
            }
            if (pendingById[id]) return pendingById[id];
            var job = ensureStylesheet().then(function () {
              var loads = [];
              if (document.fonts && document.fonts.load) {
                loads = [400, 500, 600, 700, 800].map(function (weight) {
                  return document.fonts
                    .load(weight + ' 16px "' + family + '"', "الخلية العصبية")
                    .catch(function () { return []; });
                });
              }
              return withTimeout(Promise.all(loads), 4000, []).then(function (results) {
                var loaded = results.some(function (faces) {
                  return faces && faces.length;
                });
                return withTimeout(buildCss(family), 6000, "").then(function (css) {
                  if (css) cssById[id] = css;
                  return !!css || loaded;
                });
              });
            }).then(function (ok) {
              delete pendingById[id];
              if (ok && id === lastId) publishCss();
              try {
                window.dispatchEvent(new CustomEvent("raad-font-loaded", {
                  detail: { id: id, ok: ok }
                }));
              } catch (e) { /* older WebKit: the promise still answers */ }
              return ok;
            }).catch(function () {
              delete pendingById[id];
              return false;
            });
            pendingById[id] = job;
            return job;
          };

          window.__raadFontCss = function () {
            return (lastId && cssById[lastId]) || "";
          };
        })();
        """#
}

final class LocalSchemeHandler: NSObject, WKURLSchemeHandler {
    /// WebKit can cancel a load while its bytes are still being read.
    /// Sending didReceive/didFinish to a cancelled task raises, so the
    /// in-flight task is tracked and skipped once it is stopped. Both
    /// sets are only touched on the main thread.
    private var inFlight = Set<ObjectIdentifier>()
    private var stopped = Set<ObjectIdentifier>()

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        let name = url.deletingPathExtension().lastPathComponent
        // Shared fonts.css (34 faces, 7 open families) for all three
        // programs: raadteacher://local/fonts.css, text/css. Small
        // enough to read synchronously; the woff2 files themselves
        // load from Google Fonts on first use.
        if name == "fonts", url.pathExtension == "css" {
            if let fileURL = Bundle.main.url(forResource: "fonts", withExtension: "css"),
               let data = try? Data(contentsOf: fileURL) {
                deliver(data, url: url, to: urlSchemeTask, mimeType: "text/css")
            } else {
                respondNotFound(url: url, to: urlSchemeTask)
            }
            return
        }
        guard ProgramResourceCache.allowedNames.contains(name) else {
            respondNotFound(url: url, to: urlSchemeTask)
            return
        }
        // Already resident (prewarmed, or opened once in this process):
        // answer immediately, no disk hop and no main-thread read.
        if let cached = ProgramResourceCache.shared.cachedData(for: name) {
            deliver(cached, url: url, to: urlSchemeTask)
            return
        }
        let task = urlSchemeTask
        let id = ObjectIdentifier(task)
        inFlight.insert(id)
        ProgramResourceCache.shared.data(for: name) { [weak self] data in
            guard let self else { return }
            if self.stopped.remove(id) != nil {
                self.inFlight.remove(id)
                return
            }
            self.inFlight.remove(id)
            guard let data else {
                self.respondNotFound(url: url, to: task)
                return
            }
            self.deliver(data, url: url, to: task)
        }
    }

    private func deliver(_ data: Data, url: URL, to task: WKURLSchemeTask, mimeType: String = "text/html") {
        let response = URLResponse(
            url: url,
            mimeType: mimeType,
            expectedContentLength: data.count,
            textEncodingName: "utf-8"
        )
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private func respondNotFound(url: URL, to task: WKURLSchemeTask) {
        let response = HTTPURLResponse(
            url: url,
            statusCode: 404,
            httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": "text/plain; charset=utf-8"]
        )!
        task.didReceive(response)
        task.didReceive(Data("Not found".utf8))
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        let id = ObjectIdentifier(urlSchemeTask)
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in
                self?.markStopped(id)
            }
            return
        }
        markStopped(id)
    }

    private func markStopped(_ id: ObjectIdentifier) {
        // Only an unresolved load needs the flag; a task that already
        // finished is simply forgotten, so nothing accumulates.
        guard inFlight.remove(id) != nil else { return }
        stopped.insert(id)
    }
}
