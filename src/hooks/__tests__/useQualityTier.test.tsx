// Which master Auto opens for a Dolby Vision title, through the hook itself:
// the first open, an episode switch, and a tier pick back to Auto. The rule
// is unit-tested in videoRange.test.ts; this covers its wiring.
import React from "react";
import { act, create } from "react-test-renderer";

import type { DirectPlayInfo } from "@/src/data/types/directPlay.types";
import {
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

function open(props: Props): { current: QualityTierController } {
  const result = {} as { current: QualityTierController };
  const player = {
    currentTime: 0,
    audioTrack: null,
    status: "readyToPlay",
    replaceAsync: async () => undefined,
    play: () => undefined,
    addListener: () => ({ remove: () => undefined }),
  };
  function Probe() {
    result.current = useQualityTier({
      videoURL: MASTER,
      directPlayInfo: undefined,
      mediaKey: null,
      playerRef: { current: player as never },
      notifySourceReplacedRef: { current: null },
      videoRange: "pq",
      sourceIsDolbyVision: true,
      ...props,
    });
    return null;
  }
  act(() => {
    create(<Probe />);
  });
  return result;
}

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
