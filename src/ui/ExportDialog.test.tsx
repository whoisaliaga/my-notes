import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssetRepository } from "@/data/assets";
import { setAssetRepositoryForTests, setRepositoryForTests } from "@/data/clientRepos";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import { useWorkspace } from "@/state/workspace";
import { downloadBlob } from "./download";
import { ExportDialog } from "./ExportDialog";

vi.mock("./download", () => ({ downloadBlob: vi.fn() }));

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

let db: PkmsDatabase;
let repo: PkmsRepository;
let assets: AssetRepository;
const originalPrint = window.print;

beforeEach(() => {
  db = createDatabase(`pkms-export-dialog-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  repo = new PkmsRepository(db);
  assets = new AssetRepository(db);
  setRepositoryForTests(repo);
  setAssetRepositoryForTests(assets);
  vi.mocked(downloadBlob).mockClear();
});

afterEach(async () => {
  cleanup();
  window.print = originalPrint;
  document.getElementById("pkms-print-root")?.remove();
  setRepositoryForTests(null);
  setAssetRepositoryForTests(null);
  await db.delete();
  db.close();
});

/** Notebook > chapter > "Lab Report" page with heading, coloured text, an image and a math block. */
async function seed() {
  const notebook = await repo.createNotebook({ title: "Field Notes" });
  const chapter = await repo.createItem({ notebookId: notebook.id, kind: "chapter", title: "Week 1" });
  const page = await repo.createItem({ notebookId: notebook.id, parentId: chapter.id, kind: "page", title: "Lab Report" });
  const asset = await assets.putAsset({ notebookId: notebook.id, file: new Blob([PNG], { type: "image/png" }), name: "photo.png" });
  await repo.saveDoc(page.id, {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Heading" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Plain " },
          { type: "text", text: "colored", marks: [{ type: "textStyle", attrs: { color: "#dc2626" } }] },
        ],
      },
      { type: "pkmsImage", attrs: { assetId: asset.id, alt: "photo", caption: "", width: null, align: "center" } },
      { type: "blockMath", attrs: { latex: "x^2" } },
    ],
  });
  return { notebook, page };
}

function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

function downloaded(index = 0): [Blob, string] {
  const call = vi.mocked(downloadBlob).mock.calls[index];
  if (!call) throw new Error(`downloadBlob call ${index} missing`);
  return [call[0], call[1]];
}

describe("ExportDialog", () => {
  it("page scope Markdown: downloads .md with the heading and lists lossy notes for coloured text", async () => {
    const { notebook, page } = await seed();
    render(<ExportDialog notebookId={notebook.id} itemId={page.id} />);

    fireEvent.click(await screen.findByRole("button", { name: "Markdown (.md)" }));

    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    const [blob, filename] = downloaded();
    expect(filename).toBe("lab-report.md");
    expect(blob.type).toBe("text/markdown");
    expect(await readBlobText(blob)).toContain("# Heading");
    expect(await screen.findByText("Not exported with full fidelity:")).toBeInTheDocument();
    expect(screen.getByText(/#dc2626/)).toBeInTheDocument();
  });

  it("HTML: downloads a full document with the image embedded as a data URL and shows the lossy area", async () => {
    const { notebook, page } = await seed();
    render(<ExportDialog notebookId={notebook.id} itemId={page.id} />);

    fireEvent.click(await screen.findByRole("button", { name: "HTML (.html)" }));

    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    const [blob, filename] = downloaded();
    expect(filename).toBe("lab-report.html");
    expect(blob.type).toBe("text/html");
    const html = await readBlobText(blob);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("data:image/png;base64,");
    expect(await screen.findByText("Not exported with full fidelity:")).toBeInTheDocument();
  });

  it("DOCX: downloads a non-empty docx blob", async () => {
    const { notebook, page } = await seed();
    render(<ExportDialog notebookId={notebook.id} itemId={page.id} />);

    fireEvent.click(await screen.findByRole("button", { name: "DOCX (.docx)" }));

    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    const [blob, filename] = downloaded();
    expect(blob.type).toBe(DOCX_MIME);
    expect(blob.size).toBeGreaterThan(0);
    expect(filename).toBe("lab-report.docx");
  });

  it("notebook scope: downloads the zip archive and reports the file count", async () => {
    const { notebook, page } = await seed();
    render(<ExportDialog notebookId={notebook.id} itemId={page.id} />);

    fireEvent.click(await screen.findByRole("radio", { name: "Whole notebook" }));
    fireEvent.click(await screen.findByRole("button", { name: "Notebook archive (.zip)" }));

    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    const [blob, filename] = downloaded();
    expect(blob.type).toBe("application/zip");
    expect(blob.size).toBeGreaterThan(0);
    expect(filename).toBe("field-notes.zip");
    expect(await screen.findByText(/Last archive: \d+ files\./)).toBeInTheDocument();
  });

  it("PDF: opens the print dialog on a printable copy that carries the title, and removes it after printing", async () => {
    const { notebook, page } = await seed();
    const printed: string[] = [];
    window.print = vi.fn(() => {
      printed.push(document.getElementById("pkms-print-root")?.textContent ?? "");
    });
    render(<ExportDialog notebookId={notebook.id} itemId={page.id} />);

    fireEvent.click(await screen.findByRole("button", { name: "PDF (print)" }));

    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
    expect(printed[0]).toContain("Lab Report");
    expect(printed[0]).toContain("Heading");
    expect(document.getElementById("pkms-print-root")).not.toBeNull();
    window.dispatchEvent(new Event("afterprint"));
    expect(document.getElementById("pkms-print-root")).toBeNull();
    expect(downloadBlob).not.toHaveBeenCalled();
  });
});
