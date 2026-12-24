import { mergeAttributes, Node } from "@tiptap/core";

export type CalloutKind = "note" | "warning" | "observation";

export const CALLOUT_LABELS: Record<CalloutKind, string> = {
  note: "Note",
  warning: "Warning",
  observation: "Observation",
};

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      toggleCallout: (kind?: CalloutKind) => ReturnType;
    };
  }
}

/** Callout block: note / warning / observation. */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      kind: {
        default: "note",
        parseHTML: (element) => element.getAttribute("data-kind") ?? "note",
        renderHTML: (attributes) => ({ "data-kind": String(attributes.kind ?? "note") }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-callout]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const kind = (node.attrs.kind as CalloutKind) ?? "note";
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-callout": "",
        class: "pkms-callout",
        "data-label": CALLOUT_LABELS[kind] ?? "Note",
      }),
      0,
    ];
  },

  addCommands() {
    return {
      toggleCallout:
        (kind = "note") =>
        ({ commands }) =>
          commands.toggleWrap("callout", { kind }) || commands.setNode("callout", { kind }),
    };
  },
});
