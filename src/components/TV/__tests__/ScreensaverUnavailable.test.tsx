import React from "react";
import { StyleSheet } from "react-native";
import TestRenderer, { act } from "react-test-renderer";

import {
  NOTICE_TOP_REACH,
  ScreensaverUnavailable,
} from "@/src/components/TV/ScreensaverUnavailable";

// One move: the wait, then the fade out that ends in the new corner.
const MOVE_MS = 20_000 + 600;

const cornerOf = (renderer: TestRenderer.ReactTestRenderer) => {
  const { top, bottom, left, right } = StyleSheet.flatten(
    (renderer.toJSON() as TestRenderer.ReactTestRendererJSON).props.style,
  );
  return `${top !== undefined ? "top" : ""}${bottom !== undefined ? "bottom" : ""}-${left !== undefined ? "left" : ""}${right !== undefined ? "right" : ""}`;
};

const visit = (element: React.ReactElement, moves: number) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  const seen = [cornerOf(renderer)];
  for (let move = 0; move < moves; move += 1) {
    act(() => {
      jest.advanceTimersByTime(MOVE_MS);
    });
    seen.push(cornerOf(renderer));
  }
  act(() => renderer.unmount());
  return seen;
};

describe("ScreensaverUnavailable", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("goes round all four corners", () => {
    expect(visit(<ScreensaverUnavailable />, 4)).toEqual([
      "top-left",
      "top-right",
      "bottom-right",
      "bottom-left",
      "top-left",
    ]);
  });

  it("keeps to the top corners when asked, clear of captions at the bottom", () => {
    expect(visit(<ScreensaverUnavailable corners="top" />, 3)).toEqual([
      "top-left",
      "top-right",
      "top-left",
      "top-right",
    ]);
  });

  it("shows the words it is given", () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <ScreensaverUnavailable title="Paused" subtitle="Press OK" />,
      );
    });
    const texts = renderer.root
      .findAll((node) => (node.type as unknown) === "Text")
      .map((node) => node.props.children);
    expect(texts).toEqual(["Paused", "Press OK"]);
    act(() => renderer.unmount());
  });

  it("reaches no further down than the room kept for it", () => {
    // Inset 72, a drift of up to 24 and two lines of text.
    expect(NOTICE_TOP_REACH).toBeGreaterThanOrEqual(72 + 24 + 29 + 6 + 21);
  });
});
