// The caption clock: a cue comes up and goes away at its own times, read
// from the player's position, however rarely the player's time event fires.
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import { CaptionClockSource, useCaptionCue } from "@/src/hooks/useCaptionCue";
import {
  CAPTION_RESYNC_MS,
  CaptionCue,
  parseCaptionCues,
} from "@/src/utils/captionCues";

// Three cues shorter than a second, each between two whole seconds: the
// once-a-second event never lands inside any of them.
const CUES = parseCaptionCues(`WEBVTT

00:00:01.300 --> 00:00:01.800
one

00:00:02.200 --> 00:00:02.700
two

00:00:10.400 --> 00:00:10.650
three
`);

/** A player whose position follows the (fake) wall clock while playing. */
function fakePlayer(startAt = 0) {
  let position = startAt;
  let playingSince: number | null = Date.now();
  let released = false;
  let reads = 0;
  const now = () =>
    playingSince === null
      ? position
      : position + (Date.now() - playingSince) / 1000;
  const player: CaptionClockSource = {
    get currentTime() {
      reads += 1;
      if (released) throw new Error("released");
      return now();
    },
  };
  return {
    player,
    reads: () => reads,
    pause() {
      position = now();
      playingSince = null;
    },
    play() {
      playingSince = Date.now();
    },
    seek(to: number) {
      position = to;
      if (playingSince !== null) playingSince = Date.now();
    },
    release() {
      released = true;
    },
  };
}

function mount(
  player: CaptionClockSource | null,
  cues: readonly CaptionCue[],
): {
  text: () => string | null;
  seen: string[];
  update: (
    nextPlayer: CaptionClockSource | null,
    nextCues: readonly CaptionCue[],
  ) => void;
  unmount: () => void;
} {
  const shown: { current: CaptionCue | null } = { current: null };
  const seen: string[] = [];
  function Probe(props: {
    player: CaptionClockSource | null;
    cues: readonly CaptionCue[];
  }) {
    const cue = useCaptionCue(props.player, props.cues);
    shown.current = cue;
    if (cue && seen[seen.length - 1] !== cue.text) seen.push(cue.text);
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(<Probe player={player} cues={cues} />);
  });
  return {
    text: () => shown.current?.text ?? null,
    seen,
    update: (nextPlayer, nextCues) =>
      act(() => {
        renderer?.update(<Probe player={nextPlayer} cues={nextCues} />);
      }),
    unmount: () =>
      act(() => {
        renderer?.unmount();
      }),
  };
}

function advance(ms: number) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

describe("useCaptionCue", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows a cue within a few milliseconds of its start and end", () => {
    const { player } = fakePlayer();
    const captions = mount(player, CUES);
    advance(1290);
    expect(captions.text()).toBeNull();
    advance(30); // 1.32 s
    expect(captions.text()).toBe("one");
    advance(470); // 1.79 s
    expect(captions.text()).toBe("one");
    advance(40); // 1.83 s
    expect(captions.text()).toBeNull();
  });

  it("shows every cue that fits between two whole seconds", () => {
    const { player } = fakePlayer();
    const captions = mount(player, CUES);
    // Small steps, so each timer's state change is drawn as it would be on
    // a device (one act() draws once, at its end).
    for (let elapsed = 0; elapsed < 12_000; elapsed += 10) advance(10);
    expect(captions.seen).toEqual(["one", "two", "three"]);
    expect(captions.text()).toBeNull();
  });

  it("shows the cue already under way when it starts", () => {
    const { player } = fakePlayer(2.4);
    expect(mount(player, CUES).text()).toBe("two");
  });

  it("follows a seek within the resync interval, forwards and back", () => {
    const control = fakePlayer();
    const captions = mount(control.player, CUES);
    advance(500);
    control.seek(2.25);
    advance(CAPTION_RESYNC_MS);
    expect(captions.text()).toBe("two");
    control.seek(1.35);
    advance(CAPTION_RESYNC_MS);
    expect(captions.text()).toBe("one");
  });

  it("follows a seek made while paused", () => {
    const control = fakePlayer(5);
    const captions = mount(control.player, CUES);
    control.pause();
    advance(1000);
    control.seek(2.5);
    advance(CAPTION_RESYNC_MS);
    expect(captions.text()).toBe("two");
  });

  it("keeps the cue up while paused and does not spin on the boundary", () => {
    const control = fakePlayer();
    const captions = mount(control.player, CUES);
    advance(1790); // 10 ms before "one" ends
    control.pause();
    const before = control.reads();
    advance(2000);
    expect(captions.text()).toBe("one");
    // One aimed read at the boundary, then the resync rhythm.
    expect(control.reads() - before).toBeLessThanOrEqual(
      2000 / CAPTION_RESYNC_MS + 2,
    );
    control.play();
    advance(CAPTION_RESYNC_MS + 20);
    expect(captions.text()).toBeNull();
  });

  it("reads the player at the resync rhythm away from any cue", () => {
    const control = fakePlayer(20);
    mount(control.player, CUES);
    const before = control.reads();
    advance(10_000);
    expect(control.reads() - before).toBe(10_000 / CAPTION_RESYNC_MS);
  });

  it("never reads the player without cues or without a player", () => {
    const control = fakePlayer(1.4);
    const captions = mount(control.player, []);
    advance(3000);
    expect(control.reads()).toBe(0);
    expect(captions.text()).toBeNull();
    expect(mount(null, CUES).text()).toBeNull();
  });

  it("starts when the cues load and clears when captions are turned off", () => {
    const control = fakePlayer(1.4);
    const captions = mount(control.player, []);
    captions.update(control.player, CUES);
    expect(captions.text()).toBe("one");
    captions.update(control.player, []);
    expect(captions.text()).toBeNull();
    const before = control.reads();
    advance(2000);
    expect(control.reads()).toBe(before);
  });

  it("survives a released player and picks up its replacement", () => {
    const old = fakePlayer(1.4);
    const captions = mount(old.player, CUES);
    expect(captions.text()).toBe("one");
    old.release();
    expect(() => advance(1000)).not.toThrow();
    const next = fakePlayer(2.3);
    captions.update(next.player, CUES);
    expect(captions.text()).toBe("two");
    const oldReads = old.reads();
    advance(1000);
    expect(old.reads()).toBe(oldReads);
  });

  it("stops reading the player once unmounted", () => {
    const control = fakePlayer();
    const captions = mount(control.player, CUES);
    advance(600);
    captions.unmount();
    const before = control.reads();
    advance(5000);
    expect(control.reads()).toBe(before);
  });
});
