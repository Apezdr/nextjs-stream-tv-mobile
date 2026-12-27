// A title that has just been opened is loading, not paused: the controls
// stay away until it plays, or until it has taken too long.
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import { PlayerOpeningInput, usePlayerOpening } from "../usePlayerOpening";

import { OPENING_CONTROLS_MS } from "@/src/utils/playerScrim";

describe("usePlayerOpening", () => {
  let opening: boolean;
  let renderer: ReactTestRenderer;

  function Probe(props: PlayerOpeningInput) {
    opening = usePlayerOpening(props);
    return null;
  }
  const set = (props: PlayerOpeningInput) =>
    act(() => {
      if (renderer) renderer.update(<Probe {...props} />);
      else renderer = create(<Probe {...props} />);
    });
  const wait = (ms: number) =>
    act(() => {
      jest.advanceTimersByTime(ms);
    });

  const LOADING: PlayerOpeningInput = { isPlaying: false, status: "loading" };
  const READY: PlayerOpeningInput = { isPlaying: false, status: "readyToPlay" };
  const PLAYING: PlayerOpeningInput = {
    isPlaying: true,
    status: "readyToPlay",
  };

  beforeEach(() => {
    jest.useFakeTimers();
    renderer = undefined as unknown as ReactTestRenderer;
  });
  afterEach(() => {
    act(() => renderer?.unmount());
    jest.useRealTimers();
  });

  it("lasts from when the controls appear until the video first plays", () => {
    set(LOADING);
    expect(opening).toBe(true);
    // Its first frame can sit ready while the resume position is applied.
    set(READY);
    expect(opening).toBe(true);
    set(PLAYING);
    expect(opening).toBe(false);
  });

  it("is over for good once the video has played", () => {
    set(LOADING);
    set(PLAYING);
    // A pause, a skip and a rebuffer are not an opening.
    set(READY);
    expect(opening).toBe(false);
    set(LOADING);
    expect(opening).toBe(false);
    wait(OPENING_CONTROLS_MS);
    expect(opening).toBe(false);
  });

  it("is not one when the controls appear over a video that is playing", () => {
    set(PLAYING);
    expect(opening).toBe(false);
    set(READY);
    expect(opening).toBe(false);
  });

  it("gives up on a title that takes too long to start", () => {
    set(LOADING);
    wait(OPENING_CONTROLS_MS - 1);
    expect(opening).toBe(true);
    wait(1);
    expect(opening).toBe(false);
    // And does not come back when it does start.
    set(PLAYING);
    set(READY);
    expect(opening).toBe(false);
  });

  it("gives up at once on a title that fails", () => {
    set(LOADING);
    set({ isPlaying: false, status: "error" });
    expect(opening).toBe(false);
  });

  it("makes way for an episode switch, whose progress the controls show", () => {
    set({ ...LOADING, isEpisodeSwitching: true });
    expect(opening).toBe(false);
    set(LOADING);
    expect(opening).toBe(true);
  });
});
