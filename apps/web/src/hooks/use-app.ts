import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AppSettings } from "@docurebuild/shared-types";

import { api, type SettingsPatch } from "@/lib/api";

export function useAppMeta() {
  return useQuery({
    queryKey: ["meta"],
    queryFn: api.meta,
    staleTime: Infinity,
    retry: 1,
  });
}

export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: api.health,
    staleTime: 15_000,
    refetchInterval: 60_000,
    retry: false,
  });
}

export function useAppSettings() {
  return useQuery({
    queryKey: ["settings"],
    queryFn: api.getSettings,
    staleTime: Infinity,
    retry: 1,
  });
}

function mergeSettings(current: AppSettings | undefined, patch: SettingsPatch): AppSettings {
  const base: AppSettings = current ?? {
    language: "en",
    appearance: {
      theme: "system",
      accent: "indigo",
      radius: "soft",
      blur: "subtle",
      density: "comfortable",
      font_size: "md",
      motion: "full",
      full_view_on_open: false,
    },
    editor: { document_font: "serif" },
    export: { pdf_page_size: "a4", pdf_margin: "normal" },
    backups: { auto_on_open: false, interval_hours: 24, keep_copies: 5 },
  };
  return {
    ...base,
    ...(patch.language ? { language: patch.language } : {}),
    appearance: { ...base.appearance, ...patch.appearance },
    editor: { ...base.editor, ...patch.editor },
    export: { ...base.export, ...patch.export },
    backups: { ...base.backups, ...patch.backups },
  };
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsPatch) => api.updateSettings(patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: ["settings"] });
      const previous = queryClient.getQueryData<AppSettings>(["settings"]);
      queryClient.setQueryData<AppSettings>(["settings"], mergeSettings(previous, patch));
      return { previous };
    },
    onError: (_error, _patch, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["settings"], context.previous);
      }
    },
    onSuccess: (settings) => {
      queryClient.setQueryData(["settings"], settings);
    },
  });
}

export function useFactoryReset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (confirmation: string) => api.resetAllData(confirmation),
    onSuccess: () => {
      // The caller reloads the window, but clearing the cache now means a test
      // or a delayed reload cannot show deleted projects from stale data.
      queryClient.clear();
    },
  });
}
