import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AssetRepository } from "@/data/assets";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { setAssetRepositoryForTests, setRepositoryForTests } from "@/data/clientRepos";
import { PkmsRepository } from "@/data/repository";
import { DEFAULT_SETTINGS } from "@/domain/types";
import { useWorkspace } from "@/state/workspace";
import { ImportDialog } from "./ImportDialog";

let db: PkmsDatabase;
let repo: PkmsRepository;

beforeEach(() => {
  db = createDatabase(`pkms-import-dialog-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  repo = new PkmsRepository(db);
  setRepositoryForTests(repo);
  setAssetRepositoryForTests(new AssetRepository(db));
  useWorkspace.setState({
    ready: true,
    settings: DEFAULT_SETTINGS,
    notebooks: [],
    selectedNotebookId: null,
    items: [],
    selectedItemId: null,
    doc: null,
    toasts: [],
    dialog: { kind: "import" },
    templates: [],
  });
});

afterEach(async () => {
  cleanup();
  setRepositoryForTests(null);
  setAssetRepositoryForTests(null);
  await db.delete();
  db.close();
});

/** A File whose webkitRelativePath is set the way a folder picker reports it. */
function inFolder(file: File, relativePath: string): File {
  Object.defineProperty(file, "webkitRelativePath", { value: relativePath });
  return file;
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe("ImportDialog", () => {
  it("imports a Markdown file as a root page of a new notebook and closes", async () => {
    render(<ImportDialog />);
    const file = new File(["# Hello\n\nSome **bold** text"], "My note.md", { type: "text/markdown" });
    fireEvent.change(screen.getByLabelText("Markdown files"), { target: { files: [file] } });

    await waitFor(() => expect(useWorkspace.getState().dialog).toBeNull());
    const [notebook] = await repo.listNotebooks();
    expect(notebook?.title).toBe("Imported notes");
    expect(useWorkspace.getState().selectedNotebookId).toBe(notebook?.id);

    const pages = (await repo.listItems(notebook?.id ?? "")).filter((i) => i.kind === "page");
    expect(pages.map((p) => p.title)).toEqual(["My note"]);
    expect(pages[0]?.parentId).toBeNull();
    const record = await repo.getDoc(pages[0]?.id ?? "");
    expect(record?.doc.content?.[0]).toMatchObject({ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Hello" }] });
    expect(record?.doc.content?.[1]?.content).toContainEqual({ type: "text", text: "bold", marks: [{ type: "bold" }] });
  });

  it("folder mode: the root folder becomes the notebook, subfolders become chapters", async () => {
    render(<ImportDialog />);
    const lecture = inFolder(new File(["# Lecture\n"], "lecture.md", { type: "text/markdown" }), "Course/01 Intro/lecture.md");
    const readme = inFolder(new File(["# Readme\n"], "readme.md", { type: "text/markdown" }), "Course/readme.md");
    fireEvent.change(screen.getByLabelText("Markdown folder"), { target: { files: [lecture, readme] } });

    await waitFor(() => expect(useWorkspace.getState().dialog).toBeNull());
    const [notebook] = await repo.listNotebooks();
    expect(notebook?.title).toBe("Course");

    const items = await repo.listItems(notebook?.id ?? "");
    const chapter = items.find((i) => i.kind === "chapter");
    expect(chapter?.title).toBe("01 Intro");
    expect(chapter?.parentId).toBeNull();
    expect(items.find((i) => i.title === "lecture")?.parentId).toBe(chapter?.id);
    expect(items.find((i) => i.title === "readme")?.parentId).toBeNull();
  });

  it("folder mode: images beside the Markdown are stored and referenced by relative path", async () => {
    render(<ImportDialog />);
    const image = inFolder(new File([PNG], "diagram.png", { type: "image/png" }), "Course/img/diagram.png");
    const page = inFolder(new File(["![d](../img/diagram.png)\n"], "page.md", { type: "text/markdown" }), "Course/notes/page.md");
    fireEvent.change(screen.getByLabelText("Markdown folder"), { target: { files: [image, page] } });

    await waitFor(() => expect(useWorkspace.getState().dialog).toBeNull());
    const [notebook] = await repo.listNotebooks();
    const assets = await new AssetRepository(db).listAssets(notebook?.id ?? "");
    expect(assets).toHaveLength(1);
    const items = await repo.listItems(notebook?.id ?? "");
    const pageItem = items.find((i) => i.title === "page");
    const record = await repo.getDoc(pageItem?.id ?? "");
    expect(JSON.stringify(record?.doc)).toContain(`"assetId":"${assets[0]?.id}"`);
  });

  it("keeps the dialog open with the lossy notes when a Markdown file contains raw HTML", async () => {
    render(<ImportDialog />);
    const file = new File(["<div>html</div>\n"], "web.md", { type: "text/markdown" });
    fireEvent.change(screen.getByLabelText("Markdown files"), { target: { files: [file] } });

    expect(await screen.findByText("Not imported with full fidelity:")).toBeInTheDocument();
    expect(screen.getByText("web.md: Raw HTML is not imported")).toBeInTheDocument();
    expect(useWorkspace.getState().dialog).toEqual({ kind: "import" });
    expect(await repo.listNotebooks()).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(useWorkspace.getState().dialog).toBeNull();
  });

  it("rejects a selection without Markdown files and creates nothing", async () => {
    render(<ImportDialog />);
    fireEvent.change(screen.getByLabelText("Markdown files"), { target: { files: [new File([PNG], "a.png", { type: "image/png" })] } });

    expect(await screen.findByRole("alert")).toHaveTextContent("Choose one or more Markdown (.md) files");
    expect(await repo.listNotebooks()).toHaveLength(0);
    expect(useWorkspace.getState().dialog).toEqual({ kind: "import" });
  });
});
