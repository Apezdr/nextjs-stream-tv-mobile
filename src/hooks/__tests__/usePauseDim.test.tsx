// The paused picture darkens, and only a pause does it: loading, a skip and
// a rebuffer all stop the player "playing" without the viewer pausing.
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import {
  PAUSE_DIM_DELAY_MS,
  PauseDimInput,
  pauseDimIntent,
  usePauseDim,
  PREVIEW_HOLD_RELEASE_MS,
  usePauseIdleStage,
  usePauseResume,
  usePreviewHold,
} from "../usePauseDim";

import { PAUSE_IDLE_STAGE_MS } from "@/src/utils/playerScrim";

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

  it("is clear in the very render the video plays again in", () => {
    const seen: boolean[] = [];
    function Recorder(props: PauseDimInput) {
      seen.push(usePauseDim(props));
      return null;
    }
    act(() => {
      renderer = create(<Recorder {...PLAYING} />);
    });
    act(() => renderer.update(<Recorder {...PAUSED} />));
    wait(PAUSE_DIM_DELAY_MS);
    expect(seen[seen.length - 1]).toBe(true);
    seen.length = 0;
    act(() => renderer.update(<Recorder {...PLAYING} />));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(true);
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

describe("usePauseIdleStage", () => {
  let stage: number | null = null;
  const Probe = (props: { paused: boolean; isRemoteActive: boolean }) => {
    stage = usePauseIdleStage(props.paused, props.isRemoteActive);
    return null;
  };
  let renderer: ReactTestRenderer;
  const render = (paused: boolean, isRemoteActive: boolean) => {
    act(() => {
      if (renderer) {
        renderer.update(
          <Probe paused={paused} isRemoteActive={isRemoteActive} />,
        );
      } else {
        renderer = create(
          <Probe paused={paused} isRemoteActive={isRemoteActive} />,
        );
      }
    });
  };
  const wait = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

  beforeEach(() => {
    jest.useFakeTimers();
    stage = null;
    renderer = undefined as unknown as ReactTestRenderer;
  });
  afterEach(() => {
    act(() => renderer?.unmount());
    jest.useRealTimers();
  });

  it("stays at 0 while the remote is in use", () => {
    render(true, true);
    wait(PAUSE_IDLE_STAGE_MS[2] + 1000);
    expect(stage).toBe(0);
  });

  it("stays at 0 while nothing is paused", () => {
    render(false, false);
    wait(PAUSE_IDLE_STAGE_MS[2] + 1000);
    expect(stage).toBe(0);
  });

  it("goes through the stages as a pause is left alone", () => {
    render(true, false);
    expect(stage).toBe(0);
    wait(PAUSE_IDLE_STAGE_MS[0]);
    expect(stage).toBe(1);
    wait(PAUSE_IDLE_STAGE_MS[1] - PAUSE_IDLE_STAGE_MS[0]);
    expect(stage).toBe(2);
    wait(PAUSE_IDLE_STAGE_MS[2] - PAUSE_IDLE_STAGE_MS[1]);
    expect(stage).toBe(3);
    wait(60_000);
    expect(stage).toBe(3);
  });

  it("goes back to 0 at a key press, and starts over when it is left again", () => {
    render(true, false);
    wait(PAUSE_IDLE_STAGE_MS[1]);
    expect(stage).toBe(2);
    render(true, true);
    expect(stage).toBe(0);
    render(true, false);
    expect(stage).toBe(0);
    wait(PAUSE_IDLE_STAGE_MS[0]);
    expect(stage).toBe(1);
  });

  it("goes back to 0 the moment the video plays", () => {
    render(true, false);
    wait(PAUSE_IDLE_STAGE_MS[2]);
    expect(stage).toBe(3);
    render(false, false);
    expect(stage).toBe(0);
  });
});

describe("usePauseResume", () => {
  let renderer: ReactTestRenderer;
  const onResume = jest.fn();

  function Probe(props: { paused: boolean; isPlaying: boolean }) {
    usePauseResume(props.paused, props.isPlaying, onResume);
    return null;
  }
  const set = (paused: boolean, isPlaying: boolean) =>
    act(() => {
      const probe = <Probe paused={paused} isPlaying={isPlaying} />;
      if (renderer) renderer.update(probe);
      else renderer = create(probe);
    });

  beforeEach(() => {
    onResume.mockClear();
    renderer = undefined as unknown as ReactTestRenderer;
  });
  afterEach(() => {
    act(() => renderer?.unmount());
  });

  it("reports the moment a pause ends with the video playing", () => {
    set(false, true);
    set(true, false);
    expect(onResume).not.toHaveBeenCalled();
    set(false, true);
    expect(onResume).toHaveBeenCalledTimes(1);
    // Once for each resume, not for each render after it.
    set(false, true);
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("says nothing for a title that starts playing or stops for a rebuffer", () => {
    set(false, false);
    set(false, true);
    set(false, false);
    set(false, true);
    expect(onResume).not.toHaveBeenCalled();
  });

  it("says nothing when the pause ends without the video playing", () => {
    // An episode switch or an error lifts the pause too.
    set(true, false);
    set(false, false);
    set(false, true);
    expect(onResume).not.toHaveBeenCalled();
  });
});

describe("usePreviewHold", () => {
  let held = false;
  let setHeld: (value: boolean) => void = () => {};
  let renderer: ReactTestRenderer;

  function Probe(props: { pickerOpen: boolean; isPlaying: boolean }) {
    [held, setHeld] = usePreviewHold(props.pickerOpen, props.isPlaying);
    return null;
  }
  const set = (pickerOpen: boolean, isPlaying: boolean) =>
    act(() => {
      const probe = <Probe pickerOpen={pickerOpen} isPlaying={isPlaying} />;
      if (renderer) renderer.update(probe);
      else renderer = create(probe);
    });
  const wait = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

  beforeEach(() => {
    jest.useFakeTimers();
    held = false;
    renderer = undefined as unknown as ReactTestRenderer;
  });
  afterEach(() => {
    act(() => renderer?.unmount());
    jest.useRealTimers();
  });

  it("holds nothing until the stage says it has paused the episode", () => {
    set(true, true);
    expect(held).toBe(false);
    set(true, false);
    expect(held).toBe(false);
  });

  it("holds for as long as the picker is open, however long that is", () => {
    set(true, true);
    act(() => setHeld(true));
    // The episode is still playing as its sound goes; then it pauses.
    expect(held).toBe(true);
    set(true, false);
    wait(PREVIEW_HOLD_RELEASE_MS * 60);
    expect(held).toBe(true);
  });

  it("is not ended by an episode that plays for a moment under the stage", () => {
    set(true, false);
    act(() => setHeld(true));
    // The remote's play/pause key: the stage pauses it again.
    set(true, true);
    set(true, false);
    expect(held).toBe(true);
  });

  it("ends at the stage's word: the viewer started the episode on its own card", () => {
    set(true, false);
    act(() => setHeld(true));
    act(() => setHeld(false));
    expect(held).toBe(false);
  });

  it("ends as the episode goes on once the picker has closed", () => {
    set(true, false);
    act(() => setHeld(true));
    set(false, false);
    expect(held).toBe(true);
    set(false, true);
    expect(held).toBe(false);
  });

  it("ends a moment after the picker closed on an episode that stays paused", () => {
    // Another episode was chosen, or the screensaver closed the picker.
    set(true, false);
    act(() => setHeld(true));
    set(false, false);
    wait(PREVIEW_HOLD_RELEASE_MS - 1);
    expect(held).toBe(true);
    wait(1);
    expect(held).toBe(false);
  });

  it("starts again with a picker opened again in that moment", () => {
    set(true, false);
    act(() => setHeld(true));
    set(false, false);
    wait(PREVIEW_HOLD_RELEASE_MS / 2);
    set(true, false);
    wait(PREVIEW_HOLD_RELEASE_MS * 2);
    expect(held).toBe(true);
  });
});
