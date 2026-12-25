// Which master Auto opens for a Dolby Vision title, through the hook itself:
// the first open (and its bounded wait for the verdict), an episode switch,
// and a tier pick back to Auto. The rules are unit-tested in
// videoRange.test.ts; this covers their wiring.
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import type { DirectPlayInfo } from "@/src/data/types/directPlay.types";
import {
  DOLBY_VISION_VERDICT_WAIT_MS,
  QualityTierController,
  useQualityTier,
} from "@/src/hooks/useQualityTier";
import { useQualityPreferencesStore } from "@/src/stores/qualityPreferencesStore";
import { sourcePolicyFor } from "@/src/utils/videoRange";

const MASTER = "https://t.example.com/stream/abc/master.m3u8";
const NEXT = "https://t.example.com/stream/def/master.m3u8";

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);
let mockDisplay: number[] | null = [2, 3];
let mockProfiles: number[] | null = [5, 8];
jest.mock("@/src/utils/deviceInfo", () => ({
  ...jest.requireActual("@/src/utils/deviceInfo"),
  getPlatformClass: () => "android-tv",
}));
jest.mock("@/src/utils/videoDiagnostics", () => ({
  getDisplayHdrTypes: () => mockDisplay,
}));
jest.mock("@/src/hooks/useDolbyVisionProfiles", () => ({
  useDolbyVisionProfiles: () => mockProfiles,
}));
jest.mock("@/src/hooks/useVideoFormatSupport", () => ({
  useVideoFormatSupport: () => ({ file: "supported", original: "supported" }),
}));

const DV: DirectPlayInfo = {
  hls: {
    offered: true,
    videoRange: "PQ",
    supplementalCodecs: "dvh1.08.06/db1p",
  },
  file: { available: false },
  original: { audio: [] },
};
const HDR10: DirectPlayInfo = {
  ...DV,
  hls: { offered: true, videoRange: "PQ" },
};

type Props = Partial<Parameters<typeof useQualityTier>[0]>;

function mount(props: Props): {
  result: { current: QualityTierController };
  rerender: (next: Props) => void;
} {
  const result = {} as { current: QualityTierController };
  const player = {
    currentTime: 0,
    audioTrack: null,
    status: "readyToPlay",
    replaceAsync: async () => undefined,
    play: () => undefined,
    addListener: () => ({ remove: () => undefined }),
  };
  function Probe(current: Props) {
    result.current = useQualityTier({
      videoURL: MASTER,
      directPlayInfo: undefined,
      mediaKey: null,
      playerRef: { current: player as never },
      notifySourceReplacedRef: { current: null },
      videoRange: "pq",
      sourceIsDolbyVision: true,
      ...current,
    });
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(<Probe {...props} />);
  });
  return {
    result,
    rerender: (next) =>
      act(() => {
        renderer?.update(<Probe {...next} />);
      }),
  };
}

function open(props: Props): { current: QualityTierController } {
  return mount(props).result;
}

const DV_PREFERENCE = { preferredVideoMimeTypes: ["video/dolby-vision"] };

describe("the master Auto opens for a Dolby Vision title", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    mockDisplay = [2, 3];
    mockProfiles = [5, 8];
    useQualityPreferencesStore.setState({
      hasHydrated: true,
      globalDefault: "auto",
      rememberedTiers: {},
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("is the ladder on an HDR10-only TV, with or without the verdict", () => {
    for (const directPlayInfo of [DV, undefined]) {
      const quality = open({ directPlayInfo });
      expect(quality.current.activeTier).toBe("auto");
      expect(quality.current.activeSourceURL).toBe(`${MASTER}?range=pq`);
    }
  });

  it("carries the pinned Original on a Dolby Vision TV", () => {
    mockDisplay = [1, 2, 3];
    const url = open({ directPlayInfo: DV }).current.activeSourceURL ?? "";
    expect(url).toBe(`${MASTER}?range=pq&direct=1`);
    expect(sourcePolicyFor(url)).toEqual({
      preferredVideoMimeTypes: ["video/dolby-vision"],
    });
  });

  it("still carries an HDR10 Original", () => {
    expect(open({ directPlayInfo: HDR10 }).current.activeSourceURL).toBe(
      `${MASTER}?range=pq&direct=1`,
    );
    expect(open({ sourceIsDolbyVision: false }).current.activeSourceURL).toBe(
      `${MASTER}?range=pq&direct=1`,
    );
  });

  it("goes by the next episode's own payload on a switch", () => {
    const quality = open({ directPlayInfo: DV });
    act(() => {
      expect(quality.current.applyEpisodeSource(NEXT, "pq", false)).toBe(
        `${NEXT}?range=pq&direct=1`,
      );
    });
    act(() => {
      expect(quality.current.applyEpisodeSource(NEXT, "pq", true)).toBe(
        `${NEXT}?range=pq`,
      );
    });
  });

  it("leaves Original pickable, and Auto the ladder when picked again", async () => {
    const quality = open({ directPlayInfo: DV });
    await act(() => quality.current.selectTier("original"));
    expect(quality.current.activeSourceURL).toBe(`${MASTER}?direct=only`);
    await act(() => quality.current.selectTier("auto"));
    expect(quality.current.activeSourceURL).toBe(`${MASTER}?range=pq`);
  });
});

describe("Auto waiting for the verdict of a Dolby Vision title", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    // A Dolby Vision TV with Dolby Vision decoders.
    mockDisplay = [1, 2, 3];
    mockProfiles = [5, 8];
    useQualityPreferencesStore.setState({
      hasHydrated: true,
      globalDefault: "auto",
      rememberedTiers: {},
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("holds the first open until the verdict is in, then pins the Original", () => {
    const { result, rerender } = mount({});
    expect(result.current.sourceReady).toBe(false);
    expect(result.current.activeSourceURL).toBeNull();

    rerender({ directPlayInfo: DV });
    expect(result.current.sourceReady).toBe(true);
    const url = result.current.activeSourceURL ?? "";
    expect(url).toBe(`${MASTER}?range=pq&direct=1`);
    expect(sourcePolicyFor(url)).toEqual(DV_PREFERENCE);
  });

  it("opens on the ladder when no verdict comes inside the wait", () => {
    const { result, rerender } = mount({});
    act(() => {
      jest.advanceTimersByTime(DOLBY_VISION_VERDICT_WAIT_MS - 1);
    });
    expect(result.current.sourceReady).toBe(false);
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current.sourceReady).toBe(true);
    expect(result.current.activeSourceURL).toBe(`${MASTER}?range=pq`);

    // A verdict landing afterwards never reloads the source.
    rerender({ directPlayInfo: DV });
    expect(result.current.activeSourceURL).toBe(`${MASTER}?range=pq`);
  });

  it("does not wait once the verdict request has failed", () => {
    const quality = open({ verdictUnavailable: true });
    expect(quality.current.sourceReady).toBe(true);
    expect(quality.current.activeSourceURL).toBe(`${MASTER}?range=pq`);
  });

  it("waits for the decoders' answer as well when the verdict has a Dolby Vision rung", () => {
    mockProfiles = null;
    const { result, rerender } = mount({ directPlayInfo: DV });
    expect(result.current.sourceReady).toBe(false);

    mockProfiles = [5, 8];
    rerender({ directPlayInfo: DV });
    expect(result.current.sourceReady).toBe(true);
    expect(result.current.activeSourceURL).toBe(`${MASTER}?range=pq&direct=1`);
  });

  it("opens at once on a verdict without a Dolby Vision rung", () => {
    mockProfiles = null;
    const quality = open({ directPlayInfo: HDR10 });
    expect(quality.current.sourceReady).toBe(true);
    expect(quality.current.activeSourceURL).toBe(`${MASTER}?range=pq&direct=1`);
  });

  it("never waits where nothing could be pinned", () => {
    expect(open({ sourceIsDolbyVision: false }).current.sourceReady).toBe(true);
    expect(open({ videoRange: "sdr" }).current.sourceReady).toBe(true);

    mockProfiles = [];
    expect(open({}).current.sourceReady).toBe(true);
    mockProfiles = [5, 8];

    mockDisplay = [2, 3];
    expect(open({}).current.sourceReady).toBe(true);
    mockDisplay = [1, 2, 3];

    useQualityPreferencesStore.setState({ globalDefault: "transcode" });
    const ladder = open({});
    expect(ladder.current.sourceReady).toBe(true);
    expect(ladder.current.activeSourceURL).toBe(`${MASTER}?range=pq`);
  });

  it("keeps the source once pinned when a later item has no verdict", () => {
    const { result, rerender } = mount({ sourceIsDolbyVision: false });
    const pinned = result.current.activeSourceURL;
    expect(pinned).toBe(`${MASTER}?range=pq&direct=1`);

    rerender({ sourceIsDolbyVision: true });
    expect(result.current.sourceReady).toBe(true);
    expect(result.current.activeSourceURL).toBe(pinned);
  });

  it("pins the next episode's Original when the switch brings its verdict", () => {
    const quality = open({ directPlayInfo: DV });
    expect(quality.current.episodeAwaitsVerdict("pq", true)).toBe(true);
    expect(quality.current.episodeAwaitsVerdict("pq", false)).toBe(false);
    expect(quality.current.episodeAwaitsVerdict("sdr", true)).toBe(false);

    act(() => {
      expect(quality.current.applyEpisodeSource(NEXT, "pq", true, DV)).toBe(
        `${NEXT}?range=pq&direct=1`,
      );
    });
    expect(sourcePolicyFor(`${NEXT}?range=pq&direct=1`)).toEqual(DV_PREFERENCE);

    // No verdict in time: the ladder, and no preference left behind.
    act(() => {
      expect(quality.current.applyEpisodeSource(NEXT, "pq", true)).toBe(
        `${NEXT}?range=pq`,
      );
    });
    expect(sourcePolicyFor(`${NEXT}?range=pq`)).toBeNull();
  });

  it("does not hold an episode switch on the ladder tier or an HDR10-only TV", async () => {
    const quality = open({ directPlayInfo: DV });
    await act(() => quality.current.selectTier("transcode"));
    expect(quality.current.episodeAwaitsVerdict("pq", true)).toBe(false);

    mockDisplay = [2, 3];
    expect(
      open({ directPlayInfo: DV }).current.episodeAwaitsVerdict("pq", true),
    ).toBe(false);
  });
});
