import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { AppMeta, PageSummary } from "@docurebuild/shared-types";

import { SourcePanel } from "@/components/workspace/source-panel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { i18n, initI18n } from "@/i18n";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/hooks/use-app", () => ({
  useAppMeta: () => ({ data: meta }),
  useAppSettings: () => ({ data: undefined }),
}));

vi.mock("@/hooks/use-projects", () => ({
  usePages: () => ({ data: [page] }),
  useStartImport: () => ({ isPending: false, mutate: vi.fn(), variables: undefined }),
  useCancelImportJob: () => ({ isPending: false, mutate: vi.fn() }),
  useImportJobs: () => ({ data: [] }),
  useImportJob: () => ({ data: null }),
  useRotatePage: () => ({ isPending: false, mutate: vi.fn() }),
  useDeletePage: () => ({ isPending: false, mutate: vi.fn() }),
  useReorderPages: () => ({ isPending: false, mutate: vi.fn() }),
}));

vi.mock("@/hooks/use-elements", () => ({
  useElements: () => ({ data: [] }),
  useRegionProposals: () => ({ data: undefined, isLoading: false, isError: false }),
  useCreateElement: () => ({ mutateAsync: vi.fn() }),
  useUpdateElement: () => ({ mutate: vi.fn() }),
  useDeleteElement: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/hooks/use-ocr", () => ({
  useLatestOcr: () => ({ data: null, isLoading: false, isError: false }),
}));

// The real hook returns a stable reset callback; an unstable one would make
// page-change effects run on every render.
const aiMocks = vi.hoisted(() => ({ reset: vi.fn() }));

vi.mock("@/hooks/use-ai", () => ({
  useAiRegionProposals: () => ({
    data: null,
    reset: aiMocks.reset,
    mutate: vi.fn(),
    isPending: false,
  }),
  useAiTasks: () => ({ data: undefined }),
}));

vi.mock("@/components/workspace/ocr-dialog", () => ({ OcrDialog: () => null }));
vi.mock("@/components/workspace/edits-dialog", () => ({ EditsDialog: () => null }));
vi.mock("@/components/workspace/elements-dialog", () => ({ ElementsDialog: () => null }));
vi.mock("@/components/workspace/ai-review-dialog", () => ({ AiReviewDialog: () => null }));
vi.mock("@/components/workspace/region-review-dialog", () => ({
  RegionReviewDialog: () => null,
}));
vi.mock("@/components/workspace/paid-ai-confirm-dialog", () => ({
  usePaidAiGuard: () => ({ requestApproval: vi.fn(), paidDialog: null }),
}));

const meta: AppMeta = {
  name: "DocuRebuild",
  version: "1.1.4",
  capabilities: {
    import_images: true,
    import_pdf: true,
    image_transform: true,
    element_extraction: true,
    region_proposals: true,
    ocr: true,
    ai: false,
    export: false,
    backup: true,
  },
  max_import_mb: 200,
  max_upload_batch: 50,
  max_backup_mb: 2048,
  repository_url: null,
};

const page: PageSummary = {
  id: "page-1",
  page_number: 1,
  source_kind: "image",
  status: "ready",
  width: 1000,
  height: 1400,
  original_asset_id: "asset-1",
  display_asset_id: null,
  thumbnail_asset_id: "thumb-1",
  original_filename: "scan.png",
  rotation: 0,
  pdf_page_number: null,
  edits: {
    geometry: [],
    filters: {
      grayscale: false,
      contrast: 0,
      brightness: 0,
      sharpness: 0,
      denoise: 0,
      shadow_removal: false,
      background_cleanup: false,
      threshold: false,
      threshold_level: 0,
    },
  },
  created_at: "2026-11-10T00:00:00Z",
  updated_at: "2026-11-10T00:00:00Z",
};

// jsdom has no PointerEvent, so testing-library's pointer helpers drop client
// coordinates. A MouseEvent with a pointer event type exercises the same
// native listener while keeping the geometry readable.
function firePointer(
  type: "pointerdown" | "pointermove" | "pointerup",
  node: Element,
  init: MouseEventInit,
) {
  fireEvent(node, new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
}

function renderPanel(props: {
  thumbnailsVisible?: boolean;
  onThumbnailsVisibleChange?: (visible: boolean) => void;
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <SourcePanel projectId="project-1" {...props} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeAll(async () => {
  initI18n();
  await i18n.changeLanguage("en");
});

describe("SourcePanel page list", () => {
  it("reports visibility changes when controlled", () => {
    const onVisibleChange = vi.fn();
    renderPanel({
      thumbnailsVisible: true,
      onThumbnailsVisibleChange: onVisibleChange,
    });

    const toggle = screen.getByTestId("source-thumbnails-toggle");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Source pages")).not.toHaveAttribute(
      "aria-hidden",
    );

    fireEvent.click(toggle);
    expect(onVisibleChange).toHaveBeenCalledWith(false);
  });

  it("hides the thumbnail rail locally when uncontrolled and restores it", () => {
    renderPanel();

    const toggle = screen.getByTestId("source-thumbnails-toggle");
    const list = screen.getByLabelText("Source pages");
    const pageButton = screen.getByRole("button", { name: "Page 1 of 1" });
    fireEvent.click(pageButton);

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(list).toHaveAttribute("aria-hidden", "true");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(list).not.toHaveAttribute("aria-hidden");
    expect(pageButton).toHaveAttribute("aria-current", "true");
  });
});

describe("SourcePanel hand tool", () => {
  it("is off by default and exposes its pressed state", () => {
    renderPanel();

    const button = screen.getByTestId("source-hand-tool");
    expect(button).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByText(/Drag to move the page\. Hold Space to pan temporarily/),
    ).toBeInTheDocument();
  });

  it("pans the viewer by dragging when the hand tool is active", () => {
    renderPanel();
    fireEvent.click(screen.getByTestId("source-hand-tool"));

    const viewport = screen.getByTestId("source-viewport");
    const canvas = screen.getByTestId("source-canvas");

    firePointer("pointerdown", canvas, { button: 0, clientX: 200, clientY: 120 });
    firePointer("pointermove", canvas, { clientX: 150, clientY: 90 });

    expect(viewport.scrollLeft).toBe(50);
    expect(viewport.scrollTop).toBe(30);

    firePointer("pointerup", canvas, {});
    firePointer("pointermove", canvas, { clientX: 0, clientY: 0 });
    expect(viewport.scrollLeft).toBe(50);
  });

  it("pans temporarily while Space is held over the viewer", () => {
    renderPanel();

    const viewport = screen.getByTestId("source-viewport");
    const canvas = screen.getByTestId("source-canvas");

    fireEvent.pointerEnter(viewport);
    fireEvent.keyDown(window, { code: "Space" });

    firePointer("pointerdown", canvas, { button: 0, clientX: 200, clientY: 120 });
    firePointer("pointermove", canvas, { clientX: 150, clientY: 90 });
    expect(viewport.scrollLeft).toBe(50);

    firePointer("pointerup", canvas, {});
    fireEvent.keyUp(window, { code: "Space" });

    firePointer("pointerdown", canvas, { button: 0, clientX: 50, clientY: 50 });
    firePointer("pointermove", canvas, { clientX: 0, clientY: 0 });
    expect(viewport.scrollLeft).toBe(50);
  });

  it("leaves the viewport untouched when the hand tool is off", () => {
    renderPanel();

    const viewport = screen.getByTestId("source-viewport");
    const canvas = screen.getByTestId("source-canvas");

    firePointer("pointerdown", canvas, { button: 0, clientX: 200, clientY: 120 });
    firePointer("pointermove", canvas, { clientX: 150, clientY: 90 });

    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBe(0);
  });
});
