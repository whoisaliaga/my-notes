import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode, Mark } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Transform } from "@tiptap/pm/transform";

export interface FindMatch {
  from: number;
  to: number;
}

export interface FindState {
  query: string;
  caseSensitive: boolean;
  activeIndex: number;
}

export const findReplaceKey = new PluginKey<FindState>("pkmsFindReplace");

export const EMPTY_FIND_STATE: FindState = { query: "", caseSensitive: false, activeIndex: 0 };

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface TextMatch extends FindMatch {
  marks: readonly Mark[];
}

/**
 * Matches inside individual text nodes, in document order. A match never spans two text nodes
 * (e.g. across a bold/italic boundary or a hard break): this keeps the replacement exact.
 */
function collectTextMatches(doc: ProseMirrorNode, query: string, caseSensitive: boolean): TextMatch[] {
  if (!query) return [];
  const pattern = new RegExp(escapeRegExp(query), caseSensitive ? "g" : "gi");
  const out: TextMatch[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return true;
    pattern.lastIndex = 0;
    let found: RegExpExecArray | null;
    while ((found = pattern.exec(node.text)) !== null) {
      if (found[0].length === 0) break;
      const from = pos + found.index;
      out.push({ from, to: from + found[0].length, marks: node.marks });
    }
    return false;
  });
  return out;
}

/** Doc-position ranges of every match of `query` (empty query → no matches). */
export function collectDocMatches(
  doc: ProseMirrorNode,
  query: string,
  caseSensitive = false,
): FindMatch[] {
  return collectTextMatches(doc, query, caseSensitive).map(({ from, to }) => ({ from, to }));
}

/**
 * Replace the given matches inside `tr`, last to first so earlier positions stay valid.
 * Applied to one transaction, the whole replacement is a single undo step.
 */
function replaceMatches(tr: Transform, matches: TextMatch[], replacement: string, schema: ProseMirrorNode["type"]["schema"]): void {
  for (const match of [...matches].reverse()) {
    if (replacement.length === 0) {
      tr.delete(match.from, match.to);
    } else {
      tr.replaceWith(match.from, match.to, schema.text(replacement, match.marks));
    }
  }
}

/** Replace every match in `tr` (its current document); returns the number replaced. */
export function replaceAllInTransaction(
  tr: Transaction,
  query: string,
  replacement: string,
  caseSensitive = false,
): number {
  const matches = collectTextMatches(tr.doc, query, caseSensitive);
  replaceMatches(tr, matches, replacement, tr.doc.type.schema);
  return matches.length;
}

/** Replace only the match at `activeIndex` in `tr`; returns true when a match was replaced. */
export function replaceMatchInTransaction(
  tr: Transaction,
  query: string,
  replacement: string,
  activeIndex: number,
  caseSensitive = false,
): boolean {
  const matches = collectTextMatches(tr.doc, query, caseSensitive);
  const match = matches[activeIndex];
  if (!match) return false;
  replaceMatches(tr, [match], replacement, tr.doc.type.schema);
  return true;
}

/** Pure variant: returns the replaced document and the number of replacements. */
export function replaceAllInDoc(
  doc: ProseMirrorNode,
  query: string,
  replacement: string,
  caseSensitive = false,
): { doc: ProseMirrorNode; count: number } {
  const matches = collectTextMatches(doc, query, caseSensitive);
  const transform = new Transform(doc);
  replaceMatches(transform, matches, replacement, doc.type.schema);
  return { doc: transform.doc, count: matches.length };
}

/** Attach find state to a transaction; the plugin keeps it and redraws the highlights. */
export function setFindMeta(tr: Transaction, state: FindState): Transaction {
  return tr.setMeta(findReplaceKey, state);
}

export function getFindState(state: EditorState): FindState {
  return findReplaceKey.getState(state) ?? EMPTY_FIND_STATE;
}

/**
 * Highlights every match (`pkms-find-match`) and the active one (`pkms-find-active`).
 * Decorations are recomputed from the current document on every state update, so they follow edits.
 */
export function findReplacePlugin(): Plugin<FindState> {
  return new Plugin<FindState>({
    key: findReplaceKey,
    state: {
      init: () => EMPTY_FIND_STATE,
      apply(tr, value) {
        const meta = tr.getMeta(findReplaceKey) as FindState | undefined;
        return meta ?? value;
      },
    },
    props: {
      decorations(state) {
        const find = findReplaceKey.getState(state);
        if (!find || !find.query) return null;
        const matches = collectDocMatches(state.doc, find.query, find.caseSensitive);
        if (matches.length === 0) return DecorationSet.empty;
        return DecorationSet.create(
          state.doc,
          matches.map((match, index) =>
            Decoration.inline(match.from, match.to, {
              class: index === find.activeIndex ? "pkms-find-match pkms-find-active" : "pkms-find-match",
            }),
          ),
        );
      },
    },
  });
}

/** Tiptap extension wrapper so the find plugin can be appended to any editor's extensions. */
export const FindReplace = Extension.create({
  name: "pkmsFindReplace",
  addProseMirrorPlugins() {
    return [findReplacePlugin()];
  },
});
