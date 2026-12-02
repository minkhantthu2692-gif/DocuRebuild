import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AssistantMessage, AssistantSession } from "@docurebuild/shared-types";

import { AssistantPanel } from "@/components/workspace/assistant-panel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { i18n, initI18n } from "@/i18n";

const mocks = vi.hoisted(() => {
  const userMessage: AssistantMessage = {
    id: "message-user",
    session_id: "session-1",
    role: "user",
    content: "Stored question",
    provider: null,
    model: null,
    cached: false,
    cache_id: null,
    attachments: [],
    created_at: "2026-11-29T10:00:00Z",
  };
  const assistantMessage: AssistantMessage = {
    id: "message-assistant",
    session_id: "session-1",
    role: "assistant",
    content: "Stored answer",
    provider: "openai_compatible",
    model: "text-large",
    cached: true,
    cache_id: "cache-1",
    attachments: [],
    created_at: "2026-11-29T10:00:01Z",
  };
  const session: AssistantSession = {
    id: "session-1",
    title: "Stored question",
    language: "en",
    connection_id: "connection-1",
    model_id: "model-a",
    created_at: "2026-11-29T10:00:00Z",
    updated_at: "2026-11-29T10:00:01Z",
    message_count: 2,
    preview: "Stored question",
  };
  return {
    userMessage,
    assistantMessage,
    session,
    messages: [] as AssistantMessage[],
    streamAssistantMessage: vi.fn(),
    readAssistantEvents: vi.fn(),
    listAssistantMessages: vi.fn(),
    listAssistantSessions: vi.fn(),
    createAssistantSession: vi.fn(),
    renameAssistantSession: vi.fn(),
    deleteAssistantSession: vi.fn(),
    clearAssistantCache: vi.fn(),
    requestApproval: vi.fn(),
  };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/api", () => {
  class ApiError extends Error {
    readonly code: string;
    readonly status: number;
    constructor(code: string, message: string, status: number) {
      super(message);
      this.code = code;
      this.status = status;
    }
  }
  return {
    ApiError,
    api: {
      listAssistantSessions: mocks.listAssistantSessions,
      listAssistantMessages: mocks.listAssistantMessages,
      createAssistantSession: mocks.createAssistantSession,
      renameAssistantSession: mocks.renameAssistantSession,
      deleteAssistantSession: mocks.deleteAssistantSession,
      getAssistantCache: async () => ({
        entries: 1,
        limit: 200,
        ttl_days: 30,
        similarity_threshold: 0.72,
      }),
      clearAssistantCache: mocks.clearAssistantCache,
      streamAssistantMessage: mocks.streamAssistantMessage,
      uploadAssistantAttachment: vi.fn(),
    },
  };
});

vi.mock("@/lib/assistant-stream", () => ({
  readAssistantEvents: mocks.readAssistantEvents,
}));

vi.mock("@/hooks/use-ai", () => ({
  useAllAiModels: () => ({
    data: [
      {
        id: "model-row",
        connection_id: "connection-1",
        model_id: "model-a",
        display_name: "Model A",
        family: null,
        context_window: null,
        input_modalities: ["text"],
        output_modalities: ["text"],
        supports_tools: null,
        supports_streaming: true,
        pricing: null,
        metadata: null,
        source: "discovered",
        available: true,
        favorite: false,
        last_used_at: null,
        discovered_at: null,
      },
    ],
    isLoading: false,
  }),
  useAiConnections: () => ({
    data: {
      connections: [
        {
          id: "connection-1",
          name: "Local provider",
          provider: "openai_compatible",
          cost_class: "local",
          base_url: "http://127.0.0.1:11434/v1",
          enabled: true,
        },
      ],
    },
  }),
  useAiTasks: () => ({
    data: {
      tasks: {
        assistant_chat: {
          configured: true,
          connection_id: "connection-1",
          connection_name: "Local provider",
          base_url: "http://127.0.0.1:11434/v1",
          model_id: "model-a",
          model_display_name: "Model A",
          cost_class: "local",
          warnings: [],
        },
      },
    },
  }),
}));

vi.mock("@/hooks/use-document", () => ({
  useDocument: () => ({
    data: { plain_text: "The document text." },
  }),
}));

vi.mock("@/components/workspace/paid-ai-confirm-dialog", () => ({
  usePaidAiGuard: () => ({
    requestApproval: mocks.requestApproval,
    paidDialog: null,
  }),
}));

function renderPanel() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AssistantPanel projectId="project-1" />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

async function waitForSession() {
  await waitFor(() => expect(mocks.listAssistantSessions).toHaveBeenCalled());
  await screen.findByLabelText("Message the AI assistant");
}

beforeAll(async () => {
  initI18n();
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.messages = [];
  mocks.listAssistantSessions.mockResolvedValue({ sessions: [mocks.session] });
  mocks.listAssistantMessages.mockImplementation(async () => ({
    messages: [...mocks.messages],
  }));
  mocks.createAssistantSession.mockResolvedValue({
    ...mocks.session,
    id: "session-new",
    title: "",
    message_count: 0,
  });
  mocks.renameAssistantSession.mockResolvedValue(mocks.session);
  mocks.deleteAssistantSession.mockResolvedValue({ ok: true });
  mocks.clearAssistantCache.mockResolvedValue({ deleted: 1 });
  mocks.requestApproval.mockResolvedValue(true);
  mocks.readAssistantEvents.mockImplementation(
    async (_response, onEvent: (event: unknown) => void) => {
      onEvent({
        type: "meta",
        cached: false,
        user_message: mocks.userMessage,
      });
      onEvent({ type: "delta", text: "Hello" });
      onEvent({ type: "delta", text: " world" });
      onEvent({
        type: "done",
        cached: false,
        message: {
          ...mocks.assistantMessage,
          id: "message-new",
          content: "Hello world",
          cached: false,
          cache_id: null,
        },
      });
    },
  );
  mocks.streamAssistantMessage.mockResolvedValue({ ok: true });
});

describe("AssistantPanel", () => {
  it("shows the empty state and sends with Enter", async () => {
    renderPanel();
    await waitForSession();
    expect((await screen.findAllByText("Ask about this document")).length).toBeGreaterThan(0);

    const composer = screen.getByLabelText("Message the AI assistant");
    fireEvent.change(composer, { target: { value: "Summarize this" } });
    fireEvent.keyDown(composer, { key: "Enter", shiftKey: false });

    await waitFor(() => expect(mocks.streamAssistantMessage).toHaveBeenCalledTimes(1));
    const [projectId, sessionId, payload] = mocks.streamAssistantMessage.mock.calls[0];
    expect(projectId).toBe("project-1");
    expect(sessionId).toBe("session-1");
    expect(payload).toMatchObject({
      content: "Summarize this",
      language: "en",
      connection_id: "connection-1",
      model_id: "model-a",
      regenerate: false,
      bypass_cache: false,
      confirm_paid: false,
    });
    expect(await screen.findByText("Hello world")).toBeInTheDocument();
    expect((composer as HTMLTextAreaElement).value).toBe("");
  });

  it("does not send on Shift+Enter and uses the Burmese preference", async () => {
    renderPanel();
    await waitForSession();

    const composer = screen.getByLabelText("Message the AI assistant");
    fireEvent.change(composer, { target: { value: "Explain this" } });
    fireEvent.keyDown(composer, { key: "Enter", shiftKey: true });
    expect(mocks.streamAssistantMessage).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Burmese"));
    fireEvent.keyDown(composer, { key: "Enter", shiftKey: false });
    await waitFor(() => expect(mocks.streamAssistantMessage).toHaveBeenCalledTimes(1));
    expect(mocks.streamAssistantMessage.mock.calls[0][2].language).toBe("my");
    expect(localStorage.getItem("docurebuild.assistant-layout")).toContain('"language":"my"');
  });

  it("marks a cached reply and offers a real-AI retry", async () => {
    mocks.messages = [mocks.userMessage, mocks.assistantMessage];
    renderPanel();
    await waitForSession();

    expect(await screen.findByText("Stored answer")).toBeInTheDocument();
    expect(screen.getByText("Cached")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry with real AI" }));
    await waitFor(() => expect(mocks.streamAssistantMessage).toHaveBeenCalledTimes(1));
    expect(mocks.streamAssistantMessage.mock.calls[0][2]).toMatchObject({
      content: "Stored question",
      regenerate: true,
      bypass_cache: true,
    });
  });

  it("fills the composer from a prebuilt prompt without sending", async () => {
    renderPanel();
    await waitForSession();

    fireEvent.click(screen.getByText("Prompts"));
    fireEvent.click(screen.getByText("Summarize", { selector: "span" }));

    const composer = screen.getByLabelText("Message the AI assistant") as HTMLTextAreaElement;
    expect(composer.value).toContain("Summarize the key points");
    expect(mocks.streamAssistantMessage).not.toHaveBeenCalled();
    expect(screen.getByText("Chat")).toBeInTheDocument();
  });

  it("lists chats and creates a new one", async () => {
    mocks.messages = [mocks.userMessage, mocks.assistantMessage];
    renderPanel();
    await waitForSession();

    fireEvent.click(screen.getByText("History"));
    expect((await screen.findAllByText("Stored question")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("New chat", { selector: "button" }));
    await waitFor(() => expect(mocks.createAssistantSession).toHaveBeenCalledTimes(1));
  });
});
