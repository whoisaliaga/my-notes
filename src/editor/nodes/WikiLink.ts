"use client";

import { InputRule, mergeAttributes, Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { createElement, useEffect, useState } from "react";

export interface WikiLinkTarget {
  itemId: string;
  notebookId: string;
  title: string;
}

export interface WikiLinkOptions {
  /** Resolve a `[[label]]` without a stored target to a page (by title). */
  resolveTarget?: (label: string) => Promise<WikiLinkTarget | null>;
  /** Open the target page. `notebookId` may be "" when only the item id is known. */
  onNavigate?: (target: { itemId: string; notebookId: string }) => void;
  /** Create the missing page for an unresolved link. */
  onCreatePage?: (label: string) => Promise<{ itemId: string; notebookId: string } | null>;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    wikiLink: {
      /** Insert a wiki link node. Without `targetItemId` it is resolved by label when displayed. */
      insertWikiLink: (attrs: { label: string; targetItemId?: string | null }) => ReturnType;
    };
  }
}

type LinkState =
  | { status: "pending" }
  | { status: "unresolved" }
  | { status: "resolved"; target: { itemId: string; notebookId: string; title: string } };

/*
 * The view is built with createElement (this file is .ts, not .tsx). Markup:
 * resolved → clickable accent link; unresolved → muted dashed link that creates the page on click.
 */
function WikiLinkView({ node, extension, updateAttributes }: NodeViewProps) {
  const options = extension.options as WikiLinkOptions;
  const label = String(node.attrs.label ?? "");
  const storedTarget =
    typeof node.attrs.targetItemId === "string" && node.attrs.targetItemId ? node.attrs.targetItemId : null;
  const [state, setState] = useState<LinkState>({ status: "pending" });

  useEffect(() => {
    let cancelled = false;
    if (storedTarget) {
      setState({ status: "resolved", target: { itemId: storedTarget, notebookId: "", title: label } });
    } else {
      setState({ status: "pending" });
      const lookup = options.resolveTarget ? options.resolveTarget(label) : Promise.resolve(null);
      lookup
        .then((target) => {
          if (!cancelled) setState(target ? { status: "resolved", target } : { status: "unresolved" });
        })
        .catch(() => {
          if (!cancelled) setState({ status: "unresolved" });
        });
    }
    return () => {
      cancelled = true;
    };
  }, [label, storedTarget]);

  if (state.status === "resolved") {
    const { target } = state;
    return createElement(
      NodeViewWrapper,
      { as: "span", className: "pkms-wikilink-wrapper" },
      createElement(
        "span",
        {
          contentEditable: false,
          role: "link",
          tabIndex: 0,
          "data-wikilink-state": "resolved",
          className: "cursor-pointer text-[color:var(--accent)] underline underline-offset-2",
          title: `Go to "${target.title}"`,
          onClick: (event: { preventDefault: () => void; stopPropagation: () => void }) => {
            event.preventDefault();
            event.stopPropagation();
            options.onNavigate?.({ itemId: target.itemId, notebookId: target.notebookId });
          },
        },
        label,
      ),
    );
  }

  const pending = state.status === "pending";
  return createElement(
    NodeViewWrapper,
    { as: "span", className: "pkms-wikilink-wrapper" },
    createElement(
      "span",
      {
        contentEditable: false,
        role: "link",
        tabIndex: 0,
        "data-wikilink-state": pending ? "pending" : "unresolved",
        className: "cursor-pointer text-muted underline decoration-dashed underline-offset-2",
        title: pending ? "Resolving link…" : `Page not found — click to create "${label}"`,
        onClick: (event: { preventDefault: () => void; stopPropagation: () => void }) => {
          event.preventDefault();
          event.stopPropagation();
          const create = options.onCreatePage;
          if (pending || !create) return;
          void create(label).then((created) => {
            if (!created) return;
            // The editor may already be unmounted (createItem selects the new page); the label still
            // resolves by title, so a failed attribute write is not fatal.
            try {
              updateAttributes({ targetItemId: created.itemId });
            } catch {
              /* ignored: see above */
            }
            setState({ status: "resolved", target: { ...created, title: label } });
            options.onNavigate?.(created);
          });
        },
      },
      label,
    ),
  );
}

/** Inline page reference `[[Page]]`. Stored as `{ targetItemId, label }`; atom, non-editable inside. */
export const WikiLink = Node.create<WikiLinkOptions>({
  name: "wikiLink",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return {};
  },

  addAttributes() {
    return {
      targetItemId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-target-id") || null,
        renderHTML: (attrs) => (attrs.targetItemId ? { "data-target-id": String(attrs.targetItemId) } : {}),
      },
      label: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-label") ?? el.textContent ?? "",
        renderHTML: (attrs) => ({ "data-label": String(attrs.label ?? "") }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-wikilink]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, { "data-wikilink": "", class: "pkms-wikilink" }),
      String(node.attrs.label ?? ""),
    ];
  },

  addCommands() {
    return {
      insertWikiLink:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: { label: attrs.label, targetItemId: attrs.targetItemId ?? null },
          }),
    };
  },

  /** Typing `[[Label]]` converts it to a link node; the target is resolved by label when displayed. */
  addInputRules() {
    const type = this.type;
    return [
      new InputRule({
        find: /\[\[([^[\]\n]+)\]\]$/,
        handler: ({ state, range, match }) => {
          const label = (match[1] ?? "").trim();
          if (!label) return;
          state.tr.replaceWith(range.from, range.to, type.create({ label, targetItemId: null }));
        },
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(WikiLinkView);
  },
});
