"use client";

import { CornerDownLeft, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { getRepository } from "@/data/clientRepos";
import { hasSearchTokens, parseSearchQuery } from "@/domain/searchQuery";
import { normalizeForSearch } from "@/domain/text";
import type { SearchHit } from "@/domain/types";
import { useWorkspace } from "@/state/workspace";

interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

export function SearchDialog() {
  const open = useWorkspace((s) => s.searchOpen);
  const setSearchOpen = useWorkspace((s) => s.setSearchOpen);
  const selectNotebook = useWorkspace((s) => s.selectNotebook);
  const selectItem = useWorkspace((s) => s.selectItem);
  const notebooks = useWorkspace((s) => s.notebooks);
  const settings = useWorkspace((s) => s.settings);
  const updateSettings = useWorkspace((s) => s.updateSettings);
  const setDialog = useWorkspace((s) => s.setDialog);
  const createSampleNotebook = useWorkspace((s) => s.createSampleNotebook);
  const setSearchSeed = useWorkspace((s) => s.setSearchSeed);

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const notebookNames = useMemo(() => new Map(notebooks.map((n) => [n.id, n.title])), [notebooks]);
  const parsed = useMemo(() => parseSearchQuery(query), [query]);
  const hasFilterTokens = parsed.tags.length > 0 || parsed.notebook !== undefined;

  /** Quick actions available from the palette (Ctrl+K), independent of note content. */
  const commands = useMemo<CommandItem[]>(() => {
    const close = (fn: () => void): (() => void) => () => {
      setSearchOpen(false);
      fn();
    };
    const all: CommandItem[] = [
      {
        id: "new-notebook",
        label: "New notebook",
        hint: "Create an empty notebook",
        run: close(() => setDialog({ kind: "notebook" })),
      },
      {
        id: "sample-notebook",
        label: "Create a sample notebook",
        hint: "Guided sample with chapters, subchapters and pages",
        run: close(() => {
          void createSampleNotebook().catch(() => undefined);
        }),
      },
      {
        id: "theme-light",
        label: "Theme: light",
        hint: settings.theme === "light" ? "Active" : "Switch to the light theme",
        run: close(() => void updateSettings({ theme: "light" })),
      },
      {
        id: "theme-dark",
        label: "Theme: dark",
        hint: settings.theme === "dark" ? "Active" : "Switch to the dark theme",
        run: close(() => void updateSettings({ theme: "dark" })),
      },
      {
        id: "theme-system",
        label: "Theme: system",
        hint: settings.theme === "system" ? "Active" : "Follow the operating system theme",
        run: close(() => void updateSettings({ theme: "system" })),
      },
      {
        id: "focus",
        label: "Toggle focus mode",
        hint: "Ctrl+\\",
        run: close(() => void updateSettings({ focusMode: !useWorkspace.getState().settings.focusMode })),
      },
      {
        id: "templates",
        label: "Open templates",
        hint: "Save or reuse page templates",
        run: close(() => setDialog({ kind: "templates" })),
      },
      {
        id: "backup",
        label: "Backup & restore",
        hint: "Export or import the whole library",
        run: close(() => setDialog({ kind: "backup" })),
      },
    ];
    // `tag:` / `notebook:` tokens switch the palette to filtered search: no actions.
    if (hasSearchTokens(query)) return [];
    const q = normalizeForSearch(query.trim());
    if (!q) return all;
    return all.filter((c) => normalizeForSearch(`${c.label} ${c.hint ?? ""}`).includes(q));
  }, [query, setSearchOpen, setDialog, createSampleNotebook, settings.theme, updateSettings]);

  useEffect(() => {
    if (open) {
      // A seed (e.g. a tag clicked in the library) pre-fills the query once, then is consumed.
      const seed = useWorkspace.getState().searchSeed;
      if (seed !== null) setSearchSeed(null);
      setQuery(seed ?? "");
      setHits([]);
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open, setSearchSeed]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) {
      setHits([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const results = await getRepository().search(q, { limit: 30 });
          if (!cancelled) setHits(results);
        } finally {
          if (!cancelled) setSearching(false);
        }
      })();
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  useEffect(() => {
    setActive(0);
  }, [query, commands.length, hits.length]);

  if (!open) return null;

  const total = commands.length + hits.length;

  const choose = async (hit: SearchHit): Promise<void> => {
    setSearchOpen(false);
    await selectNotebook(hit.notebookId);
    await selectItem(hit.itemId);
  };

  const trigger = (index: number): void => {
    if (index < commands.length) {
      commands[index]?.run();
    } else {
      const hit = hits[index - commands.length];
      if (hit) void choose(hit);
    }
  };

  const onKeyDown = (ev: React.KeyboardEvent): void => {
    if (ev.key === "Escape") {
      setSearchOpen(false);
    } else if (ev.key === "ArrowDown") {
      ev.preventDefault();
      setActive((a) => Math.min(Math.max(0, total - 1), a + 1));
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      if (total > 0) trigger(active);
    }
  };

  const optionClass = (index: number): string =>
    `flex w-full items-start gap-2 rounded-md px-2 py-2 text-left ${index === active ? "bg-active" : "hover:bg-hover"}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-20"
      role="presentation"
      onClick={() => setSearchOpen(false)}
      onKeyDown={onKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global search and commands"
        className="w-full max-w-xl overflow-hidden rounded-xl border border-app bg-panel shadow-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-app px-3 py-2.5">
          <Search size={15} className="text-muted" aria-hidden />
          <input
            ref={inputRef}
            aria-label="Search notes or run a command"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
            placeholder="Search notes or type a command…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            aria-label="Close search"
            className="rounded p-1 text-muted hover:bg-hover"
            onClick={() => setSearchOpen(false)}
          >
            <X size={14} />
          </button>
        </div>

        {hasFilterTokens ? (
          <div className="flex flex-wrap gap-1 border-b border-app px-3 py-2" aria-label="Active search filters">
            {parsed.tags.map((tag) => (
              <span key={`tag-${tag}`} className="rounded-full bg-panel-2 px-2 py-0.5 text-[11px] text-muted">
                tag: {tag}
              </span>
            ))}
            {parsed.notebook !== undefined ? (
              <span className="rounded-full bg-panel-2 px-2 py-0.5 text-[11px] text-muted">
                notebook: {parsed.notebook}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="thin-scroll max-h-96 overflow-y-auto p-1.5">
          <ul className="list-none p-0" role="listbox" aria-label="Search results and commands">
            {commands.length > 0 ? (
              <li role="presentation" className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
                Actions
              </li>
            ) : null}
            {commands.map((command, i) => (
              <li key={command.id} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  className={optionClass(i)}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => trigger(i)}
                >
                  <CornerDownLeft size={13} className="mt-0.5 shrink-0 text-muted" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{command.label}</span>
                    {command.hint ? <span className="block truncate text-xs text-muted">{command.hint}</span> : null}
                  </span>
                </button>
              </li>
            ))}

            {hits.length > 0 ? (
              <li role="presentation" className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted">
                Pages
              </li>
            ) : null}
            {hits.map((hit, i) => {
              const index = commands.length + i;
              return (
                <li key={hit.itemId} role="option" aria-selected={index === active}>
                  <button
                    type="button"
                    className={optionClass(index)}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => trigger(index)}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{hit.title}</span>
                        <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted">
                          {notebookNames.get(hit.notebookId) ?? ""}
                        </span>
                      </span>
                      {hit.snippet ? <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{hit.snippet}</span> : null}
                      <span className="mt-1 flex gap-1">
                        {hit.matchedIn.map((m) => (
                          <span key={m} className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-muted">
                            {m}
                          </span>
                        ))}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {total === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-muted">
              {searching ? "Searching…" : `No results for “${query}”.`}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
