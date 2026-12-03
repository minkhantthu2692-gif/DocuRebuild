import { createContext, useContext } from "react";

export interface ActiveSourcePage {
  pageId: string;
  pageNumber: number;
}

export interface SourcePageControls {
  activePage: ActiveSourcePage | null;
  registerActivePage: (page: ActiveSourcePage | null) => () => void;
}

const FALLBACK: SourcePageControls = {
  activePage: null,
  registerActivePage: () => () => undefined,
};

export const SourcePageContext = createContext<SourcePageControls>(FALLBACK);

export function useSourcePage(): SourcePageControls {
  return useContext(SourcePageContext);
}
