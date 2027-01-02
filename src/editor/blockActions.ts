import type { Editor } from "@tiptap/core";

/** Apply the block type chosen in the block select (or insert a block type). */
export function applyBlock(editor: Editor, value: string): void {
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
