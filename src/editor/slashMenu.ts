"use client";

import { Extension, type Editor, type Range } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { applyBlock } from "@/editor/blockActions";

export type SlashCommandGroup = "Basic" | "Blocks" | "Insert" | "Media";
export type SlashFileKind = "image" | "pdf";

/** Same accept lists as the toolbar's hidden file inputs (PNG/JPEG/WebP/GIF and PDF). */
export const SLASH_FILE_ACCEPTS: Record<SlashFileKind, string> = {
  image: "image/png,image/jpeg,image/webp,image/gif",
  pdf: "application/pdf",
};

export interface SlashMenuOptions {
  /** Opens a selector and resolves with the chosen files (`[]` / `null` = cancelled). */
  pickFiles?: (kind: SlashFileKind) => Promise<File[] | null>;
  /** Persists and inserts files through the existing editor pipeline. */
  insertFiles?: (editor: Editor, files: File[]) => Promise<number>;
  /** Receives picker or insertion errors without throwing into the editor. */
  onError?: (message: string) => void;
}

export interface SlashCommand {
  id: string;
  label: string;
  hint?: string;
  group: SlashCommandGroup;
  keywords: string[];
  run: (editor: Editor, options?: SlashMenuOptions) => void;
}

/** Block commands delegate to `applyBlock` so the slash menu and the toolbar share one mapping. */
function blockCommand(
  id: string,
  label: string,
  value: string,
  group: SlashCommandGroup,
  keywords: string[],
  hint?: string,
): SlashCommand {
  return { id, label, hint, group, keywords, run: (editor) => applyBlock(editor, value) };
}

/**
 * Hidden file input picker used as the default under both web and the Tauri webview. The
 * `cancel` event resolves with an empty list in browsers that support it; in older browsers the
 * hidden input simply stays until the next selection (no data is written either way).
 */
export function pickFilesWithInput(kind: SlashFileKind, doc: Document = document): Promise<File[]> {
  return new Promise((resolve) => {
    const input = doc.createElement("input");
    input.type = "file";
    input.accept = SLASH_FILE_ACCEPTS[kind];
    input.multiple = true;
    input.tabIndex = -1;
    input.setAttribute("aria-hidden", "true");
    input.style.display = "none";
    let settled = false;
    const finish = (files: File[]): void => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => finish(input.files ? Array.from(input.files) : []));
    input.addEventListener("cancel", () => finish([]));
    doc.body.appendChild(input);
    input.click();
  });
}

/**
 * Runs a file slash command: opens the picker, handles cancellation, inserts through the injected
 * pipeline and reports errors through `onError`. Returns the number of inserted items (0 on
 * cancel/error).
 */
export async function runSlashFileCommand(
  editor: Editor,
  kind: SlashFileKind,
  options: SlashMenuOptions = {},
): Promise<number> {
  const pickFiles = options.pickFiles ?? ((k: SlashFileKind) => pickFilesWithInput(k));
  let files: File[] | null;
  try {
    files = await pickFiles(kind);
  } catch (error) {
    options.onError?.(error instanceof Error ? error.message : String(error));
    return 0;
  }
  if (!files || files.length === 0) return 0;
  if (!options.insertFiles) {
    options.onError?.("File insertion is not configured");
    return 0;
  }
  try {
    return await options.insertFiles(editor, files);
  } catch (error) {
    options.onError?.(error instanceof Error ? error.message : String(error));
    return 0;
  }
}

function mediaCommand(
  id: string,
  label: string,
  kind: SlashFileKind,
  keywords: string[],
  hint?: string,
): SlashCommand {
  return {
    id,
    label,
    hint,
    group: "Media",
    keywords,
    run: (editor, options) => void runSlashFileCommand(editor, kind, options),
  };
}

export const SLASH_COMMANDS: SlashCommand[] = [
  blockCommand("heading-1", "Heading 1", "heading:1", "Basic", ["h1", "title", "heading", "titulo", "encabezado"], "# "),
  blockCommand("heading-2", "Heading 2", "heading:2", "Basic", ["h2", "subtitle", "heading", "subtitulo"], "## "),
  blockCommand("heading-3", "Heading 3", "heading:3", "Basic", ["h3", "subheading", "heading"], "### "),
  blockCommand("bullet-list", "Bulleted list", "bulletList", "Basic", ["bullet", "list", "ul", "unordered", "lista", "vineta"], "- "),
  blockCommand("numbered-list", "Numbered list", "orderedList", "Basic", ["ordered", "numbered", "ol", "list", "numerada", "numeros"], "1. "),
  blockCommand("checklist", "Checklist", "taskList", "Basic", ["task", "todo", "check", "checkbox", "tarea", "tareas"], "[] "),
  blockCommand("quote", "Quote", "blockquote", "Basic", ["quote", "blockquote", "cita"], "> "),
  blockCommand("code-block", "Code block", "codeBlock", "Basic", ["code", "codigo", "pre", "snippet", "fence"], "```"),
  blockCommand("callout-note", "Note callout", "callout:note", "Blocks", ["note", "callout", "nota", "admonition"]),
  blockCommand("callout-warning", "Warning callout", "callout:warning", "Blocks", ["warning", "warn", "alert", "advertencia", "aviso", "callout"]),
  blockCommand("callout-observation", "Observation callout", "callout:observation", "Blocks", ["observation", "observacion", "obs", "callout"]),
  blockCommand("definition", "Definition block", "definition", "Blocks", ["definition", "definicion", "term", "glossary", "glosario"]),
  blockCommand("toggle-block", "Toggle block", "toggleBlock", "Blocks", ["toggle", "collapsible", "details", "summary", "desplegable", "colapsable"]),
  blockCommand("math-block", "Math block", "blockMath", "Blocks", ["math", "latex", "formula", "ecuacion", "katex"], "$$"),
  blockCommand("mermaid", "Mermaid diagram", "mermaid", "Blocks", ["mermaid", "diagram", "diagrama", "flowchart", "graph"]),
  {
    id: "table-3x3",
    label: "Table 3×3",
    group: "Insert",
    keywords: ["table", "tabla", "grid", "cuadricula"],
    run: (editor) => void editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: "horizontal-rule",
    label: "Horizontal rule",
    group: "Insert",
    keywords: ["hr", "divider", "rule", "separator", "separador", "linea", "line"],
    run: (editor) => void editor.chain().focus().setHorizontalRule().run(),
  },
  {
    id: "footnote",
    label: "Footnote",
    group: "Insert",
    keywords: ["footnote", "note", "nota", "nota al pie", "reference", "referencia"],
    run: (editor) => void editor.chain().focus().insertFootnote().run(),
  },
  mediaCommand(
    "insert-image",
    "Image",
    "image",
    ["image", "imagen", "picture", "photo", "foto", "media", "asset"],
    "PNG, JPEG, WebP, GIF",
  ),
  mediaCommand(
    "attach-pdf",
    "PDF attachment",
    "pdf",
    ["pdf", "adjunto", "attachment", "file", "archivo", "documento", "document"],
    "PDF",
  ),
];

/** Lowercase and strip combining marks so "Código" matches "codigo". */
function fold(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/**
 * Commands whose label or keywords contain the query (diacritic- and case-insensitive).
 * An empty query returns every command; a query containing whitespace returns none.
 */
export function filterSlashCommands(query: string): SlashCommand[] {
  if (query.length === 0) return [...SLASH_COMMANDS];
  if (/\s/.test(query)) return [];
  const needle = fold(query);
  return SLASH_COMMANDS.filter(
    (cmd) => fold(cmd.label).includes(needle) || cmd.keywords.some((k) => fold(k).includes(needle)),
  );
}

/**
 * Guard for the `/` trigger: never open inside a code block or inline code.
 * Mid-word `/` is already rejected by the suggestion matcher (`allowedPrefixes: [" "]`).
 */
export function isSlashTriggerAllowed(state: EditorState, range: Range): boolean {
  const $from = state.doc.resolve(range.from);
  if ($from.parent.type.spec.code) return false;
  return !$from.marks().some((mark) => mark.type.name === "code");
}

export const SLASH_MENU_PLUGIN_KEY = new PluginKey("slashMenuSuggestion");

export const SLASH_POPUP_MARGIN = 8;
export const SLASH_POPUP_GAP = 4;

export interface SlashPopupRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface SlashPopupSize {
  width: number;
  height: number;
}

export interface SlashPopupViewport {
  width: number;
  height: number;
}

/**
 * E-03: keep the slash popup inside the viewport. Horizontally clamps to the viewport margins;
 * vertically prefers below the caret, flips above when there is not enough room below and, if
 * neither fits, clamps inside the viewport.
 */
export function computeSlashPopupPosition(
  anchor: SlashPopupRect,
  viewport: SlashPopupViewport,
  popup: SlashPopupSize,
  opts: { margin?: number; gap?: number } = {},
): { left: number; top: number; placement: "below" | "above" } {
  const margin = opts.margin ?? SLASH_POPUP_MARGIN;
  const gap = opts.gap ?? SLASH_POPUP_GAP;
  const maxLeft = Math.max(margin, viewport.width - popup.width - margin);
  const left = Math.min(Math.max(anchor.left, margin), maxLeft);
  const maxTop = Math.max(margin, viewport.height - popup.height - margin);
  const below = anchor.bottom + gap;
  const above = anchor.top - gap - popup.height;
  let top = below;
  let placement: "below" | "above" = "below";
  if (below <= maxTop) {
    top = below;
  } else if (above >= margin) {
    top = above;
    placement = "above";
  } else {
    top = Math.min(Math.max(below, margin), maxTop);
  }
  top = Math.min(Math.max(top, margin), maxTop);
  return { left, top, placement };
}

export const SlashMenu = Extension.create<SlashMenuOptions>({
  name: "slashMenu",

  addOptions() {
    return {
      pickFiles: (kind: SlashFileKind) => pickFilesWithInput(kind),
      onError: () => undefined,
    };
  },

  addProseMirrorPlugins() {
    const options = this.options;
    return [
      Suggestion<SlashCommand, SlashCommand>({
        editor: this.editor,
        pluginKey: SLASH_MENU_PLUGIN_KEY,
        char: "/",
        allowSpaces: false,
        allowToIncludeChar: false,
        allowedPrefixes: [" "],
        startOfLine: false,
        items: ({ query }) => filterSlashCommands(query),
        allow: ({ state, range }) => isSlashTriggerAllowed(state, range),
        command: ({ editor, range, props }: { editor: Editor; range: Range; props: SlashCommand }) => {
          editor.chain().focus().deleteRange(range).run();
          props.run(editor, options);
        },
        render: () => createSlashPopup(),
      }),
    ];
  },
});

const POPUP_STYLE: Partial<CSSStyleDeclaration> = {
  position: "fixed",
  zIndex: "60",
  minWidth: "220px",
  maxWidth: "300px",
  maxHeight: "320px",
  overflowY: "auto",
  padding: "4px",
  background: "var(--panel)",
  border: "1px solid var(--border)",
  borderRadius: "8px",
  boxShadow: "0 8px 24px rgba(0,0,0,.12)",
  font: "12px system-ui, sans-serif",
};

const ITEM_STYLE: Partial<CSSStyleDeclaration> = {
  display: "flex",
  width: "100%",
  justifyContent: "space-between",
  gap: "12px",
  textAlign: "left",
  padding: "4px 8px",
  borderRadius: "6px",
  cursor: "pointer",
  background: "transparent",
  border: "none",
  color: "inherit",
};

const HEADER_STYLE: Partial<CSSStyleDeclaration> = {
  padding: "6px 8px 2px",
  fontSize: "10px",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  opacity: "0.6",
};

type SlashProps = SuggestionProps<SlashCommand, SlashCommand>;

let popupInstance = 0;

/** Plain-DOM grouped popup (no tippy), keyboard driven through the suggestion render callbacks. */
export function createSlashPopup() {
  const popupId = `pkms-slash-menu-${(popupInstance += 1)}`;
  let popup: HTMLDivElement | null = null;
  let latest: SlashProps | null = null;
  let selected = 0;
  let dismissed = false;
  let watchedEditor: Editor | null = null;
  let activeEditorDom: HTMLElement | null = null;
  let positionListeners = false;

  const syncEditorAria = (props: SlashProps, activeOptionId: string): void => {
    const dom = props.editor.view.dom;
    activeEditorDom = dom;
    dom.setAttribute("aria-controls", popupId);
    dom.setAttribute("aria-expanded", "true");
    dom.setAttribute("aria-activedescendant", activeOptionId);
  };

  const clearEditorAria = (): void => {
    const dom = activeEditorDom;
    activeEditorDom = null;
    if (!dom) return;
    dom.removeAttribute("aria-controls");
    dom.removeAttribute("aria-activedescendant");
    dom.setAttribute("aria-expanded", "false");
  };

  const positionPopup = (): void => {
    if (!popup || !latest) return;
    const rect = latest.clientRect?.();
    if (!rect) return;
    const viewport = {
      width: document.documentElement.clientWidth || window.innerWidth || 0,
      height: document.documentElement.clientHeight || window.innerHeight || 0,
    };
    const pos = computeSlashPopupPosition(
      { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
      viewport,
      { width: popup.offsetWidth, height: popup.offsetHeight },
    );
    popup.style.left = `${pos.left}px`;
    popup.style.top = `${pos.top}px`;
  };

  const attachPositionListeners = (): void => {
    if (positionListeners) return;
    positionListeners = true;
    window.addEventListener("resize", positionPopup);
    window.addEventListener("scroll", positionPopup, true);
  };

  const detachPositionListeners = (): void => {
    if (!positionListeners) return;
    positionListeners = false;
    window.removeEventListener("resize", positionPopup);
    window.removeEventListener("scroll", positionPopup, true);
  };

  const hide = (): void => {
    detachPositionListeners();
    popup?.remove();
    popup = null;
    clearEditorAria();
  };

  // Closing on blur: the popup is dismissed until the next suggestion starts.
  const onBlur = (): void => {
    dismissed = true;
    hide();
  };

  const paint = (props: SlashProps): void => {
    latest = props;
    const items = props.items ?? [];
    if (dismissed || items.length === 0) {
      hide();
      return;
    }
    if (!popup) {
      popup = document.createElement("div");
      popup.id = popupId;
      popup.setAttribute("role", "listbox");
      popup.setAttribute("aria-label", "Insert block");
      popup.setAttribute("data-slash-menu", "");
      Object.assign(popup.style, POPUP_STYLE);
      document.body.appendChild(popup);
    }
    selected = Math.max(0, Math.min(selected, items.length - 1));

    const nodes: HTMLElement[] = [];
    let group: string | null = null;
    items.forEach((item, index) => {
      if (item.group !== group) {
        group = item.group;
        const header = document.createElement("div");
        header.setAttribute("role", "presentation");
        header.textContent = item.group;
        Object.assign(header.style, HEADER_STYLE);
        nodes.push(header);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.id = `${popupId}-option-${index}`;
      button.tabIndex = -1;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(index === selected));
      button.setAttribute("data-slash-command", item.id);
      const label = document.createElement("span");
      label.textContent = item.label;
      button.appendChild(label);
      if (item.hint) {
        const hint = document.createElement("span");
        hint.textContent = item.hint;
        hint.style.opacity = "0.5";
        hint.style.fontFamily = "monospace";
        button.appendChild(hint);
      }
      Object.assign(button.style, ITEM_STYLE, index === selected ? { background: "var(--hover, rgba(0,0,0,.06))" } : {});
      // mousedown keeps the editor selection and focus; the click is what commits the command.
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => props.command(item));
      nodes.push(button);
    });
    popup.replaceChildren(...nodes);
    positionPopup();
    attachPositionListeners();
    syncEditorAria(props, `${popupId}-option-${selected}`);
  };

  const unwatch = (): void => {
    watchedEditor?.off("blur", onBlur);
    watchedEditor = null;
  };

  return {
    onStart: (props: SlashProps) => {
      dismissed = false;
      selected = 0;
      unwatch();
      watchedEditor = props.editor;
      watchedEditor.on("blur", onBlur);
      paint(props);
    },
    onUpdate: (props: SlashProps) => {
      paint(props);
    },
    onKeyDown: ({ event }: SuggestionKeyDownProps): boolean => {
      if (!popup || !latest || dismissed) return false;
      const count = latest.items?.length ?? 0;
      if (count === 0) return false;
      if (event.key === "ArrowDown") {
        selected = (selected + 1) % count;
        paint(latest);
        return true;
      }
      if (event.key === "ArrowUp") {
        selected = (selected - 1 + count) % count;
        paint(latest);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const item = latest.items?.[selected];
        if (!item) return false;
        latest.command(item);
        return true;
      }
      if (event.key === "Escape") {
        dismissed = true;
        hide();
        return true;
      }
      return false;
    },
    onExit: () => {
      unwatch();
      hide();
      latest = null;
    },
  };
}
