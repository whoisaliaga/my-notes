"use client";

import { DragHandle } from "@tiptap/extension-drag-handle-react";
import { TextSelection } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import { GripVertical } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { getRepository } from "@/data/clientRepos";
import { containsFolded } from "@/domain/text";
import type { DocNode } from "@/domain/types";
import { buildExtensions, insertFilesAtSelection } from "@/editor/extensions";
import { Toolbar } from "@/editor/Toolbar";
import { useWorkspace } from "@/state/workspace";

export interface EditorPaneProps {
  itemId: string;
  notebookId: string;
}

function filesOf(list: FileList | null | undefined): File[] {
  return list ? Array.from(list) : [];
}

function reportError(message: string): void {
  useWorkspace.getState().notify("error", message);
}

/** Open a page, switching notebook first when needed (`notebookId` may be "" for id-only links). */
async function openPage(itemId: string, notebookId: string): Promise<void> {
  const targetNotebook = notebookId || (await getRepository().getItem(itemId)).notebookId;
  if (useWorkspace.getState().selectedNotebookId !== targetNotebook) {
    await useWorkspace.getState().selectNotebook(targetNotebook);
  }
  await useWorkspace.getState().selectItem(itemId);
}

/** Wiki link callbacks for pages of `notebookId`; pages of the current notebook are suggested first. */
function wikiOptions(notebookId: string) {
  return {
    resolveTarget: (label: string) => getRepository().resolveWikiTargetByTitle(label, notebookId),
    listTargets: async (query: string) => {
      const all = await getRepository().listWikiTargets();
      return all
        .filter((t) => containsFolded(t.title, query))
        .sort((a, b) => Number(b.notebookId === notebookId) - Number(a.notebookId === notebookId))
        .slice(0, 12)
        .map((t) => ({ itemId: t.itemId, title: t.title, notebookId: t.notebookId }));
    },
    onNavigate: ({ itemId, notebookId: target }: { itemId: string; notebookId: string }) => {
      openPage(itemId, target).catch((error: unknown) =>
        reportError(error instanceof Error ? error.message : "Could not open the linked page"),
      );
    },
    onCreatePage: async (label: string) => {
      const item = await useWorkspace.getState().createItem({ notebookId, kind: "page", title: label });
      return { itemId: item.id, notebookId: item.notebookId };
    },
  };
}

/**
 * Block editor for one page: a pinned single-row toolbar at the top of the editor panel and a
 * scrollable, max-measure column holding the page title and the ProseMirror document.
 * Parents render it with `key={itemId}` so each page gets a fresh editor.
 */
export function EditorPane({ itemId, notebookId }: EditorPaneProps) {
  const [extensions] = useState(() => buildExtensions({ notebookId, onError: reportError, wiki: wikiOptions(notebookId) }));
  const [initialDoc] = useState(() => useWorkspace.getState().doc);
  const [blockSpacing, setBlockSpacing] = useState("0.5rem");

  const storedTitle = useWorkspace((s) => s.items.find((i) => i.id === itemId)?.title ?? "");
  const [title, setTitle] = useState(storedTitle);

  useEffect(() => {
    setTitle(storedTitle);
  }, [storedTitle]);

  const commitTitle = async (): Promise<void> => {
    const trimmed = title.trim();
    if (!trimmed) {
      setTitle(storedTitle);
      return;
    }
    if (trimmed === storedTitle) return;
    try {
      await useWorkspace.getState().updateItem(itemId, { title: trimmed });
    } catch (err) {
      useWorkspace.getState().notify("error", err instanceof Error ? err.message : "Could not rename page");
      setTitle(storedTitle);
    }
  };

  const editor = useEditor({
    immediatelyRender: false,
    extensions,
    content: initialDoc ?? undefined,
    onUpdate: ({ editor: ed }) => {
      useWorkspace.getState().updateDoc(ed.getJSON() as DocNode);
    },
    editorProps: {
      attributes: {
        class: "pkms-prose",
        "aria-label": "Page editor",
        role: "textbox",
        "aria-multiline": "true",
        spellcheck: "true",
        autocorrect: "on",
      },
      handleKeyDown: (_view, event) => {
        if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
          event.preventDefault();
          void useWorkspace.getState().flushSave();
          return true;
        }
        return false;
      },
      handlePaste: (view, event) => {
        const files = filesOf(event.clipboardData?.files);
        if (files.length === 0) return false;
        event.preventDefault();
        void insertFilesAtSelection(view, files, { notebookId, onError: reportError });
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const files = filesOf(event.dataTransfer?.files);
        if (files.length === 0) return false;
        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (coords) {
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, coords.pos)));
        }
        void insertFilesAtSelection(view, files, { notebookId, onError: reportError });
        return true;
      },
    },
  });

  return (
    <div
      data-pkms-editor=""
      data-item-id={itemId}
      className="flex min-h-0 flex-1 flex-col"
      style={{ "--editor-block-spacing": blockSpacing } as CSSProperties}
    >
      {editor ? (
        <div className="pkms-no-print shrink-0 border-b border-app bg-app-translucent shadow-[0_1px_3px_rgba(15,23,42,0.06)] backdrop-blur-sm">
          <Toolbar editor={editor} onBlockSpacingChange={setBlockSpacing} />
        </div>
      ) : null}

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-6 pb-24 pt-6">
          <input
            aria-label="Page title"
            spellCheck
            className="w-full bg-transparent text-3xl font-bold outline-none placeholder:text-muted"
            placeholder="Untitled page"
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => void commitTitle()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                (event.target as HTMLInputElement).blur();
              }
            }}
          />
          <div className="mt-4">
            {editor ? (
              <DragHandle editor={editor} className="pkms-drag-handle">
                <GripVertical size={16} aria-hidden />
              </DragHandle>
            ) : null}
            <EditorContent editor={editor} className="pkms-editor" />
          </div>
        </div>
      </div>
    </div>
  );
}
