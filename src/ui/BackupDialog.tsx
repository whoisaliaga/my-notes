"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { exportBackup, importBackup } from "@/data/backup";
import { getDb } from "@/data/db";
import { isPkmsError } from "@/domain/errors";
import { useWorkspace } from "@/state/workspace";
import { downloadBlob } from "./download";

export function BackupDialog() {
  const setDialog = useWorkspace((s) => s.setDialog);
  const notify = useWorkspace((s) => s.notify);
  const init = useWorkspace((s) => s.init);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"replace" | "merge">("replace");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setDialog(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setDialog]);

  const doExport = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const archive = await exportBackup(getDb());
      const blob = new Blob([JSON.stringify(archive, null, 2)], { type: "application/json" });
      downloadBlob(blob, `my-notes-backup-${new Date().toISOString().slice(0, 10)}.json`);
      notify("success", "Backup downloaded (contains all content; keep it private)");
    } catch (err) {
      setError(isPkmsError(err) ? err.message : "Could not export backup");
    } finally {
      setBusy(false);
    }
  };

  const doImport = async (file: File): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const text = await file.text();
      const json: unknown = JSON.parse(text);
      const report = await importBackup(getDb(), json, { mode });
      await init();
      notify(
        "success",
        `Restored ${report.notebooks} notebooks, ${report.items} items, ${report.docs} pages, ${report.assets} files`,
      );
      setDialog(null);
    } catch (err) {
      setError(isPkmsError(err) ? err.message : err instanceof SyntaxError ? "The file is not valid JSON" : "Restore failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation">
      <div role="dialog" aria-modal="true" aria-label="Backup and restore" className="w-full max-w-md rounded-xl border border-app bg-panel p-5 shadow-pop">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Backup & restore</h2>
          <button type="button" aria-label="Close" className="rounded p-1 hover:bg-hover" onClick={() => setDialog(null)}>
            <X size={16} />
          </button>
        </div>

        <section className="mt-4">
          <h3 className="text-sm font-medium">Export a full backup</h3>
          <p className="mt-1 text-xs text-muted">
            One JSON file with every notebook, page, template and attached file. It contains your content in plain
            form — store it somewhere safe.
          </p>
          <button
            type="button"
            disabled={busy}
            className="mt-2 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-on-accent disabled:opacity-50"
            onClick={() => void doExport()}
          >
            Download backup
          </button>
        </section>

        <section className="mt-5 border-t border-app pt-4">
          <h3 className="text-sm font-medium">Restore from a backup</h3>
          <fieldset className="mt-2 flex gap-4 text-sm">
            <label className="flex items-center gap-1.5">
              <input type="radio" name="restore-mode" checked={mode === "replace"} onChange={() => setMode("replace")} />
              Replace library
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="restore-mode" checked={mode === "merge"} onChange={() => setMode("merge")} />
              Merge (keep existing)
            </label>
          </fieldset>
          <input
            type="file"
            accept="application/json,.json"
            aria-label="Backup file"
            className="mt-2 text-xs"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void doImport(file);
              event.target.value = "";
            }}
          />
          {mode === "replace" ? (
            <p className="mt-1 text-xs text-[color:var(--warning)]">Replace removes your current library on this device.</p>
          ) : null}
        </section>

        {error ? (
          <p role="alert" className="mt-3 rounded border border-[color:var(--danger)] px-2 py-1.5 text-xs text-[color:var(--danger)]">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
