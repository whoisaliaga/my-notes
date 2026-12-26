"use client";

import {
  DatabaseBackup,
  Download,
  Focus,
  Cloud,
  LayoutTemplate,
  Monitor,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Search,
  Sun,
  Upload,
} from "lucide-react";
import { useWorkspace } from "@/state/workspace";
import { usePanels } from "./usePanels";

export function TopBar() {
  const setSearchOpen = useWorkspace((s) => s.setSearchOpen);
  const settings = useWorkspace((s) => s.settings);
  const updateSettings = useWorkspace((s) => s.updateSettings);
  const setDialog = useWorkspace((s) => s.setDialog);
  const { showLeft, showRight, toggleLeft, toggleRight } = usePanels();
  const hasNotebooks = useWorkspace((s) => s.notebooks.some((n) => n.trashedAt === null));
  const selectedNotebookId = useWorkspace((s) => s.selectedNotebookId);
  const selectedItemId = useWorkspace((s) => s.selectedItemId);

  const cycleTheme = (): void => {
    const order = ["light", "dark", "system"] as const;
    const next = order[(order.indexOf(settings.theme) + 1) % order.length] ?? "system";
    void updateSettings({ theme: next });
  };

  const ThemeIcon = settings.theme === "dark" ? Moon : settings.theme === "light" ? Sun : Monitor;

  return (
    <header className="pkms-no-print flex h-10 shrink-0 items-center gap-1 border-b border-app bg-panel px-2">
      <span className="mr-2 shrink-0 whitespace-nowrap text-sm font-semibold tracking-tight">my-notes</span>
      <button
        type="button"
        className={`flex min-w-0 max-w-xs flex-1 items-center gap-2 rounded-md border border-app bg-panel-2 px-2 py-1 text-xs text-muted hover:bg-hover ${
          hasNotebooks ? "" : "opacity-75 hover:opacity-100"
        }`}
        aria-label="Global search or commands"
        title="Search notes or run a command (Ctrl+K)"
        onClick={() => setSearchOpen(true)}
      >
        <Search size={13} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-left">Search…</span>
        <kbd className="hidden shrink-0 rounded border border-app px-1 text-[10px] md:inline">Ctrl K</kbd>
      </button>

      <div className="min-w-2 flex-1" />

      <div role="group" aria-label="Layout" className="mr-2 flex items-center gap-0.5 border-r border-app pr-2">
        <button
          type="button"
          className="icon-btn"
          aria-label="Library panel"
          title={showLeft ? "Hide library panel" : "Show library panel"}
          aria-pressed={showLeft}
          onClick={toggleLeft}
        >
          <PanelLeft size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Inspector panel"
          title={showRight ? "Hide inspector panel" : "Show inspector panel"}
          aria-pressed={showRight}
          onClick={toggleRight}
        >
          <PanelRight size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Focus mode"
          title="Focus mode (Ctrl+\)"
          aria-pressed={settings.focusMode}
          onClick={() => void updateSettings({ focusMode: !settings.focusMode })}
        >
          <Focus size={16} aria-hidden />
        </button>
      </div>

      <div role="group" aria-label="Tools" className="flex items-center gap-0.5">
        <button
          type="button"
          className="icon-btn"
          aria-label="Import Markdown"
          title="Import Markdown files or folder"
          onClick={() => setDialog({ kind: "import" })}
        >
          <Upload size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Export"
          title="Export page or notebook"
          disabled={!selectedNotebookId}
          style={selectedNotebookId ? undefined : { opacity: 0.35 }}
          onClick={() =>
            selectedNotebookId &&
            setDialog({ kind: "export", notebookId: selectedNotebookId, itemId: selectedItemId })
          }
        >
          <Download size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="GitHub sync"
          title="GitHub sync"
          onClick={() => setDialog({ kind: "github" })}
        >
          <Cloud size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Knowledge graph"
          title="Knowledge graph"
          onClick={() => setDialog({ kind: "graph" })}
        >
          <Network size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Templates"
          title="Templates"
          onClick={() => setDialog({ kind: "templates" })}
        >
          <LayoutTemplate size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Backup & restore"
          title="Backup & restore"
          onClick={() => setDialog({ kind: "backup" })}
        >
          <DatabaseBackup size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={`Theme: ${settings.theme}`}
          title={`Theme: ${settings.theme} — click to change (light / dark / system)`}
          onClick={cycleTheme}
        >
          <ThemeIcon size={16} aria-hidden />
        </button>
      </div>
    </header>
  );
}
