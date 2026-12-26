import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildExtensions } from "./extensions";
import {
  FindReplace,
  collectDocMatches,
  getFindState,
  replaceAllInDoc,
  replaceAllInTransaction,
  replaceMatchInTransaction,
  setFindMeta,
} from "./findReplace";

let editor: Editor | null = null;

function makeEditor(content?: Record<string, unknown>): Editor {
  const element = document.createElement("div");
  document.body.appendChild(element);
  editor = new Editor({
    element,
    extensions: [...buildExtensions({ notebookId: "nb-test", onError: () => undefined }), FindReplace],
    content: content ?? {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "hola Mundo hola" }] }],
    },
  });
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.innerHTML = "";
});

describe("collectDocMatches", () => {
  it("finds case-insensitive matches by default and exact-case matches when asked", () => {
    const ed = makeEditor();
    const doc = ed.state.doc;
    const insensitive = collectDocMatches(doc, "HOLA");
    expect(insensitive).toHaveLength(2);
    expect(insensitive.map((m) => doc.textBetween(m.from, m.to))).toEqual(["hola", "hola"]);
    expect(collectDocMatches(doc, "hola", true)).toHaveLength(2);
    expect(collectDocMatches(doc, "Hola", true)).toHaveLength(0);
    expect(collectDocMatches(doc, "mundo", true)).toHaveLength(0);
    expect(collectDocMatches(doc, "Mundo", true)).toHaveLength(1);
    expect(collectDocMatches(doc, "")).toEqual([]);
  });

  it("does not match across text nodes with different marks (documented limitation)", () => {
    const ed = makeEditor({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "ho" },
            { type: "text", text: "la", marks: [{ type: "bold" }] },
          ],
        },
      ],
    });
    expect(collectDocMatches(ed.state.doc, "hola")).toHaveLength(0);
    expect(collectDocMatches(ed.state.doc, "la")).toHaveLength(1);
  });
});

describe("replaceAllInDoc", () => {
  it("replaces every match and reports the count without touching the source doc", () => {
    const ed = makeEditor();
    const source = ed.state.doc;
    const result = replaceAllInDoc(source, "hola", "adios");
    expect(result.count).toBe(2);
    expect(result.doc.textContent).toBe("adios Mundo adios");
    expect(source.textContent).toBe("hola Mundo hola");
  });

  it("keeps marks of the replaced text", () => {
    const ed = makeEditor({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "hola", marks: [{ type: "bold" }] }] }],
    });
    const result = replaceAllInDoc(ed.state.doc, "hola", "adios");
    expect(result.doc.textContent).toBe("adios");
    expect(result.doc.firstChild?.firstChild?.marks.map((m) => m.type.name)).toEqual(["bold"]);
  });
});

describe("find/replace transactions on the editor", () => {
  it("replace all is one transaction: one undo restores every match", () => {
    const ed = makeEditor();
    const tr = ed.state.tr;
    expect(replaceAllInTransaction(tr, "hola", "adios")).toBe(2);
    ed.view.dispatch(tr);
    expect(ed.getText()).toBe("adios Mundo adios");

    ed.commands.undo();
    expect(ed.getText()).toBe("hola Mundo hola");
  });

  it("replaces only the active match", () => {
    const ed = makeEditor();
    const tr = ed.state.tr;
    expect(replaceMatchInTransaction(tr, "hola", "adios", 1)).toBe(true);
    ed.view.dispatch(tr);
    expect(ed.getText()).toBe("hola Mundo adios");
    const none = ed.state.tr;
    expect(replaceMatchInTransaction(none, "hola", "x", 5)).toBe(false);
  });

  it("an empty replacement deletes the matches", () => {
    const ed = makeEditor();
    const tr = ed.state.tr;
    replaceAllInTransaction(tr, "hola", "");
    ed.view.dispatch(tr);
    expect(ed.getText()).toBe(" Mundo ");
  });

  it("plugin keeps the find state from meta and highlights matches with the active one marked", () => {
    const ed = makeEditor();
    expect(ed.view.dom.querySelectorAll(".pkms-find-match")).toHaveLength(0);

    ed.view.dispatch(setFindMeta(ed.state.tr, { query: "hola", caseSensitive: false, activeIndex: 1 }));
    expect(getFindState(ed.state)).toEqual({ query: "hola", caseSensitive: false, activeIndex: 1 });
    expect(ed.view.dom.querySelectorAll(".pkms-find-match")).toHaveLength(2);
    const active = ed.view.dom.querySelectorAll(".pkms-find-active");
    expect(active).toHaveLength(1);
    expect(ed.view.dom.querySelectorAll(".pkms-find-match")[1]).toBe(active[0]);

    // highlights follow document edits
    ed.commands.insertContentAt(ed.state.doc.content.size - 1, " hola");
    expect(ed.view.dom.querySelectorAll(".pkms-find-match")).toHaveLength(3);

    ed.view.dispatch(setFindMeta(ed.state.tr, { query: "", caseSensitive: false, activeIndex: 0 }));
    expect(ed.view.dom.querySelectorAll(".pkms-find-match")).toHaveLength(0);
  });
});
