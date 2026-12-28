// src/stores/castViewStore.ts

import { create } from "zustand";

import type { CastGroup } from "@/src/utils/cast";

/**
 * Hands a title's already-loaded cast from an info screen to the cast view
 * (the TV's media-info screen, the phone's title and episode pages), so
 * opening the view costs no request. Keyed by
 * `titleCreditsKey` (a title's key is the same for its credits and its
 * cast) so the view can tell a stale hand-off from its own title. Not
 * persisted: it only lives for one hop.
 */
interface CastViewState {
  key: string | null;
  title: string | null;
  groups: CastGroup[];
  hand: (handoff: { key: string; title: string; groups: CastGroup[] }) => void;
  clear: () => void;
}

export const useCastViewStore = create<CastViewState>()((set) => ({
  key: null,
  title: null,
  groups: [],
  hand: ({ key, title, groups }) => set({ key, title, groups }),
  clear: () => set({ key: null, title: null, groups: [] }),
}));
