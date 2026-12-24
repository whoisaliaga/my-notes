"use client";

import { Archive, GitBranch, Star } from "lucide-react";
import { useMemo, useState } from "react";
import { countWords, normalizeTags, plainTextFromDoc } from "@/domain/text";
import { extractHeadings } from "@/domain/toc";
import type { DocNode } from "@/domain/types";
import { getRepository } from "@/data/clientRepos";
import { useWorkspace } from "@/state/workspace";
import { downloadBlob } from "./download";

type Tab = "index" | "props" | "refs";

function collectLinks(doc: DocNode): string[] {
  const out = new Set<string>();
  const walk = (node: DocNode): void => {
    for (const mark of node.marks ?? []) {
      if (mark.type === "link" && typeof mark.attrs?.href === "string") out.add(mark.attrs.href);
    }
    for (const child of node.content ?? []) walk(child);
  };
  walk(doc);
  return [...out];
}

export function InspectorPanel() {
  const [tab, setTab] = useState<Tab>("index");
  const doc = useWorkspace((s) => s.doc);
  const item = useWorkspace((s) => s.items.find((i) => i.id === s.selectedItemId));
  const notebook = useWorkspace((s) => s.notebooks.find((n) => n.id === s.selectedNotebookId));
  const updateItem = useWorkspace((s) => s.updateItem);
  const archiveItem = useWorkspace((s) => s.archiveItem);
  const toggleFavorite = useWorkspace((s) => s.toggleFavorite);
  const setDialog = useWorkspace((s) => s.setDialog);
  const flushSave = useWorkspace((s) => s.flushSave);

  const headings = useMemo(() => (doc ? extractHeadings(doc) : []), [doc]);
  const links = useMemo(() => (doc ? collectLinks(doc) : []), [doc]);
  const words = useMemo(() => (doc ? countWords(plainTextFromDoc(doc)) : 0), [doc]);
  const [tagInput, setTagInput] = useState("");

  const scrollToHeading = (index: number): void => {
    const nodes = document.querySelectorAll(".pkms-editor .ProseMirror h1, .pkms-editor .ProseMirror h2, .pkms-editor .ProseMirror h3, .pkms-editor .ProseMirror h4, .pkms-editor .ProseMirror h5, .pkms-editor .ProseMirror h6");
    const target = nodes[index];
    if (target && "scrollIntoView" in target) {
      (target as HTMLElement).scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const addTags = async (): Promise<void> => {
    if (!item) return;
    const incoming = tagInput.split(",").map((t) => t.trim()).filter(Boolean);
    if (incoming.length === 0) return;
    setTagInput("");
    await updateItem(item.id, { tags: normalizeTags([...item.tags, ...incoming]) });
  };

  const tabBtn = (id: Tab, label: string): React.ReactNode => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      className={`rounded px-2 py-1 text-xs ${tab === id ? "bg-active font-medium" : "text-muted hover:bg-hover"}`}
      onClick={() => setTab(id)}
    >
      {label}
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col text-app">
      <div role="tablist" aria-label="Inspector" className="flex gap-1 border-b border-app px-2 py-2">
        {tabBtn("index", "Index")}
        {tabBtn("props", "Properties")}
        {tabBtn("refs", "Refs")}
      </div>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3">
        {tab === "index" ? (
          headings.length === 0 ? (
            <p className="text-xs text-muted">Add headings (H1–H6) and they will appear here as an automatic outline.</p>
          ) : (
            <ol className="list-none space-y-0.5 p-0">
              {headings.map((h) => (
                <li key={h.index}>
                  <button
                    type="button"
                    className="w-full truncate rounded px-1.5 py-1 text-left text-xs hover:bg-hover"
                    style={{ paddingLeft: 6 + (h.level - 1) * 12 }}
                    onClick={() => scrollToHeading(h.index)}
                  >
                    {h.text}
                  </button>
                </li>
              ))}
            </ol>
          )
        ) : null}

        {tab === "props" ? (
          item ? (
            <div className="space-y-3 text-xs">
              <div>
                <div className="font-medium text-muted">Title</div>
                <div className="mt-0.5 break-words text-sm">{item.title}</div>
              </div>
              <div>
                <label className="font-medium text-muted" htmlFor="insp-tags">
                  Tags
                </label>
                <div className="mt-1 flex flex-wrap gap-1">
                  {item.tags.length === 0 ? <span className="text-muted">No tags</span> : null}
                  {item.tags.map((tag) => (
                    <span key={tag} className="flex items-center gap-1 rounded-full bg-panel-2 px-2 py-0.5">
                      {tag}
                      <button
                        type="button"
                        aria-label={`Remove tag ${tag}`}
                        onClick={() => void updateItem(item.id, { tags: item.tags.filter((t) => t !== tag) })}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <input
                  id="insp-tags"
                  className="mt-1 w-full rounded border border-app bg-app px-2 py-1 text-xs"
                  placeholder="Add tags (comma separated)"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void addTags();
                    }
                  }}
                  onBlur={() => void addTags()}
                />
              </div>
              {item.kind === "page" ? (
                <div className="flex justify-between">
                  <span className="text-muted">Words</span>
                  <span>{words}</span>
                </div>
              ) : null}
              <div className="flex justify-between">
                <span className="text-muted">Created</span>
                <span>{new Date(item.createdAt).toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Updated</span>
                <span>{new Date(item.updatedAt).toLocaleString()}</span>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  className="flex items-center gap-1 rounded border border-app px-2 py-1 hover:bg-hover"
                  onClick={() => void toggleFavorite(item.id, !item.favorite)}
                >
                  <Star size={12} className={item.favorite ? "text-[color:var(--warning)]" : ""} />
                  {item.favorite ? "Unfavorite" : "Favorite"}
                </button>
                <button
                  type="button"
                  className="flex items-center gap-1 rounded border border-app px-2 py-1 hover:bg-hover"
                  onClick={() => {
                    void flushSave().then(() => archiveItem(item.id, true));
                  }}
                >
                  <Archive size={12} /> Archive
                </button>
                {item.kind === "page" ? (
                  <button
                    type="button"
                    className="rounded border border-app px-2 py-1 hover:bg-hover"
                    onClick={() => {
                      void (async () => {
                        await flushSave();
                        const { markdown, lossy } = await getRepository().renderPageMarkdown(item.id);
                        downloadBlob(new Blob([markdown], { type: "text/markdown" }), `${item.title}.md`);
                        useWorkspace
                          .getState()
                          .notify(
                            lossy.length > 0 ? "info" : "success",
                            lossy.length > 0
                              ? `Markdown exported. Not representable: ${lossy.join(" ")}`
                              : "Markdown exported",
                          );
                      })();
                    }}
                  >
                    Export .md
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted">Select a page to see its properties.</p>
          )
        ) : null}

        {tab === "refs" ? (
          <div className="space-y-3 text-xs">
            <div>
              <h3 className="font-medium text-muted">Links in this page</h3>
              {links.length === 0 ? (
                <p className="mt-1 text-muted">No links yet.</p>
              ) : (
                <ul className="mt-1 list-none space-y-1 p-0">
                  {links.map((href) => (
                    <li key={href} className="truncate">
                      <a className="text-[color:var(--accent)] underline" href={href} target="_blank" rel="noopener noreferrer">
                        {href}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="text-muted">Wiki links, backlinks and citations are part of Phase 2/4.</p>
          </div>
        ) : null}
      </div>

      <section aria-label="GitHub sync status" className="border-t border-app p-3 text-xs">
        <h3 className="flex items-center gap-1.5 font-semibold">
          <GitBranch size={13} /> GitHub sync
        </h3>
        {notebook?.sync ? (
          <div className="mt-1 space-y-1 text-muted">
            <div className="truncate">
              {notebook.sync.owner}/{notebook.sync.repo} · {notebook.sync.branch}
            </div>
            <div>
              Last sync:{" "}
              {notebook.sync.lastSyncedAt ? new Date(notebook.sync.lastSyncedAt).toLocaleString() : "never"}
            </div>
          </div>
        ) : (
          <>
            <p className="mt-1 text-muted">
              Not linked — this notebook is stored only on this device. All changes work offline.
            </p>
            <button
              type="button"
              className="mt-2 w-full cursor-not-allowed rounded border border-app px-2 py-1 text-muted opacity-60"
              disabled
              title="GitHub sync arrives in Phase 3"
            >
              Link repository (Phase 3)
            </button>
          </>
        )}
      </section>
    </div>
  );
}
