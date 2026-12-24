"use client";

import { useEffect } from "react";
import { useWorkspace } from "@/state/workspace";
import { useCompact } from "./useCompact";

export interface PanelState {
  compact: boolean;
  showLeft: boolean;
  showRight: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;
}

/**
 * Shared visibility logic for the side panels.
 * In the empty state (no item selected) the right inspector is auto-collapsed to give the
 * central area room; the top-bar toggle can still open it for the session.
 */
export function usePanels(): PanelState {
  const settings = useWorkspace((s) => s.settings);
  const compact = useCompact();
  const compactPanel = useWorkspace((s) => s.compactPanel);
  const setCompactPanel = useWorkspace((s) => s.setCompactPanel);
  const updateSettings = useWorkspace((s) => s.updateSettings);
  const selectedItemId = useWorkspace((s) => s.selectedItemId);
  const rightPanelForcedOpen = useWorkspace((s) => s.rightPanelForcedOpen);
  const setRightPanelForcedOpen = useWorkspace((s) => s.setRightPanelForcedOpen);

  useEffect(() => {
    // Once an item is selected the inspector follows the normal rule again.
    if (selectedItemId !== null && rightPanelForcedOpen) setRightPanelForcedOpen(false);
  }, [selectedItemId, rightPanelForcedOpen, setRightPanelForcedOpen]);

  const showLeft =
    !settings.focusMode && (compact ? compactPanel === "left" : !settings.leftCollapsed);
  const showRight =
    !settings.focusMode &&
    (compact
      ? compactPanel === "right"
      : !settings.rightCollapsed && (selectedItemId !== null || rightPanelForcedOpen));

  const toggleLeft = (): void => {
    if (compact) {
      setCompactPanel(compactPanel === "left" ? null : "left");
    } else {
      void updateSettings({ leftCollapsed: !settings.leftCollapsed });
    }
  };

  const toggleRight = (): void => {
    if (compact) {
      setCompactPanel(compactPanel === "right" ? null : "right");
      return;
    }
    if (showRight) {
      setRightPanelForcedOpen(false);
      void updateSettings({ rightCollapsed: true });
    } else {
      if (selectedItemId === null) setRightPanelForcedOpen(true);
      void updateSettings({ rightCollapsed: false });
    }
  };

  return { compact, showLeft, showRight, toggleLeft, toggleRight };
}
