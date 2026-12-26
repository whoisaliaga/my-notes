"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { getRepository } from "@/data/clientRepos";
import { childrenOf } from "@/domain/tree";
import type { Item } from "@/domain/types";
import { useSync } from "@/state/sync";
import { useWorkspace } from "@/state/workspace";
import { BackupDialog } from "./BackupDialog";
import { ConflictDialog } from "./ConflictDialog";
import { ExportDialog } from "./ExportDialog";
import { GraphDialog } from "./GraphDialog";
import { HistoryDialog } from "./HistoryDialog";
import { ImportDialog } from "./ImportDialog";

export function DialogShell({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`thin-scroll max-h-[90vh] w-full ${wide ? "max-w-3xl" : "max-w-md"} overflow-y-auto rounded-xl border border-app bg-panel p-5 shadow-pop`}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button type="button" aria-label="Close" className="rounded p-1 hover:bg-hover" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ConfirmDialog({
  title,
  message,
  confirmLabel,
  destructive,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <DialogShell title={title} onClose={onClose}>
      <p className="mt-3 text-sm text-muted">{message}</p>
      {error ? (
        <p role="alert" className="mt-2 text-xs text-[color:var(--danger)]">
          {error}
        </p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" autoFocus className="rounded-md border border-app px-3 py-1.5 text-sm hover:bg-hover" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          className={`rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${
            destructive ? "bg-[color:var(--danger)] text-white hover:opacity-90" : "btn-primary"
          }`}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onConfirm();
              onClose();
            } catch (err) {
              setError(err instanceof Error ? err.message : "Action failed");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Working…" : confirmLabel}
        </button>
      </div>
    </DialogShell>
  );
}

function MoveDialog({ itemId }: { itemId: string }) {
  const notebooks = useWorkspace((s) => s.notebooks);
  const items = useWorkspace((s) => s.items);
  const moveItem = useWorkspace((s) => s.moveItem);
  const setDialog = useWorkspace((s) => s.setDialog);
  const notify = useWorkspace((s) => s.notify);
  const item = items.find((i) => i.id === itemId);
  const [targetNotebookId, setTargetNotebookId] = useState(item?.notebookId ?? "");
  const [targetParentId, setTargetParentId] = useState<string>("");
  const [targetItems, setTargetItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!targetNotebookId) return;
    void (async () => {
      if (targetNotebookId === item?.notebookId) {
        setTargetItems(items.filter((i) => i.trashedAt === null));
        return;
      }
      const rows = await getRepository().listItems(targetNotebookId);
      setTargetItems(rows);
    })();
  }, [targetNotebookId, item?.notebookId, items]);

  if (!item) return null;
  const chapters = childrenOf(
    targetItems.filter((i) => i.trashedAt === null && i.archivedAt === null),
    targetNotebookId,
    null,
  ).filter((i) => i.kind === "chapter");
  const flatChapters = (parentId: string | null, depth: number): { item: Item; depth: number }[] => {
    const out: { item: Item; depth: number }[] = [];
    for (const ch of chapters.filter((c) => (c.parentId ?? null) === parentId)) {
      out.push({ item: ch, depth });
      out.push(...flatChapters(ch.id, depth + 1));
    }
    return out;
  };
  void flatChapters;

  const submit = async (): Promise<void> => {
    setBusy(true);
    try {
      const parentId = targetParentId || null;
      const siblings = targetItems.filter(
        (i) => i.trashedAt === null && (i.parentId ?? null) === parentId && i.id !== item.id,
      );
      await moveItem(item.id, { notebookId: targetNotebookId, parentId, index: siblings.length });
      setDialog(null);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Move failed");
    } finally {
      setBusy(false);
    }
  };

  const orderedChapters = (() => {
    const live = targetItems.filter((i) => i.trashedAt === null && i.archivedAt === null);
    const out: { item: Item; depth: number }[] = [];
    const walk = (parentId: string | null, depth: number): void => {
      for (const ch of childrenOf(live, targetNotebookId, parentId)) {
        if (ch.kind !== "chapter") continue;
        out.push({ item: ch, depth });
        walk(ch.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  })();

  return (
    <DialogShell title={`Move "${item.title}"`} onClose={() => setDialog(null)}>
      <div className="mt-4 space-y-3">
        <div>
          <label className="block text-xs font-medium text-muted" htmlFor="move-nb">
            Notebook
          </label>
          <select
            id="move-nb"
            className="mt-1 w-full rounded-md border border-app bg-app px-2 py-1.5 text-sm"
            value={targetNotebookId}
            onChange={(e) => {
              setTargetNotebookId(e.target.value);
              setTargetParentId("");
            }}
          >
            {notebooks
              .filter((n) => n.trashedAt === null && n.archivedAt === null)
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-muted" htmlFor="move-parent">
            Destination
          </label>
          <select
            id="move-parent"
            className="mt-1 w-full rounded-md border border-app bg-app px-2 py-1.5 text-sm"
            value={targetParentId}
            onChange={(e) => setTargetParentId(e.target.value)}
          >
            <option value="">Notebook root</option>
            {orderedChapters
              .filter((c) => c.item.id !== item.id)
              .map((c) => (
                <option key={c.item.id} value={c.item.id}>
                  {"— ".repeat(c.depth)}
                  {c.item.title}
                </option>
              ))}
          </select>
          {item.kind === "page" && orderedChapters.length === 0 ? (
            <p className="mt-1 text-xs text-muted">No chapters in this notebook yet; the page goes to the root.</p>
          ) : null}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="rounded-md border border-app px-3 py-1.5 text-sm hover:bg-hover" onClick={() => setDialog(null)}>
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            className="btn-primary rounded-md px-3 py-1.5 text-sm font-medium"
            onClick={() => void submit()}
          >
            {busy ? "Moving…" : "Move"}
          </button>
        </div>
      </div>
    </DialogShell>
  );
}

function TemplatesDialog() {
  const templates = useWorkspace((s) => s.templates);
  const items = useWorkspace((s) => s.items);
  const selectedNotebookId = useWorkspace((s) => s.selectedNotebookId);
  const selectedItemId = useWorkspace((s) => s.selectedItemId);
  const doc = useWorkspace((s) => s.doc);
  const saveAsTemplate = useWorkspace((s) => s.saveAsTemplate);
  const deleteTemplate = useWorkspace((s) => s.deleteTemplate);
  const createPageFromTemplate = useWorkspace((s) => s.createPageFromTemplate);
  const setDialog = useWorkspace((s) => s.setDialog);
  const notify = useWorkspace((s) => s.notify);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const selectedItem = items.find((i) => i.id === selectedItemId);
  const parentId =
    selectedItem?.kind === "chapter" ? selectedItem.id : (selectedItem?.parentId ?? null);

  const save = async (): Promise<void> => {
    if (!name.trim() || !doc) return;
    setBusy(true);
    try {
      await saveAsTemplate(name.trim());
      setName("");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Could not save template");
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell title="Templates" onClose={() => setDialog(null)}>
      <div className="mt-4 space-y-4">
        {selectedNotebookId && doc ? (
          <div>
            <label className="block text-xs font-medium text-muted" htmlFor="tpl-name">
              Save current page as template
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="tpl-name"
                className="min-w-0 flex-1 rounded-md border border-app bg-app px-2 py-1.5 text-sm"
                placeholder="Lab report"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button
                type="button"
                disabled={!name.trim() || busy}
                className="btn-primary rounded-md px-3 py-1.5 text-sm font-medium"
                onClick={() => void save()}
              >
                Save
              </button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted">Open a page to save it as a template.</p>
        )}

        <div>
          <h3 className="text-xs font-medium text-muted">Your templates</h3>
          {templates.length === 0 ? (
            <p className="mt-1 text-sm text-muted">No templates yet.</p>
          ) : (
            <ul className="mt-1 list-none space-y-1 p-0">
              {templates.map((tpl) => (
                <li key={tpl.id} className="flex items-center gap-2 rounded border border-app px-2 py-1.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">{tpl.name}</span>
                  <button
                    type="button"
                    className="rounded border border-app px-2 py-0.5 text-xs hover:bg-hover"
                    onClick={() => {
                      void createPageFromTemplate(tpl.id, parentId);
                      setDialog(null);
                    }}
                  >
                    New page
                  </button>
                  <button
                    type="button"
                    className="rounded px-2 py-0.5 text-xs text-[color:var(--danger)] hover:bg-hover"
                    onClick={() => void deleteTemplate(tpl.id)}
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </DialogShell>
  );
}

export function DialogHost() {
  const dialog = useWorkspace((s) => s.dialog);
  const setDialog = useWorkspace((s) => s.setDialog);
  if (!dialog) return null;
  if (dialog.kind === "confirm") {
    return (
      <ConfirmDialog
        title={dialog.title}
        message={dialog.message}
        confirmLabel={dialog.confirmLabel}
        destructive={dialog.destructive}
        onConfirm={dialog.action}
        onClose={() => setDialog(null)}
      />
    );
  }
  if (dialog.kind === "move") return <MoveDialog itemId={dialog.itemId} />;
  if (dialog.kind === "templates") return <TemplatesDialog />;
  if (dialog.kind === "backup") return <BackupDialog />;
  if (dialog.kind === "conflicts") return <ConflictDialog notebookId={dialog.notebookId} />;
  if (dialog.kind === "history") return <HistoryDialog notebookId={dialog.notebookId} />;
  if (dialog.kind === "export") return <ExportDialog notebookId={dialog.notebookId} itemId={dialog.itemId} />;
  if (dialog.kind === "import") return <ImportDialog />;
  if (dialog.kind === "graph") return <GraphDialog />;
  if (dialog.kind === "public-confirm") {
    return (
      <ConfirmDialog
        title="Publish to a public repository?"
        message="The GitHub repository linked to this notebook is public. Its pages and assets will be visible to everyone once published."
        confirmLabel="Publish to public repository"
        onConfirm={() => useSync.getState().confirmPublicAndSync(dialog.notebookId)}
        onClose={() => setDialog(null)}
      />
    );
  }
  return null;
}
