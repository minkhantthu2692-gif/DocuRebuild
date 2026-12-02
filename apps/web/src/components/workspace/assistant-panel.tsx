import { useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  DatabaseZap,
  FileText,
  MessageSquarePlus,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import type {
  AiTaskStatus,
  AssistantAttachment,
  AssistantLanguage,
  AssistantMessage,
  AssistantSession,
  AssistantSessionsResponse,
  AssistantStreamDone,
  AssistantStreamError,
  AssistantStreamEvent,
} from "@docurebuild/shared-types";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input, Textarea } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  assistantMessagesKey,
  assistantSessionsKey,
  useAssistantCache,
  useAssistantMessages,
  useAssistantSessions,
  useClearAssistantCache,
  useCreateAssistantSession,
  useDeleteAssistantSession,
  useRenameAssistantSession,
} from "@/hooks/use-assistant";
import { useAiConnections, useAiTasks, useAllAiModels } from "@/hooks/use-ai";
import { useApiErrorMessage } from "@/hooks/use-api-error";
import { useDocument } from "@/hooks/use-document";
import { ApiError, api } from "@/lib/api";
import {
  ASSISTANT_MAX_WIDTH,
  ASSISTANT_MIN_WIDTH,
  clampAssistantWidth,
  readAssistantLayout,
  readAssistantModel,
  readAssistantSession,
  writeAssistantLayout,
  writeAssistantModel,
  writeAssistantSession,
  type AssistantLayout,
} from "@/lib/assistant-layout";
import { readAssistantEvents } from "@/lib/assistant-stream";
import { formatFileSize, formatRelativeDate, resolveLocale } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAssistantPanel } from "./assistant-context";
import { usePaidAiGuard } from "./paid-ai-confirm-dialog";

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ACCEPTED_FILES =
  ".pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.log,.xml,.yaml,.yml,.html,.htm,.py,.js,.jsx,.ts,.tsx,.css,.sql,.tex,.ini,.cfg,.conf,.rst,.rtf,.srt,.vtt,.svg";

type AssistantTab = "chat" | "history" | "prompts";

interface Draft {
  content: string;
  text: string;
  cached: boolean;
}

interface LastRequest {
  content: string;
  attachments: AssistantAttachment[];
  includeDocument: boolean;
}

function adoptSession(
  queryClient: ReturnType<typeof useQueryClient>,
  projectId: string,
  session: AssistantSession,
) {
  const key = assistantSessionsKey(projectId);
  queryClient.setQueryData<AssistantSessionsResponse>(key, (current) => {
    const existing = current?.sessions ?? [];
    if (existing.some((entry) => entry.id === session.id)) {
      return current ?? { sessions: [] };
    }
    return { sessions: [session, ...existing] };
  });
}

interface StreamState {
  user: AssistantMessage | null;
  done: AssistantStreamDone | null;
  error: AssistantStreamError | null;
}

const PROMPT_IDS = [
  "explain",
  "solve",
  "document",
  "summarize",
  "technical",
  "equations",
] as const;

function splitModelValue(value: string): { connectionId: string; modelId: string } {
  const index = value.indexOf(":");
  if (index < 0) return { connectionId: "", modelId: value };
  return {
    connectionId: value.slice(0, index),
    modelId: value.slice(index + 1),
  };
}

export function AssistantPanel({ projectId }: { projectId: string }) {
  const { t, i18n } = useTranslation("workspace");
  const { t: tCommon } = useTranslation("common");
  const errorMessage = useApiErrorMessage();
  const locale = resolveLocale(i18n.resolvedLanguage);
  const { setOpen } = useAssistantPanel();
  const queryClient = useQueryClient();
  const { requestApproval, paidDialog } = usePaidAiGuard();

  const [layout, setLayout] = useState<AssistantLayout>(() => readAssistantLayout());
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const [tab, setTab] = useState<AssistantTab>("chat");
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() =>
    readAssistantSession(projectId),
  );
  const [composer, setComposer] = useState("");
  const [attachments, setAttachments] = useState<AssistantAttachment[]>([]);
  const [includeDocument, setIncludeDocument] = useState(false);
  const [modelValue, setModelValue] = useState(() => readAssistantModel() ?? "");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [streamError, setStreamError] = useState<{ code: string; message: string } | null>(null);
  const [stopped, setStopped] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const lastRequestRef = useRef<LastRequest | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // The panel is only mounted while open, so its queries always run.
  const sessionsQuery = useAssistantSessions(projectId);
  const sessions = useMemo(
    () => sessionsQuery.data?.sessions ?? [],
    [sessionsQuery.data],
  );
  const messagesQuery = useAssistantMessages(projectId, activeSessionId);
  const messages = messagesQuery.data?.messages ?? [];

  const documentQuery = useDocument(projectId);
  const modelsQuery = useAllAiModels({ capability: "text", availableOnly: true });
  const connectionsQuery = useAiConnections();
  const tasksQuery = useAiTasks();
  const cacheQuery = useAssistantCache(projectId);

  const createSession = useCreateAssistantSession(projectId);
  const renameSession = useRenameAssistantSession(projectId);
  const deleteSession = useDeleteAssistantSession(projectId);
  const clearCache = useClearAssistantCache(projectId);

  const models = modelsQuery.data ?? [];
  const connections = useMemo(
    () => connectionsQuery.data?.connections ?? [],
    [connectionsQuery.data],
  );
  const connectionNames = useMemo(
    () => new Map(connections.map((connection) => [connection.id, connection.name])),
    [connections],
  );
  const taskStatus = tasksQuery.data?.tasks.assistant_chat;
  const modelDefaultsToTask = Boolean(taskStatus?.connection_id && taskStatus.model_id);

  const defaultModelValue = modelDefaultsToTask
    ? `${taskStatus?.connection_id}:${taskStatus?.model_id}`
    : models[0]
      ? `${models[0].connection_id}:${models[0].model_id}`
      : "";
  const selectedModelValue =
    modelValue && models.some((model) => `${model.connection_id}:${model.model_id}` === modelValue)
      ? modelValue
      : defaultModelValue;
  const selectedModel =
    models.find(
      (model) =>
        `${model.connection_id}:${model.model_id}` === selectedModelValue,
    ) ?? null;
  const selectedConnection = connections.find(
    (connection) => connection.id === selectedModel?.connection_id,
  );
  const language: AssistantLanguage =
    layout.language ?? (i18n.resolvedLanguage === "my" ? "my" : "en");
  const activeSession = sessions.find((session) => session.id === activeSessionId) ?? null;

  useEffect(() => {
    setActiveSessionId(readAssistantSession(projectId));
    setComposer("");
    setAttachments([]);
    setIncludeDocument(false);
    setDraft(null);
    setStreamError(null);
    setStopped(false);
    setTab("chat");
    abortRef.current?.abort();
  }, [projectId]);

  useEffect(() => {
    if (activeSessionId && sessions.some((session) => session.id === activeSessionId)) {
      return;
    }
    const stored = readAssistantSession(projectId);
    const candidate =
      stored && sessions.some((session) => session.id === stored)
        ? stored
        : (sessions[0]?.id ?? null);
    setActiveSessionId(candidate);
    writeAssistantSession(projectId, candidate);
  }, [projectId, sessions, activeSessionId]);

  useEffect(() => {
    if (!activeSession) return;
    if (activeSession.connection_id && activeSession.model_id) {
      setModelValue(`${activeSession.connection_id}:${activeSession.model_id}`);
    }
  }, [activeSession?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length, draft?.text, streamError]);

  // Closing the panel stops an in-flight reply; the backend keeps the user turn
  // and discards the partial answer, so Retry can reuse it.
  useEffect(() => () => abortRef.current?.abort(), []);

  const updateLayout = (patch: Partial<AssistantLayout>) => {
    setLayout((current) => {
      const next = { ...current, ...patch };
      writeAssistantLayout(next);
      return next;
    });
  };

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = layoutRef.current.width;
    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    let latest = startWidth;

    const move = (moveEvent: PointerEvent) => {
      latest = clampAssistantWidth(startWidth - (moveEvent.clientX - startX));
      setLayout((current) => ({ ...current, width: latest }));
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
      writeAssistantLayout({ ...layoutRef.current, width: latest });
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
  };

  const selectSession = (sessionId: string) => {
    if (streaming) return;
    setActiveSessionId(sessionId);
    writeAssistantSession(projectId, sessionId);
    setDraft(null);
    setStreamError(null);
    setStopped(false);
    setTab("chat");
  };

  const startNewChat = async () => {
    if (streaming) return;
    if (activeSession && activeSession.message_count === 0) {
      setTab("chat");
      composerRef.current?.focus();
      return;
    }
    try {
      const created = await createSession.mutateAsync(language);
      adoptSession(queryClient, projectId, created);
      setActiveSessionId(created.id);
      writeAssistantSession(projectId, created.id);
      setDraft(null);
      setStreamError(null);
      setStopped(false);
      setTab("chat");
      toast.success(t("assistant.newChatCreated"));
      composerRef.current?.focus();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const copyText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("assistant.actions.copied"));
    } catch {
      toast.error(t("assistant.copyFailed"));
    }
  };

  const appendAssistantMessage = (
    sessionId: string,
    user: AssistantMessage | null,
    assistant: AssistantMessage | undefined,
  ) => {
    const key = assistantMessagesKey(projectId, sessionId);
    queryClient.setQueryData<{ messages: AssistantMessage[] }>(key, (current) => {
      const next = [...(current?.messages ?? [])];
      if (user && !next.some((message) => message.id === user.id)) next.push(user);
      if (assistant && !next.some((message) => message.id === assistant.id)) {
        next.push(assistant);
      }
      return { messages: next };
    });
  };

  const sendMessage = async (options: {
    content: string;
    attachments?: AssistantAttachment[];
    includeDocument?: boolean;
    regenerate?: boolean;
    bypassCache?: boolean;
    confirmPaid?: boolean;
    clearComposer?: boolean;
  }) => {
    const content = options.content.trim();
    if (!content || streaming) return;
    const requestAttachments =
      options.attachments ?? (options.regenerate ? [] : attachments);
    const requestDocument =
      options.includeDocument ?? (options.regenerate ? false : includeDocument);

    const approvalStatus: AiTaskStatus | undefined = selectedConnection
      ? {
          configured: true,
          connection_id: selectedConnection.id,
          connection_name: selectedConnection.name,
          base_url: selectedConnection.base_url,
          model_id: selectedModel?.model_id ?? null,
          model_display_name: selectedModel?.display_name ?? null,
          cost_class: selectedConnection.cost_class,
          warnings: [],
        }
      : taskStatus;
    const requiresPaid =
      selectedConnection?.cost_class === "paid" || taskStatus?.cost_class === "paid";
    const approved = options.confirmPaid
      ? true
      : await requestApproval(approvalStatus);
    if (!approved) return;

    let sessionId = activeSessionId;
    if (!sessionId) {
      try {
        const created = await createSession.mutateAsync(language);
        sessionId = created.id;
        adoptSession(queryClient, projectId, created);
        setActiveSessionId(created.id);
        writeAssistantSession(projectId, created.id);
      } catch (error) {
        toast.error(errorMessage(error));
        return;
      }
    }

    if (options.regenerate) {
      const key = assistantMessagesKey(projectId, sessionId);
      queryClient.setQueryData<{ messages: AssistantMessage[] }>(key, (current) => {
        const existing = current?.messages ?? [];
        const last = existing[existing.length - 1];
        if (last?.role === "assistant") return { messages: existing.slice(0, -1) };
        return current ?? { messages: [] };
      });
    }

    lastRequestRef.current = {
      content,
      attachments: requestAttachments,
      includeDocument: requestDocument,
    };
    setStreaming(true);
    setStreamError(null);
    setStopped(false);
    setDraft({ content, text: "", cached: false });
    if (options.clearComposer) {
      setComposer("");
      setAttachments([]);
      setIncludeDocument(false);
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const state: StreamState = { user: null, done: null, error: null };
    const documentText = requestDocument
      ? (documentQuery.data?.plain_text ?? "").slice(0, 12_000)
      : null;
    const modelParts = splitModelValue(selectedModelValue);

    try {
      const response = await api.streamAssistantMessage(
        projectId,
        sessionId,
        {
          content,
          language,
          connection_id: modelParts.connectionId || null,
          model_id: modelParts.modelId || null,
          attachments: requestAttachments.map((item) => ({
            name: item.name,
            size: item.size,
            text: item.text,
          })),
          document_text: documentText,
          bypass_cache: options.bypassCache ?? false,
          regenerate: options.regenerate ?? false,
          allow_ai_match: layout.smartMatch,
          confirm_paid: requiresPaid && approved,
        },
        controller.signal,
      );

      await readAssistantEvents(
        response,
        (event: AssistantStreamEvent) => {
          if (event.type === "meta") {
            if (event.user_message) state.user = event.user_message;
            setDraft((current) =>
              current ? { ...current, cached: event.cached } : current,
            );
          } else if (event.type === "delta") {
            setDraft((current) =>
              current ? { ...current, text: current.text + event.text } : current,
            );
          } else if (event.type === "done") {
            state.done = event;
            if (event.message) {
              appendAssistantMessage(sessionId, state.user, event.message);
            }
            setDraft(null);
            void queryClient.invalidateQueries({
              queryKey: assistantSessionsKey(projectId),
            });
            void queryClient.invalidateQueries({ queryKey: ["assistant", "cache", projectId] });
          } else if (event.type === "error") {
            state.error = event;
          }
        },
        controller.signal,
      );

      if (state.error) {
        setDraft(null);
        setStreamError({ code: state.error.code, message: state.error.message });
        await queryClient.invalidateQueries({
          queryKey: assistantMessagesKey(projectId, sessionId),
        });
        void queryClient.invalidateQueries({
          queryKey: assistantSessionsKey(projectId),
        });
      } else if (!state.done && !controller.signal.aborted) {
        setDraft(null);
        setStreamError({
          code: "assistant_failed",
          message: t("assistant.errorTitle"),
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setStopped(true);
      } else {
        setStreamError({
          code: error instanceof ApiError ? error.code : "assistant_failed",
          message: errorMessage(error),
        });
      }
      setDraft(null);
      await queryClient.invalidateQueries({
        queryKey: assistantMessagesKey(projectId, sessionId),
      });
      void queryClient.invalidateQueries({ queryKey: assistantSessionsKey(projectId) });
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    setStopped(true);
    setDraft(null);
    setStreaming(false);
  };

  const regenerateLast = async (bypassCache = true) => {
    const lastUser = [...messages].reverse().find((message) => message.role === "user");
    if (!lastUser) return;
    await sendMessage({
      content: lastUser.content,
      regenerate: true,
      bypassCache,
    });
  };

  const retryCachedMessage = async (message: AssistantMessage) => {
    const index = messages.findIndex((entry) => entry.id === message.id);
    const lastUser = [...messages.slice(0, index)]
      .reverse()
      .find((entry) => entry.role === "user");
    if (!lastUser) return;
    await sendMessage({
      content: lastUser.content,
      regenerate: true,
      bypassCache: true,
    });
  };

  const retryLastRequest = async () => {
    const last = lastRequestRef.current;
    if (!last) return;
    await sendMessage({
      content: last.content,
      attachments: last.attachments,
      includeDocument: last.includeDocument,
    });
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files);
    if (attachments.length + incoming.length > MAX_ATTACHMENTS) {
      toast.error(t("assistant.attachments.tooMany", { count: MAX_ATTACHMENTS }));
      return;
    }
    for (const file of incoming) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        toast.error(t("assistant.attachments.tooLarge", { name: file.name }));
        continue;
      }
      setUploading((count) => count + 1);
      try {
        const result = await api.uploadAssistantAttachment(projectId, file);
        setAttachments((current) => [...current, result].slice(0, MAX_ATTACHMENTS));
      } catch (error) {
        toast.error(
          error instanceof ApiError && error.message
            ? error.message
            : errorMessage(error),
        );
      } finally {
        setUploading((count) => Math.max(0, count - 1));
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const applyPrompt = (promptId: (typeof PROMPT_IDS)[number]) => {
    setComposer(t(`assistant.prompts.${promptId}Text`));
    setIncludeDocument(promptId === "document");
    setTab("chat");
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  const submitRename = async (sessionId: string) => {
    const title = renameValue.trim();
    if (!title) {
      setRenamingId(null);
      return;
    }
    try {
      await renameSession.mutateAsync({ sessionId, title });
      toast.success(t("assistant.chatRenamed"));
      setRenamingId(null);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const removeSession = async (sessionId: string) => {
    try {
      await deleteSession.mutateAsync(sessionId);
      if (activeSessionId === sessionId) {
        const next = sessions.find((session) => session.id !== sessionId)?.id ?? null;
        setActiveSessionId(next);
        writeAssistantSession(projectId, next);
      }
      toast.success(t("assistant.chatDeleted"));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const clearSavedAnswers = async () => {
    try {
      const result = await clearCache.mutateAsync();
      toast.success(t("assistant.cache.cleared", { count: result.deleted }));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    void sendMessage({ content: composer, clearComposer: true });
  };

  const lastAssistantId = [...messages]
    .reverse()
    .find((message) => message.role === "assistant")?.id;

  const showDraftUser =
    draft !== null &&
    !(
      messages.length > 0 &&
      messages[messages.length - 1].role === "user" &&
      messages[messages.length - 1].content === draft.content
    );

  const noModels = !modelsQuery.isLoading && models.length === 0;

  return (
    <>
      <aside
        aria-label={t("assistant.title")}
        data-testid="assistant-panel"
        className="relative flex h-full min-h-0 shrink-0 flex-col border-l border-border/70 bg-card/70 glass-blur"
        style={{ width: layout.width, maxWidth: "50vw" }}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t("assistant.resize")}
          aria-valuemin={ASSISTANT_MIN_WIDTH}
          aria-valuemax={ASSISTANT_MAX_WIDTH}
          aria-valuenow={layout.width}
          tabIndex={0}
          onPointerDown={startResize}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              updateLayout({ width: layout.width + 16 });
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              updateLayout({ width: layout.width - 16 });
            } else if (event.key === "Home") {
              event.preventDefault();
              updateLayout({ width: ASSISTANT_MAX_WIDTH });
            } else if (event.key === "End") {
              event.preventDefault();
              updateLayout({ width: ASSISTANT_MIN_WIDTH });
            }
          }}
          className="group absolute inset-y-0 -left-1 z-10 flex w-2 cursor-col-resize touch-none items-center justify-center bg-transparent focus-visible:outline-none"
        >
          <span className="h-10 w-0.5 rounded-pill bg-border/0 transition-colors group-hover:bg-primary/50 group-focus-visible:bg-primary/60" />
        </div>

        <header className="shrink-0 border-b border-border/60">
          <div className="flex h-panel items-center gap-2 px-3">
            <div className="flex size-6 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Sparkles className="size-3.5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-xs font-semibold leading-tight">
                {t("assistant.title")}
              </h2>
              <p className="truncate text-2xs leading-tight text-muted-foreground">
                {t("assistant.subtitle")}
              </p>
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("assistant.newChat")}
                  onClick={() => void startNewChat()}
                  disabled={streaming}
                >
                  <MessageSquarePlus />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("assistant.newChat")}</TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("assistant.settings")}
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>{t("assistant.cache.menuLabel", {
                  count: cacheQuery.data?.entries ?? 0,
                })}</DropdownMenuLabel>
                <DropdownMenuItem
                  onSelect={() => updateLayout({ smartMatch: !layout.smartMatch })}
                >
                  {layout.smartMatch ? <Check /> : <span className="size-icon-sm" />}
                  <span>{t("assistant.cache.smartMatch")}</span>
                </DropdownMenuItem>
                <DropdownMenuLabel className="whitespace-normal text-2xs font-normal leading-relaxed text-muted-foreground">
                  {t("assistant.cache.smartMatchHint")}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  destructive
                  disabled={(cacheQuery.data?.entries ?? 0) === 0 || clearCache.isPending}
                  onSelect={() => void clearSavedAnswers()}
                >
                  <Trash2 />
                  <span>{t("assistant.cache.clear")}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("assistant.close")}
                  onClick={() => setOpen(false)}
                >
                  <X />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("assistant.close")}</TooltipContent>
            </Tooltip>
          </div>

          <div className="px-2.5 pb-2">
            <SegmentedControl
              label={t("assistant.tabs.label")}
              value={tab}
              onValueChange={(value) => setTab(value as AssistantTab)}
              options={[
                { value: "chat", label: t("assistant.tabs.chat") },
                { value: "history", label: t("assistant.tabs.history") },
                { value: "prompts", label: t("assistant.tabs.prompts") },
              ]}
            />
          </div>
        </header>

        {tab === "chat" ? (
          <>
            <div className="shrink-0 space-y-2 border-b border-border/60 px-3 py-2">
              <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                <div className="min-w-0">
                  <label
                    htmlFor="assistant-model"
                    className="mb-1 block text-2xs font-medium text-muted-foreground"
                  >
                    {t("assistant.model.label")}
                  </label>
                  <Select
                    value={selectedModelValue || undefined}
                    disabled={noModels || modelsQuery.isLoading}
                    onValueChange={(value) => {
                      setModelValue(value);
                      writeAssistantModel(value);
                    }}
                  >
                    <SelectTrigger
                      id="assistant-model"
                      className="h-control-sm text-xs"
                      aria-label={t("assistant.model.label")}
                    >
                      <SelectValue placeholder={t("assistant.model.placeholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      {models.map((model) => (
                        <SelectItem
                          key={`${model.connection_id}:${model.model_id}`}
                          value={`${model.connection_id}:${model.model_id}`}
                          className="text-xs"
                        >
                          {model.display_name || model.model_id}
                          <span className="ms-1.5 text-2xs text-muted-foreground">
                            {connectionNames.get(model.connection_id) ?? ""}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="w-36">
                  <span className="mb-1 block text-2xs font-medium text-muted-foreground">
                    {t("assistant.language.label")}
                  </span>
                  <SegmentedControl
                    label={t("assistant.language.label")}
                    value={language}
                    onValueChange={(value) =>
                      updateLayout({ language: value as AssistantLanguage })
                    }
                    options={[
                      { value: "en", label: t("assistant.language.english") },
                      { value: "my", label: t("assistant.language.burmese") },
                    ]}
                    className="rounded-md"
                  />
                </div>
              </div>
              {noModels ? (
                <p className="text-2xs leading-relaxed text-warning">
                  {t("assistant.model.empty")} {t("assistant.model.emptyHint")}
                </p>
              ) : (
                <p className="text-2xs leading-relaxed text-muted-foreground">
                  {t("assistant.language.hint")}
                </p>
              )}
            </div>

            <div
              ref={scrollRef}
              className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3"
            >
              {messagesQuery.isError ? (
                <div
                  role="alert"
                  className="space-y-1.5 rounded-lg border border-destructive/30 bg-destructive/5 p-2.5"
                >
                  <p className="text-xs text-muted-foreground">
                    {t("assistant.loadFailed")}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void messagesQuery.refetch()}
                  >
                    <RefreshCw />
                    {t("assistant.retryLoad")}
                  </Button>
                </div>
              ) : null}

              {messagesQuery.isLoading && messages.length === 0 ? (
                <div className="flex justify-center py-6">
                  <Spinner className="text-muted-foreground" />
                </div>
              ) : null}

              {!messagesQuery.isLoading && messages.length === 0 && !draft ? (
                <div className="space-y-2 rounded-lg border border-border/60 bg-background/40 p-3">
                  <Sparkles className="size-4 text-primary" aria-hidden="true" />
                  <p className="text-sm font-medium">{t("assistant.emptyTitle")}</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t("assistant.emptyBody")}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-1"
                    onClick={() => applyPrompt("document")}
                  >
                    <FileText />
                    {t("assistant.prompts.document")}
                  </Button>
                </div>
              ) : null}

              {messages.map((message) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  locale={locale}
                  onCopy={() => void copyText(message.content)}
                  onRetry={
                    message.role === "assistant" && message.id === lastAssistantId
                      ? () => void regenerateLast(false)
                      : undefined
                  }
                  onRegenerate={
                    message.role === "assistant" && message.id === lastAssistantId
                      ? () => void regenerateLast(true)
                      : undefined
                  }
                  onRetryReal={
                    message.cached ? () => void retryCachedMessage(message) : undefined
                  }
                  streaming={streaming}
                />
              ))}

              {showDraftUser && draft ? (
                <div className="flex justify-end">
                  <div className="max-w-[90%] rounded-lg bg-primary/10 px-3 py-2 text-sm whitespace-pre-wrap break-words">
                    {draft.content}
                  </div>
                </div>
              ) : null}

              {draft ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    {draft.text ? null : <Spinner className="size-3.5 text-muted-foreground" />}
                    {draft.cached ? (
                      <Badge variant="secondary" className="gap-1">
                        <DatabaseZap className="size-3" />
                        {t("assistant.cache.badge")}
                      </Badge>
                    ) : null}
                  </div>
                  {draft.text ? (
                    <div className="whitespace-pre-wrap break-words rounded-lg bg-muted/40 px-3 py-2 text-sm leading-relaxed">
                      {draft.text}
                      {streaming ? (
                        <span className="ms-0.5 inline-block h-3.5 w-1 animate-pulse bg-primary/70 align-middle" />
                      ) : null}
                    </div>
                  ) : (
                    <p role="status" className="text-xs text-muted-foreground">
                      {t("assistant.thinking")}
                    </p>
                  )}
                </div>
              ) : null}

              {streamError ? (
                <div
                  role="alert"
                  className="space-y-1.5 rounded-lg border border-destructive/30 bg-destructive/5 p-2.5"
                >
                  <p className="text-xs font-medium text-destructive">
                    {t("assistant.errorTitle")}
                  </p>
                  <p className="text-2xs leading-relaxed text-muted-foreground">
                    {errorMessage(new ApiError(streamError.code, streamError.message, 200))}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={streaming}
                    onClick={() => void retryLastRequest()}
                  >
                    <RefreshCw />
                    {t("assistant.retry")}
                  </Button>
                </div>
              ) : null}

              {stopped && !draft ? (
                <div role="status" className="flex items-center gap-2 text-2xs text-muted-foreground">
                  <span>{t("assistant.stopped")}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-2xs"
                    onClick={() => void retryLastRequest()}
                  >
                    <RefreshCw className="size-3" />
                    {t("assistant.retry")}
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="shrink-0 border-t border-border/60 px-3 py-2.5">
              {attachments.length > 0 || uploading > 0 ? (
                <div className="mb-1.5 flex flex-wrap gap-1">
                  {attachments.map((item) => (
                    <span
                      key={`${item.name}-${item.size}`}
                      className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/70 bg-background/60 px-1.5 py-1 text-2xs"
                    >
                      <Paperclip className="size-3 shrink-0 text-muted-foreground" />
                      <span className="truncate">{item.name}</span>
                      <span className="shrink-0 text-muted-foreground">
                        {formatFileSize(item.size, locale)}
                      </span>
                      {item.truncated ? (
                        <span className="shrink-0 text-warning" title={t("assistant.attachmentTruncated")}>
                          ·
                        </span>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="size-4"
                        aria-label={t("assistant.removeAttachment", { name: item.name })}
                        onClick={() =>
                          setAttachments((current) =>
                            current.filter((entry) => entry !== item),
                          )
                        }
                      >
                        <X className="size-3" />
                      </Button>
                    </span>
                  ))}
                  {uploading > 0 ? (
                    <span className="inline-flex items-center gap-1 text-2xs text-muted-foreground">
                      <Spinner className="size-3" />
                      {t("assistant.uploading")}
                    </span>
                  ) : null}
                </div>
              ) : null}

              {includeDocument ? (
                <div className="mb-1.5 flex items-center gap-1 rounded-md border border-primary/25 bg-primary/5 px-2 py-1 text-2xs">
                  <FileText className="size-3 text-primary" />
                  <span className="min-w-0 flex-1 truncate">
                    {t("assistant.documentIncluded")}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="size-4"
                    aria-label={t("assistant.documentRemove")}
                    onClick={() => setIncludeDocument(false)}
                  >
                    <X className="size-3" />
                  </Button>
                </div>
              ) : null}

              <Textarea
                ref={composerRef}
                value={composer}
                rows={3}
                onChange={(event) => setComposer(event.target.value)}
                onKeyDown={handleComposerKeyDown}
                placeholder={t("assistant.composerPlaceholder")}
                aria-label={t("assistant.composerLabel")}
                className="min-h-[4.25rem] resize-none border-border/70 bg-background/70 text-sm leading-relaxed"
              />

              <div className="mt-1.5 flex items-center gap-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_FILES}
                  className="hidden"
                  onChange={(event) => void handleFiles(event.target.files)}
                />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("assistant.attach")}
                      disabled={streaming || attachments.length >= MAX_ATTACHMENTS}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Paperclip />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("assistant.attach")}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant={includeDocument ? "secondary" : "ghost"}
                      size="icon-xs"
                      aria-label={t("assistant.includeDocument")}
                      aria-pressed={includeDocument}
                      disabled={streaming}
                      onClick={() => setIncludeDocument((current) => !current)}
                    >
                      <FileText />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("assistant.includeDocument")}</TooltipContent>
                </Tooltip>
                <div className="ml-auto flex items-center gap-1">
                  {streaming ? (
                    <Button variant="outline" size="sm" onClick={stopStreaming}>
                      <Square className="fill-current" />
                      {t("assistant.stop")}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={!composer.trim() || noModels || uploading > 0}
                      onClick={() =>
                        void sendMessage({ content: composer, clearComposer: true })
                      }
                    >
                      {t("assistant.send")}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : null}

        {tab === "history" ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <h3 className="text-xs font-semibold">{t("assistant.history.title")}</h3>
              <Button variant="outline" size="sm" onClick={() => void startNewChat()}>
                <Plus />
                {t("assistant.newChat")}
              </Button>
            </div>
            {sessionsQuery.isError ? (
              <div role="alert" className="space-y-2 px-2 py-6 text-center">
                <p className="text-xs text-muted-foreground">
                  {t("assistant.loadFailed")}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void sessionsQuery.refetch()}
                >
                  <RefreshCw />
                  {t("assistant.retryLoad")}
                </Button>
              </div>
            ) : sessionsQuery.isLoading ? (
              <div className="flex justify-center py-8">
                <Spinner className="text-muted-foreground" />
              </div>
            ) : sessions.length === 0 ? (
              <div className="space-y-1 px-2 py-8 text-center">
                <p className="text-sm font-medium">{t("assistant.history.empty")}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t("assistant.history.emptyBody")}
                </p>
              </div>
            ) : (
              <ul className="space-y-0.5">
                {sessions.map((session) => (
                  <li key={session.id}>
                    {renamingId === session.id ? (
                      <div className="flex items-center gap-1 p-1">
                        <Input
                          autoFocus
                          value={renameValue}
                          onChange={(event) => setRenameValue(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") void submitRename(session.id);
                            if (event.key === "Escape") setRenamingId(null);
                          }}
                          aria-label={t("assistant.actions.rename")}
                          className="h-control-sm text-xs"
                        />
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={t("assistant.actions.save")}
                          onClick={() => void submitRename(session.id)}
                        >
                          <Check />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={tCommon("actions.cancel")}
                          onClick={() => setRenamingId(null)}
                        >
                          <X />
                        </Button>
                      </div>
                    ) : (
                      <div
                        className={cn(
                          "group flex items-start gap-1 rounded-md p-1.5 transition-colors hover:bg-accent/60",
                          session.id === activeSessionId && "bg-accent/70",
                        )}
                      >
                        <button
                          type="button"
                          className="focus-ring min-w-0 flex-1 rounded-sm text-start"
                          onClick={() => selectSession(session.id)}
                          disabled={streaming}
                        >
                          <span className="block truncate text-xs font-medium">
                            {session.title || t("assistant.history.untitled")}
                          </span>
                          <span className="mt-0.5 block truncate text-2xs text-muted-foreground">
                            {session.preview || t("assistant.history.messages", {
                              count: session.message_count,
                            })}
                          </span>
                          <span className="mt-0.5 block text-2xs text-muted-foreground/80">
                            {t("assistant.history.messages", {
                              count: session.message_count,
                            })}
                            {" · "}
                            {formatRelativeDate(session.updated_at, locale)}
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t("assistant.actions.rename")}
                            onClick={() => {
                              setRenamingId(session.id);
                              setRenameValue(session.title);
                            }}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t("assistant.actions.delete")}
                            disabled={streaming}
                            onClick={() => void removeSession(session.id)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {tab === "prompts" ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            <div className="mb-2 px-1">
              <h3 className="text-xs font-semibold">{t("assistant.prompts.title")}</h3>
              <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
                {t("assistant.prompts.hint")}
              </p>
            </div>
            <div className="grid gap-1.5">
              {PROMPT_IDS.map((promptId) => (
                <button
                  key={promptId}
                  type="button"
                  onClick={() => applyPrompt(promptId)}
                  className="focus-ring group flex items-start gap-2 rounded-lg border border-border/60 bg-background/50 p-2.5 text-start transition-colors hover:border-primary/30 hover:bg-primary/5"
                >
                  <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                    {promptId === "solve" ? (
                      <Wand2 className="size-3.5" />
                    ) : promptId === "document" ? (
                      <FileText className="size-3.5" />
                    ) : promptId === "summarize" ? (
                      <Search className="size-3.5" />
                    ) : (
                      <Sparkles className="size-3.5" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-medium">
                      {t(`assistant.prompts.${promptId}`)}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-2xs leading-relaxed text-muted-foreground">
                      {t(`assistant.prompts.${promptId}Text`)
                        .replace(/\n+/g, " ")
                        .trim()}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </aside>
      {paidDialog}
    </>
  );
}

interface MessageBubbleProps {
  message: AssistantMessage;
  locale: string;
  onCopy: () => void;
  onRetry?: () => void;
  onRegenerate?: () => void;
  onRetryReal?: () => void;
  streaming: boolean;
}

function MessageBubble({
  message,
  locale,
  onCopy,
  onRetry,
  onRegenerate,
  onRetryReal,
  streaming,
}: MessageBubbleProps) {
  const { t } = useTranslation("workspace");
  const isUser = message.role === "user";
  return (
    <div className={cn("group flex flex-col gap-1", isUser ? "items-end" : "items-stretch")}>
      <div
        className={cn(
          "max-w-full whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm leading-relaxed",
          isUser ? "bg-primary/10" : "bg-muted/40",
        )}
      >
        {message.content}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
        {message.cached ? (
          <Badge variant="secondary" className="gap-1 px-1.5 py-0 text-2xs">
            <DatabaseZap className="size-3" />
            {t("assistant.cache.badge")}
          </Badge>
        ) : null}
        {message.model ? (
          <span className="max-w-[12rem] truncate" title={message.model}>
            {message.model}
          </span>
        ) : null}
        <span className="text-muted-foreground/70">
          {formatRelativeDate(message.created_at, locale)}
        </span>
        <div className="flex items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                className="size-5"
                aria-label={t("assistant.actions.copy")}
                onClick={onCopy}
              >
                <Copy className="size-3" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("assistant.actions.copy")}</TooltipContent>
          </Tooltip>
          {!isUser && onRetry ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="size-5"
                  aria-label={t("assistant.actions.retry")}
                  disabled={streaming}
                  onClick={onRetry}
                >
                  <RotateCcw className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("assistant.actions.retry")}</TooltipContent>
            </Tooltip>
          ) : null}
          {!isUser && onRegenerate ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="size-5"
                  aria-label={t("assistant.actions.regenerate")}
                  disabled={streaming}
                  onClick={onRegenerate}
                >
                  <RefreshCw className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("assistant.actions.regenerate")}</TooltipContent>
            </Tooltip>
          ) : null}
          {onRetryReal ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-5 px-1.5 text-2xs"
              disabled={streaming}
              onClick={onRetryReal}
            >
              <Sparkles className="size-3" />
              {t("assistant.cache.retryReal")}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
