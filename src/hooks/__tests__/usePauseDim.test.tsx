// The paused picture darkens, and only a pause does it: loading, a skip and
// a rebuffer all stop the player "playing" without the viewer pausing.
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import {
  PAUSE_DIM_DELAY_MS,
  PauseDimInput,
  pauseDimIntent,
  usePauseDim,
} from "../usePauseDim";

describe("pauseDimIntent", () => {
  const intent = (input: PauseDimInput, hasPlayed = true) =>
    pauseDimIntent({ ...input, hasPlayed });

  it("asks for the dim when the player is ready and not playing", () => {
    expect(intent({ isPlaying: false, status: "readyToPlay" })).toBe("dim");
  });

  it("clears it when the video plays", () => {
    expect(intent({ isPlaying: true, status: "readyToPlay" })).toBe("clear");
    expect(intent({ isPlaying: true, status: "loading" })).toBe("clear");
  });

  it("clears it for an episode switch and for an error", () => {
    expect(
      intent({
        isPlaying: false,
        status: "readyToPlay",
        isEpisodeSwitching: true,
      }),
    ).toBe("clear");
    expect(intent({ isPlaying: false, status: "error" })).toBe("clear");
  });

  it("leaves it alone while the player loads or sits idle", () => {
    expect(intent({ isPlaying: false, status: "loading" })).toBe("hold");
    expect(intent({ isPlaying: false, status: "idle" })).toBe("hold");
  });

  it("leaves a title alone that is ready and has not played yet", () => {
    expect(intent({ isPlaying: false, status: "readyToPlay" }, false)).toBe(
      "hold",
    );
  });
});

describe("usePauseDim", () => {
  let dimmed: boolean;
  let renderer: ReactTestRenderer;

  function Probe(props: PauseDimInput) {
    dimmed = usePauseDim(props);
    return null;
  }
  const set = (props: PauseDimInput) =>
    act(() => {
      if (renderer) renderer.update(<Probe {...props} />);
      else renderer = create(<Probe {...props} />);
    });
  const wait = (ms: number) =>
    act(() => {
      jest.advanceTimersByTime(ms);
    });

  const PLAYING: PauseDimInput = { isPlaying: true, status: "readyToPlay" };
  const PAUSED: PauseDimInput = { isPlaying: false, status: "readyToPlay" };
  const SEEKING: PauseDimInput = { isPlaying: false, status: "loading" };

  beforeEach(() => {
    jest.useFakeTimers();
    dimmed = false;
    renderer = undefined as unknown as ReactTestRenderer;
  });
  afterEach(() => {
    act(() => renderer?.unmount());
    jest.useRealTimers();
  });

  it("darkens a paused picture after the delay, not before", () => {
    set(PLAYING);
    set(PAUSED);
    wait(PAUSE_DIM_DELAY_MS - 1);
    expect(dimmed).toBe(false);
    wait(1);
    expect(dimmed).toBe(true);
  });

  it("clears at once when the video plays again", () => {
    set(PLAYING);
    set(PAUSED);
    wait(PAUSE_DIM_DELAY_MS);
    expect(dimmed).toBe(true);
    set(PLAYING);
    expect(dimmed).toBe(false);
  });

  it("stays dark through a skip made while paused", () => {
    set(PLAYING);
    set(PAUSED);
    wait(PAUSE_DIM_DELAY_MS);
    set(SEEKING);
    expect(dimmed).toBe(true);
    set(PAUSED);
    expect(dimmed).toBe(true);
  });

  it("does not darken a title that is opening", () => {
    set({ isPlaying: false, status: "loading" });
    wait(PAUSE_DIM_DELAY_MS * 5);
    expect(dimmed).toBe(false);
    // Its first frame is up and the resume position has not arrived yet.
    set(PAUSED);
    wait(PAUSE_DIM_DELAY_MS * 5);
    expect(dimmed).toBe(false);
    // Once it has played, a pause darkens it.
    set(PLAYING);
    set(PAUSED);
    wait(PAUSE_DIM_DELAY_MS);
    expect(dimmed).toBe(true);
  });

  it("does not darken for a skip or a rebuffer while playing", () => {
    set(PLAYING);
    set(SEEKING);
    wait(PAUSE_DIM_DELAY_MS * 5);
    expect(dimmed).toBe(false);
    // Ready an instant before `playing` turns true again.
    set(PAUSED);
    wait(PAUSE_DIM_DELAY_MS - 100);
    set(PLAYING);
    wait(PAUSE_DIM_DELAY_MS);
    expect(dimmed).toBe(false);
  });

  it("starts the delay again when a skip interrupts it", () => {
    set(PLAYING);
    set(PAUSED);
    wait(PAUSE_DIM_DELAY_MS - 100);
    set(SEEKING);
    wait(PAUSE_DIM_DELAY_MS);
    expect(dimmed).toBe(false);
    set(PAUSED);
    wait(PAUSE_DIM_DELAY_MS);
    expect(dimmed).toBe(true);
  });

  it("clears for an episode switch", () => {
    set(PLAYING);
    set(PAUSED);
    wait(PAUSE_DIM_DELAY_MS);
    set({ ...PAUSED, isEpisodeSwitching: true });
    expect(dimmed).toBe(false);
  });
});
