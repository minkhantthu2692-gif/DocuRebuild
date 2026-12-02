import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  TranslationCacheStats,
  TranslationHistoryResponse,
} from "@docurebuild/shared-types";

import { api } from "@/lib/api";

export function translatorHistoryKey(projectId: string, query = "") {
  return ["translator", "history", projectId, query] as const;
}

export function translatorCacheKey(projectId: string) {
  return ["translator", "cache", projectId] as const;
}

export function useTranslationHistory(
  projectId: string,
  query = "",
  enabled = true,
) {
  return useQuery<TranslationHistoryResponse>({
    queryKey: translatorHistoryKey(projectId, query),
    queryFn: () => api.listTranslationHistory(projectId, query),
    enabled: Boolean(projectId) && enabled,
    staleTime: 5_000,
    retry: 1,
  });
}

export function useTranslationCache(projectId: string, enabled = true) {
  return useQuery<TranslationCacheStats>({
    queryKey: translatorCacheKey(projectId),
    queryFn: () => api.getTranslationCache(projectId),
    enabled: Boolean(projectId) && enabled,
    staleTime: 5_000,
    retry: 1,
  });
}

export function useDeleteTranslationHistory(projectId: string, query = "") {
  const queryClient = useQueryClient();
  return useMutation<{ ok: boolean }, Error, string>({
    mutationFn: (entryId) => api.deleteTranslationHistoryEntry(projectId, entryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["translator", "history", projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: translatorHistoryKey(projectId, query),
      });
    },
  });
}

export function useClearTranslationHistory(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation<{ deleted: number }, Error, void>({
    mutationFn: () => api.clearTranslationHistory(projectId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["translator", "history", projectId],
      });
    },
  });
}

export function useClearTranslationCache(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation<{ deleted: number }, Error, void>({
    mutationFn: () => api.clearTranslationCache(projectId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: translatorCacheKey(projectId),
      });
    },
  });
}
