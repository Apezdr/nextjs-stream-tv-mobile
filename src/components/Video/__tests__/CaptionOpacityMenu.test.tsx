// The Opacity row in the caption settings, on TV and on mobile: four
// choices, the current one marked, and a press reports the new value.
jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);
// The icon font loads on a promise, which would resolve after the test.
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

import React from "react";
import {
  ReactTestInstance,
  ReactTestRenderer,
  act,
  create,
} from "react-test-renderer";

import MobileCaptionControls from "@/src/components/Mobile/Video/MobileCaptionControls";
import CaptionControls from "@/src/components/Video/CaptionControls";

// The TV row is a FlatList, which batches its cells on a timer; held still
// here so it cannot fire after a test has finished.
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const LABELS = ["100%", "75%", "50%", "25%"].map(
  (label) => `Caption opacity ${label}`,
);

/** Every button under `root`, once each, in the order drawn. */
function buttons(root: ReactTestInstance) {
  const seen = new Set<unknown>();
  return root.findAll((node) => {
    const { onPress } = node.props;
    if (typeof onPress !== "function" || seen.has(onPress)) return false;
    seen.add(onPress);
    return true;
  });
}

const opacityChoices = (root: ReactTestInstance) =>
  buttons(root).filter((node) =>
    String(node.props.accessibilityLabel ?? "").startsWith("Caption opacity"),
  );

describe.each([
  ["TV", CaptionControls, "onActivityReset"],
  ["mobile", MobileCaptionControls, "onShowControls"],
] as const)("caption opacity menu (%s)", (_name, Controls, activity) => {
  function open(selectedSubtitleOpacity?: number) {
    const onSubtitleOpacityChange = jest.fn();
    const onActivity = jest.fn();
    const Component = Controls as React.ComponentType<Record<string, unknown>>;
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <Component
          selectedSubtitleOpacity={selectedSubtitleOpacity}
          onSubtitleOpacityChange={onSubtitleOpacityChange}
          {...{ [activity]: onActivity }}
        />,
      );
    });
    // With no caption tracks the row holds the settings button alone.
    expect(opacityChoices(renderer.root)).toHaveLength(0);
    expect(buttons(renderer.root)).toHaveLength(1);
    act(() => buttons(renderer.root)[0].props.onPress());
    return { renderer, onSubtitleOpacityChange, onActivity };
  }

  it("offers the four choices once the settings are open", () => {
    const { renderer } = open();
    expect(
      opacityChoices(renderer.root).map(
        (node) => node.props.accessibilityLabel,
      ),
    ).toEqual(LABELS);
  });

  it("marks 100% when nothing was chosen, and the chosen one after", () => {
    const selected = (renderer: ReactTestRenderer) =>
      opacityChoices(renderer.root)
        .filter((node) => node.props.accessibilityState?.selected)
        .map((node) => node.props.accessibilityLabel);
    expect(selected(open().renderer)).toEqual([LABELS[0]]);
    expect(selected(open(0.5).renderer)).toEqual([LABELS[2]]);
  });

  it("reports the pressed choice and counts it as activity", () => {
    const { renderer, onSubtitleOpacityChange, onActivity } = open();
    onActivity.mockClear();
    act(() => opacityChoices(renderer.root)[3].props.onPress());
    expect(onSubtitleOpacityChange).toHaveBeenCalledWith(0.25);
    expect(onActivity).toHaveBeenCalledTimes(1);
  });
});
