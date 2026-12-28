// Restart, in the TV player's title row beside Back: it takes two presses,
// and forgets the first when the focus leaves or the controls go.
// The icon font loads on a promise, which would resolve after the test.
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

import React from "react";
import { StyleSheet, Text } from "react-native";
import {
  ReactTestInstance,
  ReactTestRenderer,
  act,
  create,
} from "react-test-renderer";

import RestartButton, {
  RESTART_CONFIRM,
  RESTART_NAME,
  RESTART_NOT_READY,
} from "@/src/components/Video/PlayerPanel/RestartButton";

const opened = new Set<ReactTestRenderer>();
afterEach(() => {
  act(() => opened.forEach((renderer) => renderer.unmount()));
  opened.clear();
});

type Props = React.ComponentProps<typeof RestartButton>;

function draw(props: Partial<Props> = {}) {
  const onRestart = jest.fn();
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<RestartButton onRestart={onRestart} {...props} />);
  });
  opened.add(renderer);
  const update = (next: Partial<Props>) =>
    act(() =>
      renderer.update(
        <RestartButton onRestart={onRestart} {...props} {...next} />,
      ),
    );
  return { root: renderer.root, onRestart, update };
}

/**
 * The button as it is drawn: the one thing here that takes a press. Found
 * by name, as React Native's Pressable is wrapped on export.
 */
const button = (root: ReactTestInstance) => {
  const [pressable] = root.findAll((node) => {
    if (typeof node.type === "string") return false;
    const type = node.type as { displayName?: string; name?: string };
    return (type.displayName ?? type.name) === "Pressable";
  });
  return pressable;
};
const press = (root: ReactTestInstance) =>
  act(() => button(root).props.onPress());
const blur = (root: ReactTestInstance) =>
  act(() => button(root).props.onBlur());
/** The words drawn on it: none while it is only its icon. */
const words = (root: ReactTestInstance) =>
  root
    .findAllByType(Text)
    .map((text) => text.props.children)
    .filter((children): children is string => typeof children === "string");
/** How it is drawn: faint while there is nothing to restart. */
const opacity = (root: ReactTestInstance) => {
  const style = button(root).props.style;
  return StyleSheet.flatten(
    typeof style === "function"
      ? style({ focused: false, pressed: false })
      : style,
  ).opacity;
};

describe("RestartButton", () => {
  it("is its icon, named for a screen reader", () => {
    const { root } = draw();
    expect(words(root)).toEqual([]);
    expect(button(root).props.testID).toBe("player-button-restart");
    expect(button(root).props.accessibilityLabel).toBe(RESTART_NAME);
    expect(button(root).props.accessibilityRole).toBe("button");
  });

  it("restarts only on a second press, and says so after the first", () => {
    const { root, onRestart } = draw();
    press(root);
    expect(onRestart).not.toHaveBeenCalled();
    expect(words(root)).toEqual([RESTART_CONFIRM]);
    expect(button(root).props.accessibilityLabel).toBe(RESTART_CONFIRM);

    press(root);
    expect(onRestart).toHaveBeenCalledTimes(1);
    // And is ready to be asked again, from the start.
    expect(words(root)).toEqual([]);
    press(root);
    expect(onRestart).toHaveBeenCalledTimes(1);
  });

  it("forgets the first press when the focus moves away", () => {
    const { root, onRestart } = draw();
    press(root);
    blur(root);
    expect(words(root)).toEqual([]);
    press(root);
    expect(onRestart).not.toHaveBeenCalled();
  });

  it("forgets the first press when the controls go", () => {
    const { root, onRestart, update } = draw({ focusable: true });
    press(root);
    update({ focusable: false });
    expect(words(root)).toEqual([]);
    // Shown again, it starts over: one press does not restart.
    update({ focusable: true });
    press(root);
    expect(onRestart).not.toHaveBeenCalled();
    expect(words(root)).toEqual([RESTART_CONFIRM]);
  });

  it("keeps the focus off it while the controls are hidden", () => {
    const { root, update } = draw({ focusable: false });
    expect(button(root).props.focusable).toBe(false);
    expect(button(root).props.isTVSelectable).toBe(false);
    update({ focusable: true });
    expect(button(root).props.focusable).toBe(true);
  });

  it("does nothing, drawn faint, while there is nothing to restart", () => {
    const { root, onRestart, update } = draw({ ready: false });
    expect(opacity(root)).toBeLessThan(1);
    expect(button(root).props.accessibilityLabel).toBe(RESTART_NOT_READY);
    // It still takes the focus: it is not taken from under a viewer. So it
    // is not reported as disabled, which on Android stops a view taking the
    // focus for good.
    expect(button(root).props.focusable).toBe(true);
    expect(button(root).props.accessibilityState).toBeUndefined();
    expect(button(root).props.disabled).toBeUndefined();
    press(root);
    press(root);
    expect(onRestart).not.toHaveBeenCalled();
    expect(words(root)).toEqual([]);

    update({ ready: true });
    expect(opacity(root)).toBeUndefined();
    expect(button(root).props.accessibilityLabel).toBe(RESTART_NAME);
    press(root);
    press(root);
    expect(onRestart).toHaveBeenCalledTimes(1);
  });

  it("forgets the first press when the video it was for is being replaced", () => {
    const { root, onRestart, update } = draw();
    press(root);
    update({ ready: false });
    update({ ready: true });
    press(root);
    expect(onRestart).not.toHaveBeenCalled();
  });
});
