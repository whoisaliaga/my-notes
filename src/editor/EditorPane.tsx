"use client";

import { DragHandle } from "@tiptap/extension-drag-handle-react";
import { TextSelection } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import { GripVertical } from "lucide-react";
import { useState, type CSSProperties } from "react";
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

/**
 * Block editor for one page. Parents render it with `key={itemId}` so each page gets a fresh editor.
 * The initial document is read once on mount; edits flow back to the workspace store via `updateDoc`.
 */
export function EditorPane({ itemId, notebookId }: EditorPaneProps) {
  const [extensions] = useState(() => buildExtensions({ notebookId, onError: reportError }));
  const [initialDoc] = useState(() => useWorkspace.getState().doc);
  const [blockSpacing, setBlockSpacing] = useState("0.5rem");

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
      {editor ? <Toolbar editor={editor} onBlockSpacingChange={setBlockSpacing} /> : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {editor ? (
          <DragHandle editor={editor} className="pkms-drag-handle">
            <GripVertical size={16} aria-hidden />
          </DragHandle>
        ) : null}
        <EditorContent editor={editor} className="pkms-editor" />
      </div>
    </div>
  );
}
