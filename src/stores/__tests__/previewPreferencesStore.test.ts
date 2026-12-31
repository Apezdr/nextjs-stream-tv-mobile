jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);

import AsyncStorage from "@react-native-async-storage/async-storage";

import { usePreviewPreferencesStore } from "../previewPreferencesStore";

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("the episode previews switch", () => {
  it("is on until the viewer turns it off", () => {
    expect(usePreviewPreferencesStore.getState().episodePreviews).toBe(true);
  });

  it("says the stored choice has been read once it has, with nothing stored", async () => {
    await flush();
    expect(usePreviewPreferencesStore.getState().hasHydrated).toBe(true);
  });

  it("keeps the choice and writes it to storage, and nothing else", async () => {
    usePreviewPreferencesStore.getState().setEpisodePreviews(false);
    expect(usePreviewPreferencesStore.getState().episodePreviews).toBe(false);

    await flush();
    const stored = await AsyncStorage.getItem("preview-preferences");
    expect(JSON.parse(stored as string).state).toEqual({
      episodePreviews: false,
    });
  });

  it("reads a stored choice back", async () => {
    // As at the start of the app: nothing read yet, the choice in storage.
    usePreviewPreferencesStore.setState({
      episodePreviews: true,
      hasHydrated: false,
    });
    await flush(); // the store's own write of that
    await AsyncStorage.setItem(
      "preview-preferences",
      JSON.stringify({ state: { episodePreviews: false }, version: 0 }),
    );
    await usePreviewPreferencesStore.persist.rehydrate();
    expect(usePreviewPreferencesStore.getState()).toMatchObject({
      episodePreviews: false,
      hasHydrated: true,
    });
  });
});
