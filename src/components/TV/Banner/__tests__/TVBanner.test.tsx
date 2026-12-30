// The TV banner keeps the clip links it was given, and since the server picks
// who makes each clip when the banner is asked for, those links can stop
// working while the app is open (a transcoder that goes down). This covers the
// banner asking for the list again when it gives up on a clip: where it asks,
// how often, and that a clip failing on screen fades back at once.
import React from "react";
import { StyleSheet, Text } from "react-native";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import TVBanner from "@/src/components/TV/Banner/TVBanner";
import { BannerItem } from "@/src/data/types/content.types";
import {
  clearPageOpenedByTopBar,
  markPageOpenedByTopBar,
} from "@/src/utils/topBarOpen";

type Listener = (payload: any) => void;
const mockListeners: Record<string, Set<Listener>> = {};
const mockPlayer = {
  volume: 0,
  playing: false,
  status: "idle",
  currentTime: 0,
  duration: 0,
  play: jest.fn(),
  pause: jest.fn(),
  addListener: (event: string, listener: Listener) => {
    (mockListeners[event] ??= new Set()).add(listener);
    return { remove: () => mockListeners[event].delete(listener) };
  },
};
const mockRefetch = jest.fn();
let mockBannerData: BannerItem[] | null = null;
let mockVideoViewMounts = 0;

jest.mock("@/src/data/hooks/useContent", () => ({
  useBanner: () => ({
    data: mockBannerData,
    isLoading: false,
    error: null,
    refetch: mockRefetch,
  }),
}));
// What the banner asks its player to be made with (the hook's fourth argument).
const mockBuilderOptions: unknown[] = [];
jest.mock("@/src/hooks/useOptimizedVideoPlayer", () => ({
  useOptimizedVideoPlayer: (...args: unknown[]) => {
    mockBuilderOptions.push(args[3]);
    return { player: mockPlayer, loadedSource: null };
  },
}));
jest.mock("@/src/context/TVAppStateContext", () => ({
  useTVAppState: () => ({ currentMode: "browse" }),
}));
jest.mock("@/src/utils/navigationHelper", () => ({
  navigationHelper: { navigateToMediaInfo: jest.fn() },
}));
jest.mock("expo-router/react-navigation", () => ({
  useIsFocused: () => true,
}));
// The remote's keys reach the banner through this hook; the tests press them.
let mockKeyHandler: ((event: unknown) => void) | undefined;
jest.mock("react-native/Libraries/Components/TV/useTVEventHandler", () => ({
  __esModule: true,
  default: (handler: (event: unknown) => void) => {
    mockKeyHandler = handler;
  },
}));
jest.mock("expo-video", () => {
  const { useEffect } = jest.requireActual("react");
  return {
    VideoView: () => {
      useEffect(() => {
        mockVideoViewMounts += 1;
      }, []);
      return null;
    },
  };
});
jest.mock("expo-image", () => ({
  ImageBackground: ({ children }: { children?: React.ReactNode }) =>
    children ?? null,
}));
jest.mock("react-native-reanimated", () => {
  const { useRef } = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: { View },
    // Stable across renders, as the real one is: the banner's callbacks name
    // these in their dependency lists.
    useSharedValue: (value: number) => useRef({ value }).current,
    useAnimatedStyle: () => ({}),
    withTiming: (value: number) => value,
  };
});

function slide(title: string, source: "transcoder" | "processor"): BannerItem {
  return {
    id: title,
    title,
    type: "movie",
    backdrop: "",
    backdropBlurhash: "",
    logo: "",
    clipVideoURL:
      source === "transcoder"
        ? `https://t.example.com/stream/${title}/master.m3u8?range=sdr`
        : `https://p.example.com/videoClip/movie/${title}`,
    clipSource: source,
    metadata: {
      trailer_url: "",
      overview: "",
      genres: [],
      vote_average: 0,
      release_date: "",
    },
  };
}

function emit(event: string, payload: unknown) {
  act(() => {
    for (const listener of [...(mockListeners[event] ?? [])]) listener(payload);
  });
}
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));
const clipFails = () => emit("statusChange", { status: "error" });
const press = (key: "left" | "right") =>
  act(() => mockKeyHandler?.({ eventType: key }));

function mount() {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<TVBanner />);
  });
  const texts = () =>
    renderer.root
      .findAllByType(Text)
      .map((node) => node.props.children)
      .filter((child) => typeof child === "string");
  // The banner is one focusable view; the platform tells it when the focus
  // arrives and leaves.
  const focusable = () =>
    renderer.root.findAll(
      (node) =>
        node.props.focusable === true &&
        typeof node.props.onFocus === "function",
    )[0];
  // The border drawn round the banner while it has the focus.
  const borderShows = () =>
    renderer.root
      .findAll(
        (node) =>
          typeof node.type === "string" && node.props.pointerEvents === "none",
      )
      .some((node) => StyleSheet.flatten(node.props.style)?.opacity !== 0);
  return {
    texts,
    asksForFocus: () => focusable().props.hasTVPreferredFocus === true,
    borderShows,
    rerender: () => act(() => renderer.update(<TVBanner />)),
    unmount: () => act(() => renderer.unmount()),
    focus: () => act(() => focusable().props.onFocus({})),
    blur: () => act(() => focusable().props.onBlur({})),
  };
}

// The still picture shows for 3 s before the slide's clip is selected.
const IMAGE_DWELL_MS = 3000;

describe("TV banner: new links when a clip fails", () => {
  let warn: jest.SpyInstance;
  let log: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    mockRefetch.mockClear();
    mockPlayer.play.mockClear();
    mockPlayer.pause.mockClear();
    mockVideoViewMounts = 0;
    for (const key of Object.keys(mockListeners)) delete mockListeners[key];
    mockBannerData = [
      slide("Alpha", "transcoder"),
      slide("Bravo", "transcoder"),
    ];
  });
  afterEach(() => {
    warn.mockRestore();
    log.mockRestore();
    jest.useRealTimers();
  });

  it("asks again when a clip fails to load, and rotates without waiting", () => {
    const banner = mount();
    expect(banner.texts()).toContain("Alpha");
    wait(IMAGE_DWELL_MS);
    expect(mockRefetch).not.toHaveBeenCalled();

    clipFails();
    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(banner.texts()).toContain("Bravo");
    banner.unmount();
  });

  it("asks at most once every 30 seconds", () => {
    const banner = mount();
    // Every slide fails as soon as its clip is selected: one failure each 3 s.
    for (let elapsed = IMAGE_DWELL_MS; elapsed < 30000; elapsed += 3000) {
      wait(IMAGE_DWELL_MS);
      clipFails();
    }
    // Failures at 3 s … 27 s: the first asked, the other eight did not.
    expect(mockRefetch).toHaveBeenCalledTimes(1);

    wait(IMAGE_DWELL_MS); // 30 s
    clipFails();
    wait(IMAGE_DWELL_MS); // 33 s, 30 s after the first request
    clipFails();
    expect(mockRefetch).toHaveBeenCalledTimes(2);
    banner.unmount();
  });

  it("asks again when the clip is not playable after 10 seconds", () => {
    const banner = mount();
    wait(IMAGE_DWELL_MS);
    wait(9999);
    expect(mockRefetch).not.toHaveBeenCalled();
    expect(banner.texts()).toContain("Alpha");

    wait(1);
    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(banner.texts()).toContain("Bravo");
    banner.unmount();
  });

  it("fades back and asks again when a clip fails while it plays", () => {
    const banner = mount();
    wait(IMAGE_DWELL_MS);
    emit("statusChange", { status: "readyToPlay" });
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
    wait(2000); // the fade to the clip
    wait(5000); // five seconds into the clip

    clipFails();
    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(banner.texts()).toContain("Alpha");
    // The 2 s fade back and a 1 s pause, not the 60 s fallback.
    wait(2999);
    expect(banner.texts()).toContain("Alpha");
    wait(1);
    expect(banner.texts()).toContain("Bravo");
    banner.unmount();
  });

  it("fails during the fade to the clip the same way", () => {
    const banner = mount();
    wait(IMAGE_DWELL_MS);
    emit("statusChange", { status: "readyToPlay" });
    wait(1000); // halfway through the fade

    clipFails();
    expect(mockRefetch).toHaveBeenCalledTimes(1);
    wait(3000);
    expect(banner.texts()).toContain("Bravo");
    banner.unmount();
  });

  it("ignores an error that arrives with no clip selected", () => {
    const banner = mount();
    // Still on the picture: the previous clip's error, or a teardown.
    clipFails();
    expect(mockRefetch).not.toHaveBeenCalled();
    expect(banner.texts()).toContain("Alpha");
    banner.unmount();
  });

  it("goes on from the first slide when the new list is shorter", () => {
    const banner = mount();
    wait(IMAGE_DWELL_MS);
    clipFails();
    expect(banner.texts()).toContain("Bravo");

    // The answer: one movie, now from the media processor.
    mockBannerData = [slide("Alpha", "processor")];
    banner.rerender();
    expect(banner.texts()).toContain("Alpha");
    expect(banner.texts()).not.toContain("No banner content available");
    // The video layer is never unmounted (see the note on the VideoView).
    expect(mockVideoViewMounts).toBe(1);

    // And the cycle carries on: the clip is selected and plays.
    wait(IMAGE_DWELL_MS);
    emit("statusChange", { status: "readyToPlay" });
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
    banner.unmount();
  });
});

// The clip is heard only while the banner has the focus. Each case here was a
// way for the two to come apart: the sound off with the focus on the banner,
// or on with the focus somewhere else.
describe("TV banner: the clip's sound follows the focus", () => {
  let warn: jest.SpyInstance;
  let log: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    mockPlayer.play.mockClear();
    mockPlayer.pause.mockClear();
    mockPlayer.volume = 0;
    for (const key of Object.keys(mockListeners)) delete mockListeners[key];
    mockBannerData = [
      slide("Alpha", "transcoder"),
      slide("Bravo", "transcoder"),
    ];
  });
  afterEach(() => {
    warn.mockRestore();
    log.mockRestore();
    jest.useRealTimers();
  });

  // The picture shows for 3 s, the clip is ready, and it fades in over 2 s.
  const clipStarts = () => {
    wait(IMAGE_DWELL_MS);
    emit("statusChange", { status: "readyToPlay" });
  };
  const FADE_IN_MS = 2000;

  it("is heard when the clip starts with the focus on the banner", () => {
    const banner = mount();
    banner.focus();
    clipStarts();
    expect(mockPlayer.volume).toBe(0);
    wait(FADE_IN_MS + 100);
    expect(mockPlayer.volume).toBe(1);
    banner.unmount();
  });

  it("is silent from start to end while the focus is elsewhere", () => {
    const banner = mount();
    clipStarts();
    wait(FADE_IN_MS);
    wait(10000);
    expect(mockPlayer.volume).toBe(0);
    banner.unmount();
  });

  it("is heard when the focus arrives on a clip that started without it", () => {
    const banner = mount();
    banner.focus();
    // The viewer moves down to a row while the picture still shows.
    banner.blur();
    clipStarts();
    wait(FADE_IN_MS);
    wait(4000);
    expect(mockPlayer.volume).toBe(0);

    banner.focus();
    wait(1100);
    expect(mockPlayer.volume).toBe(1);
    banner.unmount();
  });

  it("goes quiet when the focus leaves and comes back with it", () => {
    const banner = mount();
    banner.focus();
    clipStarts();
    wait(FADE_IN_MS + 100);

    banner.blur();
    wait(600);
    expect(mockPlayer.volume).toBe(0);
    wait(3000);
    expect(mockPlayer.volume).toBe(0);

    banner.focus();
    wait(1100);
    expect(mockPlayer.volume).toBe(1);
    banner.unmount();
  });

  it("stays quiet when the focus only passes through", () => {
    const banner = mount();
    banner.focus();
    clipStarts();
    wait(FADE_IN_MS + 100);
    banner.blur();
    wait(3000);

    // Up from a row, through the banner, to the top bar: the focus arrives
    // and has left before the sound has begun to rise.
    banner.focus();
    wait(50);
    banner.blur();
    wait(2000);
    expect(mockPlayer.volume).toBe(0);
    banner.unmount();
  });

  it("stays quiet when the focus leaves just as the clip starts", () => {
    const banner = mount();
    banner.focus();
    clipStarts();
    wait(50);
    banner.blur();
    wait(1000);
    expect(mockPlayer.volume).toBe(0);
    wait(FADE_IN_MS);
    expect(mockPlayer.volume).toBe(0);
    banner.unmount();
  });

  it("is heard when the focus arrives while the clip fades in", () => {
    const banner = mount();
    clipStarts();
    wait(1000);
    banner.focus();
    wait(FADE_IN_MS + 100);
    expect(mockPlayer.volume).toBe(1);
    banner.unmount();
  });

  it("keeps its sound when the clip stalls and goes on", () => {
    const banner = mount();
    banner.focus();
    clipStarts();
    wait(FADE_IN_MS + 100);
    wait(5000);

    // The player ran out of data, then has enough again.
    emit("statusChange", { status: "loading" });
    wait(1500);
    emit("statusChange", { status: "readyToPlay" });
    expect(mockPlayer.volume).toBe(1);
    wait(2000);
    expect(mockPlayer.volume).toBe(1);
    banner.unmount();
  });

  it("puts the sound back if anything else turns it down mid-clip", () => {
    const banner = mount();
    banner.focus();
    clipStarts();
    wait(FADE_IN_MS + 100);

    mockPlayer.volume = 0;
    emit("timeUpdate", { currentTime: 6 });
    wait(500);
    expect(mockPlayer.volume).toBe(1);

    // And the other way: the focus has gone, the sound must not come up.
    banner.blur();
    wait(600);
    mockPlayer.volume = 1;
    emit("timeUpdate", { currentTime: 8 });
    wait(500);
    expect(mockPlayer.volume).toBe(0);
    banner.unmount();
  });

  it("fades out with the clip and in again with the next one", () => {
    const banner = mount();
    banner.focus();
    clipStarts();
    wait(FADE_IN_MS + 100);

    emit("playToEnd", {});
    wait(1000);
    expect(mockPlayer.volume).toBeGreaterThan(0);
    expect(mockPlayer.volume).toBeLessThan(1);
    wait(1100);
    expect(mockPlayer.volume).toBe(0);
    wait(1000); // the pause on the picture; then the next slide
    expect(banner.texts()).toContain("Bravo");

    clipStarts();
    wait(FADE_IN_MS + 100);
    expect(mockPlayer.volume).toBe(1);
    banner.unmount();
  });

  it("goes quiet at once when the viewer changes slide", () => {
    const banner = mount();
    banner.focus();
    clipStarts();
    wait(FADE_IN_MS + 100);

    press("right");
    expect(mockPlayer.volume).toBe(0);
    wait(1000);
    expect(mockPlayer.volume).toBe(0);
    banner.unmount();
  });
});

// On Android the system gives the remote's play/pause key to a player's media
// session, not to the banner. The banner's player is made to refuse it (the
// expo-video patch): a press used to pause the clip, which then sat frozen on
// screen until the 60 s fallback.
describe("TV banner: its player takes no commands from the remote's media keys", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockBuilderOptions.length = 0;
    for (const key of Object.keys(mockListeners)) delete mockListeners[key];
    mockBannerData = [slide("Alpha", "transcoder")];
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("is made refusing them, and stays the same player across renders", () => {
    const banner = mount();
    expect(mockBuilderOptions[0]).toEqual({ acceptsMediaCommands: false });

    // A different object would do, but different contents make a new player.
    banner.rerender();
    wait(IMAGE_DWELL_MS);
    const asMade = new Set(mockBuilderOptions.map((o) => JSON.stringify(o)));
    expect(asMade.size).toBe(1);
    banner.unmount();
  });
});

// The banner used to take the focus whenever it was drawn. Opening Home from
// its tab in the top bar moved the focus off the tab and into the banner: its
// sound came on with nothing on screen showing where the focus was.
describe("TV banner: where the focus is", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    for (const key of Object.keys(mockListeners)) delete mockListeners[key];
    mockBannerData = [slide("Alpha", "transcoder")];
    clearPageOpenedByTopBar();
  });
  afterEach(() => {
    clearPageOpenedByTopBar();
    jest.useRealTimers();
  });

  it("asks for the focus as it is drawn when no tab opened the page", () => {
    const banner = mount();
    expect(banner.asksForFocus()).toBe(true);
    banner.unmount();
  });

  it("leaves the focus on the tab that opened the page", () => {
    markPageOpenedByTopBar();
    const banner = mount();
    expect(banner.asksForFocus()).toBe(false);

    // The answer is the one from when the banner was mounted: the viewer may
    // have moved on before the list arrived or the banner was drawn again.
    clearPageOpenedByTopBar();
    banner.rerender();
    expect(banner.asksForFocus()).toBe(false);
    banner.unmount();
  });

  it("asks again the next time it is mounted with no tab involved", () => {
    markPageOpenedByTopBar();
    mount().unmount();
    clearPageOpenedByTopBar();
    const banner = mount();
    expect(banner.asksForFocus()).toBe(true);
    banner.unmount();
  });

  it("draws its border only while it has the focus", () => {
    const banner = mount();
    expect(banner.borderShows()).toBe(false);
    banner.focus();
    expect(banner.borderShows()).toBe(true);
    banner.blur();
    expect(banner.borderShows()).toBe(false);
    banner.unmount();
  });
});
