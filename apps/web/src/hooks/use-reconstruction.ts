import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ReconstructionCacheStats,
  ReconstructionHistoryResponse,
} from "@docurebuild/shared-types";

import { api } from "@/lib/api";

export function reconstructionHistoryKey(projectId: string, query = "") {
  return ["reconstruction", "history", projectId, query] as const;
}

export function reconstructionCacheKey(projectId: string) {
  return ["reconstruction", "cache", projectId] as const;
}

export function useReconstructionHistory(
  projectId: string,
  query = "",
  enabled = true,
) {
  return useQuery<ReconstructionHistoryResponse>({
    queryKey: reconstructionHistoryKey(projectId, query),
    queryFn: () => api.listReconstructionHistory(projectId, query),
    enabled: Boolean(projectId) && enabled,
    staleTime: 5_000,
    retry: 1,
  });
}

export function useReconstructionCache(projectId: string, enabled = true) {
  return useQuery<ReconstructionCacheStats>({
    queryKey: reconstructionCacheKey(projectId),
    queryFn: () => api.getReconstructionCache(projectId),
    enabled: Boolean(projectId) && enabled,
    staleTime: 5_000,
    retry: 1,
  });
}

export function useDeleteReconstructionHistory(projectId: string, query = "") {
  const queryClient = useQueryClient();
  return useMutation<{ ok: boolean }, Error, string>({
    mutationFn: (entryId) =>
      api.deleteReconstructionHistoryEntry(projectId, entryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["reconstruction", "history", projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: reconstructionHistoryKey(projectId, query),
      });
    },
  });
}

export function useClearReconstructionHistory(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation<{ deleted: number }, Error, void>({
    mutationFn: () => api.clearReconstructionHistory(projectId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["reconstruction", "history", projectId],
      });
    },
  });
}

export function useClearReconstructionCache(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation<{ deleted: number }, Error, void>({
    mutationFn: () => api.clearReconstructionCache(projectId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: reconstructionCacheKey(projectId),
      });
    },
  });
}
