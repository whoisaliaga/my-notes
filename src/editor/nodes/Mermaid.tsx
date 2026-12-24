"use client";

import { mergeAttributes, Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useEffect, useId, useState } from "react";

let mermaidCounter = 0;

function MermaidView({ node, updateAttributes }: NodeViewProps) {
  const code = String(node.attrs.code ?? "");
  const [svg, setSvg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reactId = useId();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        const dark = document.documentElement.getAttribute("data-theme") === "dark";
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "default" });
        mermaidCounter += 1;
        const id = `pkms-mermaid-${mermaidCounter}-${reactId.replace(/[^a-zA-Z0-9]/g, "")}`;
        const result = await mermaid.render(id, code.trim() || "graph TD\n  A[Empty diagram]");
        if (!cancelled) {
          setSvg(result.svg);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setSvg("");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code, reactId]);

  return (
    <NodeViewWrapper className="pkms-mermaid" data-mermaid="">
      <div contentEditable={false}>
        <textarea
          aria-label="Mermaid source"
          className="mermaid-source w-full resize-y rounded border border-app bg-app p-2 font-mono text-xs"
          spellCheck={false}
          rows={Math.min(12, Math.max(2, code.split("\n").length))}
          value={code}
          onChange={(event) => updateAttributes({ code: event.target.value })}
        />
        {error ? (
          <pre className="pkms-mermaid-error mt-2">{error}</pre>
        ) : (
          <div
            className="mermaid-output mt-2 flex justify-center overflow-x-auto"
            // Mermaid runs with securityLevel "strict" (output sanitized by mermaid)
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}
      </div>
    </NodeViewWrapper>
  );
}

/** Mermaid diagram block, source editable and rendered live. */
export const Mermaid = Node.create({
  name: "mermaid",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      code: {
        default: "graph TD\n  A[Start] --> B[End]",
        parseHTML: (element) => element.getAttribute("data-code") ?? "",
        renderHTML: (attributes) => ({ "data-code": String(attributes.code ?? "") }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-mermaid]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { class: "pkms-mermaid", "data-mermaid": "" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MermaidView);
  },
});
