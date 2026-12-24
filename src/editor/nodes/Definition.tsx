"use client";

import { mergeAttributes, Node } from "@tiptap/core";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";

function DefinitionView({ node, updateAttributes }: NodeViewProps) {
  const term = String(node.attrs.term ?? "");
  return (
    <NodeViewWrapper className="pkms-definition" data-definition="">
      <div contentEditable={false} className="flex items-center gap-2">
        <input
          aria-label="Definition term"
          className="pkms-definition-term bg-transparent outline-none"
          placeholder="Term"
          value={term}
          onChange={(event) => updateAttributes({ term: event.target.value })}
        />
      </div>
      <NodeViewContent className="pkms-definition-body" />
    </NodeViewWrapper>
  );
}

/** Definition block: editable term + rich body. */
export const Definition = Node.create({
  name: "definition",
  group: "block",
  content: "block+",
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      term: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-term") ?? "",
        renderHTML: (attributes) => ({ "data-term": String(attributes.term ?? "") }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-definition]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-definition": "", class: "pkms-definition" }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DefinitionView);
  },
});
