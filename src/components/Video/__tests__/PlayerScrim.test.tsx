import React from "react";
import { Dimensions, StyleSheet } from "react-native";
import TestRenderer, { act } from "react-test-renderer";

import PlayerScrim from "@/src/components/Video/PlayerScrim";
import { SCRIM_STRIP } from "@/src/utils/playerScrim";

const strip = (renderer: TestRenderer.ReactTestRenderer, id: string) => {
  const [view] = renderer.root.findAll(
    (node) =>
      node.props.testID === `player-scrim-strip-${id}` &&
      typeof node.type === "string",
  );
  return StyleSheet.flatten(view.props.style);
};

describe("PlayerScrim", () => {
  const { width, height } = Dimensions.get("window");
  let renderer!: TestRenderer.ReactTestRenderer;

  beforeEach(() => {
    jest.useFakeTimers();
    act(() => {
      renderer = TestRenderer.create(<PlayerScrim mode="controls" dim={0} />);
    });
  });
  afterEach(() => {
    act(() => renderer.unmount());
    jest.useRealTimers();
  });

  it.each(["top", "bottom", "episodes"])(
    "draws the %s gradient as a thin strip stretched across the picture",
    (id) => {
      const style = strip(renderer, id);
      expect(style.width).toBe(SCRIM_STRIP);
      // In the middle of the picture, stretched both ways past its edges.
      expect(style.left).toBe((width - SCRIM_STRIP) / 2);
      const [{ scaleX }] = style.transform as [{ scaleX: number }];
      expect(scaleX * SCRIM_STRIP).toBeGreaterThan(width);
      // Its full height is drawn: that is the way the gradient runs.
      expect(style.top).toBe(0);
      expect(style.bottom).toBe(0);
    },
  );

  it("draws the gradient at the right as a strip stretched down the picture", () => {
    const style = strip(renderer, "right");
    expect(style.height).toBe(SCRIM_STRIP);
    expect(style.top).toBe((height - SCRIM_STRIP) / 2);
    const [{ scaleY }] = style.transform as [{ scaleY: number }];
    expect(scaleY * SCRIM_STRIP).toBeGreaterThan(height);
    expect(style.left).toBe(0);
    expect(style.right).toBe(0);
  });
});
