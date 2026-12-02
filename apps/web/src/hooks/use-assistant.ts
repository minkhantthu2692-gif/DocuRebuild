import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AssistantCacheStats,
  AssistantLanguage,
  AssistantMessagesResponse,
  AssistantSession,
  AssistantSessionsResponse,
} from "@docurebuild/shared-types";

import { api } from "@/lib/api";

export function assistantSessionsKey(projectId: string) {
  return ["assistant", "sessions", projectId] as const;
}

export function assistantMessagesKey(projectId: string, sessionId: string | null) {
  return ["assistant", "messages", projectId, sessionId ?? ""] as const;
}

export function assistantCacheKey(projectId: string) {
  return ["assistant", "cache", projectId] as const;
}

export function useAssistantSessions(projectId: string, enabled = true) {
  return useQuery<AssistantSessionsResponse>({
    queryKey: assistantSessionsKey(projectId),
    queryFn: () => api.listAssistantSessions(projectId),
    enabled: Boolean(projectId) && enabled,
    staleTime: 5_000,
    retry: 1,
  });
}

export function useAssistantMessages(
  projectId: string,
  sessionId: string | null,
  enabled = true,
) {
  return useQuery<AssistantMessagesResponse>({
    queryKey: assistantMessagesKey(projectId, sessionId),
    queryFn: () => api.listAssistantMessages(projectId, sessionId as string),
    enabled: Boolean(projectId) && Boolean(sessionId) && enabled,
    staleTime: 2_000,
    retry: 1,
  });
}

export function useAssistantCache(projectId: string) {
  return useQuery<AssistantCacheStats>({
    queryKey: assistantCacheKey(projectId),
    queryFn: () => api.getAssistantCache(projectId),
    staleTime: 5_000,
    retry: 1,
  });
}

export function useCreateAssistantSession(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation<AssistantSession, Error, AssistantLanguage>({
    mutationFn: (language) => api.createAssistantSession(projectId, language),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: assistantSessionsKey(projectId),
      });
    },
  });
}

export function useRenameAssistantSession(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation<AssistantSession, Error, { sessionId: string; title: string }>({
    mutationFn: ({ sessionId, title }) =>
      api.renameAssistantSession(projectId, sessionId, title),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: assistantSessionsKey(projectId),
      });
    },
  });
}

export function useDeleteAssistantSession(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation<{ ok: boolean }, Error, string>({
    mutationFn: (sessionId) => api.deleteAssistantSession(projectId, sessionId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: assistantSessionsKey(projectId),
      });
    },
  });
}

export function useClearAssistantCache(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation<{ deleted: number }, Error, void>({
    mutationFn: () => api.clearAssistantCache(projectId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: assistantCacheKey(projectId) });
    },
  });
}
