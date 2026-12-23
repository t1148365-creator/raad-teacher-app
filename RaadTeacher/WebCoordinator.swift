import Foundation
import UIKit
import WebKit

@MainActor
final class WebCoordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate {
    let kind: ProgramKind
    weak var store: AppStore?
    weak var webView: WKWebView?

    private var downloadDestinations: [ObjectIdentifier: URL] = [:]
    private var hasCommittedLocalPage = false
    private(set) var hasFinishedLocalPage = false
    /// Hidden view rendering a subframe document (student summary)
    /// for printing; retained until the print sheet finishes.
    private var printWebView: WKWebView?
    /// True once the hidden print document finished loading and
    /// its print sheet is up; the load timeout must not fire then.
    private var printSheetPresented = false

    private var localPagePath: String { "/\(kind.resourceName).html" }

    /// Only these schemes may leave the app. Anything else a page asks
    /// for (shortcuts://, itms-services://, ...) is refused.
    private static let externalSchemes: Set<String> = ["http", "https", "tel", "mailto", "sms", "tg"]

    private func openExternal(_ url: URL) {
        guard let scheme = url.scheme?.lowercased(),
              Self.externalSchemes.contains(scheme) else {
            // A refused link is never swallowed silently. Async:
            // this is often called from a navigation decision, and
            // the alert must not race that decision.
            DispatchQueue.main.async { [weak self] in
                self?.store?.showAlert(
                    title: "تعذر فتح الرابط",
                    message: "هذا النوع من الروابط غير مدعوم داخل التطبيق."
                )
            }
            return
        }
        UIApplication.shared.open(url) { [weak self] opened in
            guard !opened else { return }
            // e.g. tg:// with no Telegram installed: say so in
            // Arabic instead of the tap appearing to do nothing.
            DispatchQueue.main.async {
                self?.store?.showAlert(
                    title: "تعذر فتح الرابط",
                    message: "لا يوجد تطبيق على الجهاز يفتح هذا الرابط، أو تعذر فتحه الآن."
                )
            }
        }
    }

    init(kind: ProgramKind, store: AppStore) {
        self.kind = kind
        self.store = store
    }

    // MARK: - JavaScript bridge

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        // The bridge script is injected into every frame, so only
        // trust messages while the main frame is a local program
        // page. An external page or iframe must never reach storage,
        // sharing, or the clipboard.
        guard message.webView === webView,
              webView?.url?.scheme?.lowercased() == "raadteacher",
              webView?.url?.path == localPagePath,
              let body = message.body as? [String: Any],
              let type = body["type"] as? String else {
            return
        }
        // Subframes (print previews, PDF views) get no storage,
        // sharing, or clipboard access. Print is the one exception:
        // the programs print from a preview iframe.
        if type != "print", !message.frameInfo.isMainFrame {
            return
        }

        switch type {
        case "storage-set":
            if let key = body["key"] as? String, let value = body["value"] as? String {
                store?.storageSet(program: kind.rawValue, key: key, value: value)
            }
        case "storage-remove":
            if let key = body["key"] as? String {
                store?.storageRemove(program: kind.rawValue, key: key)
            }
        case "storage-clear":
            store?.storageClear(program: kind.rawValue)
        case "share-files":
            shareFiles(from: body)
        case "share-text":
            let shareId = (body["shareId"] as? NSNumber)?.intValue
            var items: [Any] = []
            if let text = body["text"] as? String, !text.isEmpty { items.append(text) }
            if let urlText = body["url"] as? String, let url = URL(string: urlText),
               let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme) {
                items.append(url)
            }
            if items.isEmpty {
                reportShareResult(id: shareId, completed: false, aborted: false)
            } else if let store {
                store.share(items: items, onComplete: { [weak self] completed, aborted in
                    self?.reportShareResult(id: shareId, completed: completed, aborted: aborted)
                })
            } else {
                reportShareResult(id: shareId, completed: false, aborted: false)
            }
        case "share-error":
            // Fixed messages only; the page does not get to put
            // arbitrary text in a native alert.
            if body["reason"] as? String == "too-large" {
                store?.showAlert(title: "تعذرت المشاركة", message: "الملف كبير جدًا للمشاركة من هنا.")
            } else {
                store?.showAlert(title: "تعذرت المشاركة", message: "لم يتم تجهيز الملف للمشاركة.")
            }
        case "clipboard":
            if let text = body["text"] as? String {
                UIPasteboard.general.string = text
            }
        case "print":
            if message.frameInfo.isMainFrame {
                printMainPage()
            } else if let html = body["html"] as? String {
                // A subframe (Sijilli's student summary) prints its
                // own document, not the whole program behind it.
                printSubframeHTML(html)
            }
        case "open-external":
            if let text = body["url"] as? String, let url = URL(string: text) {
                openExternal(url)
            } else {
                store?.showAlert(
                    title: "تعذر فتح الرابط",
                    message: "الرابط غير صالح."
                )
            }
        case "cross-app-intent":
            handleCrossAppIntent(from: body)
        default:
            break
        }
    }

    private func handleCrossAppIntent(from body: [String: Any]) {
        guard let payload = body["payload"] as? [String: Any],
              let action = payload["action"] as? String,
              let gradeNum = payload["grade"] as? NSNumber else {
            return
        }
        let grade = gradeNum.intValue
        guard (1...6).contains(grade) else { return }
        let rawType = (payload["suggestedType"] as? String ?? "كوز")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let suggestedType = (rawType == "شهري") ? "شهري" : "كوز"

        if action == "openExamScope", kind == .lessonPlan {
            let rawChapter = (payload["chapter"] as? String ?? "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            guard !rawChapter.isEmpty else { return }
            let chapter = String(rawChapter.prefix(120))
            let rawTopics = payload["topics"] as? [String] ?? []
            let topics: [String] = Array(
                rawTopics
                    .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                    .filter { !$0.isEmpty && $0 != "مراجعة الفصل" }
                    .prefix(30)
                    .map { String($0.prefix(120)) }
            )
            let clean: [String: Any] = [
                "action": "openExamScope",
                "grade": grade,
                "chapter": chapter,
                "topics": topics,
                "suggestedType": suggestedType
            ]
            store?.routeCrossAppIntent(sanitizedPayload: clean)
        } else if action == "openRemedialQuiz", kind == .sijilli {
            let rawPeriod = (payload["periodLabel"] as? String ?? "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let periodLabel = String(rawPeriod.prefix(80))
            let clean: [String: Any] = [
                "action": "openRemedialQuiz",
                "grade": grade,
                "periodLabel": periodLabel,
                "suggestedType": "كوز"
            ]
            store?.routeCrossAppIntent(sanitizedPayload: clean)
        }
    }

    /// Settles the page's navigator.share promise for this share.
    private func reportShareResult(id: Int?, completed: Bool, aborted: Bool) {
        guard let id, let webView else { return }
        webView.evaluateJavaScript(
            "window.__raadShareResult && window.__raadShareResult(\(id), \(completed), \(aborted))"
        )
    }

    private func shareFiles(from body: [String: Any]) {
        let shareId = (body["shareId"] as? NSNumber)?.intValue
        let onComplete: (Bool, Bool) -> Void = { [weak self] completed, aborted in
            self?.reportShareResult(id: shareId, completed: completed, aborted: aborted)
            if shareId == nil, !completed, !aborted {
                // No promise waiting (download-anchor path): the
                // user tapped and must know nothing was shared.
                // Delayed: the share sheet may still be dismissing.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
                    self?.store?.showAlert(
                        title: "تعذرت المشاركة",
                        message: "أغلق أي قائمة مفتوحة ثم أعد المحاولة."
                    )
                }
            }
        }
        guard let files = body["files"] as? [[String: Any]], !files.isEmpty else {
            onComplete(false, false)
            return
        }
        // The programs share one small PDF/JSON at a time. Refuse
        // absurd payloads instead of decoding them into memory whole.
        let totalBase64 = files.reduce(0) { $0 + (($1["base64"] as? String)?.utf8.count ?? 0) }
        // Matches the bridge's 64 MiB share cap (64 MiB of data is
        // ~85.3 MiB of base64) instead of quietly allowing more
        // here than the page was told it may share.
        guard files.count <= 20, totalBase64 <= 88 * 1024 * 1024 else {
            if shareId == nil {
                store?.showAlert(title: "تعذرت المشاركة", message: "الملف كبير جدًا للمشاركة من هنا.")
            }
            reportShareResult(id: shareId, completed: false, aborted: false)
            return
        }
        // Base64 decoding and file writes happen off the main
        // thread; only presenting the share sheet comes back here.
        let payloads: [(name: String, base64: String)] = files.compactMap { file in
            guard let name = file["name"] as? String,
                  let base64 = file["base64"] as? String else { return nil }
            return (name, base64)
        }
        guard payloads.count == files.count else {
            onComplete(false, false)
            return
        }
        if payloads.count == 1 {
            let payload = payloads[0]
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let data = Data(base64Encoded: payload.base64)
                DispatchQueue.main.async {
                    MainActor.assumeIsolated {
                        guard let self, let data, let store = self.store else {
                            onComplete(false, false)
                            return
                        }
                        store.shareFile(data: data, filename: payload.name, onComplete: onComplete)
                    }
                }
            }
            return
        }

        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("RaadTeacherShares", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let urls: [URL] = {
                var collected: [URL] = []
                try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                for payload in payloads {
                    guard let data = Data(base64Encoded: payload.base64) else { continue }
                    var url = directory.appendingPathComponent(AppStore.safeFilename(payload.name))
                    var counter = 2
                    while FileManager.default.fileExists(atPath: url.path) {
                        let base = (AppStore.safeFilename(payload.name) as NSString).deletingPathExtension
                        let ext = (AppStore.safeFilename(payload.name) as NSString).pathExtension
                        let renamed = ext.isEmpty ? "\(base)-\(counter)" : "\(base)-\(counter).\(ext)"
                        url = directory.appendingPathComponent(renamed)
                        counter += 1
                    }
                        if (try? data.write(to: url, options: .atomic)) != nil {
                            collected.append(url)
                        }
                }
                return collected
            }()
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard let self else {
                        try? FileManager.default.removeItem(at: directory)
                        onComplete(false, false)
                        return
                    }
                    if urls.count == payloads.count, let store = self.store {
                        store.share(items: urls, onComplete: onComplete) {
                            try? FileManager.default.removeItem(at: directory)
                        }
                    } else {
                        try? FileManager.default.removeItem(at: directory)
                        // All-or-nothing, and never fail silently:
                        // a partial set is not shared, and the user
                        // who tapped share knows nothing was sent.
                        if shareId == nil {
                            self.store?.showAlert(title: "تعذرت المشاركة", message: "لم يتم تجهيز كل الملفات للمشاركة.")
                        }
                        self.reportShareResult(id: shareId, completed: false, aborted: false)
                    }
                }
            }
        }
    }

    private func printMainPage() {
        guard let webView else { return }
        presentPrint(formatter: webView.viewPrintFormatter()) { _ in }
    }

    private func printSubframeHTML(_ html: String) {
        guard printWebView == nil else {
            // Never drop a print tap silently: a previous summary
            // is still rendering (or its sheet is up).
            store?.showAlert(
                title: "جاري تجهيز الطباعة",
                message: "انتظر لحظة ثم أعد المحاولة."
            )
            return
        }
        guard html.utf8.count <= 2 * 1024 * 1024 else {
            store?.showAlert(title: "تعذرت الطباعة", message: "الورقة كبيرة جدًا للطباعة من هنا.")
            return
        }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        let hidden = WKWebView(
            frame: CGRect(x: 0, y: 0, width: 794, height: 1123),
            configuration: configuration
        )
        hidden.navigationDelegate = self
        printWebView = hidden
        // The summary HTML comes from the program page; it must not
        // fetch anything. A strict CSP allows only inline styles
        // and data:/blob: images, so no network request (and no
        // grades leaking in a URL) can leave this hidden view.
        let csp = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:; media-src data: blob:\">"
        var document = html
        if let headOpen = document.range(of: "<head", options: .caseInsensitive),
           let headClose = document.range(
               of: ">", range: headOpen.lowerBound..<document.endIndex
           ) {
            document.insert(contentsOf: csp, at: headClose.upperBound)
        } else {
            document = csp + document
        }
        hidden.loadHTMLString("<!doctype html>\n" + document, baseURL: nil)
        // Safety timeout: if the hidden document never finishes
        // loading, release it and say so instead of leaving every
        // later print tap hitting the busy guard forever. Does
        // not fire once the print sheet is presented.
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self, weak hidden] in
            guard let self, let hidden,
                  self.printWebView === hidden,
                  !self.printSheetPresented else { return }
            self.printWebView = nil
            self.store?.showAlert(
                title: "تعذرت الطباعة",
                message: "انتهت مهلة تجهيز الصفحة، أعد المحاولة."
            )
        }
    }

    private func presentPrint(
        formatter: UIPrintFormatter,
        completion: @escaping (Bool) -> Void
    ) {
        let controller = UIPrintInteractionController.shared
        controller.printFormatter = formatter
        let presented = controller.present(animated: true) { _, completed, _ in
            completion(completed)
        }
        if !presented {
            completion(false)
            store?.showAlert(
                title: "تعذرت الطباعة",
                message: "أغلق أي قائمة مفتوحة ثم أعد المحاولة."
            )
        }
    }

    // MARK: - Navigation and downloads

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if webView === printWebView {
            // Hidden print rendering: JavaScript is disabled and the
            // document is the program's own summary sheet. Only the
            // initial local document (and in-page data:/blob: frames)
            // may load; any web/file/local-scheme navigation from
            // the summary HTML is refused.
            let scheme = navigationAction.request.url?.scheme?.lowercased() ?? ""
            if ["about", "data", "blob"].contains(scheme) {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
            }
            return
        }
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        if navigationAction.shouldPerformDownload {
            // Only in-page blobs/data download into the share sheet.
            // A download of the local program page itself (the whole
            // question bank) or of a web file must never be fetched
            // inside the app; web links open in the browser as usual.
            if ["blob", "data"].contains(scheme) {
                decisionHandler(.download)
            } else if ["http", "https"].contains(scheme),
                      navigationAction.targetFrame?.isMainFrame ?? true {
                openExternal(url)
                decisionHandler(.cancel)
            } else {
                decisionHandler(.cancel)
            }
            return
        }
        if ["tel", "mailto", "sms", "tg"].contains(scheme) {
            openExternal(url)
            decisionHandler(.cancel)
            return
        }
        if ["http", "https"].contains(scheme) {
            // Web pages never load inside the app (the bridge script
            // would be injected into them). Main-frame links open in
            // the browser; subframe web content is refused. Program
            // network calls use fetch, which is not a navigation.
            if navigationAction.targetFrame?.isMainFrame ?? true {
                openExternal(url)
            }
            decisionHandler(.cancel)
            return
        }
        let isMainFrame = navigationAction.targetFrame?.isMainFrame ?? true
        if scheme == "raadteacher" {
            // Only this coordinator's own program page, never the
            // other program's (its storage writes would land under
            // this program's key).
            guard isMainFrame, url.path == localPagePath else {
                decisionHandler(.cancel)
                return
            }
            if hasCommittedLocalPage {
                // A reload / self-navigation (e.g. Sijilli's update
                // button) would re-run the bridge script with the
                // storage snapshot captured when this web view was
                // created, rolling the page back to old data and
                // letting it overwrite newer grades. Rebuild the
                // web view instead so the snapshot is fresh.
                // Fragment-only jumps are same-document and safe.
                let current = webView.url
                // A reload is never fragment-only (it would re-run
                // the bridge with a stale snapshot); a same-page
                // #link is, even to the fragment already shown.
                let fragmentOnly = navigationAction.navigationType != .reload
                    && url.fragment != nil
                    && current != nil
                    && current!.scheme?.lowercased() == scheme
                    && current!.path == url.path
                    && current!.query == url.query
                if !fragmentOnly {
                    decisionHandler(.cancel)
                    store?.recoverWebView(kind: kind)
                    return
                }
            }
            decisionHandler(.allow)
            return
        }
        // In-page blobs/data/about are for subframes (print preview,
        // PDF view). In the main frame they would strand the user
        // on a page with no way back, so refuse them there. Any
        // other scheme is refused outright.
        if ["blob", "data", "about"].contains(scheme), !isMainFrame {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        if webView === self.webView,
           webView.url?.scheme?.lowercased() == "raadteacher", webView.url?.path == localPagePath {
            hasCommittedLocalPage = true
            hasFinishedLocalPage = false
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === self.webView,
           webView.url?.scheme?.lowercased() == "raadteacher",
           webView.url?.path == localPagePath {
            hasFinishedLocalPage = true
            // The snapshot this page started with was captured when
            // the web view was created; a publish key the other
            // program saved (or lost) in the moments since must not
            // leave this page asking for a key that is on the device,
            // or publishing with one the worker already refused.
            store?.pushPublishKey(to: kind)
            store?.deliverPendingIntentIfReady(for: kind)
            return
        }
        guard webView === printWebView, !printSheetPresented else { return }
        printSheetPresented = true
        presentPrint(formatter: webView.viewPrintFormatter()) { [weak self] _ in
            self?.printWebView = nil
            self?.printSheetPresented = false
        }
    }

    func webView(
        _ webView: WKWebView,
        didFail navigation: WKNavigation!,
        withError error: Error
    ) {
        handleNavigationFailure(webView, error: error)
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        handleNavigationFailure(webView, error: error)
    }

    private func handleNavigationFailure(_ failed: WKWebView, error: Error) {
        if failed === printWebView {
            printWebView = nil
            printSheetPresented = false
            store?.showAlert(title: "تعذرت الطباعة", message: error.localizedDescription)
            return
        }
        // Cancellations are our own policy/recovery decisions.
        guard failed === webView,
              (error as NSError).code != NSURLErrorCancelled else { return }
        store?.showAlert(
            title: "تعذر فتح \(kind.title)",
            message: "أعد فتح البرنامج من الرئيسية. (\(error.localizedDescription))"
        )
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }

    /// iOS killed the web content process: rebuild instead of leaving
    /// a white screen that looks like the data is gone.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === printWebView {
            printWebView = nil
            printSheetPresented = false
            store?.showAlert(title: "تعذرت الطباعة", message: "أعد المحاولة.")
            return
        }
        guard webView === self.webView else { return }
        store?.recoverWebView(kind: kind)
    }

    func webView(
        _ webView: WKWebView,
        navigationAction: WKNavigationAction,
        didBecome download: WKDownload
    ) {
        download.delegate = self
    }

    func webView(
        _ webView: WKWebView,
        navigationResponse: WKNavigationResponse,
        didBecome download: WKDownload
    ) {
        download.delegate = self
    }

    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("RaadTeacherDownloads", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let url = directory.appendingPathComponent(AppStore.safeFilename(suggestedFilename))
        try? FileManager.default.removeItem(at: url)
        downloadDestinations[ObjectIdentifier(download)] = url
        completionHandler(url)
    }

    func downloadDidFinish(_ download: WKDownload) {
        let key = ObjectIdentifier(download)
        guard let url = downloadDestinations.removeValue(forKey: key) else { return }
        store?.share(items: [url], onComplete: { [weak self] completed, aborted in
            if !completed, !aborted {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
                    self?.store?.showAlert(
                        title: "تعذرت المشاركة",
                        message: "أغلق أي قائمة مفتوحة ثم أعد المحاولة."
                    )
                }
            }
        }, cleanup: {
            try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
        })
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let url = downloadDestinations.removeValue(forKey: ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
        }
        store?.showAlert(title: "تعذر التنزيل", message: error.localizedDescription)
    }

    // MARK: - Web UI

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url, url.scheme?.lowercased() != "raadteacher" {
            // Local pages never open in a second view: loading one
            // here would either cross into the other program or
            // reload this page with a stale storage snapshot.
            openExternal(url)
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        // Presenting on top of another alert (or a share sheet /
        // file picker) is refused by UIKit and the completion
        // handler would never run, hanging the page's JavaScript
        // forever; complete immediately instead.
        // (topViewController already walks to the topmost presented
        // controller, so its presentedViewController is always nil.)
        guard let presenter = AppStore.topViewController(),
              !(presenter is UIAlertController),
              !(presenter is UIActivityViewController),
              !(presenter is UIDocumentPickerViewController) else {
            completionHandler()
            return
        }
        let alert = UIAlertController(title: kind.title, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "حسنًا", style: .default) { _ in completionHandler() })
        presenter.present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        guard let presenter = AppStore.topViewController(),
              !(presenter is UIAlertController),
              !(presenter is UIActivityViewController),
              !(presenter is UIDocumentPickerViewController) else {
            completionHandler(false)
            return
        }
        let alert = UIAlertController(title: kind.title, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "إلغاء", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "موافق", style: .default) { _ in completionHandler(true) })
        presenter.present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        guard let presenter = AppStore.topViewController(),
              !(presenter is UIAlertController),
              !(presenter is UIActivityViewController),
              !(presenter is UIDocumentPickerViewController) else {
            completionHandler(nil)
            return
        }
        let alert = UIAlertController(title: kind.title, message: prompt, preferredStyle: .alert)
        alert.addTextField { field in field.text = defaultText }
        alert.addAction(UIAlertAction(title: "إلغاء", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "موافق", style: .default) { _ in
            completionHandler(alert.textFields?.first?.text)
        })
        presenter.present(alert, animated: true)
    }


}

enum BridgeScript {
    /// Injected into every frame, but only acts in subframes: their
    /// print button must print the subframe document itself.
    static let subframePrint = """
    (function() {
      if (window.top === window) return;
      window.print = function() {
        try {
          window.webkit.messageHandlers.raadBridge.postMessage({
            type: "print",
            html: document.documentElement.outerHTML
          });
        } catch (e) {}
      };
    })();
    """

    /// The snapshot as a JS expression that yields the same JSON text.
    /// JSON string escaping is a subset of JavaScript's, so a
    /// JSON-encoded copy of the text is a safe string literal; the
    /// output is checked (see escapedStringLiteral) and anything that
    /// does not look like a plain JSON string token falls back to the
    /// base64 the bridge decodes itself, so a broken literal can never
    /// reach the page.
    static func snapshotLiteral(_ json: String) -> String {
        guard let literal = escapedStringLiteral(json) else {
            let encoded = Data(json.utf8).base64EncodedString()
            return "JSON.parse((function(){var raw=atob(\"\(encoded)\");"
                + "var bytes=new Uint8Array(raw.length);"
                + "for(var i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);"
                + "return new TextDecoder(\"utf-8\").decode(bytes);})())"
        }
        return "JSON.parse(\(literal))"
    }

    /// A JS string literal holding exactly `text`, or nil when the
    /// encoder output is not a plain JSON string token.
    ///
    /// JSON string escaping is a subset of JavaScript string escaping
    /// (`\\`, `\"`, `\n`, `\uXXXX` mean the same thing in both), so a
    /// JSON-encoded copy of the text needs no rewriting to be a safe
    /// literal. Three things are checked rather than assumed:
    ///  - the text must survive UTF-8 (otherwise base64 is used);
    ///  - no raw control byte may appear inside the token, which is
    ///    what a JSON encoder escapes and a JS literal must not carry;
    ///  - U+2028/U+2029 are escaped here: legal raw inside JSON, but
    ///    line terminators for older JS engines.
    /// Anything unexpected returns nil and the caller falls back to the
    /// base64 the bridge decodes itself, so a bad literal can never
    /// reach the page.
    static func escapedStringLiteral(_ text: String) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: [text]),
              let arrayText = String(data: data, encoding: .utf8),
              arrayText.hasPrefix("["), arrayText.hasSuffix("]") else {
            return nil
        }
        // Drop the enclosing brackets, leaving the quoted, escaped string.
        var literal = String(arrayText.dropFirst().dropLast())
        // Only these two characters need rewriting, and a real snapshot
        // rarely contains either: a no-op `replacingOccurrences` still
        // scans and copies the whole text, so check once first. When
        // neither is present the rewrite could only return the same
        // bytes, so skipping it cannot change the literal.
        if literal.unicodeScalars.contains(where: { $0.value == 0x2028 || $0.value == 0x2029 }) {
            literal = literal
                .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
                .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
        }
        guard literal.hasPrefix("\""), literal.hasSuffix("\"") else { return nil }
        // A JSON string token carries no raw byte below 0x20: every
        // control character in it was escaped by the encoder above.
        guard literal.utf8.allSatisfy({ $0 >= 0x20 }) else { return nil }
        return literal
    }

    /// Bridge source built straight from the snapshot JSON, for callers
    /// (and tests) that hold the text rather than a cached expression.
    static func make(program: String, snapshotJSON: String) -> String {
        make(program: program, snapshotExpression: snapshotLiteral(snapshotJSON))
    }

    /// Bridge source with the snapshot expression supplied by the
    /// caller (the app caches it per version of the data, so a rebuild
    /// does not re-escape the snapshot on the main thread).
    static func make(program: String, snapshotExpression: String) -> String {
        return """
        (function() {
          if (window.__raadTeacherBridgeInstalled) return;
          window.__raadTeacherBridgeInstalled = true;
          var program = "\(program)";
          // JSON.parse of a string literal, never an object literal: a
          // stored key like "__proto__" must survive as data, and the
          // snapshot text can never break out into script (the literal
          // is a JSON-encoded copy of the text, decoded back through
          // the JSON parser before use). 1.0.18: this replaced the
          // atob + per-byte loop + TextDecoder pass, which ran before
          // the page's own scripts on every open.
          var snapshot = {};
          try {
            snapshot = \(snapshotExpression);
          } catch (e) { snapshot = {}; }
          // Null-prototype store so "__proto__" and friends are
          // ordinary keys, exactly as in real localStorage.
          snapshot = Object.assign(Object.create(null), snapshot);
          if (!snapshot["\(AppStore.publishKeyStorageKey)"]) {
            try { if (window.indexedDB && typeof window.indexedDB.deleteDatabase === "function") window.indexedDB.deleteDatabase("raad-telegram-publish"); } catch (e) {}
          }
          function post(message) {
            try { window.webkit.messageHandlers.raadBridge.postMessage(message); } catch (e) {}
          }
          window.__raadBridgeSendIntent = function(payload) {
            if (!payload || typeof payload !== "object") return false;
            post({type: "cross-app-intent", payload: payload});
            return true;
          };

          function makeStorage(data, persistent) {
            // Bound persistent storage so a backup of both programs
            // stays restorable and snapshot serialization stays
            // survivable. The cap is per program in UTF-16 code
            // units (JS string length) and comes from the same
            // native constant import re-checks, so the two can
            // never drift apart. Arabic text is 2 bytes per unit
            // in UTF-8, so two full programs serialize to roughly
            // 100 MB, under the 128 MiB import limit with headroom
            // for JSON escaping. Over the cap setItem throws
            // QuotaExceededError exactly like real localStorage;
            // both programs already catch that (the generator even
            // retries with uploaded files stripped). Shrinking an
            // already-oversize store is always allowed.
            var total = 0;
            Object.keys(data).forEach(function(k) { total += k.length + data[k].length; });
            var LIMIT = \(AppStore.maxProgramStorageUnits);
            // The device's telegram publish key, the same name the
            // native side mirrors between both programs. It is exempt
            // from the quota and survives a program clearing its own
            // storage: a full register must never be the reason the
            // key is asked for on every publish, which is exactly the
            // failure the preview hit before its shell owned the key.
            var EXEMPT = ["\(AppStore.publishKeyStorageKey)", "\(AppStore.geminiKeyStorageKey)"];
            function isExempt(key) { return EXEMPT.indexOf(key) !== -1; }
            function setValue(key, value) {
              var old = Object.prototype.hasOwnProperty.call(data, key)
                ? key.length + data[key].length : 0;
              var next = total - old + key.length + value.length;
              if (persistent && !isExempt(key) && next > LIMIT && next > total) {
                var err = new Error("Storage quota exceeded");
                err.name = "QuotaExceededError";
                throw err;
              }
              data[key] = value;
              total = next;
              if (persistent) post({type: "storage-set", key: key, value: value});
            }
            function removeValue(key) {
              if (Object.prototype.hasOwnProperty.call(data, key)) {
                total -= key.length + data[key].length;
                delete data[key];
              }
              if (persistent) post({type: "storage-remove", key: key});
            }
            var target = {
              get length() { return Object.keys(data).length; },
              key: function(index) {
                var keys = Object.keys(data);
                return index >= 0 && index < keys.length ? keys[index] : null;
              },
              getItem: function(key) {
                key = String(key);
                return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
              },
              setItem: function(key, value) {
                setValue(String(key), String(value));
              },
              removeItem: function(key) {
                removeValue(String(key));
              },
              clear: function() {
                var kept = {};
                if (persistent) {
                  EXEMPT.forEach(function(k) {
                    if (Object.prototype.hasOwnProperty.call(data, k)) kept[k] = data[k];
                  });
                }
                Object.keys(data).forEach(function(key) { delete data[key]; });
                total = 0;
                Object.keys(kept).forEach(function(k) {
                  data[k] = kept[k];
                  total += k.length + kept[k].length;
                });
                if (persistent) post({type: "storage-clear"});
              }
            };
            return new Proxy(target, {
              get: function(obj, prop) {
                if (prop in obj) return obj[prop];
                if (typeof prop === "string" && Object.prototype.hasOwnProperty.call(data, prop)) return data[prop];
                return undefined;
              },
              set: function(obj, prop, value) {
                if (typeof prop === "string") {
                  setValue(prop, String(value));
                  return true;
                }
                return false;
              },
              deleteProperty: function(obj, prop) {
                if (typeof prop === "string") {
                  removeValue(prop);
                }
                return true;
              },
              has: function(obj, prop) { return prop in obj || prop in data; },
              ownKeys: function() { return Object.keys(data); },
              getOwnPropertyDescriptor: function(obj, prop) {
                if (Object.prototype.hasOwnProperty.call(data, prop)) {
                  return {enumerable: true, configurable: true, value: data[prop]};
                }
                return undefined;
              }
            });
          }

          try {
            Object.defineProperty(window, "localStorage", {
              value: makeStorage(snapshot, true), configurable: true
            });
          } catch (e) {}
          try {
            Object.defineProperty(window, "sessionStorage", {
              value: makeStorage(Object.create(null), false), configurable: true
            });
          } catch (e) {}

          function bytesToBase64(buffer) {
            var bytes = new Uint8Array(buffer);
            var binary = "";
            var chunk = 0x8000;
            for (var i = 0; i < bytes.length; i += chunk) {
              binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
            }
            return btoa(binary);
          }

          async function filePayload(file) {
            var buffer = await file.arrayBuffer();
            return {
              name: file.name || "RaadTeacher-file",
              mime: file.type || "application/octet-stream",
              base64: bytesToBase64(buffer)
            };
          }

          var MAX_SHARE_BYTES = 64 * 1024 * 1024;
          async function shareBlob(blob, filename) {
            if (blob.size > MAX_SHARE_BYTES) {
              post({type: "share-error", reason: "too-large"});
              return;
            }
            var extByMime = {
              "application/pdf": ".pdf",
              "image/png": ".png",
              "image/jpeg": ".jpg",
              "application/json": ".json"
            };
            var mime = String(blob.type || "").split(";")[0].trim().toLowerCase();
            var fallback = (blob instanceof File && blob.name) || "RaadTeacher-file";
            var resolvedName = filename || fallback;
            var dotIdx = resolvedName.lastIndexOf(".");
            var extPart = dotIdx > 0 ? resolvedName.slice(dotIdx + 1) : "";
            var hasExt = extPart.length >= 2 && extPart.length <= 5 && /^[a-z0-9]+$/i.test(extPart);
            if ((!hasExt || resolvedName === "RaadTeacher-file") && extByMime[mime]) {
              resolvedName = (hasExt ? resolvedName.slice(0, dotIdx) : resolvedName) + extByMime[mime];
            }
            var file = blob;
            // A download anchor may rename a File blob; respect that
            // custom filename instead of keeping the blob's own name.
            if (!(blob instanceof File) || (resolvedName && blob.name !== resolvedName)) {
              file = new File([blob], resolvedName, {
                type: blob.type || "application/octet-stream"
              });
            }
            post({type: "share-files", files: [await filePayload(file)]});
          }

          try {
            Object.defineProperty(navigator, "canShare", {
              value: function(data) { return !!(data && (data.files || data.text || data.url)); },
              configurable: true
            });
            // The promise settles only when the native share sheet
            // actually finishes: resolve on completion, AbortError
            // on user cancel (Sijilli toasts "تمت مشاركة" on resolve
            // and "ألغيت المشاركة" on AbortError, so resolving
            // early would lie). Native guarantees a result; the
            // timeout is only a backstop so it can never hang.
            var shareSeq = 0;
            var pendingShares = {};
            window.__raadShareResult = function(id, completed, aborted) {
              var pending = pendingShares[id];
              if (!pending) return;
              delete pendingShares[id];
              if (completed) {
                pending.resolve();
              } else if (aborted) {
                var err = new Error("Share canceled");
                err.name = "AbortError";
                pending.reject(err);
              } else {
                pending.reject(new Error("Share failed"));
              }
            };
            Object.defineProperty(navigator, "share", {
              value: async function(data) {
                data = data || {};
                var message;
                if (data.files && data.files.length) {
                  var totalBytes = 0;
                  for (var i = 0; i < data.files.length; i++) {
                    totalBytes += data.files[i].size || 0;
                  }
                  if (totalBytes > MAX_SHARE_BYTES) {
                    throw new Error("File too large to share");
                  }
                  var files = [];
                  for (var j = 0; j < data.files.length; j++) {
                    files.push(await filePayload(data.files[j]));
                  }
                  message = {type: "share-files", files: files};
                } else if (data.text || data.url) {
                  message = {type: "share-text", title: data.title || "", text: data.text || "", url: data.url || ""};
                } else {
                  throw new TypeError("Nothing to share");
                }
                var id = ++shareSeq;
                message.shareId = id;
                return new Promise(function(resolve, reject) {
                  pendingShares[id] = {resolve: resolve, reject: reject};
                  post(message);
                  setTimeout(function() {
                    if (pendingShares[id]) {
                      delete pendingShares[id];
                      var err = new Error("Share canceled");
                      err.name = "AbortError";
                      reject(err);
                    }
                  }, 20 * 60 * 1000);
                });
              },
              configurable: true
            });
          } catch (e) {}

          document.addEventListener("click", function(event) {
            var anchor = event.target && event.target.closest ? event.target.closest("a") : null;
            if (!anchor) return;
            var href = anchor.href || "";
            if (href.indexOf("raadteacher:") === 0) {
              // Same-page #links stay alive; anything else is blocked.
              var samePage = anchor.hash && anchor.pathname === location.pathname &&
                anchor.search === location.search;
              if (!samePage) {
                event.preventDefault();
                event.stopPropagation();
              }
              return;
            }
            var isDownload = href.indexOf("blob:") === 0 || href.indexOf("data:") === 0;
            if (!isDownload) return;
            event.preventDefault();
            event.stopPropagation();
            var filename = anchor.getAttribute("download") || "RaadTeacher-file";
            fetch(href).then(function(response) { return response.blob(); })
              .then(function(blob) { return shareBlob(blob, filename); })
              .catch(function() {
                post({type: "share-error", reason: "failed"});
              });
          }, true);

          window.print = function() { post({type: "print"}); };

          var originalOpen = window.open;
          window.open = function(url, target, features) {
            if (!url) return null;
            var text = String(url);
            if (text.indexOf("blob:") === 0 || text.indexOf("data:") === 0) {
              fetch(text).then(function(r) { return r.blob(); })
                .then(function(blob) { return shareBlob(blob, "RaadTeacher-file"); })
                .catch(function() { post({type: "share-error", reason: "failed"}); });
              return null;
            }
            post({type: "open-external", url: text});
            return null;
          };

          try {
            var clipboard = {
              writeText: async function(text) { post({type: "clipboard", text: String(text)}); },
              readText: async function() {
                var err = new Error("Clipboard read is not available");
                err.name = "NotAllowedError";
                throw err;
              }
            };
            Object.defineProperty(navigator, "clipboard", {value: clipboard, configurable: true});
          } catch (e) {}

          \(program == ProgramKind.generator.rawValue ? BridgeScript.hideInstallBanner : "")
        })();
        """
    }

    /// The generator's install banner talks about adding a link to
    /// the home screen from Safari, which is dead text inside the
    /// app itself. The preview shell hides it the same way; the
    /// program file stays untouched. A style rule rather than a DOM
    /// removal, so it holds whenever React renders the section.
    private static let hideInstallBanner = """
    try {
      var addStyle = function() {
        var parent = document.head || document.documentElement;
        if (!parent) return false;
        var style = document.createElement("style");
        style.textContent = 'section[aria-label="تثبيت البرنامج على الشاشة الرئيسية"]{display:none!important}';
        parent.appendChild(style);
        return true;
      };
      if (!addStyle()) document.addEventListener("DOMContentLoaded", addStyle);
    } catch (e) {}
    """
}
