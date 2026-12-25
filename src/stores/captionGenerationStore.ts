// src/stores/captionGenerationStore.ts

import { create } from "zustand";

import { CaptionGeneration } from "@/src/utils/autoCaptions";

interface CaptionGenerationState {
  /**
   * Caption tracks being generated, or that could not be, by track URL. A
   * track with no entry is a plain file or has loaded.
   *
   * Keyed by URL because a label repeats: "English - Auto Generated" is a
   * different track on every episode. Kept here, not in the caption menu, so
   * the wait goes on and the row is right when the menu is closed and opened
   * again.
   */
  byUrl: Record<string, CaptionGeneration>;
  /** Counts the viewer's requests to try a failed track again, by URL. */
  retries: Record<string, number>;
  report: (url: string, generation: CaptionGeneration) => void;
  clear: (url: string) => void;
  /** Try a failed track again. Does nothing for a track that has not failed. */
  retry: (url: string) => void;
}

const sameGeneration = (a: CaptionGeneration, b: CaptionGeneration) =>
  a.status === b.status &&
  (a.status === "generating"
    ? a.progressPct === (b as typeof a).progressPct
    : a.httpStatus === (b as typeof a).httpStatus);

export const useCaptionGenerationStore = create<CaptionGenerationState>()(
  (set) => ({
    byUrl: {},
    retries: {},
    report: (url, generation) =>
      set((state) => {
        const current = state.byUrl[url];
        // A poll that brings no news must not redraw the menu.
        if (current && sameGeneration(current, generation)) return state;
        return { byUrl: { ...state.byUrl, [url]: generation } };
      }),
    clear: (url) =>
      set((state) => {
        if (!(url in state.byUrl)) return state;
        const { [url]: _cleared, ...rest } = state.byUrl;
        return { byUrl: rest };
      }),
    retry: (url) =>
      set((state) => {
        if (state.byUrl[url]?.status !== "failed") return state;
        return {
          retries: { ...state.retries, [url]: (state.retries[url] ?? 0) + 1 },
        };
      }),
  }),
);
