// expo-video releases the player and builds a new one whenever the source it
// is handed stringifies differently, and a new player starts at 0:00. The
// hook pins that argument for the life of the mount; this covers the pin
// holding while the registries `videoSourceFor` reads change underneath it.
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import { useOptimizedVideoPlayer } from "@/src/hooks/useOptimizedVideoPlayer";
import { setSourcePolicy } from "@/src/utils/videoRange";

const mockSources: unknown[] = [];
const mockPlayer = {
  currentTime: 0,
  playing: false,
  status: "idle",
  replaceAsync: jest.fn(async () => undefined),
  pause: jest.fn(),
  play: jest.fn(),
  addListener: () => ({ remove: () => undefined }),
};
jest.mock("expo-video", () => ({
  useVideoPlayer: (source: unknown) => {
    mockSources.push(source);
    return mockPlayer;
  },
}));
jest.mock("expo-router/react-navigation", () => ({
  useIsFocused: () => true,
}));

const MASTER = "https://t.example.com/stream/abc/master.m3u8?range=pq";
const NEXT = "https://t.example.com/stream/def/master.m3u8?range=pq";

function mount(url: string | null) {
  function Probe({ videoURL }: { videoURL: string | null }) {
    useOptimizedVideoPlayer(videoURL, undefined, true);
    return null;
  }
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<Probe videoURL={url} />);
  });
  return {
    rerender: (next: string | null) =>
      act(() => renderer.update(<Probe videoURL={next} />)),
    unmount: () => act(() => renderer.unmount()),
  };
}

const keys = () => mockSources.map((source) => JSON.stringify(source));

describe("useOptimizedVideoPlayer source pin", () => {
  beforeEach(() => {
    mockSources.length = 0;
    mockPlayer.replaceAsync.mockClear();
  });
  afterEach(() => {
    setSourcePolicy(MASTER, null);
  });

  it("hands expo-video no source until a URL arrives, then the first one for good", () => {
    const view = mount(null);
    expect(mockSources).toEqual([null]);

    view.rerender(MASTER);
    view.rerender(NEXT);
    view.rerender(null);
    expect(new Set(keys().slice(1)).size).toBe(1);
    expect(mockSources.at(-1)).toMatchObject({ uri: MASTER });
    view.unmount();
  });

  it("keeps the same source when the URL's Dolby Vision preference changes", () => {
    // The first open registered the preference before the player was built.
    setSourcePolicy(MASTER, {
      preferredVideoMimeTypes: ["video/dolby-vision"],
    });
    const view = mount(MASTER);
    expect(mockSources.at(-1)).toMatchObject({
      uri: MASTER,
      preferredVideoMimeTypes: ["video/dolby-vision"],
    });

    // A descent off the Dolby Vision rung drops it for the same URL. The
    // swap itself is a replaceAsync on the SAME player; the argument to
    // useVideoPlayer must not move, or the player is rebuilt at 0:00.
    setSourcePolicy(MASTER, null);
    view.rerender(MASTER);
    expect(new Set(keys()).size).toBe(1);
    view.unmount();
  });
});
