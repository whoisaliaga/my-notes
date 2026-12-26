"use client";

import { useEffect, useRef, useState } from "react";
import { useSync } from "@/state/sync";
import { useWorkspace } from "@/state/workspace";
import { CenterPane } from "./CenterPane";
import { DialogHost } from "./Dialogs";
import { GitHubDialog } from "./GitHubDialog";
import { InspectorPanel } from "./InspectorPanel";
import { LibraryPanel } from "./LibraryPanel";
import { NotebookDialog } from "./NotebookDialog";
import { SearchDialog } from "./SearchDialog";
import { Toasts } from "./Toasts";
import { TopBar } from "./TopBar";
import { usePanels } from "./usePanels";

const MIN_PANEL = 200;
const MAX_PANEL = 520;

function Resizer({
  side,
  width,
  onResize,
  onCommit,
}: {
  side: "left" | "right";
  width: number;
  onResize: (next: number) => void;
  onCommit: (next: number) => void;
}) {
  const drag = useRef<{ x: number; w: number } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${side} panel`}
      tabIndex={0}
      className="pkms-no-print pkms-resizer w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[color:var(--accent)]"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, w: width };
      }}
      onPointerMove={(e) => {
        const start = drag.current;
        if (!start) return;
        const delta = side === "left" ? e.clientX - start.x : start.x - e.clientX;
        onResize(Math.max(MIN_PANEL, Math.min(MAX_PANEL, start.w + delta)));
      }}
      onPointerUp={(e) => {
        const start = drag.current;
        if (!start) return;
        drag.current = null;
        e.currentTarget.releasePointerCapture(e.pointerId);
        const delta = side === "left" ? e.clientX - start.x : start.x - e.clientX;
        onCommit(Math.max(MIN_PANEL, Math.min(MAX_PANEL, start.w + delta)));
      }}
      onKeyDown={(e) => {
        const step = e.key === "ArrowLeft" ? 16 : e.key === "ArrowRight" ? -16 : 0;
        if (step === 0) return;
        e.preventDefault();
        const next = Math.max(MIN_PANEL, Math.min(MAX_PANEL, width + (side === "left" ? -step : step)));
        onCommit(next);
      }}
    />
  );
}

export function Workspace() {
  const ready = useWorkspace((s) => s.ready);
  const settings = useWorkspace((s) => s.settings);
  const init = useWorkspace((s) => s.init);
  const updateSettings = useWorkspace((s) => s.updateSettings);
  const dialog = useWorkspace((s) => s.dialog);
  const setSearchOpen = useWorkspace((s) => s.setSearchOpen);

  const compactPanel = useWorkspace((s) => s.compactPanel);
  const setCompactPanel = useWorkspace((s) => s.setCompactPanel);
  const { compact, showLeft, showRight } = usePanels();
  const [leftWidth, setLeftWidth] = useState(settings.leftPanelWidth);
  const [rightWidth, setRightWidth] = useState(settings.rightPanelWidth);

  useEffect(() => {
    setLeftWidth(settings.leftPanelWidth);
    setRightWidth(settings.rightPanelWidth);
  }, [settings.leftPanelWidth, settings.rightPanelWidth]);

  useEffect(() => {
    void init();
  }, [init]);

  // Sync: hydrate the token and auto-sync settings, then start the scheduler (interval + online).
  // setAutoSync restarts the interval itself, so settings changes need no effect here.
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    void useSync
      .getState()
      .hydrate()
      .then(() => {
        if (!cancelled) cleanup = useSync.getState().startScheduler();
      });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  useEffect(() => {
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = (): void => {
      const resolved = settings.theme === "system" ? (mql.matches ? "dark" : "light") : settings.theme;
      document.documentElement.setAttribute("data-theme", resolved);
    };
    apply();
    mql.addEventListener("change", apply);
    return () => mql.removeEventListener("change", apply);
  }, [settings.theme]);

  useEffect(() => {
    document.documentElement.setAttribute("data-focus-mode", String(settings.focusMode));
  }, [settings.focusMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        const current = useWorkspace.getState().settings.focusMode;
        void updateSettings({ focusMode: !current });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSearchOpen, updateSettings]);

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center bg-app text-sm text-muted" role="status">
        Opening your library…
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-app text-app">
      <a
        href="#pkms-main"
        className="btn-primary sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[70] focus:rounded focus:px-2 focus:py-1 focus:text-xs"
      >
        Skip to editor
      </a>
      <TopBar />
      <div className="relative flex min-h-0 flex-1">
        {compact && compactPanel && !settings.focusMode ? (
          <div
            className="absolute inset-0 z-20 bg-black/25"
            aria-hidden
            onClick={() => setCompactPanel(null)}
          />
        ) : null}
        {showLeft ? (
          <>
            <aside
              className="pkms-side-panel flex shrink-0 flex-col overflow-hidden border-r border-app bg-panel"
              data-side="left"
              style={{ width: leftWidth }}
              aria-label="Library"
            >
              <LibraryPanel />
            </aside>
            <Resizer
              side="left"
              width={leftWidth}
              onResize={setLeftWidth}
              onCommit={(next) => void updateSettings({ leftPanelWidth: next })}
            />
          </>
        ) : null}

        <CenterPane />

        {showRight ? (
          <>
            <Resizer
              side="right"
              width={rightWidth}
              onResize={setRightWidth}
              onCommit={(next) => void updateSettings({ rightPanelWidth: next })}
            />
            <aside
              className="pkms-side-panel flex shrink-0 flex-col overflow-hidden border-l border-app bg-panel"
              data-side="right"
              style={{ width: rightWidth }}
              aria-label="Inspector"
            >
              <InspectorPanel />
            </aside>
          </>
        ) : null}
      </div>

      <DialogHost />
      {dialog?.kind === "notebook" ? <NotebookDialog notebookId={dialog.notebookId} /> : null}
      {dialog?.kind === "github" ? <GitHubDialog /> : null}
      <SearchDialog />
      <Toasts />
    </div>
  );
}
