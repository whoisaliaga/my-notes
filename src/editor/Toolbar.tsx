"use client";

import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import {
  AlignCenter,
  ArrowDown,
  ArrowUp,
  Code,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  ListIndentDecrease,
  ListIndentIncrease,
  Minus,
  MoreHorizontal,
  Paperclip,
  Redo2,
  Strikethrough,
  Superscript,
  Table as TableIcon,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { insertFilesAtSelection } from "@/editor/extensions";

const FONT_FAMILIES: { label: string; value: string }[] = [
  { label: "System", value: "" },
  { label: "Serif", value: "serif" },
  { label: "Mono", value: "monospace" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Inter", value: "Inter, sans-serif" },
];

const FONT_SIZES = [12, 14, 16, 18, 20, 22, 24, 26, 28];
const LINE_HEIGHTS = ["1.2", "1.4", "1.6", "1.8", "2.0"];
const BLOCK_SPACINGS: { label: string; value: string }[] = [
  { label: "Compact", value: "0.25rem" },
  { label: "Normal", value: "0.5rem" },
  { label: "Relaxed", value: "1rem" },
  { label: "Spacious", value: "1.5rem" },
];
const CODE_LANGUAGES: { value: string; label: string }[] = [
  { value: "", label: "Plain text" },
  { value: "bash", label: "Bash" },
  { value: "python", label: "Python" },
  { value: "go", label: "Go" },
  { value: "yaml", label: "YAML" },
  { value: "json", label: "JSON" },
  { value: "typescript", label: "TypeScript" },
  { value: "javascript", label: "JavaScript" },
  { value: "sql", label: "SQL" },
  { value: "c", label: "C" },
  { value: "rust", label: "Rust" },
  { value: "markdown", label: "Markdown" },
  { value: "html", label: "HTML" },
  { value: "css", label: "CSS" },
];
const ALIGNMENTS = ["left", "center", "right", "justify"] as const;
type Alignment = (typeof ALIGNMENTS)[number];

const BLOCK_OPTIONS: { value: string; label: string }[] = [
  { value: "paragraph", label: "Paragraph" },
  { value: "heading:1", label: "Heading 1" },
  { value: "heading:2", label: "Heading 2" },
  { value: "heading:3", label: "Heading 3" },
  { value: "heading:4", label: "Heading 4" },
  { value: "heading:5", label: "Heading 5" },
  { value: "heading:6", label: "Heading 6" },
  { value: "bulletList", label: "Bulleted list" },
  { value: "orderedList", label: "Numbered list" },
  { value: "taskList", label: "Checklist" },
  { value: "blockquote", label: "Quote" },
  { value: "codeBlock", label: "Code block" },
  { value: "callout:note", label: "Note callout" },
  { value: "callout:warning", label: "Warning callout" },
  { value: "callout:observation", label: "Observation callout" },
  { value: "definition", label: "Definition block" },
  { value: "toggleBlock", label: "Toggle block" },
  { value: "blockMath", label: "Math block" },
  { value: "mermaid", label: "Mermaid diagram" },
];

interface ToolbarSnapshot {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  highlight: boolean;
  link: boolean;
  align: Alignment | "";
  blockValue: string;
  fontFamily: string;
  fontSize: string;
  lineHeight: string;
  color: string;
  inList: boolean;
  taskItem: boolean;
  inCodeBlock: boolean;
  codeLanguage: string;
  canUndo: boolean;
  canRedo: boolean;
}

function readBlockValue(editor: Editor): string {
  for (let level = 1; level <= 6; level += 1) {
    if (editor.isActive("heading", { level })) return `heading:${level}`;
  }
  if (editor.isActive("toggleBlock") || editor.isActive("toggleSummary") || editor.isActive("toggleBody")) {
    return "toggleBlock";
  }
  const simple = ["bulletList", "orderedList", "taskList", "blockquote", "codeBlock", "definition", "blockMath", "mermaid"];
  for (const name of simple) {
    if (editor.isActive(name)) return name;
  }
  for (const kind of ["note", "warning", "observation"]) {
    if (editor.isActive("callout", { kind })) return `callout:${kind}`;
  }
  if (editor.isActive("paragraph")) return "paragraph";
  return "";
}

function snapshotOf(editor: Editor): ToolbarSnapshot {
  const textStyle = editor.getAttributes("textStyle");
  const align = ALIGNMENTS.find((a) => editor.isActive({ textAlign: a })) ?? "";
  return {
    bold: editor.isActive("bold"),
    italic: editor.isActive("italic"),
    underline: editor.isActive("underline"),
    strike: editor.isActive("strike"),
    code: editor.isActive("code"),
    highlight: editor.isActive("highlight"),
    link: editor.isActive("link"),
    align,
    blockValue: readBlockValue(editor),
    fontFamily: typeof textStyle.fontFamily === "string" ? textStyle.fontFamily : "",
    fontSize: typeof textStyle.fontSize === "string" ? textStyle.fontSize : "",
    lineHeight: typeof textStyle.lineHeight === "string" ? textStyle.lineHeight : "",
    color: typeof textStyle.color === "string" ? textStyle.color : "",
    inList: editor.isActive("bulletList") || editor.isActive("orderedList") || editor.isActive("taskList"),
    taskItem: editor.isActive("taskItem"),
    inCodeBlock: editor.isActive("codeBlock"),
    codeLanguage: String(editor.getAttributes("codeBlock").language ?? ""),
    canUndo: editor.can().undo(),
    canRedo: editor.can().redo(),
  };
}

function shallowEqual<T extends object>(a: T, b: T | null): boolean {
  if (!b) return false;
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((k) => Object.is(a[k], b[k]));
}

/** Apply the block type chosen in the block select (or insert a block type). */
function applyBlock(editor: Editor, value: string): void {
  const chain = () => editor.chain().focus();
  if (value === "paragraph") return void chain().setParagraph().run();
  if (value.startsWith("heading:")) {
    const level = Number(value.slice("heading:".length));
    return void chain().toggleHeading({ level: level as 1 | 2 | 3 | 4 | 5 | 6 }).run();
  }
  if (value.startsWith("callout:")) {
    const kind = value.slice("callout:".length) as "note" | "warning" | "observation";
    return void chain().toggleCallout(kind).run();
  }
  switch (value) {
    case "bulletList":
      return void chain().toggleBulletList().run();
    case "orderedList":
      return void chain().toggleOrderedList().run();
    case "taskList":
      return void chain().toggleTaskList().run();
    case "blockquote":
      return void chain().toggleBlockquote().run();
    case "codeBlock":
      return void chain().toggleCodeBlock().run();
    case "definition":
      if (!chain().wrapIn("definition").run()) {
        chain().insertContent({ type: "definition", attrs: { term: "" }, content: [{ type: "paragraph" }] }).run();
      }
      return;
    case "toggleBlock":
      return void chain().insertToggleBlock().run();
    case "blockMath":
      return void chain().insertBlockMath({ latex: "\\sum_{i=1}^{n} i" }).run();
    case "mermaid":
      return void chain().insertContent({ type: "mermaid" }).run();
    default:
      return;
  }
}

function pkmsOptions(editor: Editor): { notebookId: string; onError: (message: string) => void } {
  const ext = editor.extensionManager.extensions.find((e) => e.name === "pkmsImage");
  const options = (ext?.options ?? {}) as Partial<{ notebookId: string; onError: (message: string) => void }>;
  return {
    notebookId: options.notebookId ?? "",
    onError: options.onError ?? (() => undefined),
  };
}

function ToolButton({
  label,
  shortcut,
  icon,
  pressed,
  disabled,
  onClick,
}: {
  label: string;
  shortcut?: string;
  icon: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`inline-flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-sm hover:bg-hover disabled:opacity-40 ${
        pressed ? "bg-active text-[color:var(--accent)]" : ""
      }`}
    >
      {icon}
    </button>
  );
}

function Icon({ as: Comp, className }: { as: LucideIcon; className?: string }) {
  return <Comp size={16} aria-hidden className={className} />;
}

function Divider() {
  return <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-[color:var(--border)]" />;
}

const selectClass = "tb-select";

export function Toolbar({
  editor,
  onBlockSpacingChange,
}: {
  editor: Editor;
  onBlockSpacingChange?: (value: string) => void;
}) {
  const snap = useEditorState({
    editor,
    selector: ({ editor: ed }) => snapshotOf(ed),
    equalityFn: shallowEqual,
  });
  const imageInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) setMoreOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);

  const run = (fn: (chain: ReturnType<Editor["chain"]>) => unknown) => {
    fn(editor.chain().focus());
  };

  const setLink = () => {
    const previous = (editor.getAttributes("link").href as string | undefined) ?? "";
    const input = window.prompt("Link URL (empty to remove)", previous);
    if (input === null) return;
    const url = input.trim();
    if (!url) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    const href = /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("#") ? url : `https://${url}`;
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
  };

  const onFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const { notebookId, onError } = pkmsOptions(editor);
    void insertFilesAtSelection(editor.view, Array.from(files), { notebookId, onError });
  };

  const indent = () => {
    if (snap.inList) run((c) => c.sinkListItem(snap.taskItem ? "taskItem" : "listItem").run());
    else run((c) => c.indentBlock().run());
  };
  const outdent = () => {
    if (snap.inList) run((c) => c.liftListItem(snap.taskItem ? "taskItem" : "listItem").run());
    else run((c) => c.outdentBlock().run());
  };

  return (
    <div ref={wrapperRef} className="relative">
      <div
        role="toolbar"
        aria-label="Editor toolbar"
        className="thin-scroll flex items-center gap-1 overflow-x-auto whitespace-nowrap px-3 py-1.5"
      >
        <ToolButton label="Undo" shortcut="Mod-Z" disabled={!snap.canUndo} onClick={() => run((c) => c.undo().run())} icon={<Icon as={Undo2} />} />
        <ToolButton label="Redo" shortcut="Mod-Shift-Z" disabled={!snap.canRedo} onClick={() => run((c) => c.redo().run())} icon={<Icon as={Redo2} />} />
        <Divider />

        <select
          aria-label="Block type"
          title="Block type"
          className={selectClass}
          value={snap.blockValue}
          onChange={(event) => applyBlock(editor, event.target.value)}
        >
          <option value="" disabled>
            Block type
          </option>
          {BLOCK_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {snap.inCodeBlock ? (
          <select
            aria-label="Code language"
            title="Code language"
            className={selectClass}
            value={snap.codeLanguage}
            onChange={(event) =>
              run((c) => c.updateAttributes("codeBlock", { language: event.target.value || null }).run())
            }
          >
            {CODE_LANGUAGES.map((lang) => (
              <option key={lang.value} value={lang.value}>
                {lang.label}
              </option>
            ))}
          </select>
        ) : null}
        <Divider />

        <ToolButton label="Bold" shortcut="Mod-B" pressed={snap.bold} onClick={() => run((c) => c.toggleBold().run())} icon={<span className="font-bold" aria-hidden>B</span>} />
        <ToolButton label="Italic" shortcut="Mod-I" pressed={snap.italic} onClick={() => run((c) => c.toggleItalic().run())} icon={<Icon as={Italic} />} />
        <ToolButton label="Underline" shortcut="Mod-U" pressed={snap.underline} onClick={() => run((c) => c.toggleUnderline().run())} icon={<Icon as={Underline} />} />
        <ToolButton label="Strikethrough" shortcut="Mod-Shift-S" pressed={snap.strike} onClick={() => run((c) => c.toggleStrike().run())} icon={<Icon as={Strikethrough} />} />
        <ToolButton label="Inline code" shortcut="Mod-E" pressed={snap.code} onClick={() => run((c) => c.toggleCode().run())} icon={<Icon as={Code} />} />
        <ToolButton label="Highlight" shortcut="Mod-Shift-H" pressed={snap.highlight} onClick={() => run((c) => c.toggleHighlight().run())} icon={<Icon as={Highlighter} />} />
        <label className="flex items-center gap-1 text-xs text-muted" title="Text color">
          <span className="sr-only">Text color</span>
          <input
            type="color"
            aria-label="Text color"
            className="h-6 w-7 cursor-pointer rounded border border-app bg-transparent p-0"
            value={snap.color || "#000000"}
            onChange={(event) => run((c) => c.setColor(event.target.value).run())}
          />
        </label>
        <ToolButton label="Clear text color" disabled={!snap.color} onClick={() => run((c) => c.unsetColor().run())} icon={<span aria-hidden className="text-xs">×</span>} />
        <Divider />

        <ToolButton label="Link" pressed={snap.link} onClick={setLink} icon={<Icon as={LinkIcon} />} />
        <ToolButton label="Insert image" icon={<Icon as={ImageIcon} />} onClick={() => imageInput.current?.click()} />
        <ToolButton label="Attach PDF" icon={<Icon as={Paperclip} />} onClick={() => pdfInput.current?.click()} />
        <Divider />

        <button
          type="button"
          aria-label="More formatting options"
          title="More formatting options"
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setMoreOpen((v) => !v)}
          className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs hover:bg-hover ${
            moreOpen ? "bg-active text-[color:var(--accent)]" : "text-muted"
          }`}
        >
          <MoreHorizontal size={16} aria-hidden />
        </button>

        <input
          ref={imageInput}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          aria-label="Image file"
          onChange={(event) => {
            onFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <input
          ref={pdfInput}
          type="file"
          multiple
          accept="application/pdf"
          className="hidden"
          aria-label="PDF file"
          onChange={(event) => {
            onFiles(event.target.files);
            event.target.value = "";
          }}
        />
      </div>

      {moreOpen ? (
        <div
          role="dialog"
          aria-label="More formatting options"
          className="absolute left-3 top-full z-40 mt-1 w-80 rounded-lg border border-app bg-panel p-3 text-xs shadow-pop"
        >
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-muted">Font family</span>
              <select
                aria-label="Font family"
                className={`${selectClass} w-full`}
                value={snap.fontFamily}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value) run((c) => c.setFontFamily(value).run());
                  else run((c) => c.unsetFontFamily().run());
                }}
              >
                {FONT_FAMILIES.map((font) => (
                  <option key={font.label} value={font.value}>
                    {font.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted">Font size</span>
              <select
                aria-label="Font size"
                className={`${selectClass} w-full`}
                value={snap.fontSize}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value) run((c) => c.setFontSize(value).run());
                  else run((c) => c.unsetFontSize().run());
                }}
              >
                <option value="">Default</option>
                {FONT_SIZES.map((size) => (
                  <option key={size} value={`${size}px`}>
                    {size}px
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted">Line height</span>
              <select
                aria-label="Line height"
                className={`${selectClass} w-full`}
                value={snap.lineHeight}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value) run((c) => c.setLineHeight(value).run());
                  else run((c) => c.unsetLineHeight().run());
                }}
              >
                <option value="">Default</option>
                {LINE_HEIGHTS.map((lh) => (
                  <option key={lh} value={lh}>
                    {lh}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted">Block spacing</span>
              <select
                aria-label="Block spacing"
                className={`${selectClass} w-full`}
                defaultValue="0.5rem"
                onChange={(event) => onBlockSpacingChange?.(event.target.value)}
              >
                {BLOCK_SPACINGS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-3 border-t border-app pt-2">
            <span className="text-muted">Alignment and blocks</span>
            <div className="mt-1 flex flex-wrap items-center gap-0.5">
              {ALIGNMENTS.map((align) => {
                const icon =
                  align === "left"
                    ? TextAlignStart
                    : align === "center"
                      ? AlignCenter
                      : align === "right"
                        ? TextAlignEnd
                        : TextAlignJustify;
                return (
                  <ToolButton
                    key={align}
                    label={`Align ${align}`}
                    pressed={snap.align === align}
                    onClick={() => run((c) => c.setTextAlign(align).run())}
                    icon={<Icon as={icon} />}
                  />
                );
              })}
              <Divider />
              <ToolButton label="Increase indent" shortcut="Tab in lists" onClick={indent} icon={<Icon as={ListIndentIncrease} />} />
              <ToolButton label="Decrease indent" shortcut="Shift-Tab in lists" onClick={outdent} icon={<Icon as={ListIndentDecrease} />} />
              <Divider />
              <ToolButton label="Move block up" shortcut="Alt-Shift-ArrowUp" icon={<Icon as={ArrowUp} />} onClick={() => run((c) => c.moveBlockUp().run())} />
              <ToolButton label="Move block down" shortcut="Alt-Shift-ArrowDown" icon={<Icon as={ArrowDown} />} onClick={() => run((c) => c.moveBlockDown().run())} />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-app pt-2">
            <ToolButton
              label="Table (3×3)"
              icon={<Icon as={TableIcon} />}
              onClick={() => run((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
            />
            <ToolButton label="Horizontal rule" icon={<Icon as={Minus} />} onClick={() => run((c) => c.setHorizontalRule().run())} />
            <ToolButton label="Insert footnote" icon={<Icon as={Superscript} />} onClick={() => run((c) => c.insertFootnote().run())} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
