"use client";

import { useEffect, useState } from "react";
import { collectAssetIds } from "@/data/assets";
import { bytesToBase64 } from "@/data/backup";
import { getAssetRepository, getRepository } from "@/data/clientRepos";
import { EMPTY_DOC } from "@/data/repository";
import { renderDocx } from "@/domain/exportDocx";
import { buildNotebookZip } from "@/domain/notebookZip";
import { escapeHtml, renderDocHtml } from "@/domain/renderHtml";
import { slugify } from "@/domain/text";
import type { Asset, DocNode, Item, PageDocRecord } from "@/domain/types";
import { useWorkspace } from "@/state/workspace";
import { downloadBlob } from "./download";
import { DialogShell } from "./Dialogs";

/*
 * Export dialog (docs/plan-options-1-4.md §1.8–1.10). Page formats: Markdown, HTML, DOCX and PDF
 * (through the browser print dialog). Notebook scope: the repository-layout ZIP archive.
 * Every format reports what it could not represent in `lossy` instead of dropping it silently.
 */

type PageFormat = "markdown" | "html" | "docx" | "pdf";
type BusyKind = PageFormat | "zip";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PRINT_ROOT_ID = "pkms-print-root";
/** Removal fallback for the print root when `afterprint` does not fire. */
const PRINT_CLEANUP_MS = 1000;

const PAGE_FORMATS: { kind: PageFormat; label: string }[] = [
  { kind: "markdown", label: "Markdown (.md)" },
  { kind: "html", label: "HTML (.html)" },
  { kind: "docx", label: "DOCX (.docx)" },
  { kind: "pdf", label: "PDF (print)" },
];

interface ExportResult {
  lossy: string[];
  /** Success message; omitted when the flow already reported its own outcome (PDF). */
  done?: string;
}

let mermaidReady = false;
let mermaidSeq = 0;

/** Asset rows for the given ids, skipping ids that no longer exist. */
async function assetsFor(ids: string[]): Promise<Map<string, Asset>> {
  const repo = getAssetRepository();
  const out = new Map<string, Asset>();
  for (const id of ids) {
    const asset = await repo.getAsset(id);
    if (asset) out.set(id, asset);
  }
  return out;
}

function dataUrlOf(asset: Asset): string {
  return `data:${asset.mime};base64,${bytesToBase64(new Uint8Array(asset.data))}`;
}

/** Unique mermaid sources of a document. */
function mermaidCodesOf(doc: DocNode): string[] {
  const out = new Set<string>();
  const walk = (node: DocNode): void => {
    if (node.type === "mermaid" && typeof node.attrs?.code === "string") out.add(node.attrs.code);
    for (const child of node.content ?? []) walk(child);
  };
  walk(doc);
  return [...out];
}

/** Renders mermaid sources to SVG in strict mode. A failing diagram is left out so the renderer falls back to its source. */
async function renderMermaid(codes: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (codes.length === 0) return out;
  let mermaid: typeof import("mermaid").default;
  try {
    mermaid = (await import("mermaid")).default;
  } catch {
    return out;
  }
  if (!mermaidReady) {
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
    mermaidReady = true;
  }
  for (const code of codes) {
    mermaidSeq += 1;
    try {
      const { svg } = await mermaid.render(`pkms-export-mermaid-${mermaidSeq}`, code);
      out.set(code, svg);
    } catch {
      // Not rendered: the HTML renderer reports the diagram as exported source.
    }
  }
  return out;
}

async function loadPageDoc(itemId: string): Promise<DocNode> {
  const record = await getRepository().getDoc(itemId);
  return record?.doc ?? EMPTY_DOC;
}

function fileSlug(title: string, fallback: string): string {
  return slugify(title, fallback);
}

/** Opens the print dialog on a printable copy of the page; the print root is removed afterwards. */
async function printPage(itemId: string, title: string, doc: DocNode): Promise<string[]> {
  const live = document.querySelector<HTMLElement>(`[data-pkms-editor][data-item-id="${itemId}"] .ProseMirror`);
  document.getElementById(PRINT_ROOT_ID)?.remove();
  const root = document.createElement("div");
  root.id = PRINT_ROOT_ID;
  const titleHtml = `<h1 class="pkms-print-title">${escapeHtml(title)}</h1>`;
  const lossy: string[] = [];
  if (live) {
    // The live editor already holds rendered KaTeX, Mermaid SVG and blob image URLs valid in this document.
    root.innerHTML = `${titleHtml}<div class="pkms-editor"><div class="ProseMirror">${live.innerHTML}</div></div>`;
  } else {
    const assets = await assetsFor(collectAssetIds(doc));
    const rendered = renderDocHtml(doc, {
      title,
      resolveAsset: (id) => {
        const asset = assets.get(id);
        return asset ? dataUrlOf(asset) : undefined;
      },
    });
    root.innerHTML = titleHtml + rendered.html;
    lossy.push(...rendered.lossy);
  }
  document.body.appendChild(root);
  const cleanup = (): void => {
    window.removeEventListener("afterprint", cleanup);
    clearTimeout(timer);
    root.remove();
  };
  window.addEventListener("afterprint", cleanup);
  const timer = setTimeout(cleanup, PRINT_CLEANUP_MS);
  window.print();
  useWorkspace.getState().notify("info", 'Print dialog opened — choose "Save as PDF"');
  return lossy;
}

export function ExportDialog({ notebookId, itemId }: { notebookId: string; itemId: string | null }) {
  const setDialog = useWorkspace((s) => s.setDialog);
  const notify = useWorkspace((s) => s.notify);
  const flushSave = useWorkspace((s) => s.flushSave);
  const [loaded, setLoaded] = useState(false);
  const [pageTitle, setPageTitle] = useState<string | null>(null);
  const [scope, setScope] = useState<"page" | "notebook">(itemId ? "page" : "notebook");
  const [busy, setBusy] = useState<BusyKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lossy, setLossy] = useState<string[]>([]);
  const [zipFiles, setZipFiles] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    void (async () => {
      try {
        const repo = getRepository();
        const items = itemId ? await repo.listItems(notebookId, { includeArchived: true }) : [];
        const page = itemId ? items.find((i) => i.id === itemId && i.kind === "page") : undefined;
        if (cancelled) return;
        setPageTitle(page?.title ?? null);
        setScope(page ? "page" : "notebook");
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load the notebook");
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notebookId, itemId]);

  const pageAvailable = pageTitle !== null && itemId !== null;
  const effectiveScope = pageAvailable ? scope : "notebook";

  /** Runs one export: busy state, error box, lossy report and the success notification. */
  const run = async (kind: BusyKind, work: () => Promise<ExportResult>): Promise<void> => {
    setBusy(kind);
    setError(null);
    setLossy([]);
    try {
      await flushSave();
      const result = await work();
      setLossy(result.lossy);
      if (result.done) {
        notify(
          result.lossy.length > 0 ? "info" : "success",
          result.lossy.length > 0 ? `${result.done} with ${result.lossy.length} note(s) — see the export dialog` : result.done,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setBusy(null);
    }
  };

  /** The open page this dialog exports; only valid while the page scope is available. */
  const requirePage = (): { id: string; title: string } => {
    if (!itemId || pageTitle === null) throw new Error("Select a page to export it");
    return { id: itemId, title: pageTitle };
  };

  const exportPage = (kind: PageFormat): Promise<void> =>
    run(kind, async () => {
      const page = requirePage();
      const slug = fileSlug(page.title, "page");
      if (kind === "markdown") {
        const { markdown, lossy: notes } = await getRepository().renderPageMarkdown(page.id);
        downloadBlob(new Blob([markdown], { type: "text/markdown" }), `${slug}.md`);
        return { lossy: notes, done: "Markdown exported" };
      }
      const doc = await loadPageDoc(page.id);
      if (kind === "html") {
        const assets = await assetsFor(collectAssetIds(doc));
        const mermaidSvg = await renderMermaid(mermaidCodesOf(doc));
        const rendered = renderDocHtml(doc, {
          fullDocument: true,
          title: page.title,
          resolveAsset: (id) => {
            const asset = assets.get(id);
            return asset ? dataUrlOf(asset) : undefined;
          },
          mermaidSvg: (code) => mermaidSvg.get(code),
        });
        downloadBlob(new Blob([rendered.html], { type: "text/html" }), `${slug}.html`);
        return { lossy: rendered.lossy, done: "HTML exported" };
      }
      if (kind === "docx") {
        const assets = await assetsFor(collectAssetIds(doc));
        const rendered = await renderDocx(doc, {
          title: page.title,
          resolveAsset: (id) => {
            const asset = assets.get(id);
            return asset ? { data: new Uint8Array(asset.data), mime: asset.mime } : undefined;
          },
        });
        downloadBlob(new Blob([new Uint8Array(rendered.bytes)], { type: DOCX_MIME }), `${slug}.docx`);
        return { lossy: rendered.lossy, done: "DOCX exported" };
      }
      const notes = await printPage(page.id, page.title, doc);
      return { lossy: notes };
    });

  const exportZip = (): Promise<void> =>
    run("zip", async () => {
      const repo = getRepository();
      const notebook = await repo.getNotebook(notebookId);
      const items: Item[] = await repo.listItems(notebookId, { includeArchived: true });
      const docMap = new Map<string, PageDocRecord>();
      for (const item of items) {
        if (item.kind !== "page") continue;
        const record = await repo.getDoc(item.id);
        if (record) docMap.set(item.id, record);
      }
      const assetMap = new Map((await getAssetRepository().listAssets(notebookId)).map((a) => [a.id, a] as const));
      const result = buildNotebookZip({
        notebook,
        items,
        docs: (id) => docMap.get(id),
        assets: (id) => assetMap.get(id),
      });
      downloadBlob(
        new Blob([new Uint8Array(result.bytes)], { type: "application/zip" }),
        `${fileSlug(notebook.title, "notebook")}.zip`,
      );
      setZipFiles(result.fileCount);
      return { lossy: result.lossy, done: `Notebook archive exported (${result.fileCount} files)` };
    });

  const onPageFormat = (kind: PageFormat): void => {
    void exportPage(kind);
  };

  return (
    <DialogShell title="Export" onClose={() => setDialog(null)} wide>
      <p className="mt-1 text-xs text-muted">
        Export the open page in one of several formats, or the whole notebook as an archive.
      </p>

      {!loaded ? (
        <p className="mt-4 text-sm text-muted">Loading…</p>
      ) : (
        <div className="mt-4 space-y-5 text-sm">
          <fieldset className="flex flex-wrap gap-4">
            <legend className="mb-2 text-xs font-medium text-muted">Scope</legend>
            <label className="flex items-center gap-1.5">
              <input
                type="radio"
                name="export-scope"
                value="page"
                checked={effectiveScope === "page"}
                disabled={!pageAvailable || busy !== null}
                onChange={() => setScope("page")}
              />
              Current page
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="radio"
                name="export-scope"
                value="notebook"
                checked={effectiveScope === "notebook"}
                disabled={busy !== null}
                onChange={() => setScope("notebook")}
              />
              Whole notebook
            </label>
          </fieldset>

          {effectiveScope === "page" ? (
            <section aria-label="Page formats">
              <p className="mb-2 truncate text-xs text-muted">Page: {pageTitle}</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PAGE_FORMATS.map((format) => (
                  <button
                    key={format.kind}
                    type="button"
                    aria-busy={busy === format.kind}
                    disabled={busy !== null}
                    className="rounded-md border border-app px-3 py-2 text-left hover:bg-hover disabled:opacity-50"
                    onClick={() => onPageFormat(format.kind)}
                  >
                    {busy === format.kind ? "Working…" : format.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">
                PDF opens the print dialog — choose &quot;Save as PDF&quot;. DOCX embeds PNG, JPEG and GIF images only.
              </p>
            </section>
          ) : (
            <section aria-label="Notebook formats">
              <button
                type="button"
                aria-busy={busy === "zip"}
                disabled={busy !== null}
                className="btn-primary rounded-md px-3 py-2 text-sm font-medium"
                onClick={() => void exportZip()}
              >
                {busy === "zip" ? "Working…" : "Notebook archive (.zip)"}
              </button>
              <p className="mt-2 text-xs text-muted">
                The same repository layout as GitHub sync: notebook.json, Markdown, page JSON and assets.
              </p>
              {zipFiles !== null ? <p className="mt-1 text-xs text-muted">Last archive: {zipFiles} files.</p> : null}
            </section>
          )}

          {lossy.length > 0 ? (
            <div role="note" className="rounded-md border border-app bg-panel-2 p-3 text-xs">
              <p className="font-medium">Not exported with full fidelity:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {lossy.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="rounded border border-[color:var(--danger)] px-2 py-1.5 text-xs text-[color:var(--danger)]">
              {error}
            </p>
          ) : null}
        </div>
      )}
    </DialogShell>
  );
}
