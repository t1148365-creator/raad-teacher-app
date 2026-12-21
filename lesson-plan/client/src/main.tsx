import { spaceQueryClient } from "@hatch/space-sdk/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

// خطوط عربية بلا حجب: الواجهة تطلع فورًا بخط النظام وتتبدّل
// الخطوط من توصل، بدل صفحة بيضاء تنتظر خادم خطوط على شبكة بطيئة.
for (const [rel, href] of [
  ["preconnect", "https://fonts.googleapis.com"],
  ["preconnect", "https://fonts.gstatic.com"],
  ["stylesheet", "https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap"],
] as const) {
  const l = document.createElement("link");
  l.rel = rel; l.href = href;
  if (href.includes("gstatic")) l.crossOrigin = "anonymous";
  document.head.appendChild(l);
}

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// If you edit this file: keep `<QueryClientProvider client={spaceQueryClient}>`
// wrapping the app (every space shares the SDK's QueryClient), and keep
// BOTH the `hatch-space-root` class AND the `data-hatch-space-root`
// attribute on the outer div. The SDK styles select on
// `.hatch-space-root[data-hatch-space-root]` to apply mobile safe-area
// insets (notches, gesture bars, etc.), correct viewport sizing, and the
// hosting header/chrome offsets — dropping either breaks layout silently.
document.getElementById("boot")?.remove();
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={spaceQueryClient}>
      <div className="hatch-space-root" data-hatch-space-root>
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
