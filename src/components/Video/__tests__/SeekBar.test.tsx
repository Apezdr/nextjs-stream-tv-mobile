// The TV player's seek bar skips 10 s on LEFT and RIGHT while it has the
// focus. It hears every key the app is sent, the settings panel's and the
// episode overlay's too, and those are not for it.
// The icon font loads on a promise, which would resolve after the test.
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

// The listener is the latest render's, as with the real hook.
let mockKeyHandler: ((event: unknown) => void) | null = null;
jest.mock("react-native/Libraries/Components/TV/useTVEventHandler", () => ({
  __esModule: true,
  default: (handler: (event: unknown) => void) => {
    mockKeyHandler = handler;
  },
}));

// The bar's loading shimmer is the only thing it animates.
jest.mock("react-native-reanimated", () => {
  const { useRef } = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (value: number) => useRef({ value }).current,
    useAnimatedStyle: () => ({}),
    withTiming: (value: number) => value,
    withRepeat: (value: number) => value,
    withSequence: (...values: number[]) => values[values.length - 1],
    cancelAnimation: () => {},
  };
});

const mockStartContinuousActivity = jest.fn();
const mockStopContinuousActivity = jest.fn();
jest.mock("@/src/context/RemoteActivityContext", () => ({
  useRemoteActivity: () => ({
    startContinuousActivity: mockStartContinuousActivity,
    stopContinuousActivity: mockStopContinuousActivity,
  }),
}));

import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import SeekBar from "@/src/components/Video/SeekBar";

type Props = React.ComponentProps<typeof SeekBar>;

describe("SeekBar and the remote", () => {
  let renderer: ReactTestRenderer;
  const onSeek = jest.fn();
  const onSeekBy = jest.fn();
  const onSeekStart = jest.fn();

  const element = (props: Partial<Props> = {}) => (
    <SeekBar
      currentTime={100}
      duration={600}
      onSeek={onSeek}
      onSeekBy={onSeekBy}
      onSeekStart={onSeekStart}
      {...props}
    />
  );
  const draw = (props: Partial<Props> = {}) =>
    act(() => {
      renderer = create(element(props));
    });
  const update = (props: Partial<Props>) =>
    act(() => renderer.update(element(props)));
  // The bar is one pressable: the view that can take the focus.
  const bar = () =>
    renderer.root.findAll(
      (node) =>
        node.props.isTVSelectable === true &&
        typeof node.props.onFocus === "function",
    )[0];
  const focus = () => act(() => bar().props.onFocus());
  const key = (eventType: string, eventKeyAction: 0 | 1) =>
    act(() => mockKeyHandler?.({ eventType, eventKeyAction }));
  const press = (eventType: string) => {
    key(eventType, 0);
    key(eventType, 1);
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });
  afterEach(() => {
    act(() => renderer.unmount());
    jest.useRealTimers();
  });

  it("skips 10 s each way while it has the focus", () => {
    draw();
    focus();
    press("right");
    expect(onSeekBy).toHaveBeenLastCalledWith(10);
    press("left");
    expect(onSeekBy).toHaveBeenLastCalledWith(-10);
    expect(onSeekBy).toHaveBeenCalledTimes(2);
  });

  it("leaves the keys alone without the focus", () => {
    draw();
    press("right");
    press("left");
    expect(onSeekBy).not.toHaveBeenCalled();
  });

  it("leaves the keys alone while the remote is in another window", () => {
    draw({ remoteElsewhere: true });
    // The view in focus in the player's own window, as it is after the
    // button that opened the panel has gone from under the focus.
    focus();
    press("right");
    press("left");
    expect(onSeekBy).not.toHaveBeenCalled();
    // A held key does not start a scrub either.
    key("longRight", 0);
    key("longRight", 1);
    expect(onSeekStart).not.toHaveBeenCalled();
    expect(onSeek).not.toHaveBeenCalled();
  });

  it("takes the keys again once the other window has closed", () => {
    draw({ remoteElsewhere: true });
    focus();
    press("right");
    expect(onSeekBy).not.toHaveBeenCalled();
    update({ remoteElsewhere: false });
    press("right");
    expect(onSeekBy).toHaveBeenCalledWith(10);
    expect(onSeekBy).toHaveBeenCalledTimes(1);
  });
});
