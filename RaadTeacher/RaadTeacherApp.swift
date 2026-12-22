import SwiftUI
import UIKit
import UniformTypeIdentifiers
import WebKit

/// Single source for the version labels shown in the shell, so the
/// home screen and the program bar can never disagree. The app
/// version must match MARKETING_VERSION in project.yml; each
/// program carries its own version, shown next to its own name.
enum AppVersion {
    static let app = "1.0.14"
}

extension Color {
    /// Brand teal that stays readable on both light and dark
    /// backgrounds (the fixed light-mode teal was too dark on a
    /// dark home screen).
    static let raadBrand = Color(UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.36, green: 0.85, blue: 0.78, alpha: 1)
            : UIColor(red: 0.05, green: 0.43, blue: 0.39, alpha: 1)
    })
}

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
    case lessonPlan = "lesson-plan"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .sijilli: return "سجلّي"
        case .generator: return "مولّد الأسئلة"
        case .lessonPlan: return "الخطة اليومية"
        }
    }

    /// Each program's own version, always shown with its name so
    /// it is never confused with the app version.
    var version: String {
        switch self {
        case .sijilli: return "1.2.2"
        case .generator: return "1.3.4"
        case .lessonPlan: return "1.8.4"
        }
    }

    var subtitle: String {
        switch self {
        case .sijilli: return "درجات الطلاب للصفوف الستة"
        case .generator: return "أسئلة الأحياء والحلول للطباعة"
        case .lessonPlan: return "خطط دروس الأحياء اليومية والسنوية"
        }
    }

    var symbol: String {
        switch self {
        case .sijilli: return "list.clipboard.fill"
        case .generator: return "doc.text.fill"
        case .lessonPlan: return "doc.richtext.fill"
        }
    }

    var resourceName: String {
        switch self {
        case .sijilli: return "sijilli"
        case .generator: return "generator"
        case .lessonPlan: return "lesson-plan"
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
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var selected: ProgramKind?
    @State private var importingBackup = false
    @State private var confirmingClearPublishKey = false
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
                                .frame(minHeight: 44)
                        }
                        .buttonStyle(.borderedProminent)

                        Text("\(selected.title) \(selected.version)")
                            .font(.headline)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Spacer()
                        Text("التطبيق \(AppVersion.app)")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(Color.primary.opacity(0.8))
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(.bar)

                    // A save failure stays visible here (not only
                    // in a one-time alert) for as long as it lasts,
                    // so grades are never typed into a broken save
                    // unnoticed. It clears itself on the next
                    // successful save.
                    if let failure = store.saveFailureMessage {
                        saveFailureBanner(failure)
                    }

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
                            .foregroundStyle(Color.raadBrand)
                            .accessibilityHidden(true)
                        Text("برامج الأستاذ raad")
                            .font(.largeTitle.bold())
                            .multilineTextAlignment(.center)
                        Text("اختر البرنامج الذي تريد الدخول إليه")
                            .foregroundStyle(Color.primary.opacity(0.8))
                            .multilineTextAlignment(.center)
                        Text("التطبيق \(AppVersion.app)")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Color.primary.opacity(0.85))
                    }
                    .padding(.top, 28)

                    if let failure = store.saveFailureMessage {
                        saveFailureBanner(failure)
                            .clipShape(RoundedRectangle(cornerRadius: 16))
                    }

                    ForEach(ProgramKind.allCases) { kind in
                        Button {
                            selected = kind
                        } label: {
                            HStack(spacing: 16) {
                                Image(systemName: kind.symbol)
                                    .font(.system(size: 34))
                                    .foregroundStyle(Color.raadBrand)
                                    .frame(width: 58, height: 58)
                                    .background(Color.raadBrand.opacity(0.14))
                                    .clipShape(RoundedRectangle(cornerRadius: 16))
                                    .accessibilityHidden(true)
                                VStack(alignment: .leading, spacing: 5) {
                                    HStack(spacing: 8) {
                                        Text(kind.title)
                                            .font(.title2.bold())
                                        Text(kind.version)
                                            .font(.subheadline.weight(.semibold))
                                            .foregroundStyle(Color.raadBrand)
                                    }
                                    Text(kind.subtitle)
                                        .foregroundStyle(Color.primary.opacity(0.8))
                                        .multilineTextAlignment(.leading)
                                }
                                Spacer()
                                Image(systemName: "chevron.left")
                                    .foregroundStyle(Color.primary.opacity(0.6))
                                    .accessibilityHidden(true)
                            }
                            .padding(20)
                            .frame(maxWidth: .infinity, minHeight: 88, alignment: .leading)
                            .background(Color(uiColor: .secondarySystemBackground))
                            .clipShape(RoundedRectangle(cornerRadius: 22))
                            .overlay(
                                RoundedRectangle(cornerRadius: 22)
                                    .stroke(Color.primary.opacity(0.25))
                            )
                            .shadow(color: .black.opacity(0.06), radius: 10, y: 4)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(kind.title) \(kind.version)، \(kind.subtitle)")
                        .accessibilityHint("يفتح البرنامج")
                    }

                    // Publish-token status only: the value itself
                    // is never shown here, and it never enters a
                    // backup file (AppStore strips it). Clearing
                    // is raad's own tap, with a confirmation so it
                    // cannot happen by accident.
                    VStack(spacing: 12) {
                        Text("رمز نشر تيليغرام")
                            .font(.headline)
                        HStack(spacing: 8) {
                            Image(systemName: store.publishKeySaved
                                  ? "checkmark.shield.fill"
                                  : "exclamationmark.shield.fill")
                                .foregroundStyle(store.publishKeySaved
                                                 ? Color.raadBrand
                                                 : Color.orange)
                                .accessibilityHidden(true)
                            Text(store.publishKeySaved
                                 ? "محفوظ على هذا الجهاز"
                                 : "غير محفوظ")
                                .font(.body.weight(.semibold))
                        }
                        .accessibilityElement(children: .combine)
                        .accessibilityLabel(store.publishKeySaved
                                            ? "رمز نشر تيليغرام محفوظ على هذا الجهاز"
                                            : "رمز نشر تيليغرام غير محفوظ")
                        Text("لا يظهر الرمز هنا ولا يدخل النسخ الاحتياطية. يُدخل مرة واحدة عند النشر من سجلّي أو مولّد الأسئلة، فيعمل في الاثنين ويبقى محفوظًا بعد استيراد نسخة احتياطية.")
                            .font(.subheadline)
                            .foregroundStyle(Color.primary.opacity(0.8))
                            .multilineTextAlignment(.center)
                        Button(role: .destructive) {
                            confirmingClearPublishKey = true
                        } label: {
                            Label("مسح الرمز", systemImage: "trash")
                                .font(.body.weight(.semibold))
                                .frame(maxWidth: .infinity, minHeight: 48)
                        }
                        .buttonStyle(.bordered)
                        .disabled(!store.publishKeySaved
                                  || store.exportInFlight
                                  || store.importInFlight)
                    }
                    .padding(18)
                    .background(Color(uiColor: .secondarySystemBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 20))
                    .overlay(
                        RoundedRectangle(cornerRadius: 20)
                            .stroke(Color.primary.opacity(0.18))
                    )

                    VStack(spacing: 12) {
                        Text("النسخة الاحتياطية")
                            .font(.headline)
                        Text("صدّر نسخة واحدة لبيانات البرامج الثلاثة واحفظها في الملفات، حتى تبقى بياناتك محفوظة لو انتهى تصريح التطبيق.")
                            .font(.subheadline)
                            .foregroundStyle(Color.primary.opacity(0.8))
                            .multilineTextAlignment(.center)
                        if store.exportInFlight || store.importInFlight {
                            HStack(spacing: 10) {
                                ProgressView()
                                Text(store.importInFlight
                                     ? "جاري استيراد النسخة…"
                                     : "جاري تجهيز النسخة…")
                                    .font(.subheadline.weight(.semibold))
                            }
                            .accessibilityElement(children: .combine)
                        }
                        // Side by side normally; stacked at
                        // accessibility text sizes so neither label
                        // is squeezed. 52pt targets throughout.
                        if dynamicTypeSize.isAccessibilitySize {
                            VStack(spacing: 12) { backupButtons }
                        } else {
                            HStack(spacing: 12) { backupButtons }
                        }
                    }
                    .padding(18)
                    .background(Color(uiColor: .secondarySystemBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 20))
                    .overlay(
                        RoundedRectangle(cornerRadius: 20)
                            .stroke(Color.primary.opacity(0.18))
                    )
                }
                .padding(20)
            }
            .navigationTitle("RaadTeacher")
            .navigationBarTitleDisplayMode(.inline)
            .confirmationDialog(
                "مسح رمز نشر تيليغرام؟",
                isPresented: $confirmingClearPublishKey,
                titleVisibility: .visible
            ) {
                Button("مسح الرمز", role: .destructive) {
                    let saved = store.clearPublishKey()
                    // Let the dialog finish dismissing before the
                    // result alert, or SwiftUI can drop the alert.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                        message = saved
                            ? "مُسح رمز نشر تيليغرام من هذا الجهاز."
                            : "مُسح الرمز من الجلسة لكن تعذر حفظ المسح؛ حرّر مساحة في الهاتف ثم امسحه من جديد حتى لا يعود بعد إغلاق التطبيق."
                    }
                }
                Button("إلغاء", role: .cancel) {}
            } message: {
                Text("سيُطلب إدخال الرمز من جديد عند النشر من سجلّي أو مولّد الأسئلة. بيانات البرامج لا تتأثر.")
            }
        }
    }

    @ViewBuilder
    private var backupButtons: some View {
        Button {
            store.exportBackup()
        } label: {
            Label("تصدير نسخة", systemImage: "square.and.arrow.up")
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity, minHeight: 52)
        }
        .buttonStyle(.borderedProminent)
        .disabled(store.exportInFlight || store.importInFlight)

        Button {
            importingBackup = true
        } label: {
            Label("استيراد نسخة", systemImage: "square.and.arrow.down")
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity, minHeight: 52)
        }
        .buttonStyle(.bordered)
        .disabled(store.exportInFlight || store.importInFlight)
    }

    private func saveFailureBanner(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(Color.orange)
                .accessibilityHidden(true)
            Text(text)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Color.primary)
                .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.orange.opacity(0.18))
        .overlay(
            Rectangle().stroke(Color.orange.opacity(0.55))
        )
        .accessibilityElement(children: .combine)
        .accessibilityLabel(text)
    }
}
