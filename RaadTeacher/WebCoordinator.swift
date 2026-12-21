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
    /// Hidden view rendering a subframe document (student summary)
    /// for printing; retained until the print sheet finishes.
    private var printWebView: WKWebView?

    private var localPagePath: String { "/\(kind.resourceName).html" }

    /// Only these schemes may leave the app. Anything else a page asks
    /// for (shortcuts://, itms-services://, ...) is refused.
    private static let externalSchemes: Set<String> = ["http", "https", "tel", "mailto", "sms", "tg"]

    private func openExternal(_ url: URL) {
        guard let scheme = url.scheme?.lowercased(),
              Self.externalSchemes.contains(scheme) else {
            return
        }
        UIApplication.shared.open(url)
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
              webView?.url?.scheme == "raadteacher",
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
            var items: [Any] = []
            if let text = body["text"] as? String, !text.isEmpty { items.append(text) }
            if let urlText = body["url"] as? String, let url = URL(string: urlText),
               let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme) {
                items.append(url)
            }
            if !items.isEmpty { store?.share(items: items) }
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
            }
        default:
            break
        }
    }

    private func shareFiles(from body: [String: Any]) {
        guard let files = body["files"] as? [[String: Any]], !files.isEmpty else { return }
        // The programs share one small PDF/JSON at a time. Refuse
        // absurd payloads instead of decoding them into memory whole.
        let totalBase64 = files.reduce(0) { $0 + (($1["base64"] as? String)?.count ?? 0) }
        guard files.count <= 20, totalBase64 <= 96 * 1024 * 1024 else {
            store?.showAlert(title: "تعذرت المشاركة", message: "الملف كبير جدًا للمشاركة من هنا.")
            return
        }
        if files.count == 1,
           let name = files[0]["name"] as? String,
           let base64 = files[0]["base64"] as? String,
           let data = Data(base64Encoded: base64) {
            store?.shareFile(data: data, filename: name)
            return
        }

        var urls: [URL] = []
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("RaadTeacherShares", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        for file in files {
            guard let name = file["name"] as? String,
                  let base64 = file["base64"] as? String,
                  let data = Data(base64Encoded: base64) else { continue }
            var url = directory.appendingPathComponent(AppStore.safeFilename(name))
            var counter = 2
            while FileManager.default.fileExists(atPath: url.path) {
                let base = (AppStore.safeFilename(name) as NSString).deletingPathExtension
                let ext = (AppStore.safeFilename(name) as NSString).pathExtension
                let renamed = ext.isEmpty ? "\(base)-\(counter)" : "\(base)-\(counter).\(ext)"
                url = directory.appendingPathComponent(renamed)
                counter += 1
            }
            if (try? data.write(to: url, options: .atomic)) != nil {
                urls.append(url)
            }
        }
        if !urls.isEmpty {
            store?.share(items: urls)
        } else {
            // Never fail silently: the user tapped share and must
            // know nothing was shared.
            store?.showAlert(title: "تعذرت المشاركة", message: "لم يتم تجهيز الملف للمشاركة.")
        }
    }

    private func printMainPage() {
        guard let webView else { return }
        presentPrint(formatter: webView.viewPrintFormatter()) { _ in }
    }

    private func printSubframeHTML(_ html: String) {
        guard printWebView == nil else { return }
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
        hidden.loadHTMLString("<!doctype html>\n" + html, baseURL: nil)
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
            // document is the program's own summary sheet.
            decisionHandler(.allow)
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
                let fragmentOnly = current != nil
                    && current!.scheme == url.scheme
                    && current!.path == url.path
                    && current!.query == url.query
                    && current!.fragment != url.fragment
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
           webView.url?.scheme == "raadteacher", webView.url?.path == localPagePath {
            hasCommittedLocalPage = true
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === printWebView else { return }
        presentPrint(formatter: webView.viewPrintFormatter()) { [weak self] _ in
            self?.printWebView = nil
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
        store?.share(items: [url])
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloadDestinations.removeValue(forKey: ObjectIdentifier(download))
        store?.showAlert(title: "تعذر التنزيل", message: error.localizedDescription)
    }

    // MARK: - Web UI

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url, url.scheme != "raadteacher" {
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
        // Presenting on top of another alert is refused by UIKit
        // and the completion handler would never run, hanging the
        // page's JavaScript forever; complete immediately instead.
        // (topViewController already walks to the topmost presented
        // controller, so its presentedViewController is always nil.)
        guard let presenter = AppStore.topViewController(),
              !(presenter is UIAlertController) else {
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
              !(presenter is UIAlertController) else {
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
              !(presenter is UIAlertController) else {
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

    static func make(program: String, snapshotBase64: String) -> String {
        return """
        (function() {
          if (window.__raadTeacherBridgeInstalled) return;
          window.__raadTeacherBridgeInstalled = true;
          var program = "\(program)";
          // Base64 + JSON.parse, never an object literal: a stored
          // key like "__proto__" must survive as data, and snapshot
          // text can never break out into script.
          var snapshot = {};
          try {
            var raw = atob("\(snapshotBase64)");
            var bytes = new Uint8Array(raw.length);
            for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
            snapshot = JSON.parse(new TextDecoder("utf-8").decode(bytes));
          } catch (e) { snapshot = {}; }
          // Null-prototype store so "__proto__" and friends are
          // ordinary keys, exactly as in real localStorage.
          snapshot = Object.assign(Object.create(null), snapshot);
          function post(message) {
            try { window.webkit.messageHandlers.raadBridge.postMessage(message); } catch (e) {}
          }

          function makeStorage(data, persistent) {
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
                key = String(key); value = String(value);
                data[key] = value;
                if (persistent) post({type: "storage-set", key: key, value: value});
              },
              removeItem: function(key) {
                key = String(key);
                delete data[key];
                if (persistent) post({type: "storage-remove", key: key});
              },
              clear: function() {
                Object.keys(data).forEach(function(key) { delete data[key]; });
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
                  data[prop] = String(value);
                  if (persistent) post({type: "storage-set", key: prop, value: String(value)});
                  return true;
                }
                return false;
              },
              deleteProperty: function(obj, prop) {
                if (typeof prop === "string") {
                  delete data[prop];
                  if (persistent) post({type: "storage-remove", key: prop});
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

          async function shareBlob(blob, filename) {
            var file = blob;
            if (!(blob instanceof File)) {
              file = new File([blob], filename || "RaadTeacher-file", {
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
            Object.defineProperty(navigator, "share", {
              value: async function(data) {
                data = data || {};
                if (data.files && data.files.length) {
                  var files = [];
                  for (var i = 0; i < data.files.length; i++) {
                    files.push(await filePayload(data.files[i]));
                  }
                  post({type: "share-files", files: files});
                } else {
                  post({type: "share-text", title: data.title || "", text: data.text || "", url: data.url || ""});
                }
              },
              configurable: true
            });
          } catch (e) {}

          document.addEventListener("click", function(event) {
            var anchor = event.target && event.target.closest ? event.target.closest("a") : null;
            if (!anchor) return;
            var href = anchor.href || "";
            if (href.indexOf("raadteacher:") === 0) {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            var isDownload = anchor.hasAttribute("download") ||
              href.indexOf("blob:") === 0 || href.indexOf("data:") === 0;
            if (!isDownload) return;
            event.preventDefault();
            event.stopPropagation();
            var filename = anchor.getAttribute("download") || "RaadTeacher-file";
            fetch(href).then(function(response) { return response.blob(); })
              .then(function(blob) { return shareBlob(blob, filename); })
              .catch(function() {
                post({type: "share-text", text: href, url: href});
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
                .catch(function() {});
              return null;
            }
            post({type: "open-external", url: text});
            return null;
          };

          try {
            var clipboard = {
              writeText: async function(text) { post({type: "clipboard", text: String(text)}); },
              readText: async function() { return ""; }
            };
            Object.defineProperty(navigator, "clipboard", {value: clipboard, configurable: true});
          } catch (e) {}
        })();
        """
    }
}
