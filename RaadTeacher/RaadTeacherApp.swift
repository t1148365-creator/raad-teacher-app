import SwiftUI
import UIKit
import UniformTypeIdentifiers
import WebKit

@main
struct RaadTeacherApp: App {
    @StateObject private var store = AppStore()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(store)
                .environment(\.layoutDirection, .rightToLeft)
        }
    }
}

enum ProgramKind: String, CaseIterable, Identifiable {
    case sijilli
    case generator

    var id: String { rawValue }

    var title: String {
        switch self {
        case .sijilli: return "سجلّي"
        case .generator: return "مولّد الأسئلة"
        }
    }

    var subtitle: String {
        switch self {
        case .sijilli: return "درجات الطلاب للصفوف الستة"
        case .generator: return "أسئلة الأحياء والحلول للطباعة"
        }
    }

    var symbol: String {
        switch self {
        case .sijilli: return "list.clipboard.fill"
        case .generator: return "doc.text.fill"
        }
    }

    var resourceName: String {
        switch self {
        case .sijilli: return "sijilli"
        case .generator: return "generator"
        }
    }
}

struct ShareItem: Identifiable {
    let id = UUID()
    let items: [Any]
    let completion: ShareCompletionBox
    /// Removes this share's temporary folder; run only when the
    /// sheet really finishes, never from the watchdog.
    var cleanup: (() -> Void)? = nil
}

/// Settles a share exactly once: the sheet finishing, a refusal, or
/// the watchdog, whichever comes first. Arguments are
/// (completed, abortedByUser).
final class ShareCompletionBox {
    private var done = false
    var isDone: Bool { done }
    private let handler: ((Bool, Bool) -> Void)?

    init(handler: ((Bool, Bool) -> Void)?) {
        self.handler = handler
    }

    func call(completed: Bool, aborted: Bool) {
        guard !done else { return }
        done = true
        handler?(completed, aborted)
    }
}

struct ActivityView: UIViewControllerRepresentable {
    let item: ShareItem

    func makeUIViewController(context: Context) -> UIActivityViewController {
        let controller = UIActivityViewController(
            activityItems: item.items,
            applicationActivities: nil
        )
        let box = item.completion
        let cleanup = item.cleanup
        controller.completionWithItemsHandler = { _, completed, _, error in
            DispatchQueue.main.async {
                box.call(
                    completed: completed && error == nil,
                    aborted: !completed && error == nil
                )
                cleanup?()
            }
        }
        return controller
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

struct ContentView: View {
    @EnvironmentObject private var store: AppStore
    @State private var selected: ProgramKind?
    @State private var importingBackup = false
    @State private var message: String?

    var body: some View {
        Group {
            if let selected {
                VStack(spacing: 0) {
                    HStack(spacing: 12) {
                        Button {
                            self.selected = nil
                        } label: {
                            Label("الرئيسية", systemImage: "house.fill")
                                .font(.headline)
                        }
                        .buttonStyle(.borderedProminent)

                        Text(selected.title)
                            .font(.headline)
                        Spacer()
                        Text("1.0.9")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(.bar)

                    ProgramWebView(kind: selected)
                        .id("\(selected.rawValue)-\(store.reloadToken)")
                }
            } else {
                home
            }
        }
        .onChange(of: selected) { _, newValue in
            store.activeKind = newValue
        }
        .sheet(item: $store.shareItem, onDismiss: {
            store.handleShareSheetDismissed()
        }) { item in
            ActivityView(item: item)
        }
        .fileImporter(
            isPresented: $importingBackup,
            allowedContentTypes: [.json],
            allowsMultipleSelection: false
        ) { result in
            switch result {
            case .success(let urls):
                guard let url = urls.first else { return }
                Task {
                    do {
                        try await store.importBackup(from: url)
                        message = "استُوردت النسخة الاحتياطية بنجاح."
                    } catch {
                        message = "تعذر استيراد النسخة الاحتياطية: \(error.localizedDescription)"
                    }
                }
            case .failure(let error):
                let nsError = error as NSError
                if !(nsError.domain == NSCocoaErrorDomain
                     && nsError.code == NSUserCancelledError) {
                    message = "تعذر اختيار الملف: \(error.localizedDescription)"
                }
            }
        }
        .alert("RaadTeacher", isPresented: Binding(
            get: { message != nil },
            set: { if !$0 { message = nil } }
        )) {
            Button("حسنًا", role: .cancel) { message = nil }
        } message: {
            Text(message ?? "")
        }
    }

    private var home: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 22) {
                    VStack(spacing: 8) {
                        Image(systemName: "book.pages.fill")
                            .font(.system(size: 54))
                            .foregroundStyle(Color(red: 0.05, green: 0.43, blue: 0.39))
                        Text("برامج الأستاذ raad")
                            .font(.largeTitle.bold())
                        Text("اختر البرنامج الذي تريد الدخول إليه")
                            .foregroundStyle(.secondary)
                        Text("الإصدار 1.0.9")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.top, 28)

                    ForEach(ProgramKind.allCases) { kind in
                        Button {
                            selected = kind
                        } label: {
                            HStack(spacing: 16) {
                                Image(systemName: kind.symbol)
                                    .font(.system(size: 34))
                                    .frame(width: 58, height: 58)
                                    .background(Color(red: 0.05, green: 0.43, blue: 0.39).opacity(0.12))
                                    .clipShape(RoundedRectangle(cornerRadius: 16))
                                VStack(alignment: .leading, spacing: 5) {
                                    Text(kind.title)
                                        .font(.title2.bold())
                                    Text(kind.subtitle)
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                Image(systemName: "chevron.left")
                                    .foregroundStyle(.secondary)
                            }
                            .padding(20)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(.background)
                            .clipShape(RoundedRectangle(cornerRadius: 22))
                            .overlay(
                                RoundedRectangle(cornerRadius: 22)
                                    .stroke(Color.secondary.opacity(0.18))
                            )
                            .shadow(color: .black.opacity(0.06), radius: 10, y: 4)
                        }
                        .buttonStyle(.plain)
                    }

                    VStack(spacing: 12) {
                        Text("النسخة الاحتياطية")
                            .font(.headline)
                        Text("صدّر نسخة واحدة لبيانات البرنامجين واحفظها في الملفات، حتى تبقى بياناتك محفوظة لو انتهى تصريح التطبيق.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                        HStack(spacing: 12) {
                            Button {
                                store.exportBackup()
                            } label: {
                                Label("تصدير نسخة", systemImage: "square.and.arrow.up")
                                    .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.borderedProminent)
                            .disabled(store.exportInFlight || store.importInFlight)

                            Button {
                                importingBackup = true
                            } label: {
                                Label("استيراد نسخة", systemImage: "square.and.arrow.down")
                                    .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.bordered)
                            .disabled(store.exportInFlight || store.importInFlight)
                        }
                    }
                    .padding(18)
                    .background(Color.secondary.opacity(0.07))
                    .clipShape(RoundedRectangle(cornerRadius: 20))
                }
                .padding(20)
            }
            .navigationTitle("RaadTeacher")
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}
