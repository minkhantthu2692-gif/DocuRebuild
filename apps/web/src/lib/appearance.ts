import type { AppearanceSettings } from "@docurebuild/shared-types";

export const APPEARANCE_STORAGE_KEY = "docurebuild.appearance";

export const DEFAULT_BLUR_LEVEL = 6;
export const MAX_BLUR_LEVEL = 10;

/** Legacy 1.x names map to the numeric scale so saved settings keep working. */
const LEGACY_BLUR_LEVELS: Record<string, number> = {
  off: 0,
  subtle: 6,
  strong: 9,
};

export function normalizeBlurLevel(value: unknown): number {
  if (typeof value === "string" && value in LEGACY_BLUR_LEVELS) {
    return LEGACY_BLUR_LEVELS[value];
  }
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_BLUR_LEVEL;
  return Math.min(MAX_BLUR_LEVEL, Math.max(0, Math.round(numeric)));
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: "system",
  accent: "indigo",
  radius: "soft",
  blur: DEFAULT_BLUR_LEVEL,
  density: "comfortable",
  font_size: "md",
  motion: "full",
  full_view_on_open: false,
};

export function resolveTheme(theme: AppearanceSettings["theme"]): "light" | "dark" {
  if (theme === "light") return "light";
  if (theme === "dark") return "dark";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyAppearance(appearance: AppearanceSettings) {
  const root = document.documentElement;
  root.dataset.accent = appearance.accent;
  root.dataset.radius = appearance.radius;
  // One attribute drives the blur token for every glass surface. Level 0 also
  // removes the backdrop filter itself in the stylesheet.
  root.dataset.blurLevel = String(normalizeBlurLevel(appearance.blur));
  root.dataset.density = appearance.density;
  root.dataset.fontSize = appearance.font_size;
  root.dataset.motion = appearance.motion;
  root.classList.toggle("dark", resolveTheme(appearance.theme) === "dark");
}

export function cacheAppearance(appearance: AppearanceSettings) {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
  } catch {
    /* Storage can be unavailable in private windows; the app still works. */
  }
}

export function readCachedAppearance(): AppearanceSettings | null {
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    return {
      ...DEFAULT_APPEARANCE,
      ...parsed,
      blur: normalizeBlurLevel(parsed.blur),
    };
  } catch {
    return null;
  }
}

export function applyCachedAppearance() {
  const cached = readCachedAppearance();
  if (cached) applyAppearance(cached);
  else applyAppearance(DEFAULT_APPEARANCE);
}
