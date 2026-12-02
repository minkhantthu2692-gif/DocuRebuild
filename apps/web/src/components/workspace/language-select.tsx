import { Check, ChevronDown, Search } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import type { TranslationLanguage } from "@docurebuild/shared-types";

import { Input } from "@/components/ui/input";
import {
  filterTranslationLanguages,
  sortedTranslationLanguages,
  translationLanguageLabel,
} from "@/lib/translator-languages";
import { cn } from "@/lib/utils";

interface LanguageSelectProps {
  id: string;
  ariaLabel: string;
  value: TranslationLanguage | "auto";
  includeAuto?: boolean;
  autoLabel?: string;
  recent: readonly TranslationLanguage[];
  locale: string;
  onChange: (value: TranslationLanguage | "auto") => void;
  triggerClassName?: string;
  disabled?: boolean;
}

type LanguageValue = TranslationLanguage | "auto";

export function LanguageSelect({
  id,
  ariaLabel,
  value,
  includeAuto = false,
  autoLabel,
  recent,
  locale,
  onChange,
  triggerClassName,
  disabled,
}: LanguageSelectProps) {
  const { t } = useTranslation("workspace");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState({ top: 0, left: 0, ready: false });

  const languages = useMemo(
    () => sortedTranslationLanguages(locale),
    [locale],
  );
  const needle = query.trim().toLocaleLowerCase();
  const autoMatches =
    includeAuto &&
    Boolean(autoLabel) &&
    (!needle || autoLabel!.toLocaleLowerCase().includes(needle));
  const recentMatches = useMemo(
    () => filterTranslationLanguages(recent, query, locale),
    [locale, query, recent],
  );
  const allMatches = useMemo(() => {
    const recentSet = new Set(recent);
    return filterTranslationLanguages(languages, query, locale).filter(
      (language) => !recentSet.has(language),
    );
  }, [languages, locale, query, recent]);
  const options = useMemo<LanguageValue[]>(() => {
    const next: LanguageValue[] = [];
    if (autoMatches) next.push("auto");
    next.push(...recentMatches, ...allMatches);
    return next;
  }, [allMatches, autoMatches, recentMatches]);

  const selectedLabel =
    value === "auto"
      ? autoLabel
      : translationLanguageLabel(value, locale);
  const recentStart = autoMatches ? 1 : 0;
  const allStart = recentStart + recentMatches.length;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = panelRef.current?.offsetWidth ?? 256;
    const height = panelRef.current?.offsetHeight ?? 320;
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

  const close = useCallback((refocus = false) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  const select = useCallback(
    (next: LanguageValue) => {
      onChange(next);
      close(true);
    },
    [close, onChange],
  );

  useLayoutEffect(() => {
    if (!open) return undefined;
    setPosition((current) => ({ ...current, ready: false }));
    const timer = window.setTimeout(() => {
      updatePosition();
      searchRef.current?.focus();
    }, 0);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, query, options.length, updatePosition]);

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
      event.preventDefault();
      close(true);
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [close, open]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    const current = options.indexOf(value);
    setActiveIndex(current >= 0 ? current : 0);
    // The menu opens at the current selection; later searches reset explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex((current) =>
      options.length === 0 ? 0 : Math.min(current, options.length - 1),
    );
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, open]);

  const moveActive = (delta: number) => {
    if (options.length === 0) return;
    setActiveIndex((current) => {
      const next = current + delta;
      if (next < 0) return options.length - 1;
      if (next >= options.length) return 0;
      return next;
    });
  };

  const optionId = (code: LanguageValue) => `${listId}-${code}`;

  const renderOption = (code: LanguageValue, index: number) => {
    const label =
      code === "auto"
        ? autoLabel
        : translationLanguageLabel(code, locale);
    const selected = code === value;
    return (
      <button
        key={code}
        ref={(element) => {
          optionRefs.current[index] = element;
        }}
        id={optionId(code)}
        type="button"
        role="option"
        aria-selected={selected}
        onClick={() => select(code)}
        onMouseEnter={() => setActiveIndex(index)}
        className={cn(
          "focus-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs",
          index === activeIndex
            ? "bg-accent text-accent-foreground"
            : "hover:bg-accent/60",
          selected && "font-medium",
        )}
      >
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {selected ? (
          <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
        ) : null}
      </button>
    );
  };

  const sectionLabel = (text: string) => (
    <p className="px-2 pb-1 pt-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
      {text}
    </p>
  );

  const panel =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={panelRef}
            data-testid="translator-language-menu"
            style={{
              position: "fixed",
              top: position.top,
              left: position.left,
              visibility: position.ready ? "visible" : "hidden",
            }}
            className="glass-strong z-[var(--z-overlay)] w-64 max-w-[calc(100vw-1rem)] rounded-xl border border-border/70 p-2 text-popover-foreground shadow-lg data-[state=open]:animate-scale-in"
            data-state={open ? "open" : "closed"}
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                ref={searchRef}
                role="combobox"
                aria-label={t("translator.languagePicker.search")}
                aria-expanded={open}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={
                  options[activeIndex]
                    ? optionId(options[activeIndex])
                    : undefined
                }
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    moveActive(1);
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    moveActive(-1);
                  } else if (event.key === "Enter") {
                    event.preventDefault();
                    const next = options[activeIndex];
                    if (next) select(next);
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    close(true);
                  }
                }}
                placeholder={t("translator.languagePicker.searchPlaceholder")}
                spellCheck={false}
                autoComplete="off"
                className="h-control-sm pl-7 text-xs"
              />
            </div>

            <div
              id={listId}
              role="listbox"
              aria-label={ariaLabel}
              className="scrollbar-none mt-1 max-h-64 overflow-y-auto overscroll-contain"
            >
              {autoMatches && autoLabel ? renderOption("auto", 0) : null}

              {recentMatches.length > 0 ? (
                <>
                  {sectionLabel(t("translator.languagePicker.recent"))}
                  {recentMatches.map((code, index) =>
                    renderOption(code, recentStart + index),
                  )}
                </>
              ) : null}

              {allMatches.length > 0 ? (
                <>
                  {sectionLabel(t("translator.languagePicker.all"))}
                  {allMatches.map((code, index) =>
                    renderOption(code, allStart + index),
                  )}
                </>
              ) : null}

              {options.length === 0 ? (
                <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                  {t("translator.languagePicker.empty")}
                </p>
              ) : null}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          if (open) {
            close();
          } else {
            setOpen(true);
          }
        }}
        className={cn(
          "focus-ring flex h-control-sm w-full items-center justify-between gap-2 rounded-md border border-input bg-background/75 px-2.5 text-xs shadow-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50",
          triggerClassName,
        )}
      >
        <span className="min-w-0 truncate">{selectedLabel}</span>
        <ChevronDown className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
      </button>
      {panel}
    </>
  );
}
