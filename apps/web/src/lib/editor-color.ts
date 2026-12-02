export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const HEX_PATTERN = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB_PATTERN =
  /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(?:0|1|0?\.\d+))?\s*\)$/i;

const RECENT_STORAGE_KEY = "docurebuild.editor.recent-colors";
export const RECENT_COLOR_LIMIT = 10;

const THEME_BASE_COLORS = [
  "#ffffff",
  "#000000",
  "#44546a",
  "#4472c4",
  "#ed7d31",
  "#a5a5a5",
  "#ffc000",
  "#5b9bd5",
  "#70ad47",
  "#264478",
] as const;

const THEME_TINTS = [0, 0.15, 0.3, 0.45, 0.6] as const;

function channel(value: unknown): number | null {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 255) return null;
  return Math.round(number);
}

function toHexChannel(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");
}

function tint(color: RgbColor, amount: number): RgbColor {
  return {
    r: Math.round(color.r + (255 - color.r) * amount),
    g: Math.round(color.g + (255 - color.g) * amount),
    b: Math.round(color.b + (255 - color.b) * amount),
  };
}

export function hexToRgb(value: string): RgbColor | null {
  const match = value.trim().match(HEX_PATTERN);
  if (!match) return null;
  const digits =
    match[1].length === 3
      ? match[1]
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : match[1];
  return {
    r: Number.parseInt(digits.slice(0, 2), 16),
    g: Number.parseInt(digits.slice(2, 4), 16),
    b: Number.parseInt(digits.slice(4, 6), 16),
  };
}

export function rgbToHex(color: RgbColor): string {
  return `#${toHexChannel(color.r)}${toHexChannel(color.g)}${toHexChannel(color.b)}`;
}

export function parseColor(value: unknown): RgbColor | null {
  if (typeof value !== "string") return null;
  const input = value.trim();
  if (!input) return null;

  const hex = hexToRgb(input);
  if (hex) return hex;

  const match = input.match(RGB_PATTERN);
  if (!match) return null;
  const red = channel(match[1]);
  const green = channel(match[2]);
  const blue = channel(match[3]);
  if (red === null || green === null || blue === null) return null;
  return { r: red, g: green, b: blue };
}

export function normalizeColor(value: unknown): string {
  const color = parseColor(value);
  return color ? rgbToHex(color) : "";
}

export function formatHexInput(value: unknown): string {
  return normalizeColor(value).replace("#", "").toUpperCase();
}

export function formatRgb(value: unknown): string {
  const color = parseColor(value);
  return color ? `${color.r}, ${color.g}, ${color.b}` : "";
}

export function parseRgbInput(value: string): RgbColor | null {
  const input = value.trim();
  if (!input) return null;

  const parsed = parseColor(input);
  if (parsed) return parsed;

  const parts = input.split(/[\s,]+/).filter(Boolean);
  if (parts.length !== 3) return null;
  const red = channel(parts[0]);
  const green = channel(parts[1]);
  const blue = channel(parts[2]);
  if (red === null || green === null || blue === null) return null;
  return { r: red, g: green, b: blue };
}

export function colorContrastText(value: unknown): string {
  const color = parseColor(value);
  if (!color) return "#111111";
  const luminance =
    (0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b) / 255;
  return luminance > 0.6 ? "#111111" : "#ffffff";
}

export function colorEquals(left: unknown, right: unknown): boolean {
  const first = parseColor(left);
  const second = parseColor(right);
  if (!first || !second) return false;
  return first.r === second.r && first.g === second.g && first.b === second.b;
}

export function addRecentColor(
  colors: readonly string[],
  value: unknown,
  limit = RECENT_COLOR_LIMIT,
): string[] {
  const color = normalizeColor(value);
  if (!color) return [...colors];
  return [color, ...colors.filter((entry) => !colorEquals(entry, color))].slice(
    0,
    limit,
  );
}

export function loadRecentColors(): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const colors: string[] = [];
    for (const entry of raw) {
      const color = normalizeColor(entry);
      if (!color || seen.has(color)) continue;
      seen.add(color);
      colors.push(color);
      if (colors.length >= RECENT_COLOR_LIMIT) break;
    }
    return colors;
  } catch {
    return [];
  }
}

export function saveRecentColors(colors: readonly string[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    const seen = new Set<string>();
    const normalized = colors
      .map(normalizeColor)
      .filter((color) => {
        if (!color || seen.has(color)) return false;
        seen.add(color);
        return true;
      })
      .slice(0, RECENT_COLOR_LIMIT);
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // A disabled or full storage must never block applying a colour.
  }
}

export const THEME_COLORS: readonly string[] = THEME_TINTS.flatMap((amount) =>
  THEME_BASE_COLORS.map((value) => {
    const base = hexToRgb(value);
    if (!base) return value;
    return amount === 0 ? rgbToHex(base) : rgbToHex(tint(base, amount));
  }),
);

export const STANDARD_COLORS: readonly string[] = [
  "#c00000",
  "#ff0000",
  "#ffc000",
  "#ffff00",
  "#92d050",
  "#00b050",
  "#00b0f0",
  "#0070c0",
  "#002060",
  "#7030a0",
];
