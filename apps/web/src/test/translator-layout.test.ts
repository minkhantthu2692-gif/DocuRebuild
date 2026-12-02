import { beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_CHARACTER_LIMIT,
  DEFAULT_TRANSLATOR_LAYOUT,
  MAX_CHARACTER_LIMIT,
  MIN_CHARACTER_LIMIT,
  TRANSLATOR_MAX_WIDTH,
  TRANSLATOR_MIN_HEIGHT,
  TRANSLATOR_MIN_WIDTH,
  clampCharacterLimit,
  clampTranslatorBounds,
  clampTranslatorSize,
  readTranslatorLayout,
  resolveTranslatorBounds,
  swappedLanguages,
  writeTranslatorLayout,
} from "@/lib/translator-layout";

describe("translator layout", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("clamps panel size to the usable range", () => {
    expect(clampTranslatorSize(50, 50)).toEqual({
      width: TRANSLATOR_MIN_WIDTH,
      height: TRANSLATOR_MIN_HEIGHT,
    });
    expect(clampTranslatorSize(5000, 5000).width).toBe(TRANSLATOR_MAX_WIDTH);
    expect(clampTranslatorSize(Number.NaN, Number.NaN)).toEqual({
      width: DEFAULT_TRANSLATOR_LAYOUT.width,
      height: DEFAULT_TRANSLATOR_LAYOUT.height,
    });
  });

  it("keeps the panel inside the viewport", () => {
    const bounds = clampTranslatorBounds(
      { x: -400, y: 900, width: 420, height: 540 },
      { width: 1280, height: 800 },
    );
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(1280);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(800);

    const tiny = clampTranslatorBounds(
      { x: 10, y: 10, width: 700, height: 700 },
      { width: 500, height: 400 },
    );
    expect(tiny.width).toBeLessThanOrEqual(500);
    expect(tiny.height).toBeLessThanOrEqual(400);
  });

  it("places a new panel near the bottom-right without overflowing", () => {
    const bounds = resolveTranslatorBounds(DEFAULT_TRANSLATOR_LAYOUT, {
      width: 1280,
      height: 800,
    });
    expect(bounds.x).toBeGreaterThan(0);
    expect(bounds.y).toBeGreaterThan(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(1280);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(800);
  });

  it("round-trips geometry, language, style and cache preference", () => {
    writeTranslatorLayout({
      open: true,
      minimized: true,
      x: 120,
      y: 80,
      width: 500,
      height: 640,
      sourceLanguage: "en",
      targetLanguage: "my",
      recentLanguages: ["fr", "ja"],
      style: "academic",
      allowSimilar: false,
      characterLimit: 2_500,
      allowChunking: false,
    });
    expect(readTranslatorLayout()).toEqual({
      open: true,
      minimized: true,
      x: 120,
      y: 80,
      width: 500,
      height: 640,
      sourceLanguage: "en",
      targetLanguage: "my",
      recentLanguages: ["fr", "ja"],
      style: "academic",
      allowSimilar: false,
      characterLimit: 2_500,
      allowChunking: false,
    });
  });

  it("defaults the character limit to 1,000 and clamps stored values", () => {
    expect(DEFAULT_TRANSLATOR_LAYOUT.characterLimit).toBe(1_000);
    expect(DEFAULT_TRANSLATOR_LAYOUT.allowChunking).toBe(true);
    expect(clampCharacterLimit(5)).toBe(MIN_CHARACTER_LIMIT);
    expect(clampCharacterLimit(99_999)).toBe(MAX_CHARACTER_LIMIT);
    expect(clampCharacterLimit(Number.NaN)).toBe(DEFAULT_CHARACTER_LIMIT);

    localStorage.setItem(
      "docurebuild.translator-layout",
      JSON.stringify({ characterLimit: -10, allowChunking: false }),
    );
    const layout = readTranslatorLayout();
    expect(layout.characterLimit).toBe(MIN_CHARACTER_LIMIT);
    expect(layout.allowChunking).toBe(false);
  });

  it("ignores unreadable or unknown stored values", () => {
    localStorage.setItem("docurebuild.translator-layout", "not json");
    expect(readTranslatorLayout()).toEqual(DEFAULT_TRANSLATOR_LAYOUT);

    localStorage.setItem(
      "docurebuild.translator-layout",
      JSON.stringify({
        style: "shakespearean",
        targetLanguage: "zz",
        recentLanguages: ["fr", "zz", "fr", "ja"],
      }),
    );
    const layout = readTranslatorLayout();
    expect(layout.style).toBe("natural");
    expect(layout.targetLanguage).toBe("my");
    expect(layout.recentLanguages).toEqual(["fr", "ja"]);
  });

  it("swaps a concrete source and falls back to detection for auto", () => {
    expect(swappedLanguages("en", "my")).toEqual({ source: "my", target: "en" });
    expect(swappedLanguages("my", "en")).toEqual({ source: "en", target: "my" });
    expect(swappedLanguages("auto", "my")).toEqual({ source: "my", target: "en" });
  });
});
