// The TV player's button row is drawn for a title with a length, and holds
// the focus while the settings panel is open. While a replaced source loads
// the player has no length: the row must keep its place through that.
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import { knownLength, usePlayerLength } from "../usePlayerLength";

// What expo-video's Android player reports while a replaced source loads:
// media3's "time not set" (Long.MIN_VALUE + 1 ms) as a float of seconds.
const ANDROID_UNSET = -9223372474941440;

describe("knownLength", () => {
  it("is the length a player reports", () => {
    expect(knownLength(648)).toBe(648);
    expect(knownLength(0.5)).toBe(0.5);
  });

  it("is 0 for what is not a length", () => {
    expect(knownLength(ANDROID_UNSET)).toBe(0);
    expect(knownLength(-1)).toBe(0);
    expect(knownLength(0)).toBe(0);
    expect(knownLength(NaN)).toBe(0);
    expect(knownLength(Infinity)).toBe(0);
    expect(knownLength(undefined)).toBe(0);
    expect(knownLength(null)).toBe(0);
  });
});

describe("usePlayerLength", () => {
  let length: ReturnType<typeof usePlayerLength>;
  let renderer: ReactTestRenderer;
  const player = { duration: 0 };

  function Probe({ tick }: { tick: number }) {
    length = usePlayerLength(player, "readyToPlay", tick);
    return null;
  }
  // The player's length changes without an event: the hook looks again when
  // the time moves.
  let tick = 0;
  const report = (duration: number) => {
    player.duration = duration;
    tick += 1;
    act(() => renderer.update(<Probe tick={tick} />));
  };
  const mount = (duration: number) => {
    player.duration = duration;
    act(() => {
      renderer = create(<Probe tick={tick} />);
    });
  };
  afterEach(() => act(() => renderer.unmount()));

  it("has no length until the player has one", () => {
    mount(0);
    expect(length).toEqual({ duration: 0, hadLength: false });
    report(648);
    expect(length).toEqual({ duration: 648, hadLength: true });
  });

  it("starts with the length of a source that has loaded", () => {
    mount(648);
    expect(length).toEqual({ duration: 648, hadLength: true });
  });

  it("has no length while a replaced source loads, and has still had one", () => {
    mount(648);
    report(ANDROID_UNSET);
    expect(length).toEqual({ duration: 0, hadLength: true });
    report(600);
    expect(length).toEqual({ duration: 600, hadLength: true });
  });

  it("keeps the length it holds when the player reports nothing", () => {
    mount(648);
    report(0);
    expect(length).toEqual({ duration: 648, hadLength: true });
    report(NaN);
    expect(length).toEqual({ duration: 648, hadLength: true });
  });

  it("does not take a player's unset length for a first length", () => {
    mount(ANDROID_UNSET);
    expect(length).toEqual({ duration: 0, hadLength: false });
  });
});
