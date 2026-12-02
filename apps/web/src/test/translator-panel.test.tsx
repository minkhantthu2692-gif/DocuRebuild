import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  TranslationHistoryEntry,
  TranslationStreamEvent,
} from "@docurebuild/shared-types";

import { TranslatorPanel } from "@/components/workspace/translator-panel";
import { TranslatorPanelContext } from "@/components/workspace/translator-context";
import { TooltipProvider } from "@/components/ui/tooltip";
import { i18n, initI18n } from "@/i18n";
import {
  DEFAULT_TRANSLATOR_LAYOUT,
  writeTranslatorLayout,
} from "@/lib/translator-layout";

const mocks = vi.hoisted(() => {
  const entry: TranslationHistoryEntry = {
    id: "translation-1",
    source_text: "Saved source",
    translated_text: "သိမ်းထားသော ဘာသာပြန်",
    source_language: "en",
    detected_language: "",
    target_language: "my",
    style: "natural",
    instructions: "",
    provider: "openai_compatible",
    model: "text-large",
    cached: false,
    created_at: "2026-12-01T10:00:00Z",
  };
  return {
    entry,
    entries: [] as TranslationHistoryEntry[],
    streamTranslation: vi.fn(),
    readSseEvents: vi.fn(),
    deleteHistory: vi.fn(),
    clearHistory: vi.fn(),
    clearCache: vi.fn(),
    insertText: vi.fn(),
    refetchHistory: vi.fn(),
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
    api: { streamTranslation: mocks.streamTranslation },
  };
});

vi.mock("@/lib/sse", () => ({
  readSseEvents: mocks.readSseEvents,
}));

vi.mock("@/hooks/use-ai", () => ({
  useAiTasks: () => ({
    data: {
      tasks: {
        translation: {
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

vi.mock("@/hooks/use-translator", () => ({
  useTranslationHistory: () => ({
    data: { entries: mocks.entries },
    isLoading: false,
    isError: false,
    refetch: mocks.refetchHistory,
  }),
  useTranslationCache: () => ({
    data: { entries: 2, limit: 500, ttl_days: 30 },
  }),
  useDeleteTranslationHistory: () => ({
    mutateAsync: mocks.deleteHistory,
    isPending: false,
  }),
  useClearTranslationHistory: () => ({
    mutateAsync: mocks.clearHistory,
    isPending: false,
  }),
  useClearTranslationCache: () => ({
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

function renderPanel() {
  return render(
    <TooltipProvider>
      <TranslatorPanelContext.Provider
        value={{
          open: true,
          setOpen: vi.fn(),
          toggle: vi.fn(),
          insertText: mocks.insertText,
          registerInsert: () => () => undefined,
        }}
      >
        <TranslatorPanel projectId="project-1" />
      </TranslatorPanelContext.Provider>
    </TooltipProvider>,
  );
}

function streamEvents(events: TranslationStreamEvent[]) {
  return async (
    _response: Response,
    onEvent: (event: TranslationStreamEvent) => void,
  ) => {
    for (const event of events) onEvent(event);
  };
}

function translateButton() {
  return screen.getAllByRole("button", { name: "Translate" }).at(-1)!;
}

beforeAll(async () => {
  initI18n();
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.entries = [];
  mocks.streamTranslation.mockResolvedValue({ ok: true });
  mocks.deleteHistory.mockResolvedValue({ ok: true });
  mocks.clearHistory.mockResolvedValue({ deleted: 1 });
  mocks.clearCache.mockResolvedValue({ deleted: 2 });
  mocks.readSseEvents.mockImplementation(
    streamEvents([
      {
        type: "meta",
        cached: false,
        cache_mode: "miss",
        cached_chunks: 0,
        chunks: 1,
        characters: 5,
        character_limit: 1_000,
        detected_language: "en",
        source_language: "auto",
        target_language: "my",
        provider: "openai_compatible",
        model: "text-large",
      },
      { type: "delta", text: "မင်္ဂလာ" },
      { type: "delta", text: "ပါ" },
      {
        type: "done",
        cached: false,
        cache_mode: "miss",
        provider: "openai_compatible",
        model: "text-large",
        input_tokens: 10,
        output_tokens: 20,
      },
    ]),
  );
});

describe("TranslatorPanel", () => {
  it("streams a translation and shows a cache miss", async () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText("Text to translate"), {
      target: { value: "Hello" },
    });
    fireEvent.click(translateButton());

    await waitFor(() =>
      expect(mocks.streamTranslation).toHaveBeenCalledTimes(1),
    );
    expect(mocks.streamTranslation.mock.calls[0][1]).toMatchObject({
      text: "Hello",
      source_language: "auto",
      target_language: "my",
      style: "natural",
      bypass_cache: false,
      allow_similar: true,
      character_limit: 1_000,
      allow_chunking: true,
      confirm_paid: false,
    });
    expect(
      await screen.findByText("မင်္ဂလာပါ", { selector: "textarea" }),
    ).toBeTruthy();
    expect(screen.getByText("Cache miss")).toBeInTheDocument();
    expect(screen.getByText("Detected: English")).toBeInTheDocument();
  });

  it("marks a cached result and retries with a real AI request", async () => {
    mocks.readSseEvents.mockImplementation(
      streamEvents([
        {
          type: "meta",
          cached: true,
          cache_mode: "exact",
          cached_chunks: 1,
          chunks: 1,
          characters: 5,
          character_limit: 1_000,
          detected_language: "en",
          source_language: "en",
          target_language: "my",
          provider: "openai_compatible",
          model: "text-large",
        },
        { type: "delta", text: "ဟယ်လို" },
        {
          type: "done",
          cached: true,
          cache_mode: "exact",
          provider: "openai_compatible",
          model: "text-large",
        },
      ]),
    );
    renderPanel();
    fireEvent.change(screen.getByLabelText("Text to translate"), {
      target: { value: "Hello" },
    });
    fireEvent.click(translateButton());

    expect(await screen.findByText("Cache hit")).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry with real AI" }),
    );
    await waitFor(() =>
      expect(mocks.streamTranslation).toHaveBeenCalledTimes(2),
    );
    expect(mocks.streamTranslation.mock.calls[1][1]).toMatchObject({
      bypass_cache: true,
    });
  });

  it("inserts the finished translation into the document", async () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText("Text to translate"), {
      target: { value: "Hello" },
    });
    fireEvent.click(translateButton());
    await screen.findByText("မင်္ဂလာပါ", { selector: "textarea" });

    fireEvent.click(screen.getByRole("button", { name: "Insert into document" }));
    expect(mocks.insertText).toHaveBeenCalledWith("မင်္ဂလာပါ");
  });

  it("reuses a saved translation from history", async () => {
    mocks.entries = [mocks.entry];
    renderPanel();
    fireEvent.click(screen.getByText("History"));

    const saved = await screen.findByText("သိမ်းထားသော ဘာသာပြန်");
    expect(saved).toBeInTheDocument();
    fireEvent.click(screen.getByText("Saved source"));

    expect(
      (screen.getByLabelText("Text to translate") as HTMLTextAreaElement).value,
    ).toBe("Saved source");
    expect(
      (screen.getByLabelText("Translation") as HTMLTextAreaElement).value,
    ).toBe("သိမ်းထားသော ဘာသာပြန်");
    expect(mocks.streamTranslation).not.toHaveBeenCalled();
  });

  it("blocks over-limit text when chunking is off and never sends it", () => {
    writeTranslatorLayout({
      ...DEFAULT_TRANSLATOR_LAYOUT,
      open: true,
      characterLimit: 100,
      allowChunking: false,
    });
    renderPanel();
    const text = "a".repeat(150);
    fireEvent.change(screen.getByLabelText("Text to translate"), {
      target: { value: text },
    });

    expect(screen.getByText("150 / 100")).toBeInTheDocument();
    expect(
      screen.getByText(/exceeds the 100-character limit/),
    ).toBeInTheDocument();
    expect(translateButton()).toBeDisabled();
    expect(mocks.streamTranslation).not.toHaveBeenCalled();
  });

  it("sends over-limit text in parts when chunking is enabled", async () => {
    writeTranslatorLayout({
      ...DEFAULT_TRANSLATOR_LAYOUT,
      open: true,
      characterLimit: 100,
      allowChunking: true,
    });
    renderPanel();
    fireEvent.change(screen.getByLabelText("Text to translate"), {
      target: { value: "a".repeat(150) },
    });

    expect(screen.getByText(/2 parts, translated in order/)).toBeInTheDocument();
    fireEvent.click(translateButton());

    await waitFor(() =>
      expect(mocks.streamTranslation).toHaveBeenCalledTimes(1),
    );
    expect(mocks.streamTranslation.mock.calls[0][1]).toMatchObject({
      character_limit: 100,
      allow_chunking: true,
    });
  });

  it("expands and collapses Advanced options in their own space", () => {
    renderPanel();
    expect(screen.queryByLabelText("Character limit")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Advanced options" }));
    expect(screen.getByLabelText("Character limit")).toBeInTheDocument();
    expect(screen.getByLabelText("Custom instructions")).toBeInTheDocument();
    // The action row stays available while Advanced is open.
    expect(translateButton()).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Advanced options" }));
    expect(screen.queryByLabelText("Character limit")).not.toBeInTheDocument();
  });

  it("searches all languages, records recent choices and sends the codes", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "To" }));
    const targetSearch = await screen.findByRole("combobox", {
      name: "Search languages",
    });
    fireEvent.change(targetSearch, { target: { value: "french" } });
    fireEvent.click(await screen.findByRole("option", { name: "French" }));
    expect(screen.getByRole("button", { name: "To" })).toHaveTextContent(
      "French",
    );

    fireEvent.click(screen.getByRole("button", { name: "From" }));
    expect(await screen.findByText("Recently used")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "French" })).toBeInTheDocument();
    const sourceSearch = screen.getByRole("combobox", {
      name: "Search languages",
    });
    fireEvent.change(sourceSearch, { target: { value: "german" } });
    fireEvent.click(await screen.findByRole("option", { name: "German" }));

    fireEvent.change(screen.getByLabelText("Text to translate"), {
      target: { value: "Guten Tag" },
    });
    fireEvent.click(translateButton());
    await waitFor(() =>
      expect(mocks.streamTranslation).toHaveBeenCalledTimes(1),
    );
    expect(mocks.streamTranslation.mock.calls[0][1]).toMatchObject({
      source_language: "de",
      target_language: "fr",
    });
  });

  it("uses the shared glass surface and hides the content scrollbar", () => {
    renderPanel();
    expect(screen.getByTestId("translator-panel")).toHaveClass("bg-glass");
    expect(screen.getByTestId("translator-scroll")).toHaveClass("scrollbar-none");
  });

  it("minimizes to the header and restores the body", () => {
    renderPanel();
    expect(screen.getByLabelText("Text to translate")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
    expect(screen.queryByLabelText("Text to translate")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(screen.getByLabelText("Text to translate")).toBeInTheDocument();
  });
});
