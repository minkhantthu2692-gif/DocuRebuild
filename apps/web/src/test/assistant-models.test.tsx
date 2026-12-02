import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listAiModels: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    listAiModels: mocks.listAiModels,
  },
}));

import { useAllAiModels } from "@/hooks/use-ai";

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("assistant model catalogue", () => {
  it("loads text models across all connections", async () => {
    mocks.listAiModels.mockResolvedValueOnce([
      {
        connection_id: "connection-1",
        model_id: "deepseek-v4",
        display_name: "DeepSeek V4",
      },
    ]);

    const { result } = renderHook(
      () => useAllAiModels({ capability: "text", availableOnly: true }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.listAiModels).toHaveBeenCalledWith(null, {
      capability: "text",
      availableOnly: true,
    });
    expect(result.current.data).toHaveLength(1);
  });
});
