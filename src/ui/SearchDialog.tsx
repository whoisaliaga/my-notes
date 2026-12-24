"use client";

import { Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { getRepository } from "@/data/clientRepos";
import type { SearchHit } from "@/domain/types";
import { useWorkspace } from "@/state/workspace";

export function SearchDialog() {
  const open = useWorkspace((s) => s.searchOpen);
  const setSearchOpen = useWorkspace((s) => s.setSearchOpen);
  const selectNotebook = useWorkspace((s) => s.selectNotebook);
  const selectItem = useWorkspace((s) => s.selectItem);
  const notebooks = useWorkspace((s) => s.notebooks);

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const notebookNames = useMemo(() => new Map(notebooks.map((n) => [n.id, n.title])), [notebooks]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setHits([]);
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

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
          if (!cancelled) {
            setHits(results);
            setActive(0);
          }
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

  if (!open) return null;

  const choose = async (hit: SearchHit): Promise<void> => {
    setSearchOpen(false);
    await selectNotebook(hit.notebookId);
    await selectItem(hit.itemId);
  };

  const onKeyDown = (ev: React.KeyboardEvent): void => {
    if (ev.key === "Escape") {
      setSearchOpen(false);
    } else if (ev.key === "ArrowDown") {
      ev.preventDefault();
      setActive((a) => Math.min(hits.length - 1, a + 1));
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      const hit = hits[active];
      if (hit) void choose(hit);
    }
  };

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
        aria-label="Global search"
        className="w-full max-w-xl overflow-hidden rounded-xl border border-app bg-panel shadow-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-app px-3 py-2.5">
          <Search size={15} className="text-muted" aria-hidden />
          <input
            ref={inputRef}
            aria-label="Search notes"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
            placeholder="Search titles, content and tags…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" aria-label="Close search" className="rounded p-1 text-muted hover:bg-hover" onClick={() => setSearchOpen(false)}>
            <X size={14} />
          </button>
        </div>
        <div className="thin-scroll max-h-80 overflow-y-auto p-1.5">
          {query.trim() === "" ? (
            <p className="px-2 py-4 text-center text-xs text-muted">Type to search across all notebooks.</p>
          ) : searching && hits.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-muted">Searching…</p>
          ) : hits.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-muted">No results for “{query}”.</p>
          ) : (
            <ul className="list-none p-0" role="listbox" aria-label="Search results">
              {hits.map((hit, i) => (
                <li key={hit.itemId} role="option" aria-selected={i === active}>
                  <button
                    type="button"
                    className={`w-full rounded-md px-2 py-2 text-left ${i === active ? "bg-active" : "hover:bg-hover"}`}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => void choose(hit)}
                  >
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{hit.title}</span>
                      <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted">
                        {notebookNames.get(hit.notebookId) ?? ""}
                      </span>
                    </div>
                    {hit.snippet ? <p className="mt-0.5 line-clamp-2 text-xs text-muted">{hit.snippet}</p> : null}
                    <div className="mt-1 flex gap-1">
                      {hit.matchedIn.map((m) => (
                        <span key={m} className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-muted">
                          {m}
                        </span>
                      ))}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
