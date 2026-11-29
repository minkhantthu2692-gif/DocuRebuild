import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { FullViewContext } from "@/providers/full-view-context";

/**
 * Owns the desktop full-screen state so the workspace, app header and status
 * bar agree. The desktop shell performs the native full-screen switch; a plain
 * browser falls back to the standard Fullscreen API for F11 and the button.
 */
export function FullViewProvider({ children }: { children: ReactNode }) {
  const [isFullView, setIsFullView] = useState(false);
  const isFullViewRef = useRef(false);
  isFullViewRef.current = isFullView;

  const applyFullView = useCallback((enabled: boolean) => {
    const bridge = window.docurebuild;
    setIsFullView(enabled);

    if (bridge?.setFullView) {
      void bridge
        .setFullView(enabled)
        .then((actual) => setIsFullView(Boolean(actual)))
        .catch(() => setIsFullView(false));
      return;
    }

    const root = document.documentElement;
    if (enabled) {
      if (!root.requestFullscreen) {
        setIsFullView(false);
        return;
      }
      void root
        .requestFullscreen()
        .then(() => setIsFullView(true))
        .catch(() => setIsFullView(false));
      return;
    }

    if (document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen().catch(() => {});
    }
  }, []);

  const enterFullView = useCallback(() => applyFullView(true), [applyFullView]);
  const exitFullView = useCallback(() => applyFullView(false), [applyFullView]);
  const toggleFullView = useCallback(
    () => applyFullView(!isFullViewRef.current),
    [applyFullView],
  );

  useEffect(() => {
    const bridge = window.docurebuild;
    const unsubscribe = bridge?.onFullViewChange?.((enabled) => {
      setIsFullView(Boolean(enabled));
    });

    const syncBrowserFullscreen = () => {
      if (!bridge?.setFullView) {
        setIsFullView(Boolean(document.fullscreenElement));
      }
    };
    document.addEventListener("fullscreenchange", syncBrowserFullscreen);

    return () => {
      unsubscribe?.();
      document.removeEventListener("fullscreenchange", syncBrowserFullscreen);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "F11" ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return;
      }
      event.preventDefault();
      toggleFullView();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleFullView]);

  const value = useMemo(
    () => ({ isFullView, enterFullView, exitFullView, toggleFullView }),
    [isFullView, enterFullView, exitFullView, toggleFullView],
  );

  return <FullViewContext.Provider value={value}>{children}</FullViewContext.Provider>;
}
