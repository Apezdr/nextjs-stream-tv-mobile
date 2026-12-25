// The TV banner keeps the clip links it was given, and since the server picks
// who makes each clip when the banner is asked for, those links can stop
// working while the app is open (a transcoder that goes down). This covers the
// banner asking for the list again when it gives up on a clip: where it asks,
// how often, and that a clip failing on screen fades back at once.
import React from "react";
import { Text } from "react-native";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import TVBanner from "@/src/components/TV/Banner/TVBanner";
import { BannerItem } from "@/src/data/types/content.types";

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
jest.mock("@/src/hooks/useOptimizedVideoPlayer", () => ({
  useOptimizedVideoPlayer: () => ({ player: mockPlayer, loadedSource: null }),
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
  return {
    texts,
    rerender: () => act(() => renderer.update(<TVBanner />)),
    unmount: () => act(() => renderer.unmount()),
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
