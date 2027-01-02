"use client";

import { Extension, type Editor, type Extensions } from "@tiptap/core";
import { BlockMath, InlineMath } from "@tiptap/extension-mathematics";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { Color } from "@tiptap/extension-color";
import { Highlight } from "@tiptap/extension-highlight";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Table } from "@tiptap/extension-table";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { TableRow } from "@tiptap/extension-table-row";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import { TextAlign } from "@tiptap/extension-text-align";
import { FontFamily, FontSize, LineHeight, TextStyle } from "@tiptap/extension-text-style";
import { StarterKit } from "@tiptap/starter-kit";
import type { EditorView } from "@tiptap/pm/view";
import { Selection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import { common, createLowlight } from "lowlight";
import { getAssetRepository } from "@/data/clientRepos";
import { isPkmsError } from "@/domain/errors";
import { Callout } from "@/editor/nodes/Callout";
import { Definition } from "@/editor/nodes/Definition";
import { Footnote } from "@/editor/nodes/Footnote";
import { Indent } from "@/editor/nodes/Indent";
import { FileAttachment } from "@/editor/nodes/FileAttachment";
import { Mermaid } from "@/editor/nodes/Mermaid";
import { ToggleBlock } from "@/editor/nodes/ToggleBlock";
import { PkmsImage } from "@/editor/nodes/PkmsImage";
import { WikiLink, type WikiLinkOptions } from "@/editor/nodes/WikiLink";
import { SlashMenu } from "@/editor/slashMenu";
import { WikiSuggestion, type WikiSuggestionItem } from "@/editor/wikiSuggestion";

const lowlight = createLowlight(common);

export const MATH_KATEX_OPTIONS = { throwOnError: false, trust: false, strict: "ignore" } as const;

/* ------------------------- block move (top-level) ------------------------- */

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    blockMove: {
      moveBlockUp: () => ReturnType;
      moveBlockDown: () => ReturnType;
    };
  }
}

/**
 * Swap the top-level block under the selection with its previous/next sibling.
 * Returns false (no-op) at the document edges.
 */
export function moveTopLevelBlock(
  state: EditorState,
  tr: Transaction,
  direction: -1 | 1,
): boolean {
  const { doc, selection } = state;
  const index = selection.$from.index(0);
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= doc.childCount) return false;

  const blocks: { node: PMNode; start: number }[] = [];
  let offset = 0;
  doc.forEach((node) => {
    blocks.push({ node, start: offset });
    offset += node.nodeSize;
  });
  const current = blocks[index];
  const target = blocks[targetIndex];
  if (!current || !target) return false;

  const first = direction < 0 ? target : current;
  const second = direction < 0 ? current : target;
  const from = first.start;
  const to = second.start + second.node.nodeSize;
  tr.replaceWith(from, to, [second.node, first.node]);

  // Keep the caret in the moved block: it is first when moving up, second when moving down.
  const newStart = direction < 0 ? from : from + target.node.nodeSize;
  tr.setSelection(Selection.near(tr.doc.resolve(newStart), 1));
  tr.scrollIntoView();
  return true;
}

export const BlockMove = Extension.create({
  name: "blockMove",

  addCommands() {
    return {
      moveBlockUp:
        () =>
        ({ state, tr, dispatch }) => {
          if (!moveTopLevelBlock(state, tr, -1)) return false;
          if (dispatch) dispatch(tr);
          return true;
        },
      moveBlockDown:
        () =>
        ({ state, tr, dispatch }) => {
          if (!moveTopLevelBlock(state, tr, 1)) return false;
          if (dispatch) dispatch(tr);
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      "Alt-Shift-ArrowUp": () => this.editor.commands.moveBlockUp(),
      "Alt-Shift-ArrowDown": () => this.editor.commands.moveBlockDown(),
    };
  },
});

/* ------------------------------ math editing ----------------------------- */

/** Late-bound editor reference so math node click handlers (created before the editor) can update nodes. */
interface EditorRef {
  editor: Editor | null;
}

function editMath(ref: EditorRef, kind: "inline" | "block", node: PMNode, pos: number): void {
  const editor = ref.editor;
  if (!editor) return;
  const current = typeof node.attrs.latex === "string" ? node.attrs.latex : "";
  const next = window.prompt("LaTeX", current);
  if (next === null) return;
  if (kind === "inline") editor.commands.updateInlineMath({ latex: next, pos });
  else editor.commands.updateBlockMath({ latex: next, pos });
}

/* ------------------------------- extensions ------------------------------ */

export interface BuildExtensionsOptions {
  notebookId: string;
  onError: (message: string) => void;
  /** Wiki link callbacks (resolution, navigation, page creation) and the `[[` suggestion source. */
  wiki?: WikiLinkOptions & {
    listTargets?: (query: string) => Promise<WikiSuggestionItem[]>;
    /** Defaults to true when `listTargets` is given. */
    suggestionsEnabled?: boolean;
  };
}

/** Full Tiptap v3 extension set for the PKMS block editor. */
export function buildExtensions(opts: BuildExtensionsOptions): Extensions {
  const editorRef: EditorRef = { editor: null };

  const BindEditor = Extension.create({
    name: "pkmsBindEditor",
    onCreate() {
      editorRef.editor = this.editor;
    },
    onDestroy() {
      editorRef.editor = null;
    },
  });

  return [
    StarterKit.configure({
      codeBlock: false,
      link: {
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { class: "pkms-link", rel: "noopener noreferrer nofollow", target: "_blank" },
      },
      heading: { levels: [1, 2, 3, 4, 5, 6] },
    }),
    CodeBlockLowlight.configure({ lowlight }),
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    LineHeight,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    Placeholder.configure({ placeholder: "Start writing, or type / for blocks…" }),
    Callout,
    Definition,
    ToggleBlock,
    Footnote,
    Mermaid,
    PkmsImage.configure({ notebookId: opts.notebookId, onError: opts.onError }),
    FileAttachment,
    Indent,
    InlineMath.configure({
      katexOptions: MATH_KATEX_OPTIONS,
      onClick: (node, pos) => editMath(editorRef, "inline", node, pos),
    }),
    BlockMath.configure({
      katexOptions: MATH_KATEX_OPTIONS,
      onClick: (node, pos) => editMath(editorRef, "block", node, pos),
    }),
    BlockMove,
    WikiLink.configure({
      resolveTarget: opts.wiki?.resolveTarget,
      onNavigate: opts.wiki?.onNavigate,
      onCreatePage: opts.wiki?.onCreatePage,
    }),
    ...(opts.wiki?.listTargets && opts.wiki.suggestionsEnabled !== false
      ? [WikiSuggestion.configure({ listTargets: opts.wiki.listTargets })]
      : []),
    SlashMenu.configure({
      insertFiles: (editor, files) =>
        insertFilesAtSelection(editor.view, files, { notebookId: opts.notebookId, onError: opts.onError }),
    }),
    BindEditor,
  ];
}

/* ------------------------------- uploads --------------------------------- */

/**
 * Store files as assets and insert them at the current selection of the view.
 * Images become `pkmsImage` nodes, PDFs `fileAttachment` nodes. Each failure is reported via
 * `onError` and nothing is inserted for that file. Returns the number of inserted nodes.
 */
export async function insertFilesAtSelection(
  view: EditorView,
  files: File[],
  opts: { notebookId: string; onError: (message: string) => void },
): Promise<number> {
  let inserted = 0;
  for (const file of files) {
    try {
      const asset = await getAssetRepository().putAsset({
        notebookId: opts.notebookId,
        file,
        name: file.name || "file",
      });
      if (view.isDestroyed) return inserted;
      const { schema } = view.state;
      const isImage = asset.mime.startsWith("image/");
      const nodeType = isImage ? schema.nodes.pkmsImage : schema.nodes.fileAttachment;
      if (!nodeType) throw new Error("Editor schema is missing a file node type");
      const node = isImage
        ? nodeType.create({ assetId: asset.id, alt: asset.name })
        : nodeType.create({ assetId: asset.id, name: asset.name, size: asset.size });
      view.dispatch(view.state.tr.replaceSelectionWith(node).scrollIntoView());
      inserted += 1;
    } catch (error) {
      opts.onError(isPkmsError(error) ? error.message : `Could not upload "${file.name}"`);
    }
  }
  view.focus();
  return inserted;
}
