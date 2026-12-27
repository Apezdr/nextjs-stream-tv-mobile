// After a pause the title outlasts the controls, and a title that is being
// opened shows it alone as its introduction. Nothing else does it: the
// controls also come and go at every key press.
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import {
  TITLE_LINGER_MS,
  TitleLingerInput,
  useTitleLinger,
} from "../useTitleLinger";

describe("useTitleLinger", () => {
  let lingering: boolean;
  let renderer: ReactTestRenderer;

  function Probe(props: TitleLingerInput) {
    lingering = useTitleLinger(props);
    return null;
  }
  const set = (props: Partial<TitleLingerInput>) =>
    act(() => {
      const next = { ...WATCHING, ...props };
      if (renderer) renderer.update(<Probe {...next} />);
      else renderer = create(<Probe {...next} />);
    });
  const wait = (ms: number) =>
    act(() => {
      jest.advanceTimersByTime(ms);
    });

  // Playing, nothing on screen.
  const WATCHING: TitleLingerInput = {
    enabled: true,
    paused: false,
    isPlaying: true,
    controlsVisible: false,
    panelOpen: false,
  };
  // Paused: the controls show for as long as it lasts.
  const PAUSED = { paused: true, isPlaying: false, controlsVisible: true };
  // Play pressed: the controls stay up while the remote counts as in use.
  const RESUMED = { controlsVisible: true };

  beforeEach(() => {
    jest.useFakeTimers();
    lingering = false;
    renderer = undefined as unknown as ReactTestRenderer;
  });
  afterEach(() => {
    act(() => renderer?.unmount());
    jest.useRealTimers();
  });

  it("keeps the title once the controls have gone after a resume, then lets it go", () => {
    set(PAUSED);
    expect(lingering).toBe(false);
    set(RESUMED);
    // The controls still carry it.
    expect(lingering).toBe(false);
    set(WATCHING);
    expect(lingering).toBe(true);
    wait(TITLE_LINGER_MS - 1);
    expect(lingering).toBe(true);
    wait(1);
    expect(lingering).toBe(false);
  });

  it("stays in the render the controls go in", () => {
    const seen: boolean[] = [];
    function Recorder(props: TitleLingerInput) {
      seen.push(useTitleLinger(props));
      return null;
    }
    act(() => {
      renderer = create(<Recorder {...WATCHING} {...PAUSED} />);
    });
    act(() => renderer.update(<Recorder {...WATCHING} {...RESUMED} />));
    seen.length = 0;
    act(() => renderer.update(<Recorder {...WATCHING} />));
    // Never false between the controls going and the title lingering.
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(false);
  });

  it("stays when the controls go in the render the pause ends in", () => {
    // The pause was left alone: only the pause kept the controls up, and
    // they go as the video starts.
    const seen: boolean[] = [];
    function Recorder(props: TitleLingerInput) {
      seen.push(useTitleLinger(props));
      return null;
    }
    act(() => {
      renderer = create(<Recorder {...WATCHING} {...PAUSED} />);
    });
    seen.length = 0;
    act(() => renderer.update(<Recorder {...WATCHING} />));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(false);
    wait(TITLE_LINGER_MS);
    expect(seen[seen.length - 1]).toBe(false);
  });

  it("does nothing when the controls go without a pause before them", () => {
    set(WATCHING);
    // A key press shows the controls, and they go again.
    set({ controlsVisible: true });
    set(WATCHING);
    expect(lingering).toBe(false);
    wait(TITLE_LINGER_MS);
    expect(lingering).toBe(false);
  });

  it("does nothing for a skip or a rebuffer, which also stop the player playing", () => {
    set(WATCHING);
    set({ isPlaying: false, controlsVisible: true });
    set({ controlsVisible: true });
    set(WATCHING);
    expect(lingering).toBe(false);
  });

  it("waits for the controls however long a key press keeps them up", () => {
    set(PAUSED);
    set(RESUMED);
    wait(60_000);
    expect(lingering).toBe(false);
    set(WATCHING);
    expect(lingering).toBe(true);
  });

  it("ends at a key press, and the title then leaves with the controls", () => {
    set(PAUSED);
    set(RESUMED);
    set(WATCHING);
    wait(1000);
    expect(lingering).toBe(true);
    set({ controlsVisible: true });
    expect(lingering).toBe(false);
    set(WATCHING);
    expect(lingering).toBe(false);
    wait(TITLE_LINGER_MS);
    expect(lingering).toBe(false);
  });

  it("ends when the video is paused again", () => {
    set(PAUSED);
    set(RESUMED);
    set(WATCHING);
    set(PAUSED);
    expect(lingering).toBe(false);
    // And the next resume starts a new one, with its full time.
    set(RESUMED);
    set(WATCHING);
    expect(lingering).toBe(true);
    wait(TITLE_LINGER_MS - 1);
    expect(lingering).toBe(true);
  });

  it("makes way for the settings panel", () => {
    set(PAUSED);
    // The panel opens over the pause and the video is started from it.
    set({ ...PAUSED, controlsVisible: false, panelOpen: true });
    set({ panelOpen: true });
    expect(lingering).toBe(false);
    set({ controlsVisible: true });
    set(WATCHING);
    expect(lingering).toBe(false);
  });

  it("is dropped by an episode switch", () => {
    set(PAUSED);
    set(RESUMED);
    set(WATCHING);
    expect(lingering).toBe(true);
    set({ enabled: false });
    expect(lingering).toBe(false);
    set(WATCHING);
    expect(lingering).toBe(false);
  });

  it("does nothing where there is no title to keep", () => {
    set({ ...PAUSED, enabled: false });
    set({ ...RESUMED, enabled: false });
    set({ enabled: false });
    expect(lingering).toBe(false);
  });

  describe("when a title is opened", () => {
    // Loading, the controls kept away (usePlayerOpening).
    const OPENING = { isPlaying: false, opening: true };

    it("shows the title alone while it loads, and for a few seconds once it plays", () => {
      set(OPENING);
      expect(lingering).toBe(true);
      // However long the loading takes.
      wait(TITLE_LINGER_MS * 3);
      expect(lingering).toBe(true);
      set({ opening: true });
      set(WATCHING);
      expect(lingering).toBe(true);
      wait(TITLE_LINGER_MS - 1);
      expect(lingering).toBe(true);
      wait(1);
      expect(lingering).toBe(false);
    });

    it("never drops the title between the loading and the playing", () => {
      const seen: boolean[] = [];
      function Recorder(props: TitleLingerInput) {
        seen.push(useTitleLinger(props));
        return null;
      }
      act(() => {
        renderer = create(<Recorder {...WATCHING} {...OPENING} />);
      });
      act(() => renderer.update(<Recorder {...WATCHING} opening />));
      act(() => renderer.update(<Recorder {...WATCHING} />));
      expect(seen.length).toBeGreaterThan(2);
      expect(seen).not.toContain(false);
    });

    it("leaves it to the controls when a key brings them up, then stays after them", () => {
      set({ ...OPENING, controlsVisible: true });
      expect(lingering).toBe(false);
      set({ controlsVisible: true });
      expect(lingering).toBe(false);
      set(WATCHING);
      expect(lingering).toBe(true);
      wait(TITLE_LINGER_MS);
      expect(lingering).toBe(false);
    });

    it("still stays after a start so slow that the controls came up", () => {
      set(OPENING);
      // The opening gave up: the controls show their loading state.
      set({ isPlaying: false, controlsVisible: true });
      expect(lingering).toBe(false);
      set(WATCHING);
      expect(lingering).toBe(true);
      wait(TITLE_LINGER_MS);
      expect(lingering).toBe(false);
    });

    it("introduces the title once only: a rebuffer does not repeat it", () => {
      set(OPENING);
      set(WATCHING);
      wait(TITLE_LINGER_MS);
      set({ isPlaying: false, controlsVisible: true });
      set(WATCHING);
      expect(lingering).toBe(false);
    });

    it("waits for an episode switch to end before introducing the new title", () => {
      // The new episode can start playing before the switch is over.
      set({ isPlaying: false, enabled: false, controlsVisible: true });
      set({ enabled: false });
      expect(lingering).toBe(false);
      set(WATCHING);
      expect(lingering).toBe(true);
      wait(TITLE_LINGER_MS);
      expect(lingering).toBe(false);
    });
  });
});
