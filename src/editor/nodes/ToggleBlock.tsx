"use client";

import { Extension, mergeAttributes, Node } from "@tiptap/core";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import type { Node as PMNode, Schema } from "@tiptap/pm/model";
import { ChevronDown, ChevronRight } from "lucide-react";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    pkmsToggleBlock: {
      /** Insert a toggle block at the selection (replaces an empty paragraph). */
      insertToggleBlock: () => ReturnType;
      /** Open or close the toggle block that contains the selection. */
      setToggleOpen: (open: boolean) => ReturnType;
    };
  }
}

function ToggleBlockView({ node, updateAttributes }: NodeViewProps) {
  const open = node.attrs.open !== false;
  return (
    <NodeViewWrapper className="pkms-toggle" data-toggle-block="" data-open={open ? "true" : "false"}>
      <button
        type="button"
        contentEditable={false}
        aria-label="Toggle block"
        aria-expanded={open}
        title={open ? "Collapse block" : "Expand block"}
        className="pkms-toggle-btn"
        onClick={() => updateAttributes({ open: !open })}
      >
        {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
      </button>
      <NodeViewContent className="pkms-toggle-content" />
    </NodeViewWrapper>
  );
}

/** Collapsible block: a `toggleSummary` header followed by a `toggleBody`. */
export const toggleBlockNode = Node.create({
  name: "toggleBlock",
  group: "block",
  content: "toggleSummary toggleBody",
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      open: {
        default: true,
        parseHTML: (element) => element.getAttribute("data-open") !== "false",
        renderHTML: (attributes) => ({ "data-open": attributes.open === false ? "false" : "true" }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-toggle-block]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-toggle-block": "", class: "pkms-toggle" }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ToggleBlockView);
  },
});

export const toggleSummaryNode = Node.create({
  name: "toggleSummary",
  content: "inline*",
  defining: true,

  parseHTML() {
    return [{ tag: "div[data-toggle-summary]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-toggle-summary": "", class: "pkms-toggle-summary" }), 0];
  },
});

export const toggleBodyNode = Node.create({
  name: "toggleBody",
  content: "block+",
  defining: true,

  parseHTML() {
    return [{ tag: "div[data-toggle-body]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-toggle-body": "", class: "pkms-toggle-body" }), 0];
  },
});

/** Build a fresh toggle block node: "Toggle block" summary and one empty paragraph in the body. */
export function createToggleBlock(schema: Schema): PMNode {
  const summary = schema.nodes.toggleSummary?.create(null, schema.text("Toggle block"));
  const body = schema.nodes.toggleBody?.create(null, schema.nodes.paragraph?.create() ?? []);
  const block = schema.nodes.toggleBlock?.create({ open: true }, [summary, body].filter(Boolean) as PMNode[]);
  if (!block) throw new Error("Editor schema is missing the toggle block node type");
  return block;
}

/** Toggle block nodes and their insert/open commands. Register once via `buildExtensions`. */
export const ToggleBlock = Extension.create({
  name: "pkmsToggleBlock",

  addExtensions() {
    return [toggleBlockNode, toggleSummaryNode, toggleBodyNode];
  },

  addCommands() {
    return {
      insertToggleBlock:
        () =>
        ({ state, tr, dispatch }) => {
          const block = createToggleBlock(state.schema);
          const { $from } = state.selection;
          const emptyParagraph = $from.parent.type.name === "paragraph" && $from.parent.content.size === 0;
          if (emptyParagraph) {
            tr.replaceWith($from.before(), $from.after(), block);
          } else {
            // Insert after the top-level block that holds the selection so existing text is never split.
            tr.insert($from.after(1), block);
          }
          if (dispatch) dispatch(tr.scrollIntoView());
          return true;
        },
      setToggleOpen:
        (open: boolean) =>
        ({ state, tr, dispatch }) => {
          const { $from } = state.selection;
          for (let depth = $from.depth; depth > 0; depth -= 1) {
            const node = $from.node(depth);
            if (node.type.name !== "toggleBlock") continue;
            if (dispatch) {
              tr.setNodeMarkup($from.before(depth), undefined, { ...node.attrs, open });
              dispatch(tr);
            }
            return true;
          }
          return false;
        },
    };
  },
});
