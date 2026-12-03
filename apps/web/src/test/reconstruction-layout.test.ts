import { beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_CHARACTER_LIMIT,
  DEFAULT_RECONSTRUCTION_LAYOUT,
  MAX_CHARACTER_LIMIT,
  MIN_CHARACTER_LIMIT,
  RECONSTRUCTION_MAX_WIDTH,
  RECONSTRUCTION_MIN_HEIGHT,
  RECONSTRUCTION_MIN_WIDTH,
  RECONSTRUCTION_LAYOUT_KEY,
  clampCharacterLimit,
  clampReconstructionBounds,
  clampReconstructionSize,
  readReconstructionLayout,
  resolveReconstructionBounds,
  writeReconstructionLayout,
} from "@/lib/reconstruction-layout";

describe("reconstruction layout", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("clamps panel size to the usable range", () => {
    expect(clampReconstructionSize(50, 50)).toEqual({
      width: RECONSTRUCTION_MIN_WIDTH,
      height: RECONSTRUCTION_MIN_HEIGHT,
    });
    expect(clampReconstructionSize(5000, 5000).width).toBe(
      RECONSTRUCTION_MAX_WIDTH,
    );
    expect(clampReconstructionSize(Number.NaN, Number.NaN)).toEqual({
      width: DEFAULT_RECONSTRUCTION_LAYOUT.width,
      height: DEFAULT_RECONSTRUCTION_LAYOUT.height,
    });
  });

  it("keeps the panel inside the viewport", () => {
    const bounds = clampReconstructionBounds(
      { x: -400, y: 900, width: 420, height: 540 },
      { width: 1280, height: 800 },
    );
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(1280);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(800);

    const tiny = clampReconstructionBounds(
      { x: 10, y: 10, width: 700, height: 700 },
      { width: 500, height: 400 },
    );
    expect(tiny.width).toBeLessThanOrEqual(500);
    expect(tiny.height).toBeLessThanOrEqual(400);
  });

  it("places a new panel near the bottom-right without overflowing", () => {
    const bounds = resolveReconstructionBounds(DEFAULT_RECONSTRUCTION_LAYOUT, {
      width: 1280,
      height: 800,
    });
    expect(bounds.x).toBeGreaterThan(0);
    expect(bounds.y).toBeGreaterThan(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(1280);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(800);
  });

  it("round-trips geometry and reconstruction preferences", () => {
    writeReconstructionLayout({
      open: true,
      minimized: true,
      x: 120,
      y: 80,
      width: 500,
      height: 640,
      mode: "context",
      contextEnabled: false,
      verifySource: true,
      allowSimilar: false,
      characterLimit: 2_500,
      allowChunking: false,
    });
    expect(readReconstructionLayout()).toEqual({
      open: true,
      minimized: true,
      x: 120,
      y: 80,
      width: 500,
      height: 640,
      mode: "context",
      contextEnabled: false,
      verifySource: true,
      allowSimilar: false,
      characterLimit: 2_500,
      allowChunking: false,
    });
  });

  it("defaults the limit to 1,000 and clamps stored values", () => {
    expect(DEFAULT_RECONSTRUCTION_LAYOUT.characterLimit).toBe(1_000);
    expect(DEFAULT_RECONSTRUCTION_LAYOUT.allowChunking).toBe(true);
    expect(clampCharacterLimit(5)).toBe(MIN_CHARACTER_LIMIT);
    expect(clampCharacterLimit(99_999)).toBe(MAX_CHARACTER_LIMIT);
    expect(clampCharacterLimit(Number.NaN)).toBe(DEFAULT_CHARACTER_LIMIT);

    localStorage.setItem(
      RECONSTRUCTION_LAYOUT_KEY,
      JSON.stringify({ characterLimit: -10, allowChunking: false }),
    );
    const layout = readReconstructionLayout();
    expect(layout.characterLimit).toBe(MIN_CHARACTER_LIMIT);
    expect(layout.allowChunking).toBe(false);
  });

  it("ignores unreadable or unknown stored values", () => {
    localStorage.setItem(RECONSTRUCTION_LAYOUT_KEY, "not json");
    expect(readReconstructionLayout()).toEqual(DEFAULT_RECONSTRUCTION_LAYOUT);

    localStorage.setItem(
      RECONSTRUCTION_LAYOUT_KEY,
      JSON.stringify({ mode: "shakespearean", x: "north" }),
    );
    const layout = readReconstructionLayout();
    expect(layout.mode).toBe("accurate");
    expect(layout.x).toBeNull();
  });
});
