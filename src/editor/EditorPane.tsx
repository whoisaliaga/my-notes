"use client";

import { DragHandle } from "@tiptap/extension-drag-handle-react";
import { TextSelection } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import { ChevronDown, ChevronUp, GripVertical, X } from "lucide-react";
import { useEffect, useReducer, useRef, useState, type CSSProperties } from "react";
import { getRepository } from "@/data/clientRepos";
import { containsFolded } from "@/domain/text";
import type { DocNode } from "@/domain/types";
import { buildExtensions, insertFilesAtSelection } from "@/editor/extensions";
import {
  EMPTY_FIND_STATE,
  FindReplace,
  collectDocMatches,
  replaceAllInTransaction,
  replaceMatchInTransaction,
  setFindMeta,
  type FindMatch,
} from "@/editor/findReplace";
import { EditorBubbleMenu, TableToolbar } from "@/editor/InlineMenus";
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
  const [extensions] = useState(() => [
    ...buildExtensions({ notebookId, onError: reportError, wiki: wikiOptions(notebookId) }),
    FindReplace,
  ]);
  const [initialDoc] = useState(() => useWorkspace.getState().doc);
  const [blockSpacing, setBlockSpacing] = useState("0.5rem");

  const [find, setFind] = useState({ open: false, query: "", caseSensitive: false, activeIndex: 0 });
  const [replacement, setReplacement] = useState("");
  const findInputRef = useRef<HTMLInputElement>(null);
  const [, redrawOnTransaction] = useReducer((n: number) => n + 1, 0);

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

  // Find state lives in the plugin: push it whenever the query, case mode or active match changes.
  useEffect(() => {
    if (!editor) return;
    const next = find.open
      ? { query: find.query, caseSensitive: find.caseSensitive, activeIndex: find.activeIndex }
      : EMPTY_FIND_STATE;
    editor.view.dispatch(setFindMeta(editor.state.tr, next));
  }, [editor, find.open, find.query, find.caseSensitive, find.activeIndex]);

  // While the bar is open, re-render on transactions so the match counter follows edits.
  useEffect(() => {
    if (!editor || !find.open) return;
    const onTransaction = () => redrawOnTransaction();
    editor.on("transaction", onTransaction);
    return () => {
      editor.off("transaction", onTransaction);
    };
  }, [editor, find.open]);

  // Ctrl+F / Cmd+F opens the find bar for this page.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFind((f) => ({ ...f, open: true }));
        setTimeout(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        }, 0);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const matches: FindMatch[] = editor && find.open && find.query ? collectDocMatches(editor.state.doc, find.query, find.caseSensitive) : [];
  const current = matches.length > 0 ? Math.min(find.activeIndex, matches.length - 1) : 0;

  const scrollToMatch = (match: FindMatch | undefined): void => {
    if (!editor || !match) return;
    const tr = editor.state.tr
      .setSelection(TextSelection.create(editor.state.doc, match.from, match.to))
      .scrollIntoView();
    editor.view.dispatch(tr);
  };

  const closeFind = (): void => {
    setFind({ open: false, query: "", caseSensitive: find.caseSensitive, activeIndex: 0 });
    editor?.commands.focus();
  };

  const step = (direction: 1 | -1): void => {
    if (matches.length === 0) return;
    const next = (current + direction + matches.length) % matches.length;
    setFind((f) => ({ ...f, activeIndex: next }));
    scrollToMatch(matches[next]);
  };

  const replaceCurrent = (): void => {
    if (!editor || matches.length === 0) return;
    const target = matches[current]!;
    const tr = editor.state.tr;
    replaceMatchInTransaction(tr, find.query, replacement, current, find.caseSensitive);
    editor.view.dispatch(tr);
    // Continue from the first match after the inserted replacement (or wrap).
    const after = collectDocMatches(editor.state.doc, find.query, find.caseSensitive);
    const index = Math.max(0, after.findIndex((m) => m.from >= target.from + replacement.length));
    setFind((f) => ({ ...f, activeIndex: index }));
    scrollToMatch(after[index]);
  };

  const replaceEverywhere = (): void => {
    if (!editor || matches.length === 0) return;
    const tr = editor.state.tr;
    replaceAllInTransaction(tr, find.query, replacement, find.caseSensitive);
    editor.view.dispatch(tr);
    setFind((f) => ({ ...f, activeIndex: 0 }));
  };

  const counter = find.query ? (matches.length > 0 ? `${current + 1}/${matches.length}` : "0/0") : "";
  const iconButton =
    "rounded p-1 text-muted hover:bg-hover hover:text-app disabled:opacity-40";
  const textButton = "rounded border border-app px-2 py-0.5 hover:bg-hover disabled:opacity-40";
  const fieldClass = "min-w-0 rounded border border-app bg-transparent px-2 py-0.5 outline-none focus:border-accent";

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
          <TableToolbar editor={editor} />
        </div>
      ) : null}

      {editor && find.open ? (
        <div
          role="search"
          aria-label="Find and replace in page"
          className="pkms-no-print flex shrink-0 flex-wrap items-center gap-1.5 border-b border-app bg-panel px-3 py-1.5 text-xs"
        >
          <input
            ref={findInputRef}
            aria-label="Find in page"
            placeholder="Find in page"
            className={`${fieldClass} w-40`}
            value={find.query}
            onChange={(event) => {
              const query = event.target.value;
              setFind((f) => ({ ...f, query, activeIndex: 0 }));
              const first = editor ? collectDocMatches(editor.state.doc, query, find.caseSensitive)[0] : undefined;
              scrollToMatch(first);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                step(event.shiftKey ? -1 : 1);
              } else if (event.key === "Escape") {
                event.preventDefault();
                closeFind();
              }
            }}
          />
          <span aria-live="polite" className="min-w-[3rem] text-center tabular-nums text-muted">
            {counter}
          </span>
          <button type="button" aria-label="Previous match" className={iconButton} disabled={matches.length === 0} onClick={() => step(-1)}>
            <ChevronUp size={14} aria-hidden />
          </button>
          <button type="button" aria-label="Next match" className={iconButton} disabled={matches.length === 0} onClick={() => step(1)}>
            <ChevronDown size={14} aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Match case"
            aria-pressed={find.caseSensitive}
            className={`${textButton} ${find.caseSensitive ? "bg-active" : ""}`}
            onClick={() => setFind((f) => ({ ...f, caseSensitive: !f.caseSensitive, activeIndex: 0 }))}
          >
            Aa
          </button>
          <input
            aria-label="Replace with"
            placeholder="Replace with"
            className={`${fieldClass} w-40`}
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                replaceCurrent();
              } else if (event.key === "Escape") {
                event.preventDefault();
                closeFind();
              }
            }}
          />
          <button type="button" className={textButton} disabled={matches.length === 0} onClick={replaceCurrent}>
            Replace
          </button>
          <button type="button" className={textButton} disabled={matches.length === 0} onClick={replaceEverywhere}>
            Replace all
          </button>
          <button type="button" aria-label="Close find bar" className={`${iconButton} ml-auto`} onClick={closeFind}>
            <X size={14} aria-hidden />
          </button>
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
            {editor ? <EditorBubbleMenu editor={editor} /> : null}
            <EditorContent editor={editor} className="pkms-editor" />
          </div>
        </div>
      </div>
    </div>
  );
}
