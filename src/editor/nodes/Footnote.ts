import { mergeAttributes, Node } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    footnote: {
      insertFootnote: () => ReturnType;
    };
  }
}

function nextFootnoteId(doc: { descendants: (cb: (node: { type: { name: string }; attrs: Record<string, unknown> }) => void) => void }): number {
  let max = 0;
  doc.descendants((node) => {
    if (node.type.name === "footnoteRef" || node.type.name === "footnoteDef") {
      max = Math.max(max, Number(node.attrs.id ?? 0));
    }
  });
  return max + 1;
}

/** Inline footnote reference (superscript number). */
export const FootnoteRef = Node.create({
  name: "footnoteRef",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      id: {
        default: 1,
        parseHTML: (el) => Number(el.getAttribute("data-footnote-ref") ?? 1) || 1,
        renderHTML: (attrs) => ({ "data-footnote-ref": String(attrs.id ?? 1) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "sup[data-footnote-ref]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return [
      "sup",
      mergeAttributes(HTMLAttributes, { class: "pkms-footnote-ref" }),
      `[${String(node.attrs.id ?? 1)}]`,
    ];
  },
});

/** Footnote definition block, rendered at the bottom of the page. */
export const FootnoteDef = Node.create({
  name: "footnoteDef",
  group: "block",
  content: "block+",
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      id: {
        default: 1,
        parseHTML: (el) => Number(el.getAttribute("data-footnote-def") ?? 1) || 1,
        renderHTML: (attrs) => ({ "data-footnote-def": String(attrs.id ?? 1) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-footnote-def]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        class: "pkms-footnote-def",
        "data-label": `Footnote ${String(node.attrs.id ?? 1)}`,
      }),
      0,
    ];
  },
});

export const Footnote = Node.create({
  name: "footnote",
  addExtensions() {
    return [FootnoteRef, FootnoteDef];
  },

  addCommands() {
    return {
      insertFootnote:
        () =>
        ({ editor, chain }) => {
          const id = nextFootnoteId(editor.state.doc);
          const refInserted = chain().focus().insertContent({ type: "footnoteRef", attrs: { id } }).run();
          if (!refInserted) return false;
          chain()
            .focus()
            .insertContentAt(editor.state.doc.content.size, {
              type: "footnoteDef",
              attrs: { id },
              content: [{ type: "paragraph" }],
            })
            .run();
          return true;
        },
    };
  },
});
