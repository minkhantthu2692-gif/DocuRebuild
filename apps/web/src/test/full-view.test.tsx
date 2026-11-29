import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useFullView } from "@/providers/full-view-context";
import { FullViewProvider } from "@/providers/full-view";

const setFullView = vi.fn(async (enabled: boolean) => enabled);
let listeners: Array<(enabled: boolean) => void> = [];

function Probe() {
  const { isFullView, toggleFullView } = useFullView();
  return (
    <button type="button" onClick={toggleFullView}>
      {isFullView ? "on" : "off"}
    </button>
  );
}

beforeEach(() => {
  listeners = [];
  setFullView.mockClear();
  Object.defineProperty(window, "docurebuild", {
    configurable: true,
    value: {
      apiToken: "test-token",
      platform: "desktop",
      version: "test",
      setFullView,
      onFullViewChange: (callback: (enabled: boolean) => void) => {
        listeners.push(callback);
        return () => {
          listeners = listeners.filter((listener) => listener !== callback);
        };
      },
    },
  });
});

afterEach(() => {
  delete window.docurebuild;
});

describe("full view", () => {
  it("toggles through the desktop bridge and follows native full-screen state", async () => {
    render(
      <FullViewProvider>
        <Probe />
      </FullViewProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "off" }));

    expect(setFullView).toHaveBeenCalledWith(true);
    expect(await screen.findByRole("button", { name: "on" })).toBeInTheDocument();

    act(() => {
      for (const listener of listeners) listener(false);
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "off" })).toBeInTheDocument();
    });
  });

  it("toggles with F11 and ignores auto-repeat", async () => {
    render(
      <FullViewProvider>
        <Probe />
      </FullViewProvider>,
    );

    fireEvent.keyDown(window, { key: "F11" });
    expect(setFullView).toHaveBeenCalledWith(true);

    fireEvent.keyDown(window, { key: "F11", repeat: true });
    expect(setFullView).toHaveBeenCalledTimes(1);
  });
});
