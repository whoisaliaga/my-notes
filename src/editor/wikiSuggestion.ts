"use client";

import { Extension, type Editor, type Range } from "@tiptap/core";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import "@/editor/nodes/WikiLink";

export interface WikiSuggestionItem {
  itemId: string;
  title: string;
  notebookId: string;
}

export interface WikiSuggestionOptions {
  /** Pages matching the query (called as the user types after `[[`). */
  listTargets: (query: string) => Promise<WikiSuggestionItem[]>;
}

const POPUP_STYLE: Partial<CSSStyleDeclaration> = {
  position: "fixed",
  zIndex: "60",
  minWidth: "200px",
  maxWidth: "320px",
  maxHeight: "240px",
  overflowY: "auto",
  padding: "4px",
  background: "var(--panel)",
  border: "1px solid var(--border)",
  borderRadius: "8px",
  boxShadow: "0 8px 24px rgba(0,0,0,.12)",
  font: "12px system-ui, sans-serif",
};

const ITEM_STYLE: Partial<CSSStyleDeclaration> = {
  display: "block",
  width: "100%",
  textAlign: "left",
  padding: "4px 8px",
  borderRadius: "6px",
  cursor: "pointer",
  background: "transparent",
  border: "none",
  color: "inherit",
};

/**
 * `[[` suggestion: lists matching pages while typing and replaces the `[[query` range with a
 * wikiLink node. Popup is a plain DOM element (no tippy), positioned from the suggestion rect.
 * Escape dismisses for the current `[[` span; ArrowUp/Down move; Enter/Tab select.
 */
export const WikiSuggestion = Extension.create<WikiSuggestionOptions>({
  name: "wikiSuggestion",

  addOptions() {
    return { listTargets: async () => [] };
  },

  addProseMirrorPlugins() {
    const listTargets = this.options.listTargets;
    return [
      Suggestion<WikiSuggestionItem, WikiSuggestionItem>({
        editor: this.editor,
        char: "[[",
        allowSpaces: true,
        allowedPrefixes: null,
        items: async ({ query }) => {
          // Once the closing brackets are typed the input rule takes over; stop suggesting.
          if (query.includes("]") || query.trim().length === 0) return [];
          return (await listTargets(query.trim())).slice(0, 12);
        },
        command: ({ editor, range, props }: { editor: Editor; range: Range; props: WikiSuggestionItem }) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .insertWikiLink({ label: props.title, targetItemId: props.itemId })
            .insertContent(" ")
            .run();
        },
        render: () => createPopupRenderer(),
      }),
    ];
  },
});

function createPopupRenderer() {
  let popup: HTMLDivElement | null = null;
  let latest: SuggestionProps<WikiSuggestionItem, WikiSuggestionItem> | null = null;
  let selected = 0;
  let dismissed = false;

  const hide = (): void => {
    popup?.remove();
    popup = null;
  };

  const paint = (props: SuggestionProps<WikiSuggestionItem, WikiSuggestionItem>): void => {
    latest = props;
    const items = props.items ?? [];
    if (dismissed || items.length === 0) {
      hide();
      return;
    }
    if (!popup) {
      popup = document.createElement("div");
      popup.setAttribute("role", "listbox");
      popup.setAttribute("data-wiki-suggestion", "");
      Object.assign(popup.style, POPUP_STYLE);
      document.body.appendChild(popup);
    }
    selected = Math.min(selected, items.length - 1);
    popup.replaceChildren(
      ...items.map((item, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", String(index === selected));
        button.textContent = item.title;
        Object.assign(button.style, ITEM_STYLE, index === selected ? { background: "var(--hover, rgba(0,0,0,.06))" } : {});
        // mousedown keeps the editor selection; the click is what commits the suggestion.
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => props.command(item));
        return button;
      }),
    );
    const rect = props.clientRect?.();
    if (rect) {
      popup.style.left = `${rect.left}px`;
      popup.style.top = `${rect.bottom + 4}px`;
    }
  };

  return {
    onStart: (props: SuggestionProps<WikiSuggestionItem, WikiSuggestionItem>) => {
      dismissed = false;
      selected = 0;
      paint(props);
    },
    onUpdate: (props: SuggestionProps<WikiSuggestionItem, WikiSuggestionItem>) => {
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
      hide();
      latest = null;
    },
  };
}
