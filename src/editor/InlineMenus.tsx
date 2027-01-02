"use client";

import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Code, Highlighter, Italic, Link as LinkIcon, Strikethrough, Underline } from "lucide-react";
import { useCallback, useRef, type FocusEvent, type ReactNode } from "react";

/* ------------------------------- bubble menu ------------------------------ */

export type BubbleActionId = "bold" | "italic" | "underline" | "strike" | "code" | "highlight" | "link";

interface BubbleAction {
  id: BubbleActionId;
  label: string;
  shortcut?: string;
  isActive: (editor: Editor) => boolean;
  run: (editor: Editor) => void;
}

/** Same normalisation as the toolbar's Link button: empty removes, bare hosts get https://. */
function hrefFromLinkInput(input: string): string {
  return /^[a-z][a-z0-9+.-]*:/i.test(input) || input.startsWith("#") ? input : `https://${input}`;
}

function promptLink(editor: Editor): void {
  const previous = (editor.getAttributes("link").href as string | undefined) ?? "";
  const input = window.prompt("Link URL (empty to remove)", previous);
  if (input === null) return;
  const url = input.trim();
  if (!url) {
    editor.chain().focus().unsetLink().run();
    return;
  }
  editor.chain().focus().extendMarkRange("link").setLink({ href: hrefFromLinkInput(url) }).run();
}

export const BUBBLE_ACTIONS: BubbleAction[] = [
  {
    id: "bold",
    label: "Bold",
    shortcut: "Mod-B",
    isActive: (ed) => ed.isActive("bold"),
    run: (ed) => void ed.chain().focus().toggleBold().run(),
  },
  {
    id: "italic",
    label: "Italic",
    shortcut: "Mod-I",
    isActive: (ed) => ed.isActive("italic"),
    run: (ed) => void ed.chain().focus().toggleItalic().run(),
  },
  {
    id: "underline",
    label: "Underline",
    shortcut: "Mod-U",
    isActive: (ed) => ed.isActive("underline"),
    run: (ed) => void ed.chain().focus().toggleUnderline().run(),
  },
  {
    id: "strike",
    label: "Strikethrough",
    shortcut: "Mod-Shift-S",
    isActive: (ed) => ed.isActive("strike"),
    run: (ed) => void ed.chain().focus().toggleStrike().run(),
  },
  {
    id: "code",
    label: "Inline code",
    shortcut: "Mod-E",
    isActive: (ed) => ed.isActive("code"),
    run: (ed) => void ed.chain().focus().toggleCode().run(),
  },
  {
    id: "highlight",
    label: "Highlight",
    shortcut: "Mod-Shift-H",
    isActive: (ed) => ed.isActive("highlight"),
    run: (ed) => void ed.chain().focus().toggleHighlight().run(),
  },
  {
    id: "link",
    label: "Link",
    isActive: (ed) => ed.isActive("link"),
    run: promptLink,
  },
];

export interface BubbleMenuItem {
  id: BubbleActionId;
  label: string;
  pressed: boolean;
}

/** Labels and active (pressed) state of every bubble-menu action for the current selection. */
export function bubbleMenuItems(editor: Editor): BubbleMenuItem[] {
  return BUBBLE_ACTIONS.map((action) => ({ id: action.id, label: action.label, pressed: action.isActive(editor) }));
}

export function runBubbleAction(editor: Editor, id: BubbleActionId): void {
  BUBBLE_ACTIONS.find((action) => action.id === id)?.run(editor);
}

/**
 * Shown only for a non-empty text selection outside code blocks. Node selections (e.g. a
 * horizontal rule or an image) and cell selections are not TextSelections and hide the menu.
 */
export function shouldShowBubbleMenu(editor: Editor, state: EditorState): boolean {
  const { selection } = state;
  if (!(selection instanceof TextSelection)) return false;
  if (selection.from === selection.to) return false;
  return !editor.isActive("codeBlock");
}

export const BUBBLE_MENU_PLUGIN_KEY = new PluginKey("editorBubbleMenu");

/** True when the bubble menu element contains the focused element (keyboard navigation inside the menu). */
export function isElementFocusWithin(element: HTMLElement | null, active: Element | null): boolean {
  return !!element && !!active && element.contains(active);
}

/**
 * E-01: visibility combines the selection rules with focus located either in the editor or inside
 * the bubble menu itself. Previously requiring only `view.hasFocus()` hid the menu when keyboard
 * focus moved from the editor into the menu.
 */
export function isBubbleMenuVisible(
  editor: Editor,
  state: EditorState,
  focus: { editorFocused: boolean; menuFocused: boolean },
): boolean {
  if (!focus.editorFocused && !focus.menuFocused) return false;
  return shouldShowBubbleMenu(editor, state);
}

/**
 * When focus leaves the bubble menu it hides only if the new focus target is neither the menu itself
 * nor the editor. Returning to the editor keeps the menu available for the current selection.
 */
export function shouldHideBubbleMenuOnBlur(
  relatedTarget: Node | null,
  menu: HTMLElement | null,
  editorDom: HTMLElement | null,
): boolean {
  if (relatedTarget) {
    if (menu?.contains(relatedTarget)) return false;
    if (editorDom?.contains(relatedTarget)) return false;
  }
  return true;
}

const BUBBLE_ICONS: Record<BubbleActionId, ReactNode> = {
  bold: <span aria-hidden className="text-sm font-bold">B</span>,
  italic: <Italic size={15} aria-hidden />,
  underline: <Underline size={15} aria-hidden />,
  strike: <Strikethrough size={15} aria-hidden />,
  code: <Code size={15} aria-hidden />,
  highlight: <Highlighter size={15} aria-hidden />,
  link: <LinkIcon size={15} aria-hidden />,
};

function itemsEqual(a: BubbleMenuItem[], b: BubbleMenuItem[] | null): boolean {
  return !!b && a.length === b.length && a.every((item, i) => item.id === b[i]?.id && item.pressed === b[i]?.pressed);
}

/** Floating formatting strip shown above a non-empty text selection. */
export function EditorBubbleMenu({ editor }: { editor: Editor }) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const items = useEditorState({
    editor,
    selector: ({ editor: ed }) => bubbleMenuItems(ed),
    equalityFn: itemsEqual,
  });

  const handleShouldShow = useCallback(
    ({ editor: ed, state, view }: { editor: Editor; state: EditorState; view: EditorView }) =>
      isBubbleMenuVisible(ed, state, {
        editorFocused: view.hasFocus(),
        menuFocused: isElementFocusWithin(menuRef.current, document.activeElement),
      }),
    [],
  );

  const handleMenuBlur = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      if (editor.isDestroyed) return;
      const related = (event.relatedTarget as Node | null) ?? null;
      if (!shouldHideBubbleMenuOnBlur(related, menuRef.current, editor.view.dom)) return;
      editor.view.dispatch(editor.state.tr.setMeta(BUBBLE_MENU_PLUGIN_KEY, "hide"));
    },
    [editor],
  );

  return (
    <BubbleMenu
      ref={menuRef}
      editor={editor}
      pluginKey={BUBBLE_MENU_PLUGIN_KEY}
      options={{ placement: "top", offset: 8 }}
      shouldShow={handleShouldShow}
      onBlur={handleMenuBlur}
      role="toolbar"
      aria-label="Text formatting"
      className="flex items-center gap-0.5 rounded-lg border border-app bg-panel p-1 shadow-pop"
    >
      {items.map((item) => {
        const action = BUBBLE_ACTIONS.find((a) => a.id === item.id);
        return (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            title={action?.shortcut ? `${item.label} (${action.shortcut})` : item.label}
            aria-pressed={item.pressed}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => runBubbleAction(editor, item.id)}
            className={`inline-flex h-7 min-w-7 items-center justify-center rounded px-1.5 hover:bg-hover ${
              item.pressed ? "bg-active text-[color:var(--accent)]" : ""
            }`}
          >
            {BUBBLE_ICONS[item.id]}
          </button>
        );
      })}
    </BubbleMenu>
  );
}

/* ------------------------------- table strip ------------------------------ */

export type TableAction =
  | "addRowBefore"
  | "addRowAfter"
  | "addColumnBefore"
  | "addColumnAfter"
  | "deleteRow"
  | "deleteColumn"
  | "mergeCells"
  | "splitCell"
  | "toggleHeaderRow"
  | "deleteTable";

export const TABLE_ACTIONS: { id: TableAction; label: string }[] = [
  { id: "addRowBefore", label: "Add row above" },
  { id: "addRowAfter", label: "Add row below" },
  { id: "addColumnBefore", label: "Add column left" },
  { id: "addColumnAfter", label: "Add column right" },
  { id: "deleteRow", label: "Delete row" },
  { id: "deleteColumn", label: "Delete column" },
  { id: "mergeCells", label: "Merge cells" },
  { id: "splitCell", label: "Split cell" },
  { id: "toggleHeaderRow", label: "Toggle header row" },
  { id: "deleteTable", label: "Delete table" },
];

/** Whether the table command can run at the current selection (false outside a table). */
export function canRunTableAction(editor: Editor, action: TableAction): boolean {
  const can = editor.can() as unknown as Record<TableAction, () => boolean>;
  return can[action]();
}

/** Run one table command in a single focused chain. Returns false when the command is not applicable. */
export function runTableAction(editor: Editor, action: TableAction): boolean {
  const chain = editor.chain().focus() as unknown as Record<TableAction, () => { run: () => boolean }>;
  return chain[action]().run();
}

/** Ids of table actions that are unavailable at the current selection. */
export function disabledTableActions(editor: Editor): TableAction[] {
  if (!editor.isActive("table")) return [];
  return TABLE_ACTIONS.map((a) => a.id).filter((id) => !canRunTableAction(editor, id));
}

/** Compact strip shown only while the selection is inside a table. */
export function TableToolbar({ editor }: { editor: Editor }) {
  const snap = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      inTable: ed.isActive("table"),
      disabled: disabledTableActions(ed).join(","),
    }),
    equalityFn: (a, b) => !!b && a.inTable === b.inTable && a.disabled === b.disabled,
  });

  if (!snap.inTable) return null;
  const disabled = new Set(snap.disabled ? snap.disabled.split(",") : []);

  return (
    <div
      role="toolbar"
      aria-label="Table tools"
      className="thin-scroll flex items-center gap-1 overflow-x-auto whitespace-nowrap border-b border-app bg-panel-2 px-3 py-1 text-xs"
    >
      {TABLE_ACTIONS.map((action) => (
        <button
          key={action.id}
          type="button"
          aria-label={action.label}
          title={action.label}
          disabled={disabled.has(action.id)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => runTableAction(editor, action.id)}
          className="rounded border border-app px-2 py-0.5 hover:bg-hover disabled:opacity-40"
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}
