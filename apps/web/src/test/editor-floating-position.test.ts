import { describe, expect, it } from "vitest";

import { computeFloatingPosition } from "@/lib/editor-floating-position";

const viewport = { width: 800, height: 600 };

describe("floating toolbar positioning", () => {
  it("sits above the selection when there is room", () => {
    const position = computeFloatingPosition(
      { top: 300, bottom: 320, left: 100, right: 200 },
      { width: 180, height: 40 },
      viewport,
    );

    expect(position.placement).toBe("above");
    expect(position.top).toBe(252);
    expect(position.left).toBe(60);
  });

  it("falls below the selection near the top of the viewport", () => {
    const position = computeFloatingPosition(
      { top: 10, bottom: 30, left: 100, right: 200 },
      { width: 180, height: 40 },
      viewport,
    );

    expect(position.placement).toBe("below");
    expect(position.top).toBe(38);
  });

  it("keeps a wide toolbar inside the viewport", () => {
    const position = computeFloatingPosition(
      { top: 300, bottom: 320, left: 0, right: 20 },
      { width: 700, height: 40 },
      viewport,
    );

    expect(position.left).toBe(8);
  });

  it("clamps when neither side fits", () => {
    const position = computeFloatingPosition(
      { top: 250, bottom: 280, left: 300, right: 500 },
      { width: 180, height: 500 },
      viewport,
    );

    expect(position.top).toBe(92);
    expect(position.placement).toBe("below");
  });
});
