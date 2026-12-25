// src/stores/subtitlePreferencesStore.ts

import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

/** The opacity choices the caption settings offer, most opaque first. */
export const SUBTITLE_OPACITY_OPTIONS = [1, 0.75, 0.5, 0.25] as const;
export const DEFAULT_SUBTITLE_OPACITY = 1;

/** "75%" for 0.75: the label both caption menus draw. */
export const formatSubtitleOpacity = (opacity: number) =>
  `${Math.round(opacity * 100)}%`;

/**
 * A stored or passed opacity as one the caption can be drawn with. Anything
 * that is not a number becomes fully opaque, and the floor is the faintest
 * option, so a bad value can never hide the captions altogether.
 */
export const resolveSubtitleOpacity = (opacity: unknown): number => {
  if (typeof opacity !== "number" || !Number.isFinite(opacity)) {
    return DEFAULT_SUBTITLE_OPACITY;
  }
  const faintest =
    SUBTITLE_OPACITY_OPTIONS[SUBTITLE_OPACITY_OPTIONS.length - 1];
  return Math.min(1, Math.max(faintest, opacity));
};

interface SubtitlePreferencesState {
  /** Whether subtitles are enabled (false = user explicitly turned them off) */
  subtitlesEnabled: boolean;
  /** The last language the user selected (e.g. "English") */
  preferredLanguage: string | null;
  /** How opaque the caption is drawn, text and background together (0-1) */
  subtitleOpacity: number;
  setSubtitlesEnabled: (enabled: boolean) => void;
  setPreferredLanguage: (language: string | null) => void;
  setSubtitleOpacity: (opacity: number) => void;
}

export const useSubtitlePreferencesStore = create<SubtitlePreferencesState>()(
  persist(
    (set) => ({
      subtitlesEnabled: true,
      preferredLanguage: null,
      subtitleOpacity: DEFAULT_SUBTITLE_OPACITY,
      setSubtitlesEnabled: (enabled) => set({ subtitlesEnabled: enabled }),
      setPreferredLanguage: (language) => set({ preferredLanguage: language }),
      setSubtitleOpacity: (opacity) =>
        set({ subtitleOpacity: resolveSubtitleOpacity(opacity) }),
    }),
    {
      name: "subtitle-preferences",
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);
