import { Editor, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { findSuggestionMatch } from "@tiptap/suggestion";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildExtensions } from "./extensions";
import {
  SLASH_COMMANDS,
  computeSlashPopupPosition,
  createSlashPopup,
  filterSlashCommands,
  isSlashTriggerAllowed,
  pickFilesWithInput,
  runSlashFileCommand,
  type SlashCommand,
} from "./slashMenu";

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
    for (const cmd of SLASH_COMMANDS) expect(["Basic", "Blocks", "Insert", "Media"]).toContain(cmd.group);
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

type Popup = ReturnType<typeof createSlashPopup>;

function popupProps(
  ed: Editor,
  overrides: {
    items?: SlashCommand[];
    command?: (item: SlashCommand) => void;
    rect?: { left: number; top: number; right: number; bottom: number };
  } = {},
): Parameters<Popup["onStart"]>[0] {
  return {
    editor: ed,
    range: { from: 1, to: 2 },
    query: "",
    text: "/",
    items: overrides.items ?? filterSlashCommands(""),
    command: overrides.command ?? (() => undefined),
    decorationNode: null,
    clientRect: () => overrides.rect ?? { left: 100, top: 100, right: 120, bottom: 120, width: 20, height: 20 },
  } as unknown as Parameters<Popup["onStart"]>[0];
}

function keyEvent(key: string): KeyboardEvent {
  return new KeyboardEvent("keydown", { key });
}

function pressKey(popup: Popup, ed: Editor, key: string): boolean {
  return popup.onKeyDown({ event: keyEvent(key), view: ed.view, range: { from: 1, to: 2 } });
}

describe("slash popup DOM (E-02/E-03/E-04)", () => {
  it("shows a listbox with options and wires aria-controls/expanded/activedescendant to the editor", () => {
    const ed = makeEditor();
    const popup: Popup = createSlashPopup();
    popup.onStart(popupProps(ed));

    const menu = document.querySelector<HTMLDivElement>("[data-slash-menu]");
    expect(menu).not.toBeNull();
    expect(menu?.getAttribute("role")).toBe("listbox");
    expect(menu?.getAttribute("aria-label")).toBe("Insert block");
    expect(menu?.id).toMatch(/^pkms-slash-menu-\d+$/);
    const options = menu?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [];
    expect(options).toHaveLength(SLASH_COMMANDS.length);
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    expect(options[0]?.tabIndex).toBe(-1);

    expect(ed.view.dom.getAttribute("aria-controls")).toBe(menu?.id);
    expect(ed.view.dom.getAttribute("aria-expanded")).toBe("true");
    expect(ed.view.dom.getAttribute("aria-activedescendant")).toBe(options[0]?.id);

    popup.onExit();
    expect(document.querySelector("[data-slash-menu]")).toBeNull();
    expect(ed.view.dom.getAttribute("aria-controls")).toBeNull();
    expect(ed.view.dom.getAttribute("aria-activedescendant")).toBeNull();
    expect(ed.view.dom.getAttribute("aria-expanded")).toBe("false");
  });

  it("moves the active option with ArrowDown/ArrowUp and keeps aria-activedescendant in sync", () => {
    const ed = makeEditor();
    const popup: Popup = createSlashPopup();
    popup.onStart(popupProps(ed));

    expect(pressKey(popup, ed, "ArrowDown")).toBe(true);
    let options = document.querySelectorAll<HTMLButtonElement>('[role="option"]');
    expect(options[1]?.getAttribute("aria-selected")).toBe("true");
    expect(ed.view.dom.getAttribute("aria-activedescendant")).toBe(options[1]?.id);

    expect(pressKey(popup, ed, "ArrowUp")).toBe(true);
    options = document.querySelectorAll<HTMLButtonElement>('[role="option"]');
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    expect(ed.view.dom.getAttribute("aria-activedescendant")).toBe(options[0]?.id);

    popup.onExit();
  });

  it("Enter runs the active option", () => {
    const ed = makeEditor();
    const popup: Popup = createSlashPopup();
    const command = vi.fn();
    popup.onStart(popupProps(ed, { items: filterSlashCommands("mermaid"), command }));
    expect(pressKey(popup, ed, "Enter")).toBe(true);
    expect(command).toHaveBeenCalledTimes(1);
    expect(command.mock.calls[0]?.[0]?.id).toBe("mermaid");
    popup.onExit();
  });

  it("Escape hides the popup and keeps it hidden for the current suggestion; a new onStart reopens it (E-02)", () => {
    const ed = makeEditor();
    const popup: Popup = createSlashPopup();
    popup.onStart(popupProps(ed));
    expect(document.querySelector("[data-slash-menu]")).not.toBeNull();

    expect(pressKey(popup, ed, "Escape")).toBe(true);
    expect(document.querySelector("[data-slash-menu]")).toBeNull();
    expect(ed.view.dom.getAttribute("aria-expanded")).toBe("false");

    // Typing more of the same invocation must not reopen it involuntarily.
    popup.onUpdate(popupProps(ed, { items: filterSlashCommands("head") }));
    expect(document.querySelector("[data-slash-menu]")).toBeNull();

    // A new invocation (onExit followed by onStart) opens it again.
    popup.onExit();
    popup.onStart(popupProps(ed));
    expect(document.querySelector("[data-slash-menu]")).not.toBeNull();
    popup.onExit();
  });

  it("hides when the editor blurs and reopens on a new invocation", () => {
    const ed = makeEditor();
    const popup: Popup = createSlashPopup();
    popup.onStart(popupProps(ed));

    ed.emit("blur", { editor: ed, event: new FocusEvent("blur"), transaction: ed.state.tr });
    expect(document.querySelector("[data-slash-menu]")).toBeNull();
    expect(ed.view.dom.getAttribute("aria-controls")).toBeNull();

    popup.onExit();
    popup.onStart(popupProps(ed));
    expect(document.querySelector("[data-slash-menu]")).not.toBeNull();
    popup.onExit();
  });

  it("clamps the popup to the viewport and flips above the caret when there is no room below (E-03)", () => {
    const prevWidth = window.innerWidth;
    const prevHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 400 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 400 });
    try {
      const ed = makeEditor();
      const popup: Popup = createSlashPopup();
      popup.onStart(popupProps(ed, { rect: { left: 380, top: 380, right: 400, bottom: 400 } }));
      const menu = document.querySelector<HTMLDivElement>("[data-slash-menu]");
      expect(menu).not.toBeNull();
      Object.defineProperty(menu, "offsetWidth", { configurable: true, value: 220 });
      Object.defineProperty(menu, "offsetHeight", { configurable: true, value: 200 });
      popup.onUpdate(popupProps(ed, { rect: { left: 380, top: 380, right: 400, bottom: 400 } }));

      // viewport 400x400, popup 220x200, margin 8, gap 4:
      // left = 400 - 220 - 8 = 172; below = 404 (no cabe); above = 380 - 4 - 200 = 176.
      expect(menu?.style.left).toBe("172px");
      expect(menu?.style.top).toBe("176px");
      popup.onExit();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: prevWidth });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: prevHeight });
    }
  });
});

describe("computeSlashPopupPosition (E-03)", () => {
  it("places the popup below the caret when there is room", () => {
    const pos = computeSlashPopupPosition(
      { left: 100, top: 100, right: 120, bottom: 120 },
      { width: 1000, height: 800 },
      { width: 220, height: 150 },
    );
    expect(pos).toEqual({ left: 100, top: 124, placement: "below" });
  });

  it("clamps horizontally at both edges", () => {
    const viewport = { width: 500, height: 800 };
    const size = { width: 200, height: 100 };
    const leftEdge = computeSlashPopupPosition({ left: -50, top: 10, right: 0, bottom: 20 }, viewport, size);
    expect(leftEdge.left).toBe(8);
    const rightEdge = computeSlashPopupPosition({ left: 490, top: 10, right: 500, bottom: 20 }, viewport, size);
    expect(rightEdge.left).toBe(292); // 500 - 200 - 8
  });

  it("flips above the caret when there is not enough room below", () => {
    const pos = computeSlashPopupPosition(
      { left: 100, top: 700, right: 120, bottom: 720 },
      { width: 1000, height: 800 },
      { width: 220, height: 150 },
    );
    expect(pos.top).toBe(546); // 700 - 4 - 150
    expect(pos.placement).toBe("above");
  });

  it("clamps inside a tiny viewport when neither below nor above fits", () => {
    const pos = computeSlashPopupPosition(
      { left: 50, top: 50, right: 60, bottom: 60 },
      { width: 200, height: 180 },
      { width: 190, height: 170 },
    );
    expect(pos.left).toBe(8);
    expect(pos.top).toBe(8);
  });

  it("flips above a caret near the bottom while keeping horizontal clamping", () => {
    const pos = computeSlashPopupPosition(
      { left: 900, top: 760, right: 920, bottom: 780 },
      { width: 1000, height: 800 },
      { width: 250, height: 120 },
    );
    expect(pos.left).toBe(742); // 1000 - 250 - 8
    expect(pos.top).toBe(636); // 760 - 4 - 120
    expect(pos.placement).toBe("above");
  });
});

describe("media slash commands (E-05)", () => {
  it("exposes image and PDF commands in the Media group", () => {
    expect(filterSlashCommands("imagen").map((c) => c.id)).toContain("insert-image");
    expect(filterSlashCommands("pdf").map((c) => c.id)).toContain("attach-pdf");
    const media = SLASH_COMMANDS.filter((c) => c.group === "Media").map((c) => c.id);
    expect(media).toEqual(["insert-image", "attach-pdf"]);
  });

  it("inserts picked files through the injected pipeline", async () => {
    const ed = makeEditor();
    const file = new File(["x"], "figure.png", { type: "image/png" });
    const pickFiles = vi.fn(async () => [file]);
    const insertFiles = vi.fn(async () => 1);
    const inserted = await runSlashFileCommand(ed, "image", { pickFiles, insertFiles });
    expect(inserted).toBe(1);
    expect(pickFiles).toHaveBeenCalledWith("image");
    expect(insertFiles).toHaveBeenCalledWith(ed, [file]);
  });

  it("does nothing when the picker is cancelled (empty list or null)", async () => {
    const ed = makeEditor();
    const insertFiles = vi.fn(async () => 1);
    const onError = vi.fn();
    expect(await runSlashFileCommand(ed, "image", { pickFiles: async () => [], insertFiles, onError })).toBe(0);
    expect(await runSlashFileCommand(ed, "pdf", { pickFiles: async () => null, insertFiles, onError })).toBe(0);
    expect(insertFiles).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports picker errors through onError without throwing", async () => {
    const ed = makeEditor();
    const onError = vi.fn();
    const insertFiles = vi.fn(async () => 1);
    const inserted = await runSlashFileCommand(ed, "pdf", {
      pickFiles: async () => {
        throw new Error("picker failed");
      },
      insertFiles,
      onError,
    });
    expect(inserted).toBe(0);
    expect(onError).toHaveBeenCalledWith("picker failed");
    expect(insertFiles).not.toHaveBeenCalled();
  });

  it("reports insertion errors through onError without throwing", async () => {
    const ed = makeEditor();
    const onError = vi.fn();
    const inserted = await runSlashFileCommand(ed, "pdf", {
      pickFiles: async () => [new File(["%PDF-1.4"], "paper.pdf", { type: "application/pdf" })],
      insertFiles: async () => {
        throw new Error("unsupported file");
      },
      onError,
    });
    expect(inserted).toBe(0);
    expect(onError).toHaveBeenCalledWith("unsupported file");
  });

  it("reports an error when no insertion pipeline is configured", async () => {
    const ed = makeEditor();
    const onError = vi.fn();
    await runSlashFileCommand(ed, "image", { pickFiles: async () => [new File(["x"], "a.png")], onError });
    expect(onError).toHaveBeenCalledWith("File insertion is not configured");
  });

  it("the media command delegates to the picker and insertion pipeline", async () => {
    const ed = makeEditor();
    const file = new File(["x"], "a.png", { type: "image/png" });
    let resolveInsertion: (value: number) => void = () => undefined;
    const insertionDone = new Promise<number>((resolve) => {
      resolveInsertion = resolve;
    });
    const insertFiles = vi.fn(async () => {
      resolveInsertion(1);
      return 1;
    });
    const cmd = SLASH_COMMANDS.find((c) => c.id === "insert-image");
    cmd?.run(ed, { pickFiles: async () => [file], insertFiles });
    await insertionDone;
    expect(insertFiles).toHaveBeenCalledWith(ed, [file]);
  });

  it("pickFilesWithInput resolves with the selected files and removes the input", async () => {
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => undefined);
    try {
      const promise = pickFilesWithInput("image");
      const input = document.querySelector<HTMLInputElement>('input[type="file"]');
      expect(input).not.toBeNull();
      expect(input?.accept).toBe("image/png,image/jpeg,image/webp,image/gif");
      const file = new File(["x"], "a.png", { type: "image/png" });
      Object.defineProperty(input, "files", { configurable: true, value: [file] });
      input?.dispatchEvent(new Event("change"));
      expect(await promise).toEqual([file]);
      expect(document.querySelector('input[type="file"]')).toBeNull();
      expect(clickSpy).toHaveBeenCalled();
    } finally {
      clickSpy.mockRestore();
    }
  });

  it("pickFilesWithInput resolves with an empty list on cancel", async () => {
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => undefined);
    try {
      const promise = pickFilesWithInput("pdf");
      const input = document.querySelector<HTMLInputElement>('input[type="file"]');
      expect(input?.accept).toBe("application/pdf");
      input?.dispatchEvent(new Event("cancel"));
      expect(await promise).toEqual([]);
      expect(document.querySelector('input[type="file"]')).toBeNull();
    } finally {
      clickSpy.mockRestore();
    }
  });
});

describe("slash suggestion activation", () => {
  it("opens the popup when typing / at the start of an empty paragraph", async () => {
    const ed = makeEditor();
    ed.view.focus();
    ed.view.dispatch(ed.state.tr.insertText("/", 1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const menu = document.querySelector("[data-slash-menu]");
    expect(menu).not.toBeNull();
    expect(menu?.querySelectorAll('[role="option"]').length).toBe(SLASH_COMMANDS.length);
  });

  it("opens the popup when typing / at the start of a non-empty paragraph", async () => {
    const ed = makeEditor({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Avoid chmod 777" }] }] });
    ed.view.focus();
    ed.view.dispatch(ed.state.tr.insertText("/head", 1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const menu = document.querySelector("[data-slash-menu]");
    expect(menu).not.toBeNull();
    expect(menu?.querySelectorAll('[role="option"]').length).toBe(3);
  });
});

describe("slash menu undo/redo", () => {
  it("undo reverts the slash command and restores the typed text", () => {
    const ed = makeEditor({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Texto" }] }] });
    const popup: Popup = createSlashPopup();
    const command = (item: SlashCommand) => {
      ed.chain().deleteRange({ from: 1, to: 4 }).run();
      item.run(ed);
    };
    popup.onStart(popupProps(ed, { items: filterSlashCommands("h1"), command }));
    ed.view.dispatch(ed.state.tr.insertText("/h1", 1));
    popup.onUpdate(popupProps(ed, { items: filterSlashCommands("h1"), command }));
    expect(pressKey(popup, ed, "Enter")).toBe(true);
    popup.onExit();
    expect(ed.getJSON().content?.[0]?.type).toBe("heading");
    ed.commands.undo();
    expect(ed.getJSON().content?.[0]?.type).toBe("paragraph");
    // ProseMirror history groups adjacent transactions (typing + command within the history delay),
    // so undo restores the document as it was before the typed slash command.
    expect((ed.getJSON().content?.[0]?.content?.[0] as { text?: string } | undefined)?.text).toBe("Texto");
  });
});
