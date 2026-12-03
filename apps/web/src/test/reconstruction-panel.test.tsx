import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ReconstructionHistoryEntry,
  ReconstructionStreamEvent,
} from "@docurebuild/shared-types";

import { ReconstructionPanel } from "@/components/workspace/reconstruction-panel";
import { ReconstructionPanelContext } from "@/components/workspace/reconstruction-context";
import {
  SourcePageContext,
  type ActiveSourcePage,
} from "@/components/workspace/source-context";
import { TooltipProvider } from "@/components/ui/tooltip";
import { i18n, initI18n } from "@/i18n";
import {
  DEFAULT_RECONSTRUCTION_LAYOUT,
  writeReconstructionLayout,
} from "@/lib/reconstruction-layout";

const mocks = vi.hoisted(() => {
  const entry: ReconstructionHistoryEntry = {
    id: "reconstruction-1",
    source_text: "Saved source",
    reconstructed_text: "Saved reconstruction",
    mode: "grammar",
    instructions: "",
    context_text: "",
    provider: "openai_compatible",
    model: "text-large",
    cached: false,
    created_at: "2026-12-01T10:00:00Z",
  };
  return {
    entry,
    entries: [] as ReconstructionHistoryEntry[],
    streamReconstruction: vi.fn(),
    readSseEvents: vi.fn(),
    deleteHistory: vi.fn(),
    clearHistory: vi.fn(),
    clearCache: vi.fn(),
    refetchHistory: vi.fn(),
    refetchCache: vi.fn(),
    insertText: vi.fn(),
    replaceSelection: vi.fn(),
    getSelectionText: vi.fn(),
    getContextText: vi.fn(),
    visionModels: [{ model_id: "text-large" }],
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
    api: { streamReconstruction: mocks.streamReconstruction },
  };
});

vi.mock("@/lib/sse", () => ({
  readSseEvents: mocks.readSseEvents,
}));

vi.mock("@/hooks/use-ai", () => ({
  useAiModels: () => ({
    data: mocks.visionModels,
    isLoading: false,
    isError: false,
  }),
  useAiTasks: () => ({
    data: {
      tasks: {
        reconstruction: {
          configured: true,
          connection_id: "connection-1",
          connection_name: "Local provider",
          base_url: "http://127.0.0.1:11434/v1",
          model_id: "text-large",
          model_display_name: "Text Large",
          cost_class: "local",
          warnings: [],
        },
      },
    },
  }),
}));

vi.mock("@/hooks/use-reconstruction", () => ({
  useReconstructionHistory: () => ({
    data: { entries: mocks.entries },
    isLoading: false,
    isError: false,
    refetch: mocks.refetchHistory,
  }),
  useReconstructionCache: () => ({
    data: { entries: 2, limit: 500, ttl_days: 30 },
    refetch: mocks.refetchCache,
  }),
  useDeleteReconstructionHistory: () => ({
    mutateAsync: mocks.deleteHistory,
    isPending: false,
  }),
  useClearReconstructionHistory: () => ({
    mutateAsync: mocks.clearHistory,
    isPending: false,
  }),
  useClearReconstructionCache: () => ({
    mutateAsync: mocks.clearCache,
    isPending: false,
  }),
}));

vi.mock("@/components/workspace/paid-ai-confirm-dialog", () => ({
  usePaidAiGuard: () => ({
    requestApproval: async () => true,
    paidDialog: null,
  }),
}));

function renderPanel(activePage: ActiveSourcePage | null = null) {
  return render(
    <TooltipProvider>
      <SourcePageContext.Provider
        value={{ activePage, registerActivePage: () => () => undefined }}
      >
        <ReconstructionPanelContext.Provider
          value={{
            open: true,
            setOpen: vi.fn(),
            toggle: vi.fn(),
            bridge: {
              insertText: mocks.insertText,
              replaceSelection: mocks.replaceSelection,
              getSelectionText: mocks.getSelectionText,
              getContextText: mocks.getContextText,
            },
            registerBridge: () => () => undefined,
          }}
        >
          <ReconstructionPanel projectId="project-1" />
        </ReconstructionPanelContext.Provider>
      </SourcePageContext.Provider>
    </TooltipProvider>,
  );
}

function streamEvents(events: ReconstructionStreamEvent[]) {
  return async (
    _response: Response,
    onEvent: (event: ReconstructionStreamEvent) => void,
  ) => {
    for (const event of events) onEvent(event);
  };
}

beforeAll(async () => {
  initI18n();
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.entries = [];
  mocks.streamReconstruction.mockResolvedValue({ ok: true });
  mocks.deleteHistory.mockResolvedValue({ ok: true });
  mocks.clearHistory.mockResolvedValue({ deleted: 1 });
  mocks.clearCache.mockResolvedValue({ deleted: 2 });
  mocks.replaceSelection.mockReturnValue(true);
  mocks.getSelectionText.mockReturnValue("");
  mocks.getContextText.mockReturnValue("");
  mocks.visionModels = [{ model_id: "text-large" }];
  mocks.readSseEvents.mockImplementation(
    streamEvents([
      {
        type: "meta",
        cached: false,
        cache_mode: "miss",
        mode: "accurate",
        cached_chunks: 0,
        chunks: 1,
        characters: 9,
        character_limit: 1_000,
        context_characters: 0,
        provider: "openai_compatible",
        model: "text-large",
      },
      { type: "delta", text: "Hello world" },
      {
        type: "done",
        cached: false,
        cache_mode: "miss",
        provider: "openai_compatible",
        model: "text-large",
        input_tokens: 10,
        output_tokens: 20,
        entry: {
          id: "reconstruction-2",
          source_text: "Helo wrld",
          reconstructed_text: "Hello world",
          mode: "accurate",
          instructions: "",
          context_text: "",
          provider: "openai_compatible",
          model: "text-large",
          cached: false,
          created_at: "2026-12-02T10:00:00Z",
        },
      },
    ]),
  );
});

describe("reconstruction panel", () => {
  it("streams a result and sends it to the document only when asked", async () => {
    renderPanel();
    const input = screen.getByLabelText("Original text");
    fireEvent.change(input, { target: { value: "Helo wrld" } });
    fireEvent.click(screen.getByRole("button", { name: "Reconstruct" }));

    await waitFor(() =>
      expect(screen.getByLabelText("Reconstructed text")).toHaveValue(
        "Hello world",
      ),
    );
    expect(mocks.insertText).not.toHaveBeenCalled();
    expect(mocks.replaceSelection).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Insert into document" }));
    expect(mocks.insertText).toHaveBeenCalledWith("Hello world");

    fireEvent.click(screen.getByRole("button", { name: "Replace selection" }));
    expect(mocks.replaceSelection).toHaveBeenCalledWith("Hello world");
  });

  it("sends the open source page and shows a verified badge", async () => {
    writeReconstructionLayout({
      ...DEFAULT_RECONSTRUCTION_LAYOUT,
      verifySource: true,
    });
    mocks.readSseEvents.mockImplementation(
      streamEvents([
        {
          type: "meta",
          cached: false,
          cache_mode: "miss",
          mode: "accurate",
          cached_chunks: 0,
          chunks: 1,
          characters: 9,
          character_limit: 1_000,
          context_characters: 0,
          provider: "openai_compatible",
          model: "text-large",
          source_verification: true,
          source_page_id: "page-1",
          source_page_number: 3,
        },
        { type: "delta", text: "Hello world" },
        {
          type: "done",
          cached: false,
          cache_mode: "miss",
          provider: "openai_compatible",
          model: "text-large",
          input_tokens: 10,
          output_tokens: 20,
          entry: {
            id: "reconstruction-3",
            source_text: "Helo wrld",
            reconstructed_text: "Hello world",
            mode: "accurate",
            instructions: "",
            context_text: "",
            provider: "openai_compatible",
            model: "text-large",
            cached: false,
            created_at: "2026-12-03T10:00:00Z",
          },
        },
      ]),
    );
    renderPanel({ pageId: "page-1", pageNumber: 3 });
    fireEvent.change(screen.getByLabelText("Original text"), {
      target: { value: "Helo wrld" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reconstruct" }));

    await waitFor(() => expect(mocks.streamReconstruction).toHaveBeenCalled());
    const payload = mocks.streamReconstruction.mock.calls[0][1];
    expect(payload.source_verification).toBe(true);
    expect(payload.source_page_id).toBe("page-1");
    expect(await screen.findByText("Source checked · p.3")).toBeInTheDocument();
  });

  it("blocks source verification when the model has no image input", () => {
    mocks.visionModels = [];
    writeReconstructionLayout({
      ...DEFAULT_RECONSTRUCTION_LAYOUT,
      verifySource: true,
    });
    renderPanel({ pageId: "page-1", pageNumber: 1 });

    expect(
      screen.getByText(/does not accept image input/),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Original text"), {
      target: { value: "Helo wrld" },
    });
    expect(screen.getByRole("button", { name: "Reconstruct" })).toBeDisabled();
  });

  it("accepts a result and can return to the original text", async () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText("Original text"), {
      target: { value: "Helo wrld" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reconstruct" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Reconstructed text")).toHaveValue(
        "Hello world",
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(screen.getByLabelText("Original text")).toHaveValue("Hello world");

    fireEvent.click(screen.getByRole("button", { name: "Back to original" }));
    expect(screen.getByLabelText("Original text")).toHaveValue("Helo wrld");
  });

  it("blocks an over-limit request when chunking is off", () => {
    writeReconstructionLayout({
      ...DEFAULT_RECONSTRUCTION_LAYOUT,
      characterLimit: 100,
      allowChunking: false,
    });
    renderPanel();
    fireEvent.change(screen.getByLabelText("Original text"), {
      target: { value: "a".repeat(120) },
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/exceeds the 100/);
    expect(screen.getByRole("button", { name: "Reconstruct" })).toBeDisabled();
    expect(mocks.streamReconstruction).not.toHaveBeenCalled();
  });

  it("reuses a saved reconstruction from history", () => {
    mocks.entries = [mocks.entry];
    renderPanel();
    fireEvent.click(screen.getByText("History"));
    fireEvent.click(screen.getByText("Saved source"));

    expect(screen.getByLabelText("Original text")).toHaveValue("Saved source");
    fireEvent.click(screen.getByRole("button", { name: "Hide comparison" }));
    expect(screen.getByLabelText("Reconstructed text")).toHaveValue(
      "Saved reconstruction",
    );
  });
});
