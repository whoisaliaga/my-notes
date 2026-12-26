"use client";

import {
  Archive,
  ChevronDown,
  ChevronRight,
  Copy,
  FilePlus2,
  FileText,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Star,
  StarOff,
  Trash2,
  FolderOpen,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { getRepository } from "@/data/clientRepos";
import { containsFolded } from "@/domain/text";
import { ancestorChain, childrenOf, descendantIds } from "@/domain/tree";
import type { Item, Notebook } from "@/domain/types";
import { useWorkspace } from "@/state/workspace";
import { NotebookLogo } from "./NotebookLogo";

type DropPos = "before" | "after" | "inside";

export function LibraryPanel() {
  const notebooks = useWorkspace((s) => s.notebooks);
  const selectedNotebookId = useWorkspace((s) => s.selectedNotebookId);
  const items = useWorkspace((s) => s.items);
  const selectedItemId = useWorkspace((s) => s.selectedItemId);
  const selectNotebook = useWorkspace((s) => s.selectNotebook);
  const selectItem = useWorkspace((s) => s.selectItem);
  const createItem = useWorkspace((s) => s.createItem);
  const updateItem = useWorkspace((s) => s.updateItem);
  const duplicateItem = useWorkspace((s) => s.duplicateItem);
  const trashItem = useWorkspace((s) => s.trashItem);
  const restoreItem = useWorkspace((s) => s.restoreItem);
  const purgeItem = useWorkspace((s) => s.purgeItem);
  const archiveItem = useWorkspace((s) => s.archiveItem);
  const toggleFavorite = useWorkspace((s) => s.toggleFavorite);
  const moveItem = useWorkspace((s) => s.moveItem);
  const restoreNotebook = useWorkspace((s) => s.restoreNotebook);
  const purgeNotebook = useWorkspace((s) => s.purgeNotebook);
  const setNotebookArchived = useWorkspace((s) => s.setNotebookArchived);
  const reorderNotebooks = useWorkspace((s) => s.reorderNotebooks);
  const setDialog = useWorkspace((s) => s.setDialog);
  const notify = useWorkspace((s) => s.notify);

  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [showTags, setShowTags] = useState(false);
  const [tagCounts, setTagCounts] = useState<{ tag: string; count: number }[]>([]);
  const [dropTarget, setDropTarget] = useState<{ id: string; pos: DropPos } | null>(null);
  const [nbDrop, setNbDrop] = useState<{ id: string; pos: "before" | "after" } | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const nbDragIdRef = useRef<string | null>(null);

  const activeNotebooks = useMemo(
    () => notebooks.filter((n) => n.trashedAt === null && n.archivedAt === null).sort((a, b) => a.order - b.order),
    [notebooks],
  );
  const archivedNotebooks = notebooks.filter((n) => n.trashedAt === null && n.archivedAt !== null);
  const trashedNotebooks = notebooks.filter((n) => n.trashedAt !== null);

  const liveItems = useMemo(() => items.filter((i) => i.trashedAt === null && i.archivedAt === null), [items]);
  const archivedItems = items.filter((i) => i.trashedAt === null && i.archivedAt !== null);
  const trashedItems = items.filter((i) => i.trashedAt !== null);

  const hasFilterableContent = Boolean(selectedNotebookId) && liveItems.length > 0;

  // Tag counts refresh whenever the library changes (tags are edited through items/notebooks).
  useEffect(() => {
    let cancelled = false;
    void getRepository()
      .listAllTags()
      .then((tags) => {
        if (!cancelled) setTagCounts(tags);
      })
      .catch(() => {
        if (!cancelled) setTagCounts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [notebooks, items]);

  const openTagSearch = (tag: string): void => {
    const term = /\s/.test(tag) ? `"${tag}"` : tag;
    useWorkspace.getState().setSearchSeed(`tag:${term}`);
    useWorkspace.getState().setSearchOpen(true);
  };

  // Keep the active notebook and the path to the selected page expanded so the current
  // document is always visible in the tree (e.g. after Ctrl+K navigation or a reload).
  useEffect(() => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      let changed = false;
      if (selectedNotebookId && next.delete(`nb:${selectedNotebookId}`)) changed = true;
      if (selectedItemId) {
        for (const node of ancestorChain(liveItems, selectedItemId)) {
          if (next.delete(node.id)) changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [selectedNotebookId, selectedItemId, liveItems]);

  const visibleIds = useMemo(() => {
    if (!selectedNotebookId) return [] as string[];
    const out: string[] = [];
    const walk = (parentId: string | null): void => {
      for (const child of childrenOf(liveItems, selectedNotebookId, parentId)) {
        out.push(child.id);
        if (child.kind === "chapter" && !collapsed.has(child.id)) walk(child.id);
      }
    };
    walk(null);
    return out;
  }, [liveItems, selectedNotebookId, collapsed]);

  const filtered = filter.trim()
    ? liveItems.filter((i) => containsFolded(i.title, filter) || i.tags.some((t) => containsFolded(t, filter)))
    : [];
  const favorites = liveItems.filter((i) => i.favorite);
  const favoriteNotebooks = activeNotebooks.filter((n) => n.favorite);

  const toggleCollapsed = (id: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startRename = (item: { id: string; title: string }): void => {
    setEditingId(item.id);
    setEditValue(item.title);
    setMenuKey(null);
  };

  const commitRename = async (id: string): Promise<void> => {
    const title = editValue.trim();
    setEditingId(null);
    if (!title) return;
    try {
      await updateItem(id, { title });
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Rename failed");
    }
  };

  const confirmDeleteItem = (item: Item): void => {
    setMenuKey(null);
    setDialog({
      kind: "confirm",
      title: `Move "${item.title}" to trash?`,
      message:
        item.kind === "chapter"
          ? "The chapter and all its pages and subchapters go to the trash. You can restore them later."
          : "The page goes to the trash. You can restore it later.",
      confirmLabel: "Move to trash",
      destructive: true,
      action: () => trashItem(item.id),
    });
  };

  const confirmDeleteNotebook = (nb: Notebook): void => {
    setMenuKey(null);
    setDialog({
      kind: "confirm",
      title: `Move "${nb.title}" to trash?`,
      message: "The notebook with all its chapters, pages and files goes to the trash. You can restore it later.",
      confirmLabel: "Move to trash",
      destructive: true,
      action: () => useWorkspace.getState().trashNotebook(nb.id),
    });
  };

  /* --------------------------- item drag & drop --------------------------- */

  const onItemDragOver = (event: React.DragEvent, target: Item): void => {
    if (!dragIdRef.current || dragIdRef.current === target.id) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / rect.height;
    let pos: DropPos;
    if (target.kind === "chapter" && ratio > 0.25 && ratio < 0.75) pos = "inside";
    else pos = ratio < 0.5 ? "before" : "after";
    if (dropTarget?.id !== target.id || dropTarget.pos !== pos) setDropTarget({ id: target.id, pos });
  };

  const onItemDrop = (event: React.DragEvent, target: Item, pos: DropPos): void => {
    event.preventDefault();
    event.stopPropagation();
    const dragId = dragIdRef.current;
    dragIdRef.current = null;
    setDropTarget(null);
    if (!dragId || dragId === target.id || !selectedNotebookId) return;
    const drag = liveItems.find((i) => i.id === dragId);
    if (!drag) return;

    if (pos === "inside") {
      if (target.kind !== "chapter") return;
      if (descendantIds(liveItems, dragId).includes(target.id)) return;
      const kids = childrenOf(liveItems, selectedNotebookId, target.id).filter((k) => k.id !== dragId);
      setCollapsed((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
      void moveItem(dragId, { notebookId: selectedNotebookId, parentId: target.id, index: kids.length });
      return;
    }
    const siblings = childrenOf(liveItems, selectedNotebookId, target.parentId).filter((i) => i.id !== dragId);
    const idx = siblings.findIndex((i) => i.id === target.id);
    if (idx < 0) return;
    void moveItem(dragId, {
      notebookId: selectedNotebookId,
      parentId: target.parentId,
      index: pos === "before" ? idx : idx + 1,
    });
  };

  /* ------------------------ notebook drag & drop ------------------------ */

  const onNotebookDrop = (targetId: string, pos: "before" | "after"): void => {
    const dragId = nbDragIdRef.current;
    nbDragIdRef.current = null;
    setNbDrop(null);
    if (!dragId || dragId === targetId) return;
    const ids = activeNotebooks.map((n) => n.id).filter((id) => id !== dragId);
    const targetIdx = ids.indexOf(targetId);
    if (targetIdx < 0) return;
    ids.splice(pos === "before" ? targetIdx : targetIdx + 1, 0, dragId);
    void reorderNotebooks(ids);
  };

  /* ---------------------------- keyboard nav ---------------------------- */

  const onTreeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const id = focusedId;
    if (!id) return;
    const idx = visibleIds.indexOf(id);
    const item = liveItems.find((i) => i.id === id);
    const focusRow = (rowId: string | undefined): void => {
      if (!rowId) return;
      setFocusedId(rowId);
      document.getElementById(`pkms-row-${rowId}`)?.focus();
    };
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusRow(visibleIds[Math.min(visibleIds.length - 1, idx + 1)]);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusRow(visibleIds[Math.max(0, idx - 1)]);
    } else if (event.key === "ArrowRight" && item?.kind === "chapter") {
      event.preventDefault();
      if (collapsed.has(id)) toggleCollapsed(id);
      else {
        const kids = childrenOf(liveItems, selectedNotebookId ?? "", id);
        focusRow(kids[0]?.id);
      }
    } else if (event.key === "ArrowLeft" && item) {
      event.preventDefault();
      if (item.kind === "chapter" && !collapsed.has(id)) toggleCollapsed(id);
      else focusRow(item.parentId ?? undefined);
    } else if (event.key === "Enter" && item) {
      event.preventDefault();
      void selectItem(item.id);
    } else if (event.key === "F2" && item) {
      event.preventDefault();
      startRename(item);
    } else if (event.key === "Delete" && item) {
      event.preventDefault();
      confirmDeleteItem(item);
    } else if (event.key === "m" && item) {
      event.preventDefault();
      setDialog({ kind: "move", itemId: item.id });
    }
  };

  /* ------------------------------- render ------------------------------- */

  const renderMenu = (key: string, entries: { label: string; icon: React.ReactNode; onSelect: () => void; danger?: boolean }[]) => {
    if (menuKey !== key) return null;
    return (
      <>
        <div className="fixed inset-0 z-30" onClick={() => setMenuKey(null)} aria-hidden />
        <div
          role="menu"
          className="absolute right-1 top-7 z-40 min-w-40 rounded-lg border border-app bg-panel p-1 text-xs shadow-pop"
        >
          {entries.map((entry) => (
            <button
              key={entry.label}
              role="menuitem"
              type="button"
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-hover ${
                entry.danger ? "text-[color:var(--danger)]" : ""
              }`}
              onClick={(e) => {
                e.stopPropagation();
                entry.onSelect();
              }}
            >
              {entry.icon}
              {entry.label}
            </button>
          ))}
        </div>
      </>
    );
  };

  const renderItemRow = (item: Item, depth: number): React.ReactNode => {
    const isChapter = item.kind === "chapter";
    const hasChildren = isChapter && childrenOf(liveItems, selectedNotebookId ?? "", item.id).length > 0;
    const isCollapsed = collapsed.has(item.id);
    const isSelected = selectedItemId === item.id;
    const drop = dropTarget?.id === item.id ? dropTarget.pos : null;
    const key = `item:${item.id}`;

    return (
      <li key={item.id} role="treeitem" aria-expanded={isChapter ? !isCollapsed : undefined} aria-selected={isSelected} aria-level={depth + 1}>
        <div
          id={`pkms-row-${item.id}`}
          role="row"
          tabIndex={focusedId === item.id ? 0 : -1}
          draggable={editingId !== item.id}
          onFocus={() => setFocusedId(item.id)}
          onDragStart={(e) => {
            dragIdRef.current = item.id;
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", item.id);
          }}
          onDragEnd={() => {
            dragIdRef.current = null;
            setDropTarget(null);
          }}
          onDragOver={(e) => onItemDragOver(e, item)}
          onDragLeave={() => {
            if (dropTarget?.id === item.id) setDropTarget(null);
          }}
          onDrop={(e) => onItemDrop(e, item, drop ?? "after")}
          aria-current={isSelected ? "page" : undefined}
          onClick={() => void selectItem(item.id)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && editingId === item.id) return;
            if (e.target === e.currentTarget) onTreeKeyDown(e as unknown as ReactKeyboardEvent<HTMLDivElement>);
          }}
          className={`group relative flex items-center gap-1 rounded px-1.5 py-1 text-[13px] ${
            isSelected ? "bg-active" : "hover:bg-hover"
          } ${drop === "inside" ? "ring-1 ring-[color:var(--accent)]" : ""} ${
            drop === "before" ? "before:absolute before:left-1 before:right-1 before:top-0 before:h-0.5 before:bg-[color:var(--accent)]" : ""
          } ${
            drop === "after" ? "after:absolute after:left-1 after:right-1 after:bottom-0 after:h-0.5 after:bg-[color:var(--accent)]" : ""
          }`}
          style={{ paddingLeft: 6 + depth * 14 }}
        >
          {isChapter ? (
            <button
              type="button"
              aria-label={isCollapsed ? "Expand chapter" : "Collapse chapter"}
              className="rounded p-1 text-muted hover:bg-hover hover:text-app"
              onClick={(e) => {
                e.stopPropagation();
                toggleCollapsed(item.id);
              }}
            >
              {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
          ) : (
            <span className="w-[18px]" aria-hidden />
          )}
          {isChapter ? <FolderOpen size={14} className="shrink-0 text-muted" /> : <FileText size={14} className="shrink-0 text-muted" />}
          {editingId === item.id ? (
            <input
              autoFocus
              aria-label="Item title"
              className="min-w-0 flex-1 rounded border border-app bg-app px-1 py-0.5 text-[13px]"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={() => void commitRename(item.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void commitRename(item.id);
                if (e.key === "Escape") setEditingId(null);
              }}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
          )}
          {item.favorite ? <Star size={12} className="shrink-0 text-[color:var(--warning)]" aria-label="Favorite" /> : null}
          <span className={`flex shrink-0 items-center gap-1 transition-opacity ${isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}>
            {isChapter ? (
              <button
                type="button"
                title="New page in chapter"
                aria-label={`New page in ${item.title}`}
                className="row-action rounded p-1"
                onClick={(e) => {
                  e.stopPropagation();
                  void createItem({ notebookId: item.notebookId, parentId: item.id, kind: "page", title: "Untitled page" });
                }}
              >
                <FilePlus2 size={13} />
              </button>
            ) : null}
            <button
              type="button"
              title="Actions"
              aria-label={`Actions for ${item.title}`}
              className="row-action rounded p-1"
              onClick={(e) => {
                e.stopPropagation();
                setMenuKey(menuKey === key ? null : key);
              }}
            >
              <MoreHorizontal size={14} />
            </button>
          </span>
          {renderMenu(key, [
            { label: "Rename", icon: <Pencil size={13} />, onSelect: () => startRename(item) },
            ...(isChapter
              ? [
                  {
                    label: "Add page",
                    icon: <FilePlus2 size={13} />,
                    onSelect: () => {
                      setMenuKey(null);
                      void createItem({ notebookId: item.notebookId, parentId: item.id, kind: "page", title: "Untitled page" });
                    },
                  },
                  {
                    label: "Add subchapter",
                    icon: <FolderPlus size={13} />,
                    onSelect: () => {
                      setMenuKey(null);
                      void createItem({ notebookId: item.notebookId, parentId: item.id, kind: "chapter", title: "Untitled chapter" });
                    },
                  },
                ]
              : []),
            {
              label: "Duplicate",
              icon: <Copy size={13} />,
              onSelect: () => {
                setMenuKey(null);
                void duplicateItem(item.id);
              },
            },
            {
              label: "Move to…",
              icon: <FolderOpen size={13} />,
              onSelect: () => {
                setMenuKey(null);
                setDialog({ kind: "move", itemId: item.id });
              },
            },
            {
              label: item.favorite ? "Remove favorite" : "Favorite",
              icon: item.favorite ? <StarOff size={13} /> : <Star size={13} />,
              onSelect: () => {
                setMenuKey(null);
                void toggleFavorite(item.id, !item.favorite);
              },
            },
            {
              label: "Archive",
              icon: <Archive size={13} />,
              onSelect: () => {
                setMenuKey(null);
                void archiveItem(item.id, true);
              },
            },
            {
              label: "Move to trash",
              icon: <Trash2 size={13} />,
              danger: true,
              onSelect: () => confirmDeleteItem(item),
            },
          ])}
        </div>
        {hasChildren && !isCollapsed ? (
          <ul role="group" className="m-0 list-none p-0">
            {childrenOf(liveItems, selectedNotebookId ?? "", item.id).map((child) => renderItemRow(child, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col text-app">
      <div className="flex items-center gap-2 border-b border-app px-2 py-2">
        <h2 className="flex-1 text-xs font-semibold uppercase tracking-wide text-muted">Library</h2>
        {notebooks.length > 0 ? (
          <button
            type="button"
            className="flex items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-hover"
            onClick={() => setDialog({ kind: "notebook" })}
          >
            <Plus size={13} aria-hidden /> New notebook
          </button>
        ) : (
          <button
            type="button"
            aria-label="New notebook"
            title="New notebook"
            className="rounded p-1 text-muted hover:bg-hover hover:text-app"
            onClick={() => setDialog({ kind: "notebook" })}
          >
            <Plus size={15} aria-hidden />
          </button>
        )}
      </div>

      {hasFilterableContent ? (
        <div className="p-2">
          <div className="flex items-center gap-1.5 rounded-md border border-app bg-panel-2 px-2 py-1">
            <Search size={13} className="text-muted" aria-hidden />
            <input
              aria-label="Filter items in library"
              className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted"
              placeholder="Filter items…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
        </div>
      ) : null}

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-1 pb-3">
        {filter.trim() ? (
          <section aria-label="Filter results" className="mb-2">
            <h3 className="px-2 pt-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Results</h3>
            {filtered.length === 0 ? (
              <p className="px-2 py-1 text-xs text-muted">No items match “{filter}”.</p>
            ) : (
              <ul className="list-none p-0">
                {filtered.map((it) => (
                  <li key={it.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[13px] hover:bg-hover"
                      onClick={() => void selectItem(it.id)}
                    >
                      {it.kind === "chapter" ? <FolderOpen size={13} className="text-muted" /> : <FileText size={13} className="text-muted" />}
                      <span className="truncate">{it.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {favoriteNotebooks.length > 0 || favorites.length > 0 ? (
          <section aria-label="Favorites" className="mb-2">
            <h3 className="px-2 pt-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Favorites</h3>
            <ul className="list-none p-0">
              {favoriteNotebooks.map((nb) => (
                <li key={nb.id}>
                  <button
                    type="button"
                    className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[13px] ${
                      selectedNotebookId === nb.id ? "bg-active" : "hover:bg-hover"
                    }`}
                    onClick={() => void selectNotebook(nb.id)}
                  >
                    <Star size={12} className="text-[color:var(--warning)]" aria-hidden />
                    <NotebookLogo logo={nb.logo} size={16} />
                    <span className="truncate">{nb.title}</span>
                  </button>
                </li>
              ))}
              {favorites.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[13px] hover:bg-hover"
                    onClick={() => void selectItem(it.id)}
                  >
                    <Star size={12} className="text-[color:var(--warning)]" aria-hidden />
                    {it.kind === "chapter" ? <FolderOpen size={13} className="text-muted" /> : <FileText size={13} className="text-muted" />}
                    <span className="truncate">{it.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {notebooks.length === 0 ? (
          <p className="px-3 py-3 text-xs text-muted opacity-70">Your notebooks will appear here</p>
        ) : null}

        <section aria-label="Notebooks">
          {activeNotebooks.length > 0 ? (
            <h3 className="px-2 pt-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Notebooks</h3>
          ) : null}
          <ul className="list-none p-0">
            {activeNotebooks.map((nb) => {
              const isSelected = selectedNotebookId === nb.id;
              const key = `nb:${nb.id}`;
              return (
                <li key={nb.id}>
                  <div
                    draggable={editingId !== nb.id}
                    onDragStart={(e) => {
                      nbDragIdRef.current = nb.id;
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => {
                      nbDragIdRef.current = null;
                      setNbDrop(null);
                    }}
                    onDragOver={(e) => {
                      if (!nbDragIdRef.current || nbDragIdRef.current === nb.id) return;
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pos = (e.clientY - rect.top) / rect.height < 0.5 ? "before" : "after";
                      if (nbDrop?.id !== nb.id || nbDrop.pos !== pos) setNbDrop({ id: nb.id, pos });
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      onNotebookDrop(nb.id, nbDrop?.pos ?? "after");
                    }}
                    className={`group relative flex items-center gap-1.5 rounded px-1.5 py-1 text-[13px] ${
                      isSelected ? "bg-active" : "hover:bg-hover"
                    } ${nbDrop?.id === nb.id && nbDrop.pos === "before" ? "before:absolute before:left-1 before:right-1 before:top-0 before:h-0.5 before:bg-[color:var(--accent)]" : ""} ${
                      nbDrop?.id === nb.id && nbDrop.pos === "after" ? "after:absolute after:left-1 after:right-1 after:bottom-0 after:h-0.5 after:bg-[color:var(--accent)]" : ""
                    }`}
                    onClick={() => void selectNotebook(nb.id)}
                  >
                    <button
                      type="button"
                      aria-label={isSelected && !collapsed.has(`nb:${nb.id}`) ? "Collapse notebook" : "Expand notebook"}
                      className="rounded p-1 text-muted hover:bg-hover hover:text-app"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!isSelected) {
                          setCollapsed((prev) => {
                            const next = new Set(prev);
                            next.delete(`nb:${nb.id}`);
                            return next;
                          });
                          void selectNotebook(nb.id);
                          return;
                        }
                        if (collapsed.has(`nb:${nb.id}`)) {
                          setCollapsed((prev) => {
                            const next = new Set(prev);
                            next.delete(`nb:${nb.id}`);
                            return next;
                          });
                        } else {
                          setCollapsed((prev) => {
                            const next = new Set(prev);
                            next.add(`nb:${nb.id}`);
                            return next;
                          });
                        }
                      }}
                    >
                      {isSelected && !collapsed.has(`nb:${nb.id}`) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    </button>
                    <span style={{ color: nb.color }} aria-hidden>
                      <NotebookLogo logo={nb.logo} size={18} />
                    </span>
                    {editingId === nb.id ? (
                      <input
                        autoFocus
                        aria-label="Notebook title"
                        className="min-w-0 flex-1 rounded border border-app bg-app px-1 py-0.5 text-[13px]"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        onBlur={() => void commitRename(nb.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void commitRename(nb.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : (
                      <span className="min-w-0 flex-1 truncate font-medium">{nb.title}</span>
                    )}
                    <span className={`flex shrink-0 items-center gap-1 transition-opacity ${isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}>
                      <button
                        type="button"
                        title="New chapter"
                        aria-label={`New chapter in ${nb.title}`}
                        className="row-action rounded p-1"
                        onClick={(e) => {
                          e.stopPropagation();
                          void createItem({ notebookId: nb.id, kind: "chapter", title: "Untitled chapter" });
                        }}
                      >
                        <FolderPlus size={13} />
                      </button>
                      <button
                        type="button"
                        title="New page"
                        aria-label={`New page in ${nb.title}`}
                        className="row-action rounded p-1"
                        onClick={(e) => {
                          e.stopPropagation();
                          void createItem({ notebookId: nb.id, kind: "page", title: "Untitled page" });
                        }}
                      >
                        <FilePlus2 size={13} />
                      </button>
                      <button
                        type="button"
                        title="Notebook actions"
                        aria-label={`Actions for ${nb.title}`}
                        className="row-action rounded p-1"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuKey(menuKey === key ? null : key);
                        }}
                      >
                        <MoreHorizontal size={14} />
                      </button>
                    </span>
                    {renderMenu(key, [
                      {
                        label: "Edit notebook",
                        icon: <Pencil size={13} />,
                        onSelect: () => {
                          setMenuKey(null);
                          setDialog({ kind: "notebook", notebookId: nb.id });
                        },
                      },
                      {
                        label: "Duplicate",
                        icon: <Copy size={13} />,
                        onSelect: () => {
                          setMenuKey(null);
                          void useWorkspace.getState().duplicateNotebook(nb.id);
                        },
                      },
                      {
                        label: nb.favorite ? "Remove favorite" : "Favorite",
                        icon: nb.favorite ? <StarOff size={13} /> : <Star size={13} />,
                        onSelect: () => {
                          setMenuKey(null);
                          void useWorkspace.getState().updateNotebook(nb.id, { favorite: !nb.favorite });
                        },
                      },
                      {
                        label: "Archive",
                        icon: <Archive size={13} />,
                        onSelect: () => {
                          setMenuKey(null);
                          void setNotebookArchived(nb.id, true);
                        },
                      },
                      {
                        label: "Move to trash",
                        icon: <Trash2 size={13} />,
                        danger: true,
                        onSelect: () => confirmDeleteNotebook(nb),
                      },
                    ])}
                  </div>
                  {isSelected && !collapsed.has(`nb:${nb.id}`) ? (
                    liveItems.length === 0 ? (
                      <p className="px-3 py-1.5 text-xs text-muted">No chapters or pages yet.</p>
                    ) : (
                      <div
                        role="tree"
                        aria-label={`${nb.title} structure`}
                        tabIndex={-1}
                        onKeyDown={onTreeKeyDown}
                        className="ml-2"
                      >
                        <ul role="group" className="list-none p-0">
                          {childrenOf(liveItems, nb.id, null).map((it) => renderItemRow(it, 0))}
                        </ul>
                      </div>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        {tagCounts.length > 0 ? (
          <section aria-label="Tags" className="mt-2 border-t border-app pt-2">
            <button
              type="button"
              className="flex w-full items-center gap-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted"
              onClick={() => setShowTags((v) => !v)}
              aria-expanded={showTags}
            >
              {showTags ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              Tags ({tagCounts.length})
            </button>
            {showTags ? (
              <ul className="mt-1 flex list-none flex-wrap gap-1 px-2">
                {tagCounts.map(({ tag, count }) => (
                  <li key={tag}>
                    <button
                      type="button"
                      className="rounded-full bg-panel-2 px-2 py-0.5 text-xs hover:bg-hover"
                      onClick={() => openTagSearch(tag)}
                    >
                      #{tag} ({count})
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        {archivedNotebooks.length > 0 || archivedItems.length > 0 ? (
          <section className="mt-3 border-t border-app pt-2">
            <button
              type="button"
              className="flex w-full items-center gap-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted"
              onClick={() => setShowArchived((v) => !v)}
              aria-expanded={showArchived}
            >
              {showArchived ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              Archived ({archivedNotebooks.length + archivedItems.length})
            </button>
            {showArchived ? (
              <ul className="mt-1 list-none p-0">
                {archivedNotebooks.map((nb) => (
                  <li key={nb.id} className="flex items-center gap-1 px-2 py-1 text-xs">
                    <span className="min-w-0 flex-1 truncate">{nb.title}</span>
                    <button type="button" className="rounded px-1.5 py-0.5 hover:bg-hover" onClick={() => void setNotebookArchived(nb.id, false)}>
                      Unarchive
                    </button>
                  </li>
                ))}
                {archivedItems.map((it) => (
                  <li key={it.id} className="flex items-center gap-1 px-2 py-1 text-xs">
                    <span className="min-w-0 flex-1 truncate">{it.title}</span>
                    <button type="button" className="rounded px-1.5 py-0.5 hover:bg-hover" onClick={() => void archiveItem(it.id, false)}>
                      Unarchive
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        {trashedNotebooks.length > 0 || trashedItems.length > 0 ? (
          <section className="mt-2 border-t border-app pt-2">
            <button
              type="button"
              className="flex w-full items-center gap-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted"
              onClick={() => setShowTrash((v) => !v)}
              aria-expanded={showTrash}
            >
              {showTrash ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              Trash ({trashedNotebooks.length + trashedItems.filter((i) => i.parentId === null || !trashedItems.some((p) => p.id === i.parentId)).length})
            </button>
            {showTrash ? (
              <ul className="mt-1 list-none p-0">
                {trashedNotebooks.map((nb) => (
                  <li key={nb.id} className="flex items-center gap-1 px-2 py-1 text-xs">
                    <span className="min-w-0 flex-1 truncate">{nb.title}</span>
                    <button
                      type="button"
                      aria-label={`Restore ${nb.title}`}
                      className="rounded p-1 text-muted hover:bg-hover hover:text-app"
                      onClick={() => void restoreNotebook(nb.id)}
                    >
                      <RotateCcw size={13} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${nb.title} permanently`}
                      className="rounded p-0.5 text-[color:var(--danger)] hover:bg-hover"
                      onClick={() =>
                        setDialog({
                          kind: "confirm",
                          title: `Delete "${nb.title}" permanently?`,
                          message: "This cannot be undone. All chapters, pages and files in this notebook will be removed from this device.",
                          confirmLabel: "Delete permanently",
                          destructive: true,
                          action: () => purgeNotebook(nb.id),
                        })
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
                {trashedItems
                  .filter((it) => it.trashedFrom !== null || it.parentId === null)
                  .map((it) => (
                    <li key={it.id} className="flex items-center gap-1 px-2 py-1 text-xs">
                      <span className="min-w-0 flex-1 truncate">{it.title}</span>
                      <button
                        type="button"
                        aria-label={`Restore ${it.title}`}
                        className="rounded p-1 text-muted hover:bg-hover hover:text-app"
                        onClick={() => void restoreItem(it.id)}
                      >
                        <RotateCcw size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${it.title} permanently`}
                        className="rounded p-0.5 text-[color:var(--danger)] hover:bg-hover"
                        onClick={() =>
                          setDialog({
                            kind: "confirm",
                            title: `Delete "${it.title}" permanently?`,
                            message: "This cannot be undone. The page and its content will be removed from this device.",
                            confirmLabel: "Delete permanently",
                            destructive: true,
                            action: () => purgeItem(it.id),
                          })
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </li>
                  ))}
              </ul>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
