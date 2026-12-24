"use client";

import { DatabaseBackup, Focus, LayoutPanelLeft, PanelRight, LayoutTemplate, Monitor, Moon, Search, Sun } from "lucide-react";
import { useWorkspace } from "@/state/workspace";
import { useCompact } from "./useCompact";

export function TopBar() {
  const setSearchOpen = useWorkspace((s) => s.setSearchOpen);
  const settings = useWorkspace((s) => s.settings);
  const updateSettings = useWorkspace((s) => s.updateSettings);
  const setDialog = useWorkspace((s) => s.setDialog);
  const compact = useCompact();
  const compactPanel = useWorkspace((s) => s.compactPanel);
  const setCompactPanel = useWorkspace((s) => s.setCompactPanel);

  const cycleTheme = (): void => {
    const order = ["light", "dark", "system"] as const;
    const next = order[(order.indexOf(settings.theme) + 1) % order.length] ?? "system";
    void updateSettings({ theme: next });
  };

  const ThemeIcon = settings.theme === "dark" ? Moon : settings.theme === "light" ? Sun : Monitor;
  const btn = "rounded p-1.5 text-muted hover:bg-hover hover:text-app";

  return (
    <header className="pkms-no-print flex h-10 shrink-0 items-center gap-1 border-b border-app bg-panel px-2">
      <span className="mr-2 text-sm font-semibold tracking-tight">my-notes</span>
      <button
        type="button"
        className="flex w-64 items-center gap-2 rounded-md border border-app bg-panel-2 px-2 py-1 text-xs text-muted hover:bg-hover"
        aria-label="Open global search (Ctrl+K)"
        onClick={() => setSearchOpen(true)}
      >
        <Search size={13} aria-hidden />
        <span className="flex-1 text-left">Search…</span>
        <kbd className="rounded border border-app px-1 text-[10px]">Ctrl K</kbd>
      </button>
      <div className="flex-1" />
      <button
        type="button"
        className={btn}
        aria-label={compact ? "Show library panel" : settings.leftCollapsed ? "Show left panel" : "Hide left panel"}
        title="Toggle left panel"
        aria-pressed={compact ? compactPanel === "left" : !settings.leftCollapsed}
        onClick={() =>
          compact
            ? setCompactPanel(compactPanel === "left" ? null : "left")
            : void updateSettings({ leftCollapsed: !settings.leftCollapsed })
        }
      >
        <LayoutPanelLeft size={15} />
      </button>
      <button
        type="button"
        className={btn}
        aria-label={compact ? "Show inspector panel" : settings.rightCollapsed ? "Show right panel" : "Hide right panel"}
        title="Toggle right panel"
        aria-pressed={compact ? compactPanel === "right" : !settings.rightCollapsed}
        onClick={() =>
          compact
            ? setCompactPanel(compactPanel === "right" ? null : "right")
            : void updateSettings({ rightCollapsed: !settings.rightCollapsed })
        }
      >
        <PanelRight size={15} />
      </button>
      <button
        type="button"
        className={`${btn} ${settings.focusMode ? "bg-active text-app" : ""}`}
        aria-label="Toggle focus mode (Ctrl+backslash)"
        aria-pressed={settings.focusMode}
        title="Focus mode"
        onClick={() => void updateSettings({ focusMode: !settings.focusMode })}
      >
        <Focus size={15} />
      </button>
      <button
        type="button"
        className={btn}
        aria-label="Templates"
        title="Templates"
        onClick={() => setDialog({ kind: "templates" })}
      >
        <LayoutTemplate size={15} />
      </button>
      <button
        type="button"
        className={btn}
        aria-label="Backup and restore"
        title="Backup & restore"
        onClick={() => setDialog({ kind: "backup" })}
      >
        <DatabaseBackup size={15} />
      </button>
      <button
        type="button"
        className={btn}
        aria-label={`Theme: ${settings.theme} (click to change)`}
        title={`Theme: ${settings.theme}`}
        onClick={cycleTheme}
      >
        <ThemeIcon size={15} />
      </button>
    </header>
  );
}
