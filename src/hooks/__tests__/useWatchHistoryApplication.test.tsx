// The resume position has to reach the player that plays the title. On TV
// the watch page holds the player's source back until the delivery tier has
// resolved (a remembered Direct Play or Original waits for the verdict), and
// until then `player` is expo-video's source-less placeholder, replaced by a
// new instance the moment the source arrives.
import type { VideoPlayer } from "expo-video";
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import type { MediaDetailsResponse } from "@/src/data/types/content.types";
import {
  WatchHistoryStatus,
  useWatchHistoryApplication,
} from "@/src/hooks/useWatchHistoryApplication";
import { isResumePending } from "@/src/utils/resumeGuard";

type Listener = (payload: unknown) => void;

function fakePlayer() {
  const listeners: Record<string, Listener[]> = {};
  const seeks: number[] = [];
  let time = 0;
  const player = {
    get currentTime() {
      return time;
    },
    set currentTime(t: number) {
      seeks.push(t);
      time = t;
    },
    addListener: (event: string, cb: Listener) => {
      (listeners[event] ??= []).push(cb);
      return {
        remove: () => {
          listeners[event] = (listeners[event] ?? []).filter((l) => l !== cb);
        },
      };
    },
  };
  return { player: player as unknown as VideoPlayer, seeks };
}

function title(
  videoURL: string,
  playbackTime: number | null,
): MediaDetailsResponse {
  return {
    id: "1",
    type: "movie",
    videoURL,
    ...(playbackTime !== null && {
      watchHistory: { playbackTime, isWatched: true },
    }),
  } as unknown as MediaDetailsResponse;
}

interface Props {
  player: VideoPlayer | null;
  videoData: MediaDetailsResponse | null;
  contentLoading: boolean;
}

function mount(initial: Props) {
  const result = {} as {
    status: WatchHistoryStatus;
    markApplied: (data: MediaDetailsResponse) => void;
  };
  function Probe(props: Props) {
    const { status, markApplied } = useWatchHistoryApplication(props);
    result.status = status;
    result.markApplied = markApplied;
    return null;
  }
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<Probe {...initial} />);
  });
  return {
    result,
    rerender: (next: Props) => act(() => renderer.update(<Probe {...next} />)),
    unmount: () => act(() => renderer.unmount()),
  };
}

// The hook marks success 100 ms after the seek, in an async continuation.
const settle = () =>
  act(async () => {
    jest.advanceTimersByTime(100);
  });

const MOVIE = "https://t.example.com/stream/abc/master.m3u8";

describe("useWatchHistoryApplication", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("holds the resume seek until the player has its source, then seeks the real player", async () => {
    const placeholder = fakePlayer();
    const real = fakePlayer();
    const data = title(MOVIE, 1800);

    // The page opens: content and verdict both outstanding.
    const view = mount({
      player: placeholder.player,
      videoData: null,
      contentLoading: true,
    });
    // The media payload lands first; the verdict is still awaited, so the
    // page still reports "loading" and the player is still the placeholder.
    view.rerender({
      player: placeholder.player,
      videoData: data,
      contentLoading: true,
    });
    await settle();
    expect(placeholder.seeks).toEqual([]);
    expect(view.result.status).toBe("loading");

    // The verdict lands: the source resolves and the real player is built.
    view.rerender({
      player: real.player,
      videoData: data,
      contentLoading: false,
    });
    expect(real.seeks).toEqual([1798]);
    expect(placeholder.seeks).toEqual([]);
    // Position writes are held on the player that plays (see resumeGuard).
    expect(isResumePending(real.player)).toBe(true);
    await settle();
    expect(view.result.status).toBe("success");
    view.unmount();
  });

  it("applies the position again when the player instance is replaced", async () => {
    const first = fakePlayer();
    const second = fakePlayer();
    const data = title(MOVIE, 1800);

    const view = mount({
      player: first.player,
      videoData: data,
      contentLoading: false,
    });
    await settle();
    expect(first.seeks).toEqual([1798]);
    expect(view.result.status).toBe("success");

    // A position lives on the player it was applied to; a new instance
    // starts at 0:00 and must not pass as resumed.
    view.rerender({
      player: second.player,
      videoData: data,
      contentLoading: false,
    });
    expect(view.result.status).not.toBe("success");
    expect(second.seeks).toEqual([1798]);
    await settle();
    expect(view.result.status).toBe("success");
    view.unmount();
  });

  it("does not let an application overtaken by a new player record itself", async () => {
    const first = fakePlayer();
    const second = fakePlayer();
    const data = title(MOVIE, 1800);

    const view = mount({
      player: first.player,
      videoData: data,
      contentLoading: false,
    });
    expect(view.result.status).toBe("applying");
    // The player is replaced inside the first application's settle delay.
    view.rerender({
      player: second.player,
      videoData: data,
      contentLoading: false,
    });
    expect(second.seeks).toEqual([1798]);
    await settle();
    expect(view.result.status).toBe("success");

    // Had the first application recorded itself last, this re-render would
    // read the second player as not applied and seek it again.
    view.rerender({
      player: second.player,
      videoData: { ...data },
      contentLoading: false,
    });
    await settle();
    expect(second.seeks).toEqual([1798]);
    view.unmount();
  });

  it("does not seek again when the loader refetches the same title", async () => {
    const { player, seeks } = fakePlayer();
    const view = mount({
      player,
      videoData: title(MOVIE, 1800),
      contentLoading: false,
    });
    await settle();

    view.rerender({
      player,
      videoData: title(MOVIE, 1800),
      contentLoading: true,
    });
    expect(view.result.status).toBe("success");
    // A refetch can carry a newer server position; the player keeps its own.
    view.rerender({
      player,
      videoData: title(MOVIE, 2400),
      contentLoading: false,
    });
    await settle();
    expect(seeks).toEqual([1798]);
    expect(view.result.status).toBe("success");
    view.unmount();
  });

  it("leaves a title the caller already seeked alone (markApplied)", async () => {
    const { player, seeks } = fakePlayer();
    const next = title("https://t.example.com/stream/def/master.m3u8", 600);
    const view = mount({
      player,
      videoData: title(MOVIE, 1800),
      contentLoading: false,
    });
    await settle();
    expect(seeks).toEqual([1798]);

    // An in-place episode switch seeks the player itself, then says so.
    act(() => view.result.markApplied(next));
    view.rerender({ player, videoData: next, contentLoading: false });
    await settle();
    expect(seeks).toEqual([1798]);
    expect(view.result.status).toBe("success");
    view.unmount();
  });

  it("starts a title without history from the beginning", async () => {
    const { player, seeks } = fakePlayer();
    const view = mount({
      player,
      videoData: title(MOVIE, null),
      contentLoading: false,
    });
    await settle();
    expect(seeks).toEqual([]);
    expect(view.result.status).toBe("success");
    expect(isResumePending(player)).toBe(false);
    view.unmount();
  });
});
