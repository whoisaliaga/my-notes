import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/domain/types";
import { useWorkspace } from "@/state/workspace";
import { usePanels } from "./usePanels";

function Harness() {
  const { showLeft, showRight, toggleLeft, toggleRight, openRight } = usePanels();
  const tab = useWorkspace((s) => s.inspectorTab);
  return (
    <div>
      <span data-testid="left">{String(showLeft)}</span>
      <span data-testid="right">{String(showRight)}</span>
      <span data-testid="tab">{tab}</span>
      <button type="button" onClick={toggleLeft}>
        toggle-left
      </button>
      <button type="button" onClick={toggleRight}>
        toggle-right
      </button>
      <button type="button" onClick={() => openRight("props")}>
        open-props
      </button>
    </div>
  );
}

beforeEach(() => {
  useWorkspace.setState({
    settings: DEFAULT_SETTINGS,
    selectedItemId: null,
    rightPanelForcedOpen: false,
    compactPanel: null,
    inspectorTab: "index",
  });
});

describe("openRight", () => {
  it("opens the inspector visible with the requested tab from the editor header", () => {
    render(<Harness />);
    expect(screen.getByTestId("right").textContent).toBe("false");
    fireEvent.click(screen.getByText("open-props"));
    expect(screen.getByTestId("right").textContent).toBe("true");
    expect(screen.getByTestId("tab").textContent).toBe("props");
  });
});

describe("usePanels", () => {
  it("auto-collapses the right inspector when no item is selected, and opens it on demand", () => {
    render(<Harness />);
    expect(screen.getByTestId("left").textContent).toBe("true");
    expect(screen.getByTestId("right").textContent).toBe("false");

    fireEvent.click(screen.getByText("toggle-right"));
    expect(screen.getByTestId("right").textContent).toBe("true");
    expect(useWorkspace.getState().rightPanelForcedOpen).toBe(true);
    // toggle did not persist a collapse setting while forcing it open in the empty state
    expect(useWorkspace.getState().settings.rightCollapsed).toBe(false);
  });

  it("keeps the inspector visible while an item is selected and drops the forced flag", () => {
    render(<Harness />);
    fireEvent.click(screen.getByText("toggle-right"));
    expect(useWorkspace.getState().rightPanelForcedOpen).toBe(true);

    act(() => {
      useWorkspace.setState({ selectedItemId: "page-1" });
    });
    expect(screen.getByTestId("right").textContent).toBe("true");
    expect(useWorkspace.getState().rightPanelForcedOpen).toBe(false);

    // deselecting collapses again (auto-collapsed empty state)
    act(() => {
      useWorkspace.setState({ selectedItemId: null });
    });
    expect(screen.getByTestId("right").textContent).toBe("false");
  });

  it("hides both panels in focus mode", () => {
    render(<Harness />);
    act(() => {
      useWorkspace.setState({ settings: { ...DEFAULT_SETTINGS, focusMode: true } });
    });
    expect(screen.getByTestId("left").textContent).toBe("false");
    expect(screen.getByTestId("right").textContent).toBe("false");
  });

  it("toggles the left panel through the persisted setting", () => {
    render(<Harness />);
    fireEvent.click(screen.getByText("toggle-left"));
    expect(useWorkspace.getState().settings.leftCollapsed).toBe(true);
    expect(screen.getByTestId("left").textContent).toBe("false");
  });
});
