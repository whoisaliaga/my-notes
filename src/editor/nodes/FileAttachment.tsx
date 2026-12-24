"use client";

import { mergeAttributes, Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useAssetUrl, formatBytes } from "@/editor/useAssetUrl";

function FileView({ node, deleteNode }: NodeViewProps) {
  const assetId = typeof node.attrs.assetId === "string" ? node.attrs.assetId : "";
  const name = String(node.attrs.name ?? "attachment");
  const size = Number(node.attrs.size ?? 0);
  const url = useAssetUrl(assetId);

  return (
    <NodeViewWrapper className="pkms-file" data-file-attachment="">
      <div contentEditable={false} className="pkms-file flex w-full items-center gap-3">
        <span aria-hidden>📎</span>
        <div className="min-w-0 flex-1">
          <div className="pkms-file-name truncate">{name}</div>
          <div className="pkms-file-meta">{formatBytes(size)} · PDF</div>
        </div>
        {url ? (
          <a
            className="rounded border border-app px-2 py-0.5 text-xs hover:bg-hover"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open
          </a>
        ) : null}
        <button
          type="button"
          className="rounded px-2 py-0.5 text-xs text-[color:var(--danger)] hover:bg-hover"
          onClick={() => deleteNode()}
        >
          Remove
        </button>
      </div>
    </NodeViewWrapper>
  );
}

/** PDF attachment block, referencing a local content-addressed asset. */
export const FileAttachment = Node.create({
  name: "fileAttachment",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      assetId: { default: "", parseHTML: (el) => el.getAttribute("data-asset-id") ?? "", renderHTML: (a) => ({ "data-asset-id": String(a.assetId ?? "") }) },
      name: { default: "attachment.pdf", parseHTML: (el) => el.getAttribute("data-name") ?? "", renderHTML: (a) => ({ "data-name": String(a.name ?? "") }) },
      size: { default: 0, parseHTML: (el) => Number(el.getAttribute("data-size") ?? 0), renderHTML: (a) => ({ "data-size": String(a.size ?? 0) }) },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-file-attachment]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-file-attachment": "", class: "pkms-file" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FileView);
  },
});
