// The caption's opacity setting reaches the text the viewer sees.
jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);
jest.mock("@/src/data/services/captionService", () => ({
  loadCaptionCues: jest.fn(() => Promise.resolve([])),
}));
jest.mock("@/src/hooks/useCaptionCue", () => ({
  useCaptionCue: jest.fn(() => ({
    start: 0,
    end: 5,
    text: "Hello",
    runs: [{ text: "Hello" }],
  })),
}));

import React from "react";
import { StyleSheet } from "react-native";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import {
  SUBTITLE_BACKGROUND_OPTIONS,
  SUBTITLE_STYLES,
} from "@/src/components/Video/CaptionControls";
import SubtitlePlayer from "@/src/components/Video/SubtitlePlayer";

const CAPTIONS = {
  English: {
    srcLang: "en",
    url: "https://example.test/en.vtt",
    lastModified: "",
    sourceServerId: "default",
  },
};

async function captionStyle(props: {
  selectedSubtitleOpacity?: number;
  opaqueBackground?: boolean;
}) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      <SubtitlePlayer
        player={{ currentTime: 1 }}
        captionURLs={CAPTIONS}
        selectedCaptionLanguage="English"
        selectedSubtitleStyle={SUBTITLE_STYLES[1]}
        selectedSubtitleBackground={
          SUBTITLE_BACKGROUND_OPTIONS[props.opaqueBackground ? 2 : 0]
        }
        selectedSubtitleOpacity={props.selectedSubtitleOpacity}
      />,
    );
  });
  const text = renderer.root.findByProps({ testID: "subtitle-text" });
  const style = StyleSheet.flatten(text.props.style);
  act(() => renderer.unmount());
  return style;
}

describe("SubtitlePlayer opacity", () => {
  it("draws fully opaque when no opacity is given", async () => {
    expect((await captionStyle({})).opacity).toBe(1);
  });

  it("draws the caption at the chosen opacity", async () => {
    expect((await captionStyle({ selectedSubtitleOpacity: 0.5 })).opacity).toBe(
      0.5,
    );
  });

  it("keeps the chosen background and text style beside the opacity", async () => {
    const style = await captionStyle({
      selectedSubtitleOpacity: 0.25,
      opaqueBackground: true,
    });
    expect(style.opacity).toBe(0.25);
    expect(style.backgroundColor).toBe(
      SUBTITLE_BACKGROUND_OPTIONS[2].backgroundColor,
    );
    expect(style.color).toBe(SUBTITLE_STYLES[1].textStyle.color);
  });

  it("never draws an invisible caption from a bad value", async () => {
    expect((await captionStyle({ selectedSubtitleOpacity: 0 })).opacity).toBe(
      0.25,
    );
  });
});
