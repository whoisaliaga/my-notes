import type { DocNode } from "./types";

export type SampleNode =
  | { kind: "chapter"; title: string; children: SampleNode[] }
  | { kind: "page"; title: string; doc: DocNode };

export interface SampleNotebook {
  title: string;
  description: string;
  category: string;
  color: string;
  tags: string[];
  chapters: SampleNode[];
}

function p(...content: DocNode[]): DocNode {
  return { type: "paragraph", content };
}

function text(value: string, marks?: DocNode["marks"]): DocNode {
  return marks ? { type: "text", text: value, marks } : { type: "text", text: value };
}

/**
 * Content for the "Create a sample notebook" onboarding action.
 * Every node type here is part of the persisted document allow-list (validateDoc).
 */
export function buildSampleNotebook(): SampleNotebook {
  return {
    title: "Sample: Linux Fundamentals",
    description: "A small guided sample showing chapters, subchapters, pages, code, math and diagrams.",
    category: "Operating Systems",
    color: "#2563eb",
    tags: ["sample", "linux"],
    chapters: [
      {
        kind: "chapter",
        title: "01 Introducción",
        children: [
          {
            kind: "page",
            title: "Apuntes",
            doc: {
              type: "doc",
              content: [
                { type: "heading", attrs: { level: 1 }, content: [text("Linux Fundamentals")] },
                p(
                  text("This notebook is a sample. Edit or delete it freely — it lives only on this device. "),
                  text("Everything is versioned as JSON", [{ type: "bold" }]),
                  text(" and can be projected to Markdown and synced to GitHub (Phase 3)."),
                ),
                {
                  type: "callout",
                  attrs: { kind: "note" },
                  content: [p(text("A page lives inside a chapter or subchapter; the tree on the left is the structure of the notebook."))],
                },
                {
                  type: "bulletList",
                  content: [
                    { type: "listItem", content: [p(text("Notebook: a course, a project or a research topic."))] },
                    { type: "listItem", content: [p(text("Chapter and subchapter: organize pages hierarchically."))] },
                    { type: "listItem", content: [p(text("Page: a rich-text document you edit in the center pane."))] },
                  ],
                },
                { type: "heading", attrs: { level: 2 }, content: [text("What to try")] },
                {
                  type: "taskList",
                  content: [
                    { type: "taskItem", attrs: { checked: true }, content: [p(text("Drag a page onto a chapter to move it."))] },
                    { type: "taskItem", attrs: { checked: false }, content: [p(text("Paste an image from the clipboard into a page."))] },
                    { type: "taskItem", attrs: { checked: false }, content: [p(text("Search with Ctrl+K, or open Templates in the top bar."))] },
                  ],
                },
              ],
            },
          },
        ],
      },
      {
        kind: "chapter",
        title: "02 Filesystem",
        children: [
          {
            kind: "page",
            title: "Estructura de directorios",
            doc: {
              type: "doc",
              content: [
                { type: "heading", attrs: { level: 1 }, content: [text("Filesystem hierarchy")] },
                p(text("Classic FHS locations you will use every day:")),
                {
                  type: "table",
                  content: [
                    {
                      type: "tableRow",
                      content: [
                        { type: "tableHeader", content: [p(text("Path"))] },
                        { type: "tableHeader", content: [p(text("Purpose"))] },
                      ],
                    },
                    {
                      type: "tableRow",
                      content: [
                        { type: "tableCell", content: [p({ type: "text", text: "/etc", marks: [{ type: "code" }] })] },
                        { type: "tableCell", content: [p(text("System configuration files"))] },
                      ],
                    },
                    {
                      type: "tableRow",
                      content: [
                        { type: "tableCell", content: [p({ type: "text", text: "/var", marks: [{ type: "code" }] })] },
                        { type: "tableCell", content: [p(text("Variable data: logs, spool, caches"))] },
                      ],
                    },
                    {
                      type: "tableRow",
                      content: [
                        { type: "tableCell", content: [p({ type: "text", text: "/home", marks: [{ type: "code" }] })] },
                        { type: "tableCell", content: [p(text("User directories"))] },
                      ],
                    },
                  ],
                },
                {
                  type: "definition",
                  attrs: { term: "Inode" },
                  content: [p(text("Data structure that stores metadata (permissions, owner, timestamps, block pointers) for a file."))],
                },
              ],
            },
          },
          {
            kind: "chapter",
            title: "Permisos",
            children: [
              {
                kind: "page",
                title: "chmod y chown",
                doc: {
                  type: "doc",
                  content: [
                    { type: "heading", attrs: { level: 1 }, content: [text("Permissions")] },
                    { type: "heading", attrs: { level: 2 }, content: [text("chmod")] },
                    {
                      type: "codeBlock",
                      attrs: { language: "bash" },
                      content: [text("chmod 755 deploy.sh\nchown judainho:users notes.txt\nls -l")],
                    },
                    {
                      type: "callout",
                      attrs: { kind: "warning" },
                      content: [p(text("Avoid chmod 777: it grants write access to every user of the system."))],
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
      {
        kind: "chapter",
        title: "03 Comandos",
        children: [
          {
            kind: "page",
            title: "Navegación",
            doc: {
              type: "doc",
              content: [
                { type: "heading", attrs: { level: 1 }, content: [text("Navigation")] },
                {
                  type: "codeBlock",
                  attrs: { language: "bash" },
                  content: [text("pwd\ncd /var/log\nls -la | less\nfind . -name '*.md'")],
                },
                { type: "blockquote", content: [p(text("Use Tab completion everywhere: it is faster and avoids typos."))] },
                { type: "heading", attrs: { level: 2 }, content: [text("Math note")] },
                p(text("A tiny formula rendered with KaTeX to try the math block:")),
                { type: "blockMath", attrs: { latex: "\\text{throughput} = \\frac{\\text{requests}}{\\text{second}}" } },
              ],
            },
          },
          {
            kind: "page",
            title: "Enlaces y diagramas",
            doc: {
              type: "doc",
              content: [
                { type: "heading", attrs: { level: 1 }, content: [text("Links and diagrams")] },
                p(
                  text("Use the link button to add references, e.g. "),
                  text("GNU Coreutils", [{ type: "link", attrs: { href: "https://www.gnu.org/software/coreutils/" } }]),
                  text("."),
                ),
                { type: "heading", attrs: { level: 2 }, content: [text("Diagram")] },
                { type: "mermaid", attrs: { code: "graph LR\n  Notebook --> Chapter\n  Chapter --> Subchapter\n  Chapter --> Page" } },
              ],
            },
          },
        ],
      },
    ],
  };
}
