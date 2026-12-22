import { QueryClient } from "@tanstack/react-query";

export const spaceQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      retry: 1,
    },
  },
});

export function SafeAreaTopScrim({ backgroundColor = "var(--bg)" }: { backgroundColor?: string }) {
  return (
    <div
      aria-hidden="true"
      className="no-print"
      style={{
        height: "env(safe-area-inset-top, 0px)",
        backgroundColor,
        width: "100%",
      }}
    />
  );
}

export function fileToBase64(file: File): Promise<{ dataBase64: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve({ dataBase64: comma >= 0 ? result.slice(comma + 1) : result });
    };
    reader.onerror = () => reject(reader.error ?? new Error("تعذرت قراءة الملف"));
    reader.readAsDataURL(file);
  });
}

export const ACTION_FIELDS = {
  saveHeader: {
    right1: { maxLength: 80 },
    right2: { maxLength: 80 },
    right3: { maxLength: 80 },
    title: { maxLength: 60 },
    subtitle: { maxLength: 80 },
    leftExtra: { maxLength: 80 },
    school: { maxLength: 120 },
    footerNote: { maxLength: 140 },
  },
  savePlan: {
    data: {
      school: { maxLength: 120 },
      section: { maxLength: 40 },
      lessonNo: { maxLength: 20 },
      subject: { maxLength: 40 },
      title: { maxLength: 600 },
      notes: { maxLength: 6000 },
    },
  },
} as const;
