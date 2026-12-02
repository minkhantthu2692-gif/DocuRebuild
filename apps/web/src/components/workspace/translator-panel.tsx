import {
  ArrowDownToLine,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  DatabaseZap,
  Eraser,
  Languages,
  Minus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import type {
  TranslationCacheMode,
  TranslationHistoryEntry,
  TranslationLanguage,
  TranslationSourceLanguage,
  TranslationStreamDone,
  TranslationStreamEvent,
  TranslationStreamMeta,
  TranslationStyle,
} from "@docurebuild/shared-types";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAiTasks } from "@/hooks/use-ai";
import { useApiErrorMessage } from "@/hooks/use-api-error";
import {
  useClearTranslationCache,
  useClearTranslationHistory,
  useDeleteTranslationHistory,
  useTranslationCache,
  useTranslationHistory,
} from "@/hooks/use-translator";
import { ApiError, api } from "@/lib/api";
import { formatRelativeDate, resolveLocale } from "@/lib/format";
import { readSseEvents } from "@/lib/sse";
import { countCharacters } from "@/lib/text";
import {
  MAX_CHARACTER_LIMIT,
  MIN_CHARACTER_LIMIT,
  clampCharacterLimit,
  clampTranslatorBounds,
  readTranslatorLayout,
  resolveTranslatorBounds,
  swappedLanguages,
  writeTranslatorLayout,
  type TranslatorLayout,
} from "@/lib/translator-layout";
import { cn } from "@/lib/utils";
import { usePaidAiGuard } from "./paid-ai-confirm-dialog";
import { useTranslatorPanel } from "./translator-context";

const STYLES: readonly TranslationStyle[] = [
  "natural",
  "literal",
  "formal",
  "simple",
  "academic",
];

interface StreamError {
  code: string;
  message: string;
}

function useViewport() {
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === "undefined" ? 1280 : window.innerWidth,
    height: typeof window === "undefined" ? 800 : window.innerHeight,
  }));
  useEffect(() => {
    const update = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return viewport;
}

export function TranslatorPanel({ projectId }: { projectId: string }) {
  const { t, i18n } = useTranslation("workspace");
  const errorMessage = useApiErrorMessage();
  const locale = resolveLocale(i18n.resolvedLanguage);
  const { setOpen, insertText } = useTranslatorPanel();
  const { requestApproval, paidDialog } = usePaidAiGuard();

  const viewport = useViewport();
  const [layout, setLayout] = useState<TranslatorLayout>(() =>
    readTranslatorLayout(),
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const [tab, setTab] = useState<"translate" | "history">("translate");
  const [sourceText, setSourceText] = useState("");
  const [output, setOutput] = useState("");
  const [instructions, setInstructions] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [meta, setMeta] = useState<TranslationStreamMeta | null>(null);
  const [done, setDone] = useState<TranslationStreamDone | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState<StreamError | null>(null);
  const [stopped, setStopped] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const lastRequestRef = useRef<{ text: string; bypassCache: boolean } | null>(
    null,
  );

  const tasksQuery = useAiTasks();
  const taskStatus = tasksQuery.data?.tasks.translation;
  const historyQueryResult = useTranslationHistory(
    projectId,
    historyQuery,
    tab === "history",
  );
  const cacheQuery = useTranslationCache(projectId, true);
  const deleteEntry = useDeleteTranslationHistory(projectId, historyQuery);
  const clearHistory = useClearTranslationHistory(projectId);
  const clearCache = useClearTranslationCache(projectId);
  const historyEntries = useMemo(
    () => historyQueryResult.data?.entries ?? [],
    [historyQueryResult.data],
  );
  const characterCount = countCharacters(sourceText);
  const overCharacterLimit = characterCount > layout.characterLimit;
  const chunkCount = Math.max(
    1,
    Math.ceil(characterCount / layout.characterLimit),
  );
  const blockedByLimit = overCharacterLimit && !layout.allowChunking;

  const bounds = resolveTranslatorBounds(layout, viewport);

  useEffect(() => {
    setSourceText("");
    setOutput("");
    setInstructions("");
    setMeta(null);
    setDone(null);
    setStreamError(null);
    setStopped(false);
    abortRef.current?.abort();
  }, [projectId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const updateLayout = (patch: Partial<TranslatorLayout>) => {
    setLayout((current) => {
      const next = { ...current, ...patch };
      writeTranslatorLayout(next);
      return next;
    });
  };

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button, input, textarea, select, a")) {
      return;
    }
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const startLeft = bounds.x;
    const startTop = bounds.y;
    const previousSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    let latest = { x: startLeft, y: startTop };

    const move = (moveEvent: PointerEvent) => {
      latest = clampTranslatorBounds(
        {
          x: startLeft + (moveEvent.clientX - startX),
          y: startTop + (moveEvent.clientY - startY),
          width: layoutRef.current.width,
          height: layoutRef.current.height,
        },
        { width: window.innerWidth, height: window.innerHeight },
      );
      setLayout((current) => ({ ...current, x: latest.x, y: latest.y }));
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
      document.body.style.userSelect = previousSelect;
      writeTranslatorLayout({ ...layoutRef.current, ...latest });
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
  };

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = bounds.width;
    const startHeight = bounds.height;
    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = "nwse-resize";
    document.body.style.userSelect = "none";
    let latest = { width: startWidth, height: startHeight };

    const move = (moveEvent: PointerEvent) => {
      const next = clampTranslatorBounds(
        {
          x: bounds.x,
          y: bounds.y,
          width: startWidth + (moveEvent.clientX - startX),
          height: startHeight + (moveEvent.clientY - startY),
        },
        { width: window.innerWidth, height: window.innerHeight },
      );
      latest = { width: next.width, height: next.height };
      setLayout((current) => ({ ...current, ...latest }));
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
      writeTranslatorLayout({ ...layoutRef.current, ...latest });
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
  };

  const copyText = async (value: string) => {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("translator.copied"));
    } catch {
      toast.error(t("translator.copyFailed"));
    }
  };

  const pasteText = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (value) {
        setSourceText(value);
        setStreamError(null);
      }
    } catch {
      toast.error(t("translator.pasteFailed"));
    }
  };

  const insertTranslation = () => {
    if (!insertText || !output.trim()) return;
    insertText(output.trim());
    toast.success(t("translator.inserted"));
  };

  const runTranslation = async (options: { bypassCache?: boolean; text?: string } = {}) => {
    const text = (options.text ?? sourceText).trim();
    if (!text || streaming) return;
    // Never send an over-limit request: without chunking the user must shorten
    // the text first, so nothing is silently truncated.
    if (
      countCharacters(text) > layoutRef.current.characterLimit &&
      !layoutRef.current.allowChunking
    ) {
      toast.error(
        t("translator.limitExceeded", {
          characters: countCharacters(text).toLocaleString(locale),
          limit: layoutRef.current.characterLimit.toLocaleString(locale),
        }),
      );
      return;
    }
    const bypassCache = options.bypassCache ?? false;
    const approved = await requestApproval(taskStatus);
    if (!approved) return;

    lastRequestRef.current = { text, bypassCache };
    setStreaming(true);
    setStopped(false);
    setStreamError(null);
    setOutput("");
    setMeta(null);
    setDone(null);
    setTab("translate");

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await api.streamTranslation(
        projectId,
        {
          text,
          source_language: layout.sourceLanguage,
          target_language: layout.targetLanguage,
          style: layout.style,
          instructions,
          bypass_cache: bypassCache,
          allow_similar: layout.allowSimilar,
          character_limit: layout.characterLimit,
          allow_chunking: layout.allowChunking,
          confirm_paid: Boolean(taskStatus?.cost_class === "paid"),
        },
        controller.signal,
      );
      await readSseEvents<TranslationStreamEvent>(
        response,
        (event) => {
          if (event.type === "meta") {
            setMeta(event);
          } else if (event.type === "delta") {
            setOutput((current) => current + event.text);
          } else if (event.type === "done") {
            setDone(event);
            void historyQueryResult.refetch();
            void cacheQuery.refetch();
          } else if (event.type === "error") {
            setStreamError({ code: event.code, message: event.message });
          }
        },
        controller.signal,
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setStopped(true);
      } else {
        setStreamError({
          code: error instanceof ApiError ? error.code : "translation_failed",
          message: errorMessage(error),
        });
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const stopTranslation = () => {
    abortRef.current?.abort();
    setStreaming(false);
    setStopped(true);
  };

  const swapLanguages = () => {
    const next = swappedLanguages(layout.sourceLanguage, layout.targetLanguage);
    updateLayout({
      sourceLanguage: next.source,
      targetLanguage: next.target,
    });
  };

  const reuseEntry = (entry: TranslationHistoryEntry) => {
    setSourceText(entry.source_text);
    setOutput(entry.translated_text);
    setInstructions(entry.instructions);
    setMeta(null);
    setDone(null);
    setStreamError(null);
    setStopped(false);
    setTab("translate");
    updateLayout({
      sourceLanguage: entry.source_language,
      targetLanguage: entry.target_language,
      style: entry.style,
    });
  };

  const removeEntry = async (entryId: string) => {
    try {
      await deleteEntry.mutateAsync(entryId);
      toast.success(t("translator.history.deleted"));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const clearSavedHistory = async () => {
    try {
      const result = await clearHistory.mutateAsync();
      toast.success(t("translator.history.cleared", { count: result.deleted }));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const clearSavedCache = async () => {
    try {
      const result = await clearCache.mutateAsync();
      toast.success(t("translator.cache.cleared", { count: result.deleted }));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const cacheMode: TranslationCacheMode | null = meta?.cache_mode ?? null;
  const providerLabel = [done?.provider ?? meta?.provider, done?.model ?? meta?.model]
    .filter(Boolean)
    .join(" · ");
  const detected = meta?.detected_language || done?.entry?.detected_language || "";
  const canInsert = Boolean(insertText) && Boolean(output.trim());
  const cached = Boolean(meta?.cached);

  return (
    <>
      <section
        role="dialog"
        aria-modal="false"
        aria-label={t("translator.title")}
        data-testid="translator-panel"
        className={cn(
          "fixed z-30 flex flex-col overflow-hidden border border-border/70 bg-glass shadow-2xl glass-blur",
          layout.minimized ? "rounded-xl" : "rounded-xl",
        )}
        style={{
          left: bounds.x,
          top: bounds.y,
          width: bounds.width,
          height: layout.minimized ? undefined : bounds.height,
        }}
      >
        <header
          onPointerDown={startDrag}
          className="flex shrink-0 cursor-grab touch-none items-center gap-1.5 border-b border-border/60 px-2.5 py-2 active:cursor-grabbing"
        >
          <div className="flex size-6 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Languages className="size-3.5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xs font-semibold leading-tight">
              {t("translator.title")}
            </h2>
            <p className="truncate text-2xs leading-tight text-muted-foreground">
              {taskStatus?.model_id
                ? t("translator.route", {
                    model:
                      taskStatus.model_display_name || taskStatus.model_id,
                  })
                : t("translator.subtitle")}
            </p>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={
                  layout.minimized
                    ? t("translator.restore")
                    : t("translator.minimize")
                }
                onClick={() => updateLayout({ minimized: !layout.minimized })}
              >
                {layout.minimized ? <ChevronDown /> : <Minus />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {layout.minimized ? t("translator.restore") : t("translator.minimize")}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t("translator.close")}
                onClick={() => setOpen(false)}
              >
                <X />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("translator.close")}</TooltipContent>
          </Tooltip>
        </header>

        {layout.minimized ? null : (
          <>
            <div className="shrink-0 px-2.5 pb-2 pt-1.5">
              <SegmentedControl
                label={t("translator.tabs.label")}
                value={tab}
                onValueChange={(value) =>
                  setTab(value as "translate" | "history")
                }
                options={[
                  { value: "translate", label: t("translator.tabs.translate") },
                  { value: "history", label: t("translator.tabs.history") },
                ]}
              />
            </div>

            {tab === "translate" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                {/* Everything except the action row scrolls, so a tall Advanced
                    section never overlaps the inputs or the buttons. The track
                    is hidden so opening Advanced does not add a visible bar. */}
                <div
                  data-testid="translator-scroll"
                  className="scrollbar-none min-h-0 flex-1 overflow-y-auto overscroll-contain"
                >
                  <div className="space-y-2.5 p-2.5">
                <div className="space-y-1.5">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-1.5">
                    <div className="min-w-0">
                      <label
                        htmlFor="translator-source-language"
                        className="mb-1 block text-2xs font-medium text-muted-foreground"
                      >
                        {t("translator.source")}
                      </label>
                      <Select
                        value={layout.sourceLanguage}
                        onValueChange={(value) =>
                          updateLayout({
                            sourceLanguage: value as TranslationSourceLanguage,
                          })
                        }
                      >
                        <SelectTrigger
                          id="translator-source-language"
                          className="h-control-sm text-xs"
                          aria-label={t("translator.source")}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto" className="text-xs">
                            {t("translator.autoDetect")}
                          </SelectItem>
                          <SelectItem value="en" className="text-xs">
                            {t("translator.languages.en")}
                          </SelectItem>
                          <SelectItem value="my" className="text-xs">
                            {t("translator.languages.my")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={t("translator.swap")}
                          onClick={swapLanguages}
                        >
                          <ArrowLeftRight />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t("translator.swap")}</TooltipContent>
                    </Tooltip>
                    <div className="min-w-0">
                      <label
                        htmlFor="translator-target-language"
                        className="mb-1 block text-2xs font-medium text-muted-foreground"
                      >
                        {t("translator.target")}
                      </label>
                      <Select
                        value={layout.targetLanguage}
                        onValueChange={(value) =>
                          updateLayout({
                            targetLanguage: value as TranslationLanguage,
                          })
                        }
                      >
                        <SelectTrigger
                          id="translator-target-language"
                          className="h-control-sm text-xs"
                          aria-label={t("translator.target")}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="en" className="text-xs">
                            {t("translator.languages.en")}
                          </SelectItem>
                          <SelectItem value="my" className="text-xs">
                            {t("translator.languages.my")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="translator-style"
                      className="text-2xs font-medium text-muted-foreground"
                    >
                      {t("translator.style.label")}
                    </label>
                    <Select
                      value={layout.style}
                      onValueChange={(value) =>
                        updateLayout({ style: value as TranslationStyle })
                      }
                    >
                      <SelectTrigger
                        id="translator-style"
                        className="h-control-xs flex-1 text-xs"
                        aria-label={t("translator.style.label")}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STYLES.map((style) => (
                          <SelectItem key={style} value={style} className="text-xs">
                            {t(`translator.style.${style}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {detected && layout.sourceLanguage === "auto" ? (
                      <span className="shrink-0 text-2xs text-muted-foreground">
                        {t("translator.detected", {
                          language: t(`translator.languages.${detected}`),
                        })}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <div className="mb-1 flex items-center gap-0.5">
                      <span className="flex-1 text-2xs font-medium text-muted-foreground">
                        {t("translator.input")}
                      </span>
                      <span
                        role="status"
                        aria-live="polite"
                        className={cn(
                          "me-1 text-2xs tabular-nums",
                          overCharacterLimit
                            ? "font-medium text-warning"
                            : "text-muted-foreground/80",
                        )}
                      >
                        {t("translator.characterCount", {
                          characters: characterCount.toLocaleString(locale),
                          limit: layout.characterLimit.toLocaleString(locale),
                        })}
                      </span>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t("translator.paste")}
                            disabled={streaming}
                            onClick={() => void pasteText()}
                          >
                            <ClipboardPaste />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("translator.paste")}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t("translator.clear")}
                            disabled={!sourceText || streaming}
                            onClick={() => {
                              setSourceText("");
                              setOutput("");
                              setMeta(null);
                              setDone(null);
                              setStreamError(null);
                            }}
                          >
                            <Eraser />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("translator.clear")}</TooltipContent>
                      </Tooltip>
                    </div>
                    <Textarea
                      value={sourceText}
                      onChange={(event) => setSourceText(event.target.value)}
                      placeholder={t("translator.inputPlaceholder")}
                      aria-label={t("translator.input")}
                      aria-invalid={blockedByLimit}
                      className={cn(
                        "min-h-24 resize-none bg-background/70 text-xs leading-relaxed",
                        overCharacterLimit
                          ? "border-warning/60"
                          : "border-border/70",
                      )}
                    />
                    {blockedByLimit ? (
                      <p role="alert" className="mt-1 text-2xs leading-relaxed text-warning">
                        {t("translator.limitExceeded", {
                          characters: characterCount.toLocaleString(locale),
                          limit: layout.characterLimit.toLocaleString(locale),
                        })}
                      </p>
                    ) : overCharacterLimit && layout.allowChunking ? (
                      <p className="mt-1 text-2xs leading-relaxed text-muted-foreground">
                        {t("translator.chunkingNotice", {
                          parts: chunkCount.toLocaleString(locale),
                        })}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <div className="mb-1 flex items-center gap-0.5">
                      <span className="flex-1 text-2xs font-medium text-muted-foreground">
                        {t("translator.output")}
                      </span>
                      {cacheMode ? (
                        <Badge
                          variant={cached ? "secondary" : "outline"}
                          className="me-1 gap-1 text-2xs"
                        >
                          <DatabaseZap className="size-2.5" />
                          {t(`translator.cache.${cacheMode}`)}
                        </Badge>
                      ) : null}
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t("translator.copy")}
                            disabled={!output}
                            onClick={() => void copyText(output)}
                          >
                            <Copy />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("translator.copy")}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t("translator.insert")}
                            disabled={!canInsert}
                            onClick={insertTranslation}
                          >
                            <ArrowDownToLine />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {insertText
                            ? t("translator.insert")
                            : t("translator.insertUnavailable")}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <Textarea
                      value={output}
                      readOnly
                      placeholder={t("translator.outputPlaceholder")}
                      aria-label={t("translator.output")}
                      className="min-h-24 resize-none border-border/70 bg-muted/30 text-xs leading-relaxed"
                    />
                  </div>

                  {streamError ? (
                    <div
                      role="alert"
                      className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 p-2"
                    >
                      <p className="text-2xs font-medium text-destructive">
                        {t("translator.errorTitle")}
                      </p>
                      <p className="text-2xs leading-relaxed text-muted-foreground">
                        {errorMessage(
                          new ApiError(streamError.code, streamError.message, 200),
                        )}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 px-2 text-2xs"
                        disabled={streaming}
                        onClick={() => void runTranslation()}
                      >
                        <RefreshCw className="size-3" />
                        {t("translator.retry")}
                      </Button>
                    </div>
                  ) : null}

                  {stopped && !streaming ? (
                    <p role="status" className="text-2xs text-muted-foreground">
                      {t("translator.stopped")}
                    </p>
                  ) : null}

                  {!taskStatus?.configured && !cached ? (
                    <p className="text-2xs leading-relaxed text-warning">
                      {t("translator.noRoute")}
                    </p>
                  ) : null}

                  {providerLabel ? (
                    <p className="truncate text-2xs text-muted-foreground/80">
                      {providerLabel}
                    </p>
                  ) : null}
                </div>

                  {advancedOpen ? (
                    <div
                        id="translator-advanced"
                        role="group"
                        aria-label={t("translator.advanced")}
                        className="space-y-2.5 rounded-lg border border-border/60 bg-background/40 p-2.5"
                      >
                      <div>
                        <label
                          htmlFor="translator-instructions"
                          className="mb-1 block text-2xs font-medium text-muted-foreground"
                        >
                          {t("translator.instructions")}
                        </label>
                        <Textarea
                          id="translator-instructions"
                          value={instructions}
                          maxLength={500}
                          rows={2}
                          onChange={(event) => setInstructions(event.target.value)}
                          placeholder={t("translator.instructionsPlaceholder")}
                          className="resize-none text-xs"
                        />
                        <p className="mt-1 text-2xs text-muted-foreground">
                          {t("translator.instructionsHint")}
                        </p>
                      </div>
                      <label className="flex items-start gap-2">
                        <Switch
                          checked={layout.allowSimilar}
                          onChange={(event) =>
                            updateLayout({ allowSimilar: event.target.checked })
                          }
                          aria-label={t("translator.cache.allowSimilar")}
                          className="mt-0.5"
                        />
                        <span>
                          <span className="block text-2xs font-medium">
                            {t("translator.cache.allowSimilar")}
                          </span>
                          <span className="block text-2xs leading-relaxed text-muted-foreground">
                            {t("translator.cache.allowSimilarHint")}
                          </span>
                        </span>
                      </label>
                      <div>
                        <label
                          htmlFor="translator-character-limit"
                          className="mb-1 block text-2xs font-medium text-muted-foreground"
                        >
                          {t("translator.characterLimit")}
                        </label>
                        <Input
                          id="translator-character-limit"
                          type="number"
                          min={MIN_CHARACTER_LIMIT}
                          max={MAX_CHARACTER_LIMIT}
                          step={100}
                          value={layout.characterLimit}
                          onChange={(event) => {
                            const parsed = Number(event.target.value);
                            if (Number.isFinite(parsed)) {
                              updateLayout({
                                characterLimit: clampCharacterLimit(parsed),
                              });
                            }
                          }}
                          aria-label={t("translator.characterLimit")}
                          className="h-control-sm text-xs"
                        />
                        <p className="mt-1 text-2xs text-muted-foreground">
                          {t("translator.characterLimitHint", {
                            min: MIN_CHARACTER_LIMIT,
                            max: MAX_CHARACTER_LIMIT.toLocaleString(locale),
                          })}
                        </p>
                      </div>
                      <label className="flex items-start gap-2">
                        <Switch
                          checked={layout.allowChunking}
                          onChange={(event) =>
                            updateLayout({ allowChunking: event.target.checked })
                          }
                          aria-label={t("translator.allowChunking")}
                          className="mt-0.5"
                        />
                        <span>
                          <span className="block text-2xs font-medium">
                            {t("translator.allowChunking")}
                          </span>
                          <span className="block text-2xs leading-relaxed text-muted-foreground">
                            {t("translator.allowChunkingHint")}
                          </span>
                        </span>
                      </label>
                      <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5">
                        <span className="text-2xs text-muted-foreground">
                          {t("translator.cache.stats", {
                            count: cacheQuery.data?.entries ?? 0,
                            limit: cacheQuery.data?.limit ?? 0,
                            days: cacheQuery.data?.ttl_days ?? 0,
                          })}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-2xs"
                          disabled={
                            (cacheQuery.data?.entries ?? 0) === 0 ||
                            clearCache.isPending
                          }
                          onClick={() => void clearSavedCache()}
                        >
                          <Trash2 className="size-3" />
                          {t("translator.cache.clear")}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                  </div>
                </div>

                <div className="shrink-0 border-t border-border/60 px-2.5 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-control-sm px-2 text-2xs"
                      aria-expanded={advancedOpen}
                      onClick={() => setAdvancedOpen((current) => !current)}
                    >
                      {advancedOpen ? (
                        <ChevronUp className="size-3" />
                      ) : (
                        <ChevronDown className="size-3" />
                      )}
                      {t("translator.advanced")}
                    </Button>
                    <div className="ml-auto flex items-center gap-1">
                      {cached && !streaming ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-control-sm px-2 text-2xs"
                          onClick={() =>
                            void runTranslation({ bypassCache: true })
                          }
                        >
                          <Sparkles className="size-3" />
                          {t("translator.retryReal")}
                        </Button>
                      ) : null}
                      {streaming ? (
                        <Button variant="outline" size="sm" onClick={stopTranslation}>
                          <Square className="size-3 fill-current" />
                          {t("translator.stop")}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          disabled={!sourceText.trim() || blockedByLimit}
                          onClick={() => void runTranslation()}
                        >
                          <Languages className="size-3.5" />
                          {t("translator.translate")}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col p-2">
                <div className="mb-2 flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search
                      className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      value={historyQuery}
                      onChange={(event) => setHistoryQuery(event.target.value)}
                      placeholder={t("translator.history.search")}
                      aria-label={t("translator.history.search")}
                      className="h-control-sm pl-7 text-xs"
                    />
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t("translator.history.clearAll")}
                        disabled={
                          historyEntries.length === 0 || clearHistory.isPending
                        }
                        onClick={() => void clearSavedHistory()}
                      >
                        <Trash2 />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {t("translator.history.clearAll")}
                    </TooltipContent>
                  </Tooltip>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto">
                  {historyQueryResult.isLoading ? (
                    <div className="flex justify-center py-6">
                      <Spinner className="text-muted-foreground" />
                    </div>
                  ) : historyQueryResult.isError ? (
                    <div role="alert" className="space-y-1.5 px-1 py-6 text-center">
                      <p className="text-xs text-muted-foreground">
                        {t("translator.history.loadFailed")}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void historyQueryResult.refetch()}
                      >
                        <RefreshCw />
                        {t("translator.history.retry")}
                      </Button>
                    </div>
                  ) : historyEntries.length === 0 ? (
                    <div className="space-y-1 px-2 py-8 text-center">
                      <p className="text-sm font-medium">
                        {historyQuery
                          ? t("translator.history.emptySearch")
                          : t("translator.history.empty")}
                      </p>
                      {historyQuery ? null : (
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {t("translator.history.emptyBody")}
                        </p>
                      )}
                    </div>
                  ) : (
                    <ul className="space-y-0.5">
                      {historyEntries.map((entry) => (
                        <li key={entry.id}>
                          <div className="group flex items-start gap-1 rounded-md p-1.5 transition-colors hover:bg-accent/60">
                            <button
                              type="button"
                              className="focus-ring min-w-0 flex-1 rounded-sm text-start"
                              onClick={() => reuseEntry(entry)}
                              title={t("translator.history.reuse")}
                            >
                              <span className="block truncate text-xs font-medium">
                                {entry.source_text}
                              </span>
                              <span className="mt-0.5 block truncate text-2xs text-muted-foreground">
                                {entry.translated_text}
                              </span>
                              <span className="mt-0.5 block truncate text-2xs text-muted-foreground/80">
                                {t(
                                  `translator.languages.${entry.source_language}`,
                                )}{" "}
                                → {t(`translator.languages.${entry.target_language}`)}
                                {" · "}
                                {t(`translator.style.${entry.style}`)}
                                {" · "}
                                {formatRelativeDate(entry.created_at, locale)}
                              </span>
                            </button>
                            <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                aria-label={t("translator.copy")}
                                onClick={() =>
                                  void copyText(entry.translated_text)
                                }
                              >
                                <Copy />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                aria-label={t("translator.history.delete")}
                                onClick={() => void removeEntry(entry.id)}
                              >
                                <Trash2 />
                              </Button>
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {!layout.minimized ? (
              <div
                role="separator"
                aria-label={t("translator.resize")}
                onPointerDown={startResize}
                className="absolute bottom-0 right-0 z-10 size-4 cursor-nwse-resize touch-none"
              >
                <span className="absolute bottom-1 right-1 size-2 rounded-br-sm border-b border-r border-muted-foreground/50" />
              </div>
            ) : null}
          </>
        )}
      </section>
      {paidDialog}
    </>
  );
}
