import { Check, Eraser, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  colorContrastText,
  colorEquals,
  formatHexInput,
  formatRgb,
  normalizeColor,
  parseRgbInput,
  rgbToHex,
  STANDARD_COLORS,
  THEME_COLORS,
} from "@/lib/editor-color";
import { cn } from "@/lib/utils";

export type ColorMode = "text" | "highlight" | "shade";

interface ColorPickerPopoverProps {
  mode: ColorMode;
  icon: LucideIcon;
  label: string;
  value: string;
  disabled?: boolean;
  recent: readonly string[];
  onApply: (color: string) => void;
  onRemember: (color: string) => void;
  onReset: () => void;
}

interface SwatchProps {
  color: string;
  label: string;
  selected: boolean;
  onSelect: (color: string) => void;
}

function Swatch({ color, label, selected, onSelect }: SwatchProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      title={color}
      onClick={() => onSelect(color)}
      className={cn(
        "focus-ring relative flex size-4 items-center justify-center rounded-xs border border-border/70 transition-transform hover:scale-110",
        selected && "ring-2 ring-ring ring-offset-1 ring-offset-popover",
      )}
      style={{ backgroundColor: color }}
    >
      {selected ? (
        <Check
          className="size-2.5"
          strokeWidth={3}
          style={{ color: colorContrastText(color) }}
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}

export function ColorPickerPopover({
  mode,
  icon: Icon,
  label,
  value,
  disabled,
  recent,
  onApply,
  onRemember,
  onReset,
}: ColorPickerPopoverProps) {
  const { t } = useTranslation("workspace");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0, ready: false });
  const [hexInput, setHexInput] = useState("");
  const [rgbInput, setRgbInput] = useState("");
  const [invalid, setInvalid] = useState(false);

  const current = normalizeColor(value);
  const parsedRgb = parseRgbInput(rgbInput);
  const customColor = normalizeColor(hexInput) || (parsedRgb ? rgbToHex(parsedRgb) : "");

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = panelRef.current?.offsetWidth ?? 256;
    const height = panelRef.current?.offsetHeight ?? 360;
    const margin = 8;
    const left = Math.max(
      margin,
      Math.min(rect.left, window.innerWidth - width - margin),
    );
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - height - 6);
    }
    setPosition({ top, left, ready: true });
  }, []);

  useLayoutEffect(() => {
    if (!open) return undefined;
    setPosition((state) => ({ ...state, ready: false }));
    const timer = window.setTimeout(() => {
      updatePosition();
      panelRef.current?.focus();
    }, 0);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setHexInput(formatHexInput(value));
    setRgbInput(formatRgb(value));
    setInvalid(false);
  }, [open, value]);

  const applyColor = useCallback(
    (color: string) => {
      const normalized = normalizeColor(color);
      if (!normalized) return;
      onApply(normalized);
      onRemember(normalized);
      setOpen(false);
    },
    [onApply, onRemember],
  );

  const applyCustom = useCallback(() => {
    if (!customColor) {
      setInvalid(true);
      return;
    }
    applyColor(customColor);
  }, [applyColor, customColor]);

  const changeHex = useCallback((input: string) => {
    const compact = input.replace(/[^0-9a-f#]/gi, "").slice(0, 7);
    setHexInput(compact);
    setInvalid(false);
    const color = normalizeColor(compact);
    if (color) setRgbInput(formatRgb(color));
  }, []);

  const changeRgb = useCallback((input: string) => {
    setRgbInput(input);
    setInvalid(false);
    const color = parseRgbInput(input);
    if (color) setHexInput(rgbToHex(color).replace("#", "").toUpperCase());
  }, []);

  const title =
    mode === "text"
      ? t("editor.color.text")
      : mode === "highlight"
        ? t("editor.color.highlight")
        : t("editor.color.shading");

  const sectionLabel = (text: string) => (
    <p className="mb-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
      {text}
    </p>
  );

  const panel =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={title}
            data-state={open ? "open" : "closed"}
            data-editor-floating-interactive=""
            tabIndex={-1}
            style={{
              position: "fixed",
              top: position.top,
              left: position.left,
              visibility: position.ready ? "visible" : "hidden",
            }}
            className="glass-strong z-[var(--z-overlay)] w-64 rounded-xl border border-border/70 p-3 text-popover-foreground shadow-lg outline-none data-[state=open]:animate-scale-in"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold">{title}</p>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-1.5 text-2xs text-muted-foreground"
                disabled={!current}
                onClick={() => {
                  onReset();
                  setOpen(false);
                }}
              >
                <Eraser className="size-3" aria-hidden="true" />
                {t("editor.color.remove")}
              </Button>
            </div>

            <div className="space-y-2.5">
              <section>
                {sectionLabel(t("editor.color.theme"))}
                <div className="grid grid-cols-10 gap-1">
                  {THEME_COLORS.map((color, index) => (
                    <Swatch
                      key={`theme-${index}`}
                      color={color}
                      label={`${t("editor.color.theme")} ${color}`}
                      selected={colorEquals(current, color)}
                      onSelect={applyColor}
                    />
                  ))}
                </div>
              </section>

              <section>
                {sectionLabel(t("editor.color.standard"))}
                <div className="grid grid-cols-10 gap-1">
                  {STANDARD_COLORS.map((color, index) => (
                    <Swatch
                      key={`standard-${index}`}
                      color={color}
                      label={`${t("editor.color.standard")} ${color}`}
                      selected={colorEquals(current, color)}
                      onSelect={applyColor}
                    />
                  ))}
                </div>
              </section>

              <section>
                {sectionLabel(t("editor.color.recent"))}
                {recent.length > 0 ? (
                  <div className="grid grid-cols-10 gap-1">
                    {recent.map((color, index) => (
                      <Swatch
                        key={`recent-${index}`}
                        color={color}
                        label={`${t("editor.color.recent")} ${color}`}
                        selected={colorEquals(current, color)}
                        onSelect={applyColor}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-2xs leading-relaxed text-muted-foreground">
                    {t("editor.color.noRecent")}
                  </p>
                )}
              </section>
            </div>

            <div className="mt-2.5 space-y-1.5 border-t border-border/60 pt-2.5">
              {sectionLabel(t("editor.color.custom"))}
              <div className="flex items-start gap-2">
                <span
                  className={cn(
                    "mt-0.5 size-control-xs shrink-0 rounded-sm border border-border/70 bg-muted",
                    customColor && "border-border",
                  )}
                  style={customColor ? { backgroundColor: customColor } : undefined}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="w-7 shrink-0 text-2xs text-muted-foreground">
                      {t("editor.color.hex")}
                    </span>
                    <Input
                      value={hexInput}
                      onChange={(event) => changeHex(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          applyCustom();
                        }
                      }}
                      aria-label={t("editor.color.hex")}
                      aria-invalid={invalid}
                      placeholder="RRGGBB"
                      spellCheck={false}
                      autoComplete="off"
                      className="h-control-xs min-w-0 flex-1 px-1.5 font-mono text-2xs uppercase"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-7 shrink-0 text-2xs text-muted-foreground">
                      {t("editor.color.rgb")}
                    </span>
                    <Input
                      value={rgbInput}
                      onChange={(event) => changeRgb(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          applyCustom();
                        }
                      }}
                      aria-label={t("editor.color.rgb")}
                      aria-invalid={invalid}
                      placeholder="255, 255, 255"
                      spellCheck={false}
                      autoComplete="off"
                      className="h-control-xs min-w-0 flex-1 px-1.5 font-mono text-2xs"
                    />
                  </div>
                </div>
              </div>
              {invalid ? (
                <p role="alert" className="text-2xs leading-relaxed text-destructive">
                  {t("editor.color.invalid")}
                </p>
              ) : null}
              <Button
                size="sm"
                className="w-full"
                disabled={!customColor}
                onClick={applyCustom}
              >
                {t("editor.color.apply")}
              </Button>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            aria-haspopup="dialog"
            aria-expanded={open}
            disabled={disabled}
            onClick={() => setOpen((state) => !state)}
          >
            <span className="relative flex items-center justify-center">
              <Icon />
              {current ? (
                <span
                  className="absolute -bottom-1 left-1/2 h-0.5 w-3 -translate-x-1/2 rounded-pill"
                  style={{ backgroundColor: current }}
                  aria-hidden="true"
                />
              ) : null}
            </span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      {panel}
    </>
  );
}
