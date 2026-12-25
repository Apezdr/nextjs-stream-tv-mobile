// The audio fallback reloads the source to get past a codec error (the
// TrueHD or DTS default of a direct-played file). The reload must come back
// at the session's position: through the resume guard, which survives the
// source commit and holds position writes until the seek has landed.
import type { AudioTrack, VideoPlayer } from "expo-video";
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import { useAudioFallback } from "../useAudioFallback";

import { isResumePending } from "@/src/utils/resumeGuard";

type Listener = (payload: unknown) => void;

const TRUEHD = {
  id: "0",
  language: "en",
  label: "English",
  name: "English",
  channelCount: 8,
  sampleMimeType: "audio/true-hd",
  isSupported: true,
} as AudioTrack;
const AC3 = {
  ...TRUEHD,
  id: "1",
  channelCount: 6,
  sampleMimeType: "audio/ac3",
};

function fakePlayer(position: number) {
  const listeners: Record<string, Listener[]> = {};
  const seeks: number[] = [];
  let time = position;
  const player = {
    get currentTime() {
      return time;
    },
    set currentTime(t: number) {
      seeks.push(t);
      time = t;
    },
    status: "readyToPlay",
    availableAudioTracks: [TRUEHD, AC3],
    audioTrack: TRUEHD as AudioTrack | null,
    replaceAsync: jest.fn(async () => {
      // A reload starts the new item at the beginning.
      time = 0;
    }),
    play: jest.fn(),
    addListener: (event: string, cb: Listener) => {
      (listeners[event] ??= []).push(cb);
      return {
        remove: () => {
          listeners[event] = (listeners[event] ?? []).filter((l) => l !== cb);
        },
      };
    },
  };
  return {
    player: player as unknown as VideoPlayer,
    raw: player,
    seeks,
    emit: (event: string, payload: unknown) =>
      (listeners[event] ?? []).forEach((l) => l(payload)),
  };
}

const URL = "https://t.example.com/file/abc/movie.mkv";
const CODEC_ERROR = {
  status: "error",
  error: { message: "MediaCodecAudioRenderer error, format not supported" },
};

function mount(player: VideoPlayer, positionHint: number) {
  const hint = { current: positionHint };
  function Probe() {
    useAudioFallback({
      videoURL: URL,
      player,
      preferredLanguages: ["en"],
      positionHintRef: hint,
    });
    return null;
  }
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<Probe />);
  });
  return { unmount: () => act(() => renderer.unmount()) };
}

describe("useAudioFallback reload", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("comes back at the position the player was at, with writes held", async () => {
    const { player, raw, seeks, emit } = fakePlayer(1500);
    const view = mount(player, 0);

    await act(async () => emit("statusChange", CODEC_ERROR));

    expect(raw.replaceAsync).toHaveBeenCalledTimes(1);
    expect(raw.audioTrack).toBe(AC3);
    expect(seeks).toEqual([1500]);
    expect(isResumePending(player)).toBe(true);

    // The source commits after the seek and resets it; the guard seeks again.
    emit("sourceChange", {});
    expect(seeks).toEqual([1500, 1500]);
    view.unmount();
    expect(isResumePending(player)).toBe(false);
  });

  it("uses the session's last known position when the player reports 0", async () => {
    // A codec error on a source still preparing: the resume seek has not
    // landed, so the player reads 0 although the session is 25 minutes in.
    const { player, seeks, emit } = fakePlayer(0);
    const view = mount(player, 1500);

    await act(async () => emit("statusChange", CODEC_ERROR));

    expect(seeks).toEqual([1500]);
    view.unmount();
  });

  it("does not seek a title that has no position yet", async () => {
    const { player, raw, seeks, emit } = fakePlayer(0);
    const view = mount(player, 0);

    await act(async () => emit("statusChange", CODEC_ERROR));

    expect(raw.replaceAsync).toHaveBeenCalledTimes(1);
    expect(seeks).toEqual([]);
    expect(isResumePending(player)).toBe(false);
    view.unmount();
  });
});
