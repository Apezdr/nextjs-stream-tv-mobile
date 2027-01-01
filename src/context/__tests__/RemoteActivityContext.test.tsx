// The remote counts as in use for a while after each key. The player's
// controls show for that long, so how the wait is kept decides when they go.
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import {
  RemoteActivityProvider,
  useRemoteActivity,
} from "../RemoteActivityContext";

let mockKeyHandler: ((event: unknown) => void) | null = null;
jest.mock("react-native/Libraries/Components/TV/useTVEventHandler", () => ({
  __esModule: true,
  default: (handler: (event: unknown) => void) => {
    mockKeyHandler = handler;
  },
}));

const USUAL_WAIT_MS = 5000;

describe("RemoteActivityProvider", () => {
  let remote: ReturnType<typeof useRemoteActivity>;
  let renderer: ReactTestRenderer;

  function Probe() {
    remote = useRemoteActivity();
    return null;
  }
  const wait = (ms: number) =>
    act(() => {
      jest.advanceTimersByTime(ms);
    });
  const key = (eventKeyAction: 0 | 1, eventType = "playPause") =>
    act(() => mockKeyHandler?.({ eventType, eventKeyAction }));
  const press = (eventType = "down") => {
    key(0, eventType);
    key(1, eventType);
  };

  beforeEach(() => {
    jest.useFakeTimers();
    act(() => {
      renderer = create(
        <RemoteActivityProvider>
          <Probe />
        </RemoteActivityProvider>,
      );
    });
  });
  afterEach(() => {
    act(() => renderer.unmount());
    jest.useRealTimers();
  });

  it("counts the remote as in use for the usual wait after a key", () => {
    wait(USUAL_WAIT_MS);
    expect(remote.isRemoteActive).toBe(false);
    press();
    expect(remote.isRemoteActive).toBe(true);
    wait(USUAL_WAIT_MS - 1);
    expect(remote.isRemoteActive).toBe(true);
    wait(1);
    expect(remote.isRemoteActive).toBe(false);
  });

  describe("clearActivity", () => {
    it("forgets the key press that opened a screen", () => {
      press("select");
      act(() => remote.clearActivity());
      expect(remote.isRemoteActive).toBe(false);
      // Nothing is left to fire later.
      wait(USUAL_WAIT_MS);
      expect(remote.isRemoteActive).toBe(false);
    });

    it("counts the next key press as usual", () => {
      act(() => remote.clearActivity());
      press("down");
      expect(remote.isRemoteActive).toBe(true);
      wait(USUAL_WAIT_MS);
      expect(remote.isRemoteActive).toBe(false);
    });

    it("leaves a hold alone", () => {
      act(() => remote.startContinuousActivity());
      act(() => remote.clearActivity());
      expect(remote.isRemoteActive).toBe(true);
    });
  });

  describe("settleActivity", () => {
    it("counts the remote as quiet after the short wait it is given", () => {
      press("select");
      act(() => remote.settleActivity(1000));
      wait(999);
      expect(remote.isRemoteActive).toBe(true);
      wait(1);
      expect(remote.isRemoteActive).toBe(false);
    });

    it("is not undone by the play/pause key's release arriving just after", () => {
      // Android starts the video as the key goes down and reports only its
      // release, which can come after the video has started.
      act(() => remote.settleActivity(1000));
      wait(150);
      key(1, "playPause");
      wait(850);
      expect(remote.isRemoteActive).toBe(false);
    });

    it("lets one such release pass only: the next one counts", () => {
      act(() => remote.settleActivity(1000));
      key(1, "playPause");
      wait(300);
      key(1, "playPause");
      wait(700);
      expect(remote.isRemoteActive).toBe(true);
    });

    it("counts a play/pause release that comes later than a press lasts", () => {
      act(() => remote.settleActivity(2000));
      wait(700);
      key(1, "playPause");
      wait(1300);
      expect(remote.isRemoteActive).toBe(true);
    });

    it("gives way to a new key press, which gets the usual wait", () => {
      press("select");
      act(() => remote.settleActivity(1000));
      wait(500);
      press("down");
      wait(1000);
      expect(remote.isRemoteActive).toBe(true);
      wait(USUAL_WAIT_MS - 1000);
      expect(remote.isRemoteActive).toBe(false);
    });

    it("is not honoured when another key was pressed after the one that started the video", () => {
      // The video takes a moment to start, and the viewer has moved on.
      key(1, "playPause");
      wait(200);
      key(1, "down");
      act(() => remote.settleActivity(1000));
      wait(1000);
      expect(remote.isRemoteActive).toBe(true);
      wait(USUAL_WAIT_MS - 1000);
      expect(remote.isRemoteActive).toBe(false);
    });

    describe("asked for before Android has reported the key that started the video", () => {
      // The viewer moved to a button, then pressed play/pause: the last key
      // reported is the one that moved the focus, and the release of
      // play/pause comes after the video has started.
      it("is honoured when that key's release arrives, counted from when it was asked for", () => {
        press("down");
        wait(200);
        act(() => remote.settleActivity(1000));
        wait(150);
        key(1, "playPause");
        wait(849);
        expect(remote.isRemoteActive).toBe(true);
        wait(1);
        expect(remote.isRemoteActive).toBe(false);
      });

      it("does not count that release when the remote had already gone quiet", () => {
        // The pause was left alone: the controls went as the video started,
        // and the release must not bring them back.
        press("down");
        wait(USUAL_WAIT_MS);
        expect(remote.isRemoteActive).toBe(false);
        act(() => remote.settleActivity(1000));
        wait(150);
        key(1, "playPause");
        expect(remote.isRemoteActive).toBe(false);
        wait(USUAL_WAIT_MS);
        expect(remote.isRemoteActive).toBe(false);
      });

      it("takes the Play key's release the same way", () => {
        press("right");
        act(() => remote.settleActivity(1000));
        wait(100);
        key(1, "play");
        wait(900);
        expect(remote.isRemoteActive).toBe(false);
      });

      it("lets one such release pass only: the next one counts", () => {
        press("down");
        act(() => remote.settleActivity(1000));
        key(1, "playPause");
        wait(300);
        key(1, "playPause");
        wait(700);
        expect(remote.isRemoteActive).toBe(true);
      });

      it("counts a play/pause release that comes later than a press lasts", () => {
        press("down");
        act(() => remote.settleActivity(2000));
        wait(700);
        key(1, "playPause");
        wait(1300);
        expect(remote.isRemoteActive).toBe(true);
      });

      it("gives way to another key pressed first", () => {
        press("down");
        act(() => remote.settleActivity(1000));
        wait(100);
        press("right");
        wait(100);
        key(1, "playPause");
        wait(1000);
        expect(remote.isRemoteActive).toBe(true);
      });

      it("gives way to activity reported by the app", () => {
        press("down");
        act(() => remote.settleActivity(1000));
        act(() => remote.resetActivityTimer());
        key(1, "playPause");
        wait(1000);
        expect(remote.isRemoteActive).toBe(true);
      });

      it("keeps the usual wait when no such release comes", () => {
        press("down");
        act(() => remote.settleActivity(1000));
        wait(1000);
        expect(remote.isRemoteActive).toBe(true);
        wait(USUAL_WAIT_MS - 1000);
        expect(remote.isRemoteActive).toBe(false);
      });
    });

    it("is honoured when the video was started with no key at all", () => {
      // Started from another device: the remote here has reported nothing.
      act(() => remote.settleActivity(1000));
      wait(1000);
      expect(remote.isRemoteActive).toBe(false);
    });

    it("leaves a hold alone: its release schedules the wait", () => {
      act(() => remote.startContinuousActivity());
      act(() => remote.settleActivity(1000));
      wait(USUAL_WAIT_MS * 2);
      expect(remote.isRemoteActive).toBe(true);
      act(() => remote.stopContinuousActivity());
      wait(USUAL_WAIT_MS);
      expect(remote.isRemoteActive).toBe(false);
    });

    it("gives way to activity reported by the app", () => {
      press("select");
      act(() => remote.settleActivity(1000));
      act(() => remote.resetActivityTimer());
      wait(1000);
      expect(remote.isRemoteActive).toBe(true);
    });
  });

  describe("noteKeyPress", () => {
    // BACK in a window of its own is not reported with the other keys.
    it("counts as activity, with the usual wait", () => {
      wait(USUAL_WAIT_MS);
      act(() => remote.noteKeyPress("back"));
      expect(remote.isRemoteActive).toBe(true);
      wait(USUAL_WAIT_MS - 1);
      expect(remote.isRemoteActive).toBe(true);
      wait(1);
      expect(remote.isRemoteActive).toBe(false);
    });

    it("is the last key pressed: an OK before it did not start the video", () => {
      // OK on a season's tab, a preview, then BACK: the episode goes on.
      press("select");
      wait(2000);
      act(() => remote.noteKeyPress("back"));
      act(() => remote.settleActivity(1000));
      wait(1000);
      expect(remote.isRemoteActive).toBe(true);
      wait(USUAL_WAIT_MS - 1000);
      expect(remote.isRemoteActive).toBe(false);
    });

    it("without it, that OK is taken for the key that started the video", () => {
      // What the controls did before BACK was told: gone after a second.
      press("select");
      wait(2000);
      act(() => remote.resetActivityTimer());
      act(() => remote.settleActivity(1000));
      wait(1000);
      expect(remote.isRemoteActive).toBe(false);
    });
  });
});
