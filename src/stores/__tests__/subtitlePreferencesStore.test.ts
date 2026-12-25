jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);

import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  DEFAULT_SUBTITLE_OPACITY,
  SUBTITLE_OPACITY_OPTIONS,
  formatSubtitleOpacity,
  resolveSubtitleOpacity,
  useSubtitlePreferencesStore,
} from "../subtitlePreferencesStore";

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("caption opacity preference", () => {
  it("starts fully opaque, which is also one of the choices", () => {
    expect(useSubtitlePreferencesStore.getState().subtitleOpacity).toBe(1);
    expect(SUBTITLE_OPACITY_OPTIONS).toContain(DEFAULT_SUBTITLE_OPACITY);
  });

  it("labels each choice as a percentage", () => {
    expect(SUBTITLE_OPACITY_OPTIONS.map(formatSubtitleOpacity)).toEqual([
      "100%",
      "75%",
      "50%",
      "25%",
    ]);
  });

  it("keeps the chosen opacity and writes it to storage", async () => {
    useSubtitlePreferencesStore.getState().setSubtitleOpacity(0.5);
    expect(useSubtitlePreferencesStore.getState().subtitleOpacity).toBe(0.5);

    await flush();
    const stored = await AsyncStorage.getItem("subtitle-preferences");
    expect(JSON.parse(stored as string).state.subtitleOpacity).toBe(0.5);
  });

  it("leaves the language preferences alone", () => {
    const { setPreferredLanguage, setSubtitleOpacity } =
      useSubtitlePreferencesStore.getState();
    setPreferredLanguage("English");
    setSubtitleOpacity(0.75);
    const state = useSubtitlePreferencesStore.getState();
    expect(state.preferredLanguage).toBe("English");
    expect(state.subtitlesEnabled).toBe(true);
  });

  it("never stores a value that would hide the captions", () => {
    const { setSubtitleOpacity } = useSubtitlePreferencesStore.getState();
    setSubtitleOpacity(0);
    expect(useSubtitlePreferencesStore.getState().subtitleOpacity).toBe(0.25);
    setSubtitleOpacity(7);
    expect(useSubtitlePreferencesStore.getState().subtitleOpacity).toBe(1);
    setSubtitleOpacity(Number.NaN);
    expect(useSubtitlePreferencesStore.getState().subtitleOpacity).toBe(1);
  });

  it("reads a missing or malformed value as fully opaque", () => {
    expect(resolveSubtitleOpacity(undefined)).toBe(1);
    expect(resolveSubtitleOpacity(null)).toBe(1);
    expect(resolveSubtitleOpacity("0.5")).toBe(1);
    expect(resolveSubtitleOpacity(0.75)).toBe(0.75);
  });
});
