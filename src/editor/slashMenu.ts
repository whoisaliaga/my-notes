"use client";

import { Extension, type Editor, type Range } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { applyBlock } from "@/editor/blockActions";

export interface SlashCommand {
  id: string;
  label: string;
  hint?: string;
  group: "Basic" | "Blocks" | "Insert";
  keywords: string[];
  run: (editor: Editor) => void;
}

const GROUP_ORDER: SlashCommand["group"][] = ["Basic", "Blocks", "Insert"];

/** Block commands delegate to `applyBlock` so the slash menu and the toolbar share one mapping. */
function blockCommand(
  id: string,
  label: string,
  value: string,
  group: SlashCommand["group"],
  keywords: string[],
  hint?: string,
): SlashCommand {
  return { id, label, hint, group, keywords, run: (editor) => applyBlock(editor, value) };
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

/**
 * `/` suggestion: lists SLASH_COMMANDS while typing a single word after whitespace or at the start
 * of a textblock. Selecting a command deletes the `/query` range and runs the command.
 */
export const SlashMenu = Extension.create({
  name: "slashMenu",

  addProseMirrorPlugins() {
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
          props.run(editor);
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

/** Plain-DOM grouped popup (no tippy), keyboard driven through the suggestion render callbacks. */
function createSlashPopup() {
  let popup: HTMLDivElement | null = null;
  let latest: SlashProps | null = null;
  let selected = 0;
  let dismissed = false;
  let watchedEditor: Editor | null = null;

  const hide = (): void => {
    popup?.remove();
    popup = null;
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
      popup.setAttribute("role", "listbox");
      popup.setAttribute("aria-label", "Insert block");
      popup.setAttribute("data-slash-menu", "");
      Object.assign(popup.style, POPUP_STYLE);
      document.body.appendChild(popup);
    }
    selected = Math.min(selected, items.length - 1);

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

    const rect = props.clientRect?.();
    if (rect) {
      popup.style.left = `${rect.left}px`;
      popup.style.top = `${rect.bottom + 4}px`;
    }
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
