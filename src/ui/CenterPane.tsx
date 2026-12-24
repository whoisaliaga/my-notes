"use client";

import { FilePlus2, Loader2, NotebookPen } from "lucide-react";
import { useEffect, useState } from "react";
import { ancestorChain } from "@/domain/tree";
import { EditorPane } from "@/editor/EditorPane";
import { useWorkspace } from "@/state/workspace";

function SavePill() {
  const status = useWorkspace((s) => s.saveStatus);
  const error = useWorkspace((s) => s.saveError);
  const saveNow = useWorkspace((s) => s.saveNow);
  if (status === "idle") return null;
  if (status === "error") {
    return (
      <span role="alert" className="flex items-center gap-1 rounded-full border border-[color:var(--danger)] px-2 py-0.5 text-[11px] text-[color:var(--danger)]">
        Save failed — retry
        <button type="button" className="underline" onClick={() => void saveNow()}>
          Retry
        </button>
        {error ? <span className="sr-only">{error}</span> : null}
      </span>
    );
  }
  const label =
    status === "saved" ? "● Saved" : status === "saving" ? "Saving…" : "● Unsaved changes";
  const cls =
    status === "saved"
      ? "text-[color:var(--success)]"
      : status === "saving"
        ? "text-muted"
        : "text-[color:var(--warning)]";
  return (
    <span role="status" aria-live="polite" className={`flex items-center gap-1 text-[11px] ${cls}`}>
      {status === "saving" ? <Loader2 size={11} className="animate-spin" aria-hidden /> : null}
      {label}
    </span>
  );
}

export function CenterPane() {
  const notebooks = useWorkspace((s) => s.notebooks);
  const selectedNotebookId = useWorkspace((s) => s.selectedNotebookId);
  const selectedItemId = useWorkspace((s) => s.selectedItemId);
  const items = useWorkspace((s) => s.items);
  const updateItem = useWorkspace((s) => s.updateItem);
  const createItem = useWorkspace((s) => s.createItem);
  const setDialog = useWorkspace((s) => s.setDialog);
  const notify = useWorkspace((s) => s.notify);
  const createSampleNotebook = useWorkspace((s) => s.createSampleNotebook);

  const notebook = notebooks.find((n) => n.id === selectedNotebookId);
  const item = items.find((i) => i.id === selectedItemId);
  const [title, setTitle] = useState(item?.title ?? "");

  useEffect(() => {
    setTitle(item?.title ?? "");
  }, [item?.id, item?.title]);

  const commitTitle = async (): Promise<void> => {
    if (!item) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setTitle(item.title);
      return;
    }
    if (trimmed === item.title) return;
    try {
      await updateItem(item.id, { title: trimmed });
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Could not rename page");
      setTitle(item.title);
    }
  };

  if (!notebook) {
    return (
      <main id="pkms-main" className="flex h-full flex-1 items-center justify-center bg-app p-8" aria-label="Editor">
        <div className="max-w-sm text-center">
          <NotebookPen
            size={44}
            strokeWidth={1.25}
            className="mx-auto mb-4 text-[color:var(--accent)]"
            aria-hidden
          />
          <h1 className="text-lg font-semibold">No notebook selected</h1>
          <p className="mt-1.5 text-sm text-muted">Create a notebook to start writing notes.</p>
          <button
            type="button"
            className="btn-primary mt-5 rounded-md px-4 py-2 text-sm font-medium"
            onClick={() => setDialog({ kind: "notebook" })}
          >
            + New notebook
          </button>
          <div className="mt-4">
            <button
              type="button"
              className="text-xs font-medium text-[color:var(--accent)] underline-offset-2 hover:underline"
              onClick={() => {
                void createSampleNotebook().catch((err) =>
                  notify("error", err instanceof Error ? err.message : "Could not create the sample notebook"),
                );
              }}
            >
              Create a sample notebook
            </button>
          </div>
        </div>
      </main>
    );
  }

  const isPage = item?.kind === "page";
  const chain = item ? ancestorChain(items, item.id) : [];

  return (
    <main id="pkms-main" className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-app" aria-label="Editor">
      <div className="pkms-no-print flex items-center gap-2 border-b border-app px-4 py-1.5 text-xs text-muted">
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1 truncate">
          <span>{notebook.title}</span>
          {chain.map((node) => (
            <span key={node.id}> › {node.title}</span>
          ))}
        </nav>
        {isPage ? <SavePill /> : null}
      </div>

      {!item ? (
        <div className="flex flex-1 items-center justify-center p-8 text-center">
          <div className="max-w-sm">
            <h1 className="text-base font-semibold">Select or create a page</h1>
            <p className="mt-1 text-sm text-muted">
              Pages live inside chapters or at the notebook root. Use the library on the left to add one.
            </p>
            <button
              type="button"
              className="btn-primary mt-4 rounded-md px-3 py-1.5 text-sm font-medium"
              onClick={() => void createItem({ notebookId: notebook.id, kind: "page", title: "Untitled page" })}
            >
              + New page
            </button>
          </div>
        </div>
      ) : !isPage ? (
        <div className="thin-scroll flex-1 overflow-y-auto p-8">
          <div className="mx-auto max-w-3xl">
            <p className="text-xs font-medium uppercase tracking-wide text-muted">Chapter</p>
            <input
              aria-label="Chapter title"
              className="mt-1 w-full bg-transparent text-3xl font-bold outline-none"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => void commitTitle()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
            <p className="mt-3 text-sm text-muted">
              Chapters organize pages and subchapters. Add a page to this chapter or pick one from the library.
            </p>
            <button
              type="button"
              className="btn-primary mt-4 flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium"
              onClick={() => void createItem({ notebookId: notebook.id, parentId: item.id, kind: "page", title: "Untitled page" })}
            >
              <FilePlus2 size={14} /> New page in this chapter
            </button>
          </div>
        </div>
      ) : (
        <div className="thin-scroll flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-6 pb-24 pt-6">
            <input
              aria-label="Page title"
              className="w-full bg-transparent text-3xl font-bold outline-none placeholder:text-muted"
              placeholder="Untitled page"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => void commitTitle()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
            <div className="mt-4">
              <EditorPane key={item.id} itemId={item.id} notebookId={notebook.id} />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
