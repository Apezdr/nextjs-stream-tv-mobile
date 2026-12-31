// src/stores/previewPreferencesStore.ts
//
// Whether the TV episode picker plays previews: a clip of the episode whose
// card the focus rests on, over the episode that is playing. Kept on the
// device, like the other preference stores, and it survives sign-out.

import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

interface PreviewPreferencesState {
  /** The switch in Settings. On unless the viewer turned it off. */
  episodePreviews: boolean;
  /**
   * True once the stored choice has been read (or found missing). Until
   * then nothing is previewed: a viewer who turned previews off must not
   * get one because the picker opened first.
   */
  hasHydrated: boolean;
  setEpisodePreviews: (enabled: boolean) => void;
}

export const usePreviewPreferencesStore = create<PreviewPreferencesState>()(
  persist(
    (set) => ({
      episodePreviews: true,
      hasHydrated: false,
      setEpisodePreviews: (enabled) => set({ episodePreviews: enabled }),
    }),
    {
      name: "preview-preferences",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ episodePreviews: state.episodePreviews }),
      // Fires after the read settles either way: an empty or unreadable
      // store still answers.
      onRehydrateStorage: () => () => {
        usePreviewPreferencesStore.setState({ hasHydrated: true });
      },
    },
  ),
);

/** Whether the episode picker previews episodes on this device. */
export function useEpisodePreviewsEnabled(): boolean {
  return usePreviewPreferencesStore(
    (state) => state.hasHydrated && state.episodePreviews,
  );
}
