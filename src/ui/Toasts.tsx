"use client";

import { X } from "lucide-react";
import { useWorkspace } from "@/state/workspace";

export function Toasts() {
  const toasts = useWorkspace((s) => s.toasts);
  const dismissToast = useWorkspace((s) => s.dismissToast);
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex items-start gap-2 rounded-lg border bg-panel px-3 py-2 text-xs shadow-pop ${
            t.kind === "error"
              ? "border-[color:var(--danger)]"
              : t.kind === "success"
                ? "border-[color:var(--success)]"
                : "border-app"
          }`}
        >
          <span className="min-w-0 flex-1">{t.message}</span>
          <button type="button" aria-label="Dismiss notification" className="rounded p-0.5 text-muted hover:bg-hover" onClick={() => dismissToast(t.id)}>
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
