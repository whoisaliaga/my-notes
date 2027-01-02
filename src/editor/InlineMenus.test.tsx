import { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { buildExtensions } from "./extensions";
import {
  TABLE_ACTIONS,
  bubbleMenuItems,
  canRunTableAction,
  disabledTableActions,
  runTableAction,
  shouldShowBubbleMenu,
  type TableAction,
} from "./InlineMenus";

let editor: Editor | null = null;

function makeEditor(content?: Record<string, unknown>): Editor {
  const element = document.createElement("div");
  document.body.appendChild(element);
  editor = new Editor({
    element,
    extensions: buildExtensions({ notebookId: "nb-test", onError: () => undefined }),
    content: content ?? { type: "doc", content: [{ type: "paragraph" }] },
  });
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.innerHTML = "";
});

const boldDoc = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "hello", marks: [{ type: "bold" }] }] }],
};

function table3x3(ed: Editor): void {
  ed.commands.insertTable({ rows: 3, cols: 3, withHeaderRow: true });
  let tablePos = -1;
  ed.state.doc.descendants((node, pos) => {
    if (tablePos < 0 && node.type.name === "table") tablePos = pos;
  });
  // Put the caret in the first cell's paragraph.
  const $pos = ed.state.doc.resolve(tablePos + 3);
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.near($pos)));
}

interface TableShape {
  rows: number;
  cols: number;
  headerCells: number;
}

function tableShape(ed: Editor): TableShape | null {
  let shape: TableShape | null = null;
  ed.state.doc.descendants((node) => {
    if (shape || node.type.name !== "table") return;
    let headerCells = 0;
    node.forEach((row) => row.forEach((cell) => { if (cell.type.name === "tableHeader") headerCells += 1; }));
    shape = { rows: node.childCount, cols: node.child(0).childCount, headerCells };
    return false;
  });
  return shape;
}

describe("bubble menu", () => {
  it("reports bold as pressed for a bold selection", () => {
    const ed = makeEditor(boldDoc);
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 1, 6)));
    const bold = bubbleMenuItems(ed).find((item) => item.id === "bold");
    expect(bold).toEqual({ id: "bold", label: "Bold", pressed: true });
    expect(bubbleMenuItems(ed).find((item) => item.id === "italic")?.pressed).toBe(false);
  });

  it("offers every formatting action with a label", () => {
    const ed = makeEditor(boldDoc);
    const labels = bubbleMenuItems(ed).map((item) => item.label);
    expect(labels).toEqual(["Bold", "Italic", "Underline", "Strikethrough", "Inline code", "Highlight", "Link"]);
  });

  it("shows only for a non-empty text selection outside code blocks", () => {
    const ed = makeEditor(boldDoc);
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 1)));
    expect(shouldShowBubbleMenu(ed, ed.state)).toBe(false);

    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 1, 4)));
    expect(shouldShowBubbleMenu(ed, ed.state)).toBe(true);
  });

  it("stays hidden for a node selection and inside a code block", () => {
    const ed = makeEditor({ type: "doc", content: [{ type: "paragraph" }, { type: "horizontalRule" }] });
    ed.view.dispatch(ed.state.tr.setSelection(NodeSelection.create(ed.state.doc, 2)));
    expect(shouldShowBubbleMenu(ed, ed.state)).toBe(false);

    const code = makeEditor({ type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: "abc" }] }] });
    code.view.dispatch(code.state.tr.setSelection(TextSelection.create(code.state.doc, 1, 3)));
    expect(shouldShowBubbleMenu(code, code.state)).toBe(false);
  });
});

describe("table strip", () => {
  it("lists every table action with a label", () => {
    expect(TABLE_ACTIONS).toHaveLength(10);
    expect(TABLE_ACTIONS.every((a) => a.label.length > 0)).toBe(true);
  });

  it("is inactive outside a table", () => {
    const ed = makeEditor();
    expect(disabledTableActions(ed)).toEqual([]);
    expect(canRunTableAction(ed, "addRowAfter")).toBe(false);
  });

  it("addRowAfter grows a 3-row table to 4 rows", () => {
    const ed = makeEditor();
    table3x3(ed);
    expect(tableShape(ed)?.rows).toBe(3);
    expect(runTableAction(ed, "addRowAfter")).toBe(true);
    expect(tableShape(ed)?.rows).toBe(4);
  });

  it("deleteColumn reduces the cells per row", () => {
    const ed = makeEditor();
    table3x3(ed);
    expect(runTableAction(ed, "deleteColumn")).toBe(true);
    expect(tableShape(ed)?.cols).toBe(2);
  });

  it("toggleHeaderRow turns header cells off and back on", () => {
    const ed = makeEditor();
    table3x3(ed);
    expect(tableShape(ed)?.headerCells).toBe(3);
    runTableAction(ed, "toggleHeaderRow");
    expect(tableShape(ed)?.headerCells).toBe(0);
    runTableAction(ed, "toggleHeaderRow");
    expect(tableShape(ed)?.headerCells).toBe(3);
  });

  it("deleteTable removes the table", () => {
    const ed = makeEditor();
    table3x3(ed);
    expect(runTableAction(ed, "deleteTable")).toBe(true);
    expect(tableShape(ed)).toBeNull();
  });

  it("marks merge/split as disabled when a single cell is selected", () => {
    const ed = makeEditor();
    table3x3(ed);
    const disabled: TableAction[] = disabledTableActions(ed);
    expect(disabled).toContain("mergeCells");
    expect(disabled).toContain("splitCell");
    expect(disabled).not.toContain("addRowAfter");
  });

  it("runTableAction returns false for a command that does not apply", () => {
    const ed = makeEditor();
    expect(runTableAction(ed, "deleteTable")).toBe(false);
  });
});
