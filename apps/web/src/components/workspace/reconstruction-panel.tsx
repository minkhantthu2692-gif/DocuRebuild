import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  DatabaseZap,
  Eraser,
  FileDiff,
  Minus,
  RefreshCw,
  RotateCcw,
  ScanText,
  Search,
  Sparkles,
  Square,
  TextCursorInput,
  Trash2,
  WandSparkles,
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
  ReconstructionCacheMode,
  ReconstructionHistoryEntry,
  ReconstructionMode,
  ReconstructionStreamDone,
  ReconstructionStreamEvent,
  ReconstructionStreamMeta,
} from "@docurebuild/shared-types";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAiModels, useAiTasks } from "@/hooks/use-ai";
import { useApiErrorMessage } from "@/hooks/use-api-error";
import {
  useClearReconstructionCache,
  useClearReconstructionHistory,
  useDeleteReconstructionHistory,
  useReconstructionCache,
  useReconstructionHistory,
} from "@/hooks/use-reconstruction";
import { ApiError, api } from "@/lib/api";
import { formatRelativeDate, resolveLocale } from "@/lib/format";
import {
  MAX_CHARACTER_LIMIT,
  MIN_CHARACTER_LIMIT,
  RECONSTRUCTION_MODES,
  clampCharacterLimit,
  clampReconstructionBounds,
  readReconstructionLayout,
  resolveReconstructionBounds,
  writeReconstructionLayout,
  type ReconstructionLayout,
} from "@/lib/reconstruction-layout";
import { readSseEvents } from "@/lib/sse";
import { countCharacters } from "@/lib/text";
import { cn } from "@/lib/utils";
import { usePaidAiGuard } from "./paid-ai-confirm-dialog";
import { ProposalDiff } from "./proposal-diff";
import { useReconstructionPanel } from "./reconstruction-context";
import { useSourcePage } from "./source-context";

interface StreamError {
  code: string;
  message: string;
}

type Tab = "reconstruct" | "history" | "settings";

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

export function ReconstructionPanel({ projectId }: { projectId: string }) {
  const { t, i18n } = useTranslation("workspace");
  const errorMessage = useApiErrorMessage();
  const locale = resolveLocale(i18n.resolvedLanguage);
  const { setOpen, bridge } = useReconstructionPanel();
  const { activePage } = useSourcePage();
  const { requestApproval, paidDialog } = usePaidAiGuard();

  const viewport = useViewport();
  const [layout, setLayout] = useState<ReconstructionLayout>(() =>
    readReconstructionLayout(),
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const [tab, setTab] = useState<Tab>("reconstruct");
  const [sourceText, setSourceText] = useState("");
  const [output, setOutput] = useState("");
  const [instructions, setInstructions] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [meta, setMeta] = useState<ReconstructionStreamMeta | null>(null);
  const [done, setDone] = useState<ReconstructionStreamDone | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState<StreamError | null>(null);
  const [stopped, setStopped] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const lastRequestRef = useRef<{ text: string; bypassCache: boolean } | null>(
    null,
  );
  // Original text from before "Accept" so "Back to original" can restore it.
  const acceptedFromRef = useRef<string | null>(null);

  const tasksQuery = useAiTasks();
  const taskStatus = tasksQuery.data?.tasks.reconstruction;
  const visionModelsQuery = useAiModels(
    taskStatus?.connection_id ?? null,
    { capability: "vision", availableOnly: true },
    layout.verifySource && Boolean(taskStatus?.connection_id),
  );
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;
  const historyQueryResult = useReconstructionHistory(
    projectId,
    historyQuery,
    tab === "history",
  );
  const cacheQuery = useReconstructionCache(projectId, true);
  const deleteEntry = useDeleteReconstructionHistory(projectId, historyQuery);
  const clearHistory = useClearReconstructionHistory(projectId);
  const clearCache = useClearReconstructionCache(projectId);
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
  const visionModelMatches =
    visionModelsQuery.data?.some(
      (model) => model.model_id === taskStatus?.model_id,
    ) ?? false;
  const needsVisionModel = layout.verifySource && Boolean(taskStatus?.configured);
  const visionModelUnsupported =
    needsVisionModel &&
    !visionModelsQuery.isLoading &&
    Boolean(visionModelsQuery.data) &&
    !visionModelMatches;
  const visionModelCheckFailed = needsVisionModel && visionModelsQuery.isError;
  const sourceVerificationBlocked =
    layout.verifySource &&
    (!activePage ||
      visionModelUnsupported ||
      visionModelCheckFailed ||
      (needsVisionModel && visionModelsQuery.isLoading));
  const sourceVerificationWarning = layout.verifySource
    ? !activePage
      ? t("reconstruction.verifySource.noPage")
      : visionModelUnsupported
        ? t("reconstruction.verifySource.modelUnsupported", {
            model: taskStatus?.model_display_name ?? taskStatus?.model_id ?? "",
          })
        : visionModelCheckFailed
          ? t("reconstruction.verifySource.modelCheckFailed")
          : null
    : null;

  const bounds = resolveReconstructionBounds(layout, viewport);

  useEffect(() => {
    setSourceText("");
    setOutput("");
    setInstructions("");
    setMeta(null);
    setDone(null);
    setStreamError(null);
    setStopped(false);
    setCompareOpen(false);
    acceptedFromRef.current = null;
    abortRef.current?.abort();
  }, [projectId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const updateLayout = (patch: Partial<ReconstructionLayout>) => {
    setLayout((current) => {
      const next = { ...current, ...patch };
      writeReconstructionLayout(next);
      return next;
    });
  };

  const resetResult = () => {
    setOutput("");
    setMeta(null);
    setDone(null);
    setStreamError(null);
    setStopped(false);
    setCompareOpen(false);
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
      latest = clampReconstructionBounds(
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
      writeReconstructionLayout({ ...layoutRef.current, ...latest });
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
      const next = clampReconstructionBounds(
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
      writeReconstructionLayout({ ...layoutRef.current, ...latest });
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
  };

  const copyText = async (value: string) => {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("reconstruction.copied"));
    } catch {
      toast.error(t("reconstruction.copyFailed"));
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
      toast.error(t("reconstruction.pasteFailed"));
    }
  };

  const useSelection = () => {
    const selection = bridge?.getSelectionText() ?? "";
    if (!selection.trim()) {
      toast.info(t("reconstruction.selectionEmpty"));
      return;
    }
    setSourceText(selection);
    resetResult();
    acceptedFromRef.current = null;
    toast.success(t("reconstruction.selectionUsed"));
  };

  const insertResult = () => {
    if (!bridge || !output.trim()) return;
    bridge.insertText(output.trim());
    toast.success(t("reconstruction.inserted"));
  };

  const replaceSelection = () => {
    if (!bridge || !output.trim()) return;
    const replaced = bridge.replaceSelection(output.trim());
    if (replaced) {
      toast.success(t("reconstruction.replaced"));
    } else {
      toast.error(t("reconstruction.replaceUnavailable"));
    }
  };

  const acceptResult = () => {
    if (!output.trim()) return;
    acceptedFromRef.current = sourceText;
    setSourceText(output);
    resetResult();
    toast.success(t("reconstruction.accepted"));
  };

  const backToOriginal = () => {
    if (acceptedFromRef.current !== null) {
      setSourceText(acceptedFromRef.current);
      acceptedFromRef.current = null;
    }
    resetResult();
    toast.success(t("reconstruction.reverted"));
  };

  const runReconstruction = async (
    options: { bypassCache?: boolean; text?: string } = {},
  ) => {
    const text = (options.text ?? sourceText).trim();
    if (!text || streaming) return;
    // Never send an over-limit request: without chunking the user must shorten
    // the text first, so nothing is silently truncated.
    if (
      countCharacters(text) > layoutRef.current.characterLimit &&
      !layoutRef.current.allowChunking
    ) {
      toast.error(
        t("reconstruction.limitExceeded", {
          characters: countCharacters(text).toLocaleString(locale),
          limit: layoutRef.current.characterLimit.toLocaleString(locale),
        }),
      );
      return;
    }
    if (layoutRef.current.verifySource && !activePageRef.current) {
      toast.error(t("reconstruction.verifySource.noPage"));
      return;
    }
    const bypassCache = options.bypassCache ?? false;
    const approved = await requestApproval(taskStatus);
    if (!approved) return;

    const context = layoutRef.current.contextEnabled
      ? bridge?.getContextText(text) ?? ""
      : "";
    const sourcePage = layoutRef.current.verifySource
      ? activePageRef.current
      : null;
    lastRequestRef.current = { text, bypassCache };
    setStreaming(true);
    setStopped(false);
    setStreamError(null);
    setOutput("");
    setMeta(null);
    setDone(null);
    setCompareOpen(false);
    setTab("reconstruct");

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await api.streamReconstruction(
        projectId,
        {
          text,
          mode: layoutRef.current.mode,
          instructions,
          context,
          bypass_cache: bypassCache,
          allow_similar: layoutRef.current.allowSimilar,
          character_limit: layoutRef.current.characterLimit,
          allow_chunking: layoutRef.current.allowChunking,
          confirm_paid: Boolean(taskStatus?.cost_class === "paid"),
          source_verification: Boolean(sourcePage),
          source_page_id: sourcePage?.pageId ?? null,
        },
        controller.signal,
      );
      await readSseEvents<ReconstructionStreamEvent>(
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
          code: error instanceof ApiError ? error.code : "reconstruction_failed",
          message: errorMessage(error),
        });
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const stopReconstruction = () => {
    abortRef.current?.abort();
    setStreaming(false);
    setStopped(true);
  };

  const reuseEntry = (entry: ReconstructionHistoryEntry) => {
    setSourceText(entry.source_text);
    setOutput(entry.reconstructed_text);
    setInstructions(entry.instructions);
    setMeta(null);
    setDone(null);
    setStreamError(null);
    setStopped(false);
    setCompareOpen(true);
    acceptedFromRef.current = null;
    setTab("reconstruct");
    updateLayout({ mode: entry.mode });
  };

  const removeEntry = async (entryId: string) => {
    try {
      await deleteEntry.mutateAsync(entryId);
      toast.success(t("reconstruction.history.deleted"));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const clearSavedHistory = async () => {
    try {
      const result = await clearHistory.mutateAsync();
      toast.success(t("reconstruction.history.cleared", { count: result.deleted }));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const clearSavedCache = async () => {
    try {
      const result = await clearCache.mutateAsync();
      toast.success(t("reconstruction.cache.cleared", { count: result.deleted }));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const cacheMode: ReconstructionCacheMode | null = meta?.cache_mode ?? null;
  const providerLabel = [done?.provider ?? meta?.provider, done?.model ?? meta?.model]
    .filter(Boolean)
    .join(" · ");
  const cached = Boolean(meta?.cached);
  const contextCharacters = meta?.context_characters ?? 0;
  const hasOutput = Boolean(output.trim());
  const canEditDocument = Boolean(bridge);

  return (
    <>
      <section
        role="dialog"
        aria-modal="false"
        aria-label={t("reconstruction.title")}
        data-testid="reconstruction-panel"
        className="fixed z-30 flex flex-col overflow-hidden rounded-xl border border-border/70 bg-glass shadow-2xl glass-blur"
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
            <WandSparkles className="size-3.5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xs font-semibold leading-tight">
              {t("reconstruction.title")}
            </h2>
            <p className="truncate text-2xs leading-tight text-muted-foreground">
              {taskStatus?.model_id
                ? t("reconstruction.route", {
                    model:
                      taskStatus.model_display_name || taskStatus.model_id,
                  })
                : t("reconstruction.subtitle")}
            </p>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={
                  layout.minimized
                    ? t("reconstruction.restore")
                    : t("reconstruction.minimize")
                }
                onClick={() => updateLayout({ minimized: !layout.minimized })}
              >
                {layout.minimized ? <ChevronDown /> : <Minus />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {layout.minimized
                ? t("reconstruction.restore")
                : t("reconstruction.minimize")}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t("reconstruction.close")}
                onClick={() => setOpen(false)}
              >
                <X />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("reconstruction.close")}</TooltipContent>
          </Tooltip>
        </header>

        {layout.minimized ? null : (
          <>
            <div className="shrink-0 px-2.5 pb-2 pt-1.5">
              <SegmentedControl
                label={t("reconstruction.tabs.label")}
                value={tab}
                onValueChange={(value) => setTab(value as Tab)}
                options={[
                  {
                    value: "reconstruct",
                    label: t("reconstruction.tabs.reconstruct"),
                  },
                  { value: "history", label: t("reconstruction.tabs.history") },
                  { value: "settings", label: t("reconstruction.tabs.settings") },
                ]}
              />
            </div>

            {tab === "reconstruct" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div
                  data-testid="reconstruction-scroll"
                  className="scrollbar-none min-h-0 flex-1 overflow-y-auto overscroll-contain"
                >
                  <div className="space-y-2.5 p-2.5">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <label
                          htmlFor="reconstruction-mode"
                          className="text-2xs font-medium text-muted-foreground"
                        >
                          {t("reconstruction.mode.label")}
                        </label>
                        <Select
                          value={layout.mode}
                          onValueChange={(value) =>
                            updateLayout({ mode: value as ReconstructionMode })
                          }
                        >
                          <SelectTrigger
                            id="reconstruction-mode"
                            className="h-control-xs flex-1 text-xs"
                            aria-label={t("reconstruction.mode.label")}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {RECONSTRUCTION_MODES.map((mode) => (
                              <SelectItem
                                key={mode}
                                value={mode}
                                className="text-xs"
                              >
                                {t(`reconstruction.mode.${mode}`)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <p className="text-2xs leading-relaxed text-muted-foreground">
                        {t(`reconstruction.mode.${layout.mode}Hint`)}
                      </p>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center gap-0.5">
                        <span className="flex-1 text-2xs font-medium text-muted-foreground">
                          {t("reconstruction.input")}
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
                          {t("reconstruction.characterCount", {
                            characters: characterCount.toLocaleString(locale),
                            limit: layout.characterLimit.toLocaleString(locale),
                          })}
                        </span>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              aria-label={t("reconstruction.useSelection")}
                              disabled={!bridge || streaming}
                              onClick={useSelection}
                            >
                              <TextCursorInput />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            {t("reconstruction.useSelection")}
                          </TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              aria-label={t("reconstruction.paste")}
                              disabled={streaming}
                              onClick={() => void pasteText()}
                            >
                              <ClipboardPaste />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{t("reconstruction.paste")}</TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              aria-label={t("reconstruction.clear")}
                              disabled={!sourceText || streaming}
                              onClick={() => {
                                setSourceText("");
                                resetResult();
                                acceptedFromRef.current = null;
                              }}
                            >
                              <Eraser />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{t("reconstruction.clear")}</TooltipContent>
                        </Tooltip>
                      </div>
                      <Textarea
                        value={sourceText}
                        onChange={(event) => setSourceText(event.target.value)}
                        placeholder={t("reconstruction.inputPlaceholder")}
                        aria-label={t("reconstruction.input")}
                        aria-invalid={blockedByLimit}
                        className={cn(
                          "min-h-24 resize-none bg-background/70 text-xs leading-relaxed",
                          overCharacterLimit
                            ? "border-warning/60"
                            : "border-border/70",
                        )}
                      />
                      {blockedByLimit ? (
                        <p
                          role="alert"
                          className="mt-1 text-2xs leading-relaxed text-warning"
                        >
                          {t("reconstruction.limitExceeded", {
                            characters: characterCount.toLocaleString(locale),
                            limit: layout.characterLimit.toLocaleString(locale),
                          })}
                        </p>
                      ) : overCharacterLimit && layout.allowChunking ? (
                        <p className="mt-1 text-2xs leading-relaxed text-muted-foreground">
                          {t("reconstruction.chunkingNotice", {
                            parts: chunkCount.toLocaleString(locale),
                          })}
                        </p>
                      ) : null}
                    </div>

                    <div>
                      <div className="mb-1 flex items-center gap-0.5">
                        <span className="flex-1 text-2xs font-medium text-muted-foreground">
                          {t("reconstruction.output")}
                        </span>
                        {meta?.source_verification ? (
                          <Badge
                            variant="secondary"
                            className="me-1 gap-1 text-2xs"
                          >
                            <ScanText className="size-2.5" />
                            {meta.source_page_number
                              ? t("reconstruction.verifySource.badgePage", {
                                  page: meta.source_page_number,
                                })
                              : t("reconstruction.verifySource.badge")}
                          </Badge>
                        ) : null}
                        {cacheMode ? (
                          <Badge
                            variant={cached ? "secondary" : "outline"}
                            className="me-1 gap-1 text-2xs"
                          >
                            <DatabaseZap className="size-2.5" />
                            {t(`reconstruction.cache.${cacheMode}`)}
                          </Badge>
                        ) : null}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant={compareOpen ? "secondary" : "ghost"}
                              size="icon-xs"
                              aria-label={
                                compareOpen
                                  ? t("reconstruction.hideComparison")
                                  : t("reconstruction.compare")
                              }
                              aria-pressed={compareOpen}
                              disabled={!hasOutput}
                              onClick={() => setCompareOpen((current) => !current)}
                            >
                              <FileDiff />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            {compareOpen
                              ? t("reconstruction.hideComparison")
                              : t("reconstruction.compare")}
                          </TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              aria-label={t("reconstruction.copy")}
                              disabled={!hasOutput}
                              onClick={() => void copyText(output)}
                            >
                              <Copy />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{t("reconstruction.copy")}</TooltipContent>
                        </Tooltip>
                      </div>
                      {compareOpen && hasOutput ? (
                        <div className="rounded-md border border-border/70 bg-muted/20 p-2">
                          <ProposalDiff
                            original={sourceText}
                            proposed={output}
                            originalLabel={t("reconstruction.originalLabel")}
                            proposedLabel={t("reconstruction.reconstructedLabel")}
                          />
                        </div>
                      ) : (
                        <Textarea
                          value={output}
                          readOnly
                          placeholder={t("reconstruction.outputPlaceholder")}
                          aria-label={t("reconstruction.output")}
                          className="min-h-24 resize-none border-border/70 bg-muted/30 text-xs leading-relaxed"
                        />
                      )}
                      {hasOutput ? (
                        <p className="mt-1 text-2xs leading-relaxed text-muted-foreground">
                          {t("reconstruction.uncertaintyHint")}
                        </p>
                      ) : null}
                    </div>

                    {hasOutput || acceptedFromRef.current !== null ? (
                      <div
                        role="group"
                        aria-label={t("reconstruction.resultActions")}
                        className="flex flex-wrap items-center gap-1 rounded-lg border border-border/60 bg-background/40 p-1.5"
                      >
                        {hasOutput ? (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-control-sm px-2 text-2xs"
                              onClick={acceptResult}
                            >
                              <Check className="size-3" />
                              {t("reconstruction.accept")}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-control-sm px-2 text-2xs"
                              onClick={() => void copyText(output)}
                            >
                              <Copy className="size-3" />
                              {t("reconstruction.copy")}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-control-sm px-2 text-2xs"
                              disabled={!canEditDocument}
                              onClick={insertResult}
                            >
                              <ArrowDownToLine className="size-3" />
                              {t("reconstruction.insert")}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-control-sm px-2 text-2xs"
                              disabled={!canEditDocument}
                              onClick={replaceSelection}
                            >
                              <TextCursorInput className="size-3" />
                              {t("reconstruction.replaceSelection")}
                            </Button>
                          </>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-control-sm px-2 text-2xs"
                          onClick={backToOriginal}
                        >
                          <RotateCcw className="size-3" />
                          {t("reconstruction.backToOriginal")}
                        </Button>
                      </div>
                    ) : null}

                    {streamError ? (
                      <div
                        role="alert"
                        className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 p-2"
                      >
                        <p className="text-2xs font-medium text-destructive">
                          {t("reconstruction.errorTitle")}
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
                          onClick={() => void runReconstruction()}
                        >
                          <RefreshCw className="size-3" />
                          {t("reconstruction.retry")}
                        </Button>
                      </div>
                    ) : null}

                    {stopped && !streaming ? (
                      <p role="status" className="text-2xs text-muted-foreground">
                        {t("reconstruction.stopped")}
                      </p>
                    ) : null}

                    {!taskStatus?.configured && !cached ? (
                      <p className="text-2xs leading-relaxed text-warning">
                        {t("reconstruction.noRoute")}
                      </p>
                    ) : null}

                    {providerLabel || contextCharacters > 0 ? (
                      <p className="truncate text-2xs text-muted-foreground/80">
                        {providerLabel}
                        {providerLabel && contextCharacters > 0 ? " · " : null}
                        {contextCharacters > 0
                          ? t("reconstruction.contextIncluded", {
                              characters:
                                contextCharacters.toLocaleString(locale),
                            })
                          : null}
                      </p>
                    ) : null}

                    {advancedOpen ? (
                      <div
                        id="reconstruction-advanced"
                        role="group"
                        aria-label={t("reconstruction.advanced")}
                        className="space-y-2.5 rounded-lg border border-border/60 bg-background/40 p-2.5"
                      >
                        <div>
                          <label
                            htmlFor="reconstruction-instructions"
                            className="mb-1 block text-2xs font-medium text-muted-foreground"
                          >
                            {t("reconstruction.instructions")}
                          </label>
                          <Textarea
                            id="reconstruction-instructions"
                            value={instructions}
                            maxLength={500}
                            rows={2}
                            onChange={(event) => setInstructions(event.target.value)}
                            placeholder={t("reconstruction.instructionsPlaceholder")}
                            className="resize-none text-xs"
                          />
                          <p className="mt-1 text-2xs text-muted-foreground">
                            {t("reconstruction.instructionsHint")}
                          </p>
                        </div>
                        <label className="flex items-start gap-2">
                          <Switch
                            checked={layout.contextEnabled}
                            onChange={(event) =>
                              updateLayout({ contextEnabled: event.target.checked })
                            }
                            aria-label={t("reconstruction.context.label")}
                            className="mt-0.5"
                          />
                          <span>
                            <span className="block text-2xs font-medium">
                              {t("reconstruction.context.label")}
                            </span>
                            <span className="block text-2xs leading-relaxed text-muted-foreground">
                              {t("reconstruction.context.hint")}
                            </span>
                          </span>
                        </label>
                        <div>
                          <label className="flex items-start gap-2">
                            <Switch
                              checked={layout.verifySource}
                              onChange={(event) =>
                                updateLayout({ verifySource: event.target.checked })
                              }
                              aria-label={t("reconstruction.verifySource.label")}
                              className="mt-0.5"
                            />
                            <span>
                              <span className="block text-2xs font-medium">
                                {t("reconstruction.verifySource.label")}
                              </span>
                              <span className="block text-2xs leading-relaxed text-muted-foreground">
                                {t("reconstruction.verifySource.hint")}
                              </span>
                            </span>
                          </label>
                          {layout.verifySource && activePage ? (
                            <p className="mt-1.5 ps-11 text-2xs leading-relaxed text-muted-foreground">
                              {t("reconstruction.verifySource.page", {
                                page: activePage.pageNumber,
                              })}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="shrink-0 border-t border-border/60 px-2.5 py-2">
                  {sourceVerificationWarning ? (
                    <p
                      role="alert"
                      className="mb-1.5 text-2xs leading-relaxed text-warning"
                    >
                      {sourceVerificationWarning}
                    </p>
                  ) : null}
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
                      {t("reconstruction.advanced")}
                    </Button>
                    <div className="ml-auto flex items-center gap-1">
                      {cached && !streaming ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-control-sm px-2 text-2xs"
                          disabled={sourceVerificationBlocked}
                          onClick={() =>
                            void runReconstruction({ bypassCache: true })
                          }
                        >
                          <Sparkles className="size-3" />
                          {t("reconstruction.retryReal")}
                        </Button>
                      ) : null}
                      {streaming ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={stopReconstruction}
                        >
                          <Square className="size-3 fill-current" />
                          {t("reconstruction.stop")}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          disabled={
                            !sourceText.trim() ||
                            blockedByLimit ||
                            sourceVerificationBlocked
                          }
                          onClick={() => void runReconstruction()}
                        >
                          <WandSparkles className="size-3.5" />
                          {t("reconstruction.reconstruct")}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : tab === "history" ? (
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
                      placeholder={t("reconstruction.history.search")}
                      aria-label={t("reconstruction.history.search")}
                      className="h-control-sm pl-7 text-xs"
                    />
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t("reconstruction.history.clearAll")}
                        disabled={
                          historyEntries.length === 0 || clearHistory.isPending
                        }
                        onClick={() => void clearSavedHistory()}
                      >
                        <Trash2 />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {t("reconstruction.history.clearAll")}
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
                        {t("reconstruction.history.loadFailed")}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void historyQueryResult.refetch()}
                      >
                        <RefreshCw />
                        {t("reconstruction.history.retry")}
                      </Button>
                    </div>
                  ) : historyEntries.length === 0 ? (
                    <div className="space-y-1 px-2 py-8 text-center">
                      <p className="text-sm font-medium">
                        {historyQuery
                          ? t("reconstruction.history.emptySearch")
                          : t("reconstruction.history.empty")}
                      </p>
                      {historyQuery ? null : (
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {t("reconstruction.history.emptyBody")}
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
                              title={t("reconstruction.history.reuse")}
                            >
                              <span className="block truncate text-xs font-medium">
                                {entry.source_text}
                              </span>
                              <span className="mt-0.5 block truncate text-2xs text-muted-foreground">
                                {entry.reconstructed_text}
                              </span>
                              <span className="mt-0.5 block truncate text-2xs text-muted-foreground/80">
                                {t(`reconstruction.mode.${entry.mode}`)}
                                {" · "}
                                {formatRelativeDate(entry.created_at, locale)}
                              </span>
                            </button>
                            <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                aria-label={t("reconstruction.copy")}
                                onClick={() =>
                                  void copyText(entry.reconstructed_text)
                                }
                              >
                                <Copy />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                aria-label={t("reconstruction.history.delete")}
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
            ) : (
              <div
                data-testid="reconstruction-settings"
                className="scrollbar-none min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5"
              >
                <div>
                  <h3 className="text-xs font-semibold">
                    {t("reconstruction.settings.title")}
                  </h3>
                  <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
                    {t("reconstruction.settings.description")}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="reconstruction-character-limit"
                    className="mb-1 block text-2xs font-medium text-muted-foreground"
                  >
                    {t("reconstruction.characterLimit")}
                  </label>
                  <Input
                    id="reconstruction-character-limit"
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
                    aria-label={t("reconstruction.characterLimit")}
                    className="h-control-sm text-xs"
                  />
                  <p className="mt-1 text-2xs text-muted-foreground">
                    {t("reconstruction.characterLimitHint", {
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
                    aria-label={t("reconstruction.allowChunking")}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block text-2xs font-medium">
                      {t("reconstruction.allowChunking")}
                    </span>
                    <span className="block text-2xs leading-relaxed text-muted-foreground">
                      {t("reconstruction.allowChunkingHint")}
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2">
                  <Switch
                    checked={layout.allowSimilar}
                    onChange={(event) =>
                      updateLayout({ allowSimilar: event.target.checked })
                    }
                    aria-label={t("reconstruction.cache.allowSimilar")}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block text-2xs font-medium">
                      {t("reconstruction.cache.allowSimilar")}
                    </span>
                    <span className="block text-2xs leading-relaxed text-muted-foreground">
                      {t("reconstruction.cache.allowSimilarHint")}
                    </span>
                  </span>
                </label>

                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
                  <span className="text-2xs text-muted-foreground">
                    {t("reconstruction.cache.stats", {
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
                      (cacheQuery.data?.entries ?? 0) === 0 || clearCache.isPending
                    }
                    onClick={() => void clearSavedCache()}
                  >
                    <Trash2 className="size-3" />
                    {t("reconstruction.cache.clear")}
                  </Button>
                </div>

                <p className="border-t border-border/60 pt-2 text-2xs leading-relaxed text-muted-foreground">
                  {t("reconstruction.settings.safety")}
                </p>
              </div>
            )}

            {!layout.minimized ? (
              <div
                role="separator"
                aria-label={t("reconstruction.resize")}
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
