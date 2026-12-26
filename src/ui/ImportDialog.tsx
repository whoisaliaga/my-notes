"use client";

import { useState, type InputHTMLAttributes } from "react";
import { getAssetRepository, getRepository } from "@/data/clientRepos";
import { EMPTY_DOC } from "@/data/repository";
import { markdownToDoc } from "@/domain/markdownImport";
import { MAX_TITLE_LENGTH } from "@/domain/text";
import { useWorkspace } from "@/state/workspace";
import { isImageFileName, isMarkdownFileName, parentDirOf, resolveImageReference, baseNameOf } from "@/sync/importRepo";
import { DialogShell } from "./Dialogs";

/*
 * Markdown import (docs/plan-options-1-4.md §1.8). Files become root pages of a new notebook; a folder
 * becomes a notebook whose subfolders are chapters. Images in a folder are stored as assets first and
 * resolved by path from the Markdown that references them.
 *
 * Lossy behaviour: when any construct could not be imported faithfully, the dialog stays open with the
 * list of notes and a Done button; otherwise it closes after the import. The notebook exists either way.
 */

const DEFAULT_NAME = "Imported notes";
/** Folder selection: the browser-specific attribute is not in React's typings. */
const FOLDER_INPUT_ATTRS = { webkitdirectory: "" } as unknown as InputHTMLAttributes<HTMLInputElement>;

interface ImportOutcome {
  pages: number;
  lossy: string[];
}

interface Summary {
  notebookId: string;
  pages: number;
  lossy: string[];
}

function relativePathOf(file: File): string {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  return rel ? rel : file.name;
}

function pageTitleOf(fileName: string): string {
  return fileName.replace(/\.(md|markdown)$/i, "").trim().slice(0, MAX_TITLE_LENGTH) || "Untitled";
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export function ImportDialog() {
  const setDialog = useWorkspace((s) => s.setDialog);
  const notify = useWorkspace((s) => s.notify);
  const refreshNotebooks = useWorkspace((s) => s.refreshNotebooks);
  const selectNotebook = useWorkspace((s) => s.selectNotebook);
  const [name, setName] = useState(DEFAULT_NAME);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);

  /** Creates a notebook, runs the import into it, then selects it. A failed import removes the new notebook. */
  const runImport = async (title: string, build: (notebookId: string) => Promise<ImportOutcome>): Promise<void> => {
    setBusy(true);
    setError(null);
    const repo = getRepository();
    let notebookId: string | null = null;
    try {
      const notebook = await repo.createNotebook({ title: title.trim().slice(0, MAX_TITLE_LENGTH), description: description.trim() });
      notebookId = notebook.id;
      const outcome = await build(notebook.id);
      await refreshNotebooks();
      await selectNotebook(notebook.id);
      if (outcome.lossy.length === 0) {
        notify("success", `Imported ${outcome.pages} ${outcome.pages === 1 ? "page" : "pages"}`);
        setDialog(null);
      } else {
        notify("info", `Imported ${outcome.pages} pages — ${outcome.lossy.length} note(s) to review`);
        setSummary({ notebookId: notebook.id, pages: outcome.pages, lossy: outcome.lossy });
      }
    } catch (err) {
      if (notebookId) await repo.purgeNotebook(notebookId).catch(() => undefined);
      setError(errorText(err, "Import failed"));
    } finally {
      setBusy(false);
    }
  };

  const importFiles = async (files: File[]): Promise<void> => {
    const markdown = files.filter((f) => isMarkdownFileName(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (markdown.length === 0) {
      setError("Choose one or more Markdown (.md) files");
      return;
    }
    await runImport(name || DEFAULT_NAME, async (notebookId) => {
      const repo = getRepository();
      const lossy: string[] = [];
      for (const file of markdown) {
        const { doc, lossy: notes } = markdownToDoc(await file.text());
        const page = await repo.createItem({ notebookId, parentId: null, kind: "page", title: pageTitleOf(file.name) });
        await repo.saveDoc(page.id, doc.content?.length ? doc : EMPTY_DOC);
        lossy.push(...notes.map((note) => `${file.name}: ${note}`));
      }
      return { pages: markdown.length, lossy };
    });
  };

  const importFolder = async (files: File[]): Promise<void> => {
    // parts[0] is the chosen folder; the rest is the path inside it (the folder is the notebook).
    const entries = files
      .map((file) => ({ file, parts: relativePathOf(file).split("/") }))
      .filter((e) => e.parts.length >= 2);
    const root = entries[0]?.parts[0];
    if (!root) {
      setError("Choose a folder that contains Markdown files");
      return;
    }
    const inRoot = entries
      .filter((e) => e.parts[0] === root)
      .map((e) => ({ file: e.file, rel: e.parts.slice(1).join("/") }))
      // Hidden files and folders (.git, .obsidian, .DS_Store) are never imported.
      .filter((e) => e.rel.split("/").every((segment) => !segment.startsWith(".")));
    const markdown = inRoot.filter((e) => isMarkdownFileName(e.rel)).sort((a, b) => a.rel.localeCompare(b.rel, undefined, { numeric: true }));
    const images = inRoot.filter((e) => isImageFileName(e.rel));
    if (markdown.length === 0) {
      setError(`No Markdown files found in "${root}"`);
      return;
    }

    await runImport(root, async (notebookId) => {
      const repo = getRepository();
      const assets = getAssetRepository();
      const lossy: string[] = [];

      // Images first: pages reference them by asset id.
      const byRel = new Map<string, string>();
      const byName = new Map<string, string>();
      for (const image of images) {
        try {
          const asset = await assets.putAsset({ notebookId, file: image.file, name: baseNameOf(image.rel) });
          byRel.set(image.rel, asset.id);
          const fileName = baseNameOf(image.rel);
          if (!byName.has(fileName)) byName.set(fileName, asset.id);
        } catch (err) {
          lossy.push(`${image.rel}: image was not imported (${errorText(err, "invalid file")})`);
        }
      }

      // One chapter per folder that holds Markdown, parents before children.
      const folders = new Set<string>();
      for (const page of markdown) {
        const parts = page.rel.split("/").slice(0, -1);
        for (let i = 1; i <= parts.length; i++) folders.add(parts.slice(0, i).join("/"));
      }
      const chapterIds = new Map<string, string>();
      const byDepth = [...folders].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b, undefined, { numeric: true }));
      for (const folder of byDepth) {
        const parent = parentDirOf(folder);
        const chapter = await repo.createItem({
          notebookId,
          parentId: parent ? (chapterIds.get(parent) ?? null) : null,
          kind: "chapter",
          title: baseNameOf(folder).slice(0, MAX_TITLE_LENGTH),
        });
        chapterIds.set(folder, chapter.id);
      }

      for (const page of markdown) {
        const folder = parentDirOf(page.rel);
        const { doc, lossy: notes } = markdownToDoc(await page.file.text(), {
          resolveImage: (src) => resolveImageReference(page.rel, src, byRel, byName),
        });
        const created = await repo.createItem({
          notebookId,
          parentId: folder ? (chapterIds.get(folder) ?? null) : null,
          kind: "page",
          title: pageTitleOf(baseNameOf(page.rel)),
        });
        await repo.saveDoc(created.id, doc.content?.length ? doc : EMPTY_DOC);
        lossy.push(...notes.map((note) => `${page.rel}: ${note}`));
      }
      return { pages: markdown.length, lossy };
    });
  };

  const onFiles = (event: React.ChangeEvent<HTMLInputElement>, kind: "files" | "folder"): void => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;
    void (kind === "files" ? importFiles(picked) : importFolder(picked));
  };

  if (summary) {
    return (
      <DialogShell title="Import Markdown" onClose={() => setDialog(null)} wide>
        <p className="mt-3 text-sm">
          Imported {summary.pages} {summary.pages === 1 ? "page" : "pages"} into a new notebook.
        </p>
        <div role="note" className="mt-3 rounded-md border border-app bg-panel-2 p-3 text-xs">
          <p className="font-medium">Not imported with full fidelity:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {summary.lossy.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
        <div className="mt-5 flex justify-end">
          <button type="button" className="btn-primary rounded-md px-3 py-1.5 text-sm font-medium" onClick={() => setDialog(null)}>
            Done
          </button>
        </div>
      </DialogShell>
    );
  }

  return (
    <DialogShell title="Import Markdown" onClose={() => setDialog(null)} wide>
      <div className="mt-4 space-y-5 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-muted" htmlFor="import-name">
              Notebook name (for files)
            </label>
            <input
              id="import-name"
              className="mt-1 w-full rounded-md border border-app bg-app px-2 py-1.5 text-sm"
              value={name}
              maxLength={MAX_TITLE_LENGTH}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted" htmlFor="import-description">
              Note (optional)
            </label>
            <input
              id="import-description"
              className="mt-1 w-full rounded-md border border-app bg-app px-2 py-1.5 text-sm"
              value={description}
              disabled={busy}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        <section className="space-y-1.5">
          <h3 className="font-medium">Import Markdown files</h3>
          <p className="text-xs text-muted">Each file becomes a page at the top level of a new notebook.</p>
          <input
            type="file"
            accept=".md,.markdown,text/markdown"
            multiple
            aria-label="Markdown files"
            disabled={busy}
            onChange={(e) => onFiles(e, "files")}
          />
        </section>

        <section className="space-y-1.5 border-t border-app pt-4">
          <h3 className="font-medium">Import a folder</h3>
          <p className="text-xs text-muted">
            The folder becomes the notebook, its subfolders become chapters and images beside the Markdown are imported.
            PDFs and other files are skipped.
          </p>
          <input
            type="file"
            {...FOLDER_INPUT_ATTRS}
            multiple
            aria-label="Markdown folder"
            disabled={busy}
            onChange={(e) => onFiles(e, "folder")}
          />
        </section>

        {busy ? (
          <p role="status" className="text-xs text-muted">
            Importing…
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded border border-[color:var(--danger)] px-2 py-1.5 text-xs text-[color:var(--danger)]">
            {error}
          </p>
        ) : null}
      </div>
    </DialogShell>
  );
}
