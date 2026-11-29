import { createContext, useContext } from "react";

export interface FullViewContextValue {
  isFullView: boolean;
  enterFullView: () => void;
  exitFullView: () => void;
  toggleFullView: () => void;
}

export const FullViewContext = createContext<FullViewContextValue | null>(null);

export function useFullView(): FullViewContextValue {
  const value = useContext(FullViewContext);
  if (!value) {
    throw new Error("useFullView must be used within FullViewProvider");
  }
  return value;
}
