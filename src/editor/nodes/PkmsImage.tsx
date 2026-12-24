"use client";

import { mergeAttributes, Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useRef, useState } from "react";
import { getAssetRepository } from "@/data/clientRepos";
import { isPkmsError } from "@/domain/errors";
import { useAssetUrl } from "@/editor/useAssetUrl";

export interface PkmsImageOptions {
  notebookId: string;
  onError: (message: string) => void;
}

function ImageView({ node, updateAttributes, deleteNode, extension, selected }: NodeViewProps) {
  const options = extension.options as unknown as PkmsImageOptions;
  const assetId = typeof node.attrs.assetId === "string" ? node.attrs.assetId : "";
  const url = useAssetUrl(assetId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const alt = String(node.attrs.alt ?? "");
  const caption = String(node.attrs.caption ?? "");
  const width = typeof node.attrs.width === "number" ? node.attrs.width : null;
  const align = String(node.attrs.align ?? "center");

  const replace = async (file: File) => {
    setBusy(true);
    try {
      const asset = await getAssetRepository().putAsset({
        notebookId: options.notebookId,
        file,
        name: file.name || "image.png",
      });
      updateAttributes({ assetId: asset.id });
    } catch (error) {
      options.onError(isPkmsError(error) ? error.message : "Could not replace image");
    } finally {
      setBusy(false);
    }
  };

  return (
    <NodeViewWrapper as="figure" className="pkms-image-figure" data-align={align}>
      <div contentEditable={false}>
        {selected || busy ? (
          <div className="pkms-image-controls flex flex-wrap items-center gap-1 rounded border border-app bg-panel p-1 text-xs">
            {(["left", "center", "right"] as const).map((a) => (
              <button
                key={a}
                type="button"
                className={`rounded px-1.5 py-0.5 ${align === a ? "bg-active" : "hover:bg-hover"}`}
                onClick={() => updateAttributes({ align: a })}
                aria-label={`Align image ${a}`}
              >
                {a}
              </button>
            ))}
            <label className="flex items-center gap-1">
              <span className="text-muted">Width</span>
              <input
                type="range"
                min={25}
                max={100}
                step={5}
                value={width ?? 100}
                onChange={(event) => updateAttributes({ width: Number(event.target.value) })}
                aria-label="Image width"
              />
              <span>{width ?? 100}%</span>
            </label>
            <button type="button" className="rounded px-1.5 py-0.5 hover:bg-hover" onClick={() => fileRef.current?.click()}>
              Replace
            </button>
            <button
              type="button"
              className="rounded px-1.5 py-0.5 text-[color:var(--danger)] hover:bg-hover"
              onClick={() => deleteNode()}
            >
              Delete
            </button>
          </div>
        ) : null}
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void replace(file);
            event.target.value = "";
          }}
        />
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt={alt}
            draggable={false}
            style={{ width: width ? `${width}%` : "100%" }}
          />
        ) : (
          <div className="flex h-24 items-center justify-center rounded border border-dashed border-app text-xs text-muted">
            Loading image…
          </div>
        )}
        <div className="pkms-image-meta mt-1 flex flex-wrap gap-2 text-xs">
          <input
            aria-label="Image alt text"
            className="min-w-0 flex-1 rounded border border-app bg-transparent px-1.5 py-0.5"
            placeholder="Alt text"
            value={alt}
            onChange={(event) => updateAttributes({ alt: event.target.value })}
          />
          <input
            aria-label="Image caption"
            className="min-w-0 flex-1 rounded border border-app bg-transparent px-1.5 py-0.5"
            placeholder="Caption"
            value={caption}
            onChange={(event) => updateAttributes({ caption: event.target.value })}
          />
        </div>
      </div>
    </NodeViewWrapper>
  );
}

/** Image block backed by a content-addressed local asset (references survive moves/renames). */
export const PkmsImage = Node.create<PkmsImageOptions>({
  name: "pkmsImage",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addOptions() {
    return { notebookId: "", onError: () => undefined };
  },

  addAttributes() {
    return {
      assetId: { default: "", parseHTML: (el) => el.getAttribute("data-asset-id") ?? "", renderHTML: (a) => ({ "data-asset-id": String(a.assetId ?? "") }) },
      alt: { default: "", parseHTML: (el) => el.getAttribute("data-alt") ?? "", renderHTML: (a) => ({ "data-alt": String(a.alt ?? "") }) },
      caption: { default: "", parseHTML: (el) => el.getAttribute("data-caption") ?? "", renderHTML: (a) => ({ "data-caption": String(a.caption ?? "") }) },
      width: { default: null, parseHTML: (el) => (el.getAttribute("data-width") ? Number(el.getAttribute("data-width")) : null), renderHTML: (a) => (a.width ? { "data-width": String(a.width) } : {}) },
      align: { default: "center", parseHTML: (el) => el.getAttribute("data-align") ?? "center", renderHTML: (a) => ({ "data-align": String(a.align ?? "center") }) },
    };
  },

  parseHTML() {
    return [{ tag: "figure[data-pkms-image]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["figure", mergeAttributes(HTMLAttributes, { "data-pkms-image": "", class: "pkms-image-figure" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
});
