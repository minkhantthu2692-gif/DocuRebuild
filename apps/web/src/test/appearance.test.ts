import { beforeEach, describe, expect, it } from "vitest";

import {
  APPEARANCE_STORAGE_KEY,
  MAX_BLUR_LEVEL,
  applyAppearance,
  cacheAppearance,
  normalizeBlurLevel,
  readCachedAppearance,
  resolveTheme,
  DEFAULT_APPEARANCE,
} from "@/lib/appearance";

describe("appearance", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = "";
  });

  it("applies design tokens and theme classes to the document root", () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: "dark", accent: "rose", density: "compact" });
    const root = document.documentElement;
    expect(root.dataset.accent).toBe("rose");
    expect(root.dataset.density).toBe("compact");
    expect(root.dataset.fontSize).toBe("md");
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.dataset.blurLevel).toBe("6");
  });

  it("applies every blur level and maps legacy names", () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, blur: 0 });
    expect(document.documentElement.dataset.blurLevel).toBe("0");
    applyAppearance({ ...DEFAULT_APPEARANCE, blur: 10 });
    expect(document.documentElement.dataset.blurLevel).toBe("10");

    expect(normalizeBlurLevel("off")).toBe(0);
    expect(normalizeBlurLevel("subtle")).toBe(6);
    expect(normalizeBlurLevel("strong")).toBe(9);
    expect(normalizeBlurLevel(15)).toBe(MAX_BLUR_LEVEL);
    expect(normalizeBlurLevel(-3)).toBe(0);
    expect(normalizeBlurLevel(Number.NaN)).toBe(6);
  });

  it("resolves explicit themes before consulting the system", () => {
    expect(resolveTheme("light")).toBe("light");
    expect(resolveTheme("dark")).toBe("dark");
    expect(resolveTheme("system")).toBe("light");
  });

  it("round-trips cached appearance and tolerates corrupt data", () => {
    cacheAppearance({ ...DEFAULT_APPEARANCE, accent: "teal", blur: 4 });
    expect(readCachedAppearance()?.accent).toBe("teal");
    expect(readCachedAppearance()?.blur).toBe(4);

    localStorage.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_APPEARANCE, blur: "strong" }),
    );
    expect(readCachedAppearance()?.blur).toBe(9);

    localStorage.setItem(APPEARANCE_STORAGE_KEY, "{not json");
    expect(readCachedAppearance()).toBeNull();
  });
});
