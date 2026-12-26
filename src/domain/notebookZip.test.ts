import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildNotebookZip, type NotebookZipInput } from "./notebookZip";
import type { Asset, DocNode, Item, Notebook, PageDocRecord } from "./types";

const NOW = 1_700_000_000_000;
const HASH = "9f8e7d6c5b4a39281716151413121110aabbccddeeff00112233445566778899";
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 250]);

const notebook: Notebook = {
  id: "nb1",
  title: "Field Notes",
  description: "Things I learned",
  category: "Work",
  color: "#2563eb",
  coverAssetId: null,
  logo: { type: "emoji", value: "📘" },
  tags: ["work"],
  favorite: false,
  archivedAt: null,
  trashedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  order: 0,
  sync: null,
};

function item(partial: Partial<Item> & Pick<Item, "id" | "kind" | "title">): Item {
  return {
    notebookId: "nb1",
    parentId: null,
    icon: null,
    tags: [],
    favorite: false,
    archivedAt: null,
    trashedAt: null,
    trashedFrom: null,
    createdAt: NOW,
    updatedAt: NOW,
    order: 0,
    ...partial,
  };
}

const items: Item[] = [
  item({ id: "ch1", kind: "chapter", title: "Intro", order: 0 }),
  item({ id: "p1", kind: "page", title: "Getting Started", parentId: "ch1", order: 0 }),
  item({ id: "root", kind: "page", title: "Loose Page", order: 1 }),
];

const pngAsset: Asset = {
  id: "asset-1",
  notebookId: "nb1",
  name: "Photo.png",
  mime: "image/png",
  size: PNG.byteLength,
  hash: HASH,
  data: PNG.slice().buffer,
  createdAt: NOW,
};

const redText: DocNode = {
  type: "paragraph",
  content: [
    {
      type: "text",
      text: "warm",
      marks: [{ type: "textStyle", attrs: { color: "#ff0000" } }],
    },
  ],
};

function docRecord(itemId: string, content: DocNode[]): PageDocRecord {
  return {
    itemId,
    doc: { type: "doc", content },
    plainText: "",
    wordCount: 0,
    contentHash: `hash-${itemId}`,
    revision: 1,
    updatedAt: NOW,
  };
}

function input(overrides: Partial<NotebookZipInput> = {}): NotebookZipInput {
  const docs: Record<string, PageDocRecord> = {
    p1: docRecord("p1", [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Hello" }] },
      { type: "pkmsImage", attrs: { assetId: "asset-1", alt: "pic", caption: "", width: null, align: "center" } },
      redText,
    ]),
    root: docRecord("root", [{ type: "paragraph", content: [{ type: "text", text: "loose" }] }]),
  };
  return {
    notebook,
    items,
    docs: (id) => docs[id],
    assets: (id) => (id === "asset-1" ? pngAsset : undefined),
    ...overrides,
  };
}

describe("buildNotebookZip", () => {
  it("contains the layout entries: notebook.json, README.md, chapter pages as .md and .json, and assets", () => {
    const result = buildNotebookZip(input());
    const files = unzipSync(result.bytes);
    const keys = Object.keys(files).sort();
    expect(keys).toEqual(result.paths);
    expect(result.fileCount).toBe(keys.length);
    expect(keys).toContain("notebook.json");
    expect(keys).toContain("README.md");
    expect(keys).toContain("chapters/01-intro/getting-started.json");
    expect(keys).toContain("chapters/01-intro/getting-started.md");
    expect(keys).toContain("pages/loose-page.json");
    expect(keys).toContain("pages/loose-page.md");
    expect(keys).toContain("assets/photo-9f8e7d6c.png");
  });

  it("stores asset bytes exactly as the input bytes", () => {
    const files = unzipSync(buildNotebookZip(input()).bytes);
    expect(Array.from(files["assets/photo-9f8e7d6c.png"] ?? [])).toEqual(Array.from(PNG));
  });

  it("writes notebook.json as schema version 2 with an asset manifest", () => {
    const files = unzipSync(buildNotebookZip(input()).bytes);
    const meta = JSON.parse(new TextDecoder().decode(files["notebook.json"])) as {
      schemaVersion: number;
      title: string;
      assets: { assetId: string; path: string; hash: string }[];
      items: { id: string; path: string }[];
    };
    expect(meta.schemaVersion).toBe(2);
    expect(meta.title).toBe("Field Notes");
    expect(meta.assets).toEqual([{ assetId: "asset-1", path: "assets/photo-9f8e7d6c.png", hash: HASH }]);
    expect(meta.items.find((i) => i.id === "p1")?.path).toBe("chapters/01-intro/getting-started");
  });

  it("writes the page Markdown with the image path and the README with the contents", () => {
    const files = unzipSync(buildNotebookZip(input()).bytes);
    const md = new TextDecoder().decode(files["chapters/01-intro/getting-started.md"]);
    expect(md).toContain("# Hello");
    expect(md).toContain("![pic](assets/photo-9f8e7d6c.png)");
    const readme = new TextDecoder().decode(files["README.md"]);
    expect(readme).toContain("# Field Notes");
    expect(readme).toContain("[Getting Started](chapters/01-intro/getting-started.md)");
  });

  it("propagates lossy notes from the Markdown projection (e.g. coloured text)", () => {
    const result = buildNotebookZip(input());
    expect(result.lossy).toContain("Inline text styling dropped in Markdown: color #ff0000.");
  });

  it("is deterministic for identical input", () => {
    const a = buildNotebookZip(input()).bytes;
    const b = buildNotebookZip(input()).bytes;
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it("reports and skips an asset that disappears between layout and archiving", () => {
    let calls = 0;
    const result = buildNotebookZip(
      input({
        assets: (id) => {
          calls += 1;
          // Available for layout discovery, gone when the archive reads the bytes.
          return calls <= 1 && id === "asset-1" ? pngAsset : undefined;
        },
      }),
    );
    const files = unzipSync(result.bytes);
    expect(files["assets/photo-9f8e7d6c.png"]).toBeUndefined();
    expect(result.lossy.some((l) => l.includes('Asset "asset-1" was missing'))).toBe(true);
  });
});
