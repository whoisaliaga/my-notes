import { Editor, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { findSuggestionMatch } from "@tiptap/suggestion";
import { afterEach, describe, expect, it } from "vitest";
import { buildExtensions } from "./extensions";
import { SLASH_COMMANDS, filterSlashCommands, isSlashTriggerAllowed } from "./slashMenu";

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

function command(id: string) {
  const cmd = SLASH_COMMANDS.find((c) => c.id === id);
  if (!cmd) throw new Error(`missing command ${id}`);
  return cmd;
}

function cursorAt(ed: Editor, pos: number): void {
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, pos)));
}

afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.innerHTML = "";
});

describe("filterSlashCommands", () => {
  it("returns every command for an empty query", () => {
    expect(filterSlashCommands("")).toHaveLength(SLASH_COMMANDS.length);
  });

  it("matches labels case-insensitively (\"head\" → headings)", () => {
    const labels = filterSlashCommands("HEAD").map((c) => c.label);
    expect(labels).toEqual(["Heading 1", "Heading 2", "Heading 3"]);
  });

  it("ignores diacritics in the query and keywords (\"código\" → Code block)", () => {
    expect(filterSlashCommands("código").map((c) => c.id)).toContain("code-block");
    expect(filterSlashCommands("Codigo").map((c) => c.id)).toContain("code-block");
  });

  it("matches keywords, not only labels (\"tabla\" → table)", () => {
    expect(filterSlashCommands("tabla").map((c) => c.id)).toEqual(["table-3x3"]);
  });

  it("returns nothing for a query containing whitespace", () => {
    expect(filterSlashCommands("heading 1")).toEqual([]);
    expect(filterSlashCommands(" ")).toEqual([]);
  });

  it("returns nothing when no label or keyword matches", () => {
    expect(filterSlashCommands("zzzz")).toEqual([]);
  });

  it("gives every command a unique id and a known group", () => {
    const ids = SLASH_COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const cmd of SLASH_COMMANDS) expect(["Basic", "Blocks", "Insert"]).toContain(cmd.group);
  });
});

describe("slash command run", () => {
  it("Heading 1 converts the current paragraph to heading level 1", () => {
    const ed = makeEditor({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Título" }] }] });
    cursorAt(ed, 2);
    command("heading-1").run(ed);
    const first = ed.getJSON().content?.[0];
    expect(first?.type).toBe("heading");
    expect(first?.attrs?.level).toBe(1);
  });

  it("Toggle block inserts a toggleBlock node", () => {
    const ed = makeEditor();
    command("toggle-block").run(ed);
    const types = (ed.getJSON().content ?? []).map((n) => n.type);
    expect(types).toContain("toggleBlock");
  });

  it("Table 3×3 inserts a table with 3 rows and 3 cells per row", () => {
    const ed = makeEditor();
    command("table-3x3").run(ed);
    const table = (ed.getJSON().content ?? []).find((n) => n.type === "table");
    expect(table).toBeDefined();
    const rows: JSONContent[] = table?.content ?? [];
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row.content).toHaveLength(3);
  });

  it("Horizontal rule inserts a horizontalRule node", () => {
    const ed = makeEditor();
    command("horizontal-rule").run(ed);
    const types = (ed.getJSON().content ?? []).map((n) => n.type);
    expect(types).toContain("horizontalRule");
  });
});

describe("slash trigger guards", () => {
  it("does not trigger inside a code block", () => {
    const ed = makeEditor({
      type: "doc",
      content: [{ type: "codeBlock", content: [{ type: "text", text: "x" }] }],
    });
    cursorAt(ed, 2);
    const range = { from: 2, to: 2 };
    expect(isSlashTriggerAllowed(ed.state, range)).toBe(false);
  });

  it("triggers in a normal paragraph", () => {
    const ed = makeEditor();
    expect(isSlashTriggerAllowed(ed.state, { from: 1, to: 1 })).toBe(true);
  });

  it("does not match a slash typed mid-word (prefix must be whitespace or line start)", () => {
    const ed = makeEditor({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "and/or" }] }] });
    const $position = ed.state.doc.resolve(7);
    const match = findSuggestionMatch({
      char: "/",
      allowSpaces: false,
      allowToIncludeChar: false,
      allowedPrefixes: [" "],
      startOfLine: false,
      $position,
    });
    expect(match).toBeNull();
  });
});
