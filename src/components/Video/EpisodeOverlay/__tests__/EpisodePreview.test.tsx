// The episode picker's preview, through the overlay it is part of: when a
// clip is asked for, what the episode that is playing does meanwhile, what a
// slow or refusing server leaves, and how the picker's closing decides
// whether the episode goes on.
//
// The icon font loads on a promise, which would resolve after the test.
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
// A picture goes through the app server's image optimizer, which needs a
// server. Here it only says what it would show.
jest.mock("@/src/components/common/OptimizedImage", () => {
  const { View } = jest.requireActual("react-native");
  const Picture = (props: { source?: string }) => (
    <View testID="episode-picture" accessibilityHint={props.source} />
  );
  return { __esModule: true, default: Picture };
});
jest.mock("@/src/data/services/contentService", () => ({
  contentService: { getTVMediaDetails: jest.fn() },
}));
jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);
// The video library needs a device. Its player here is a stand-in that
// keeps what it was told and reports what the test makes it report.
jest.mock("expo-video", () => {
  const { useRef } = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  return {
    useVideoPlayer: (
      _source: unknown,
      setup: ((player: unknown) => void) | undefined,
      options: unknown,
    ) => {
      const made = useRef(null as unknown);
      if (!made.current) {
        made.current = mockMakePlayer(options);
        setup?.(made.current);
      }
      return made.current;
    },
    VideoView: (props: { onFirstFrameRender?: () => void }) => {
      mockClipView.onFirstFrameRender = props.onFirstFrameRender;
      return <View testID="preview-clip-view" />;
    },
  };
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { VideoPlayer } from "expo-video";
import React from "react";
import { Modal, Text } from "react-native";
import {
  ReactTestInstance,
  ReactTestRenderer,
  act,
  create,
} from "react-test-renderer";

import EpisodeOverlay, {
  EpisodeOverlayProps,
} from "@/src/components/Video/EpisodeOverlay/EpisodeOverlay";
import { STAGE_FADE_MS } from "@/src/components/Video/EpisodeOverlay/EpisodePreviewStage";
import type {
  TVDeviceEpisode,
  WatchHistory,
} from "@/src/data/types/content.types";
import { usePreviewPreferencesStore } from "@/src/stores/previewPreferencesStore";
import {
  PREVIEW_BUSY_WAIT_MS,
  PREVIEW_PATIENCE_MS,
  PREVIEW_REST_MS,
  PREVIEW_STALL_MS,
  previewMemory,
} from "@/src/utils/episodePreview";

/** Longer than the clip's sound takes to come in. */
const SOUND_IN_FULL_MS = 800;

type Listener = (payload: never) => void;

interface MockPlayer {
  /** What it was made with. */
  options: unknown;
  volume: number;
  playing: boolean;
  duration: number;
  loop: boolean;
  timeUpdateEventInterval: number;
  /** Every source it was given, in order: an address, or null when emptied. */
  sources: (string | null)[];
  /** How often it was told to pause. */
  pauses: number;
  listeners: Map<string, Set<Listener>>;
  addListener: (event: string, listener: Listener) => { remove: () => void };
  replaceAsync: (source: { uri: string } | null) => Promise<void>;
  play: () => void;
  pause: () => void;
  emit: (event: string, payload: unknown) => void;
}

/** The clip's player: the one the stage made, once it has. */
const mockMade: MockPlayer[] = [];
const mockClipView: { onFirstFrameRender?: () => void } = {};

function mockMakePlayer(options: unknown, playing = false): MockPlayer {
  const player: MockPlayer = {
    options,
    volume: 1,
    playing,
    duration: 0,
    loop: true,
    timeUpdateEventInterval: 0,
    sources: [],
    pauses: 0,
    listeners: new Map(),
    addListener(event, listener) {
      if (!player.listeners.has(event)) player.listeners.set(event, new Set());
      player.listeners.get(event)?.add(listener);
      return { remove: () => player.listeners.get(event)?.delete(listener) };
    },
    replaceAsync(source) {
      player.sources.push(source ? source.uri : null);
      return Promise.resolve();
    },
    play() {
      if (player.playing) return;
      player.playing = true;
      player.emit("playingChange", { isPlaying: true });
    },
    pause() {
      player.pauses += 1;
      if (!player.playing) return;
      player.playing = false;
      player.emit("playingChange", { isPlaying: false });
    },
    emit(event, payload) {
      for (const listener of [...(player.listeners.get(event) ?? [])]) {
        (listener as (payload: unknown) => void)(payload);
      }
    },
  };
  if (options !== "episode") mockMade.push(player);
  return player;
}

const history = (overrides: Partial<WatchHistory>): WatchHistory => ({
  playbackTime: 0,
  lastWatched: "2026-12-26T00:00:00.000Z",
  isWatched: true,
  normalizedVideoId: null,
  ...overrides,
});

const NAMES = [
  "Welcome to Widow's Bay!",
  "Lodging",
  "The Ferry",
  "Low Tide",
  "Lanterns",
  "The Cannery",
  "Salt",
  "The Light",
];

const clipAddress = (episodeNumber: number) =>
  `https://transcoder.test/stream/key-${episodeNumber}/clip.mp4?priority=low`;

/**
 * A season: the first episode finished, the second left part-way, each with
 * the clip address the server sends.
 */
function season(withClips = true): TVDeviceEpisode[] {
  return NAMES.map((title, index) => ({
    episodeNumber: index + 1,
    title,
    thumbnail: `https://files.test/tv/Show/S01E${index + 1}.jpg`,
    duration: (36 + index) * 60_000,
    description: "",
    videoURL: `https://files.test/tv/Show/S01E${index + 1}.mp4`,
    hdr: "10-bit SDR (BT.709)",
    dimensions: "1920x1080",
    watchHistory:
      index === 0
        ? history({ playbackTime: 2100, completed: true })
        : index === 1
          ? history({ playbackTime: 555, progressPercent: 25 })
          : undefined,
    ...(withClips ? { clipBaseURL: clipAddress(index + 1) } : {}),
  }));
}

const opened = new Set<ReactTestRenderer>();
let queryClient: QueryClient;
beforeEach(() => {
  jest.useFakeTimers();
  // The stage says what each clip does, for a device run.
  jest.spyOn(console, "log").mockImplementation(() => {});
  queryClient = new QueryClient();
  mockMade.length = 0;
  mockClipView.onFirstFrameRender = undefined;
  previewMemory.clear();
  usePreviewPreferencesStore.setState({
    episodePreviews: true,
    hasHydrated: true,
  });
});
afterEach(() => {
  act(() => opened.forEach((renderer) => renderer.unmount()));
  opened.clear();
  queryClient.clear();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** The picker, open over episode 3, which plays unless told otherwise. */
function open(
  overrides: Partial<EpisodeOverlayProps> = {},
  { episodePlaying = true } = {},
) {
  const episodePlayer = mockMakePlayer("episode", episodePlaying);
  const calls = {
    onSelect: jest.fn<boolean | void, [TVDeviceEpisode]>(),
    onClose: jest.fn(),
    onPreviewHold: jest.fn<void, [boolean]>(),
  };
  const props: EpisodeOverlayProps = {
    open: true,
    episodes: season(),
    playingEpisodeNumber: 3,
    playingPercent: 40,
    seasonNumber: 1,
    previewPlayer: episodePlayer as unknown as VideoPlayer,
    ...calls,
    ...overrides,
  };
  const draw = (shown: boolean) => (
    <QueryClientProvider client={queryClient}>
      <EpisodeOverlay {...props} open={shown} />
    </QueryClientProvider>
  );
  const made = mockMade.length;
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(draw(props.open));
  });
  opened.add(renderer);
  return {
    root: renderer.root,
    calls,
    episodePlayer,
    /** The clip's player, which the stage makes. */
    clip: () => mockMade[made],
    /** The player closes the picker, as it does when asked to or by itself. */
    close: () => act(() => renderer.update(draw(false))),
  };
}

const card = (root: ReactTestInstance, episodeNumber: number) => {
  const found = root.findAll((node) => {
    if (typeof node.type === "string") return false;
    const type = node.type as { displayName?: string; name?: string };
    return (
      (type.displayName ?? type.name) === "Pressable" &&
      node.props.testID === `episode-card-${episodeNumber}`
    );
  })[0];
  if (!found) throw new Error(`No card for episode ${episodeNumber}`);
  return found;
};
const marks = (root: ReactTestInstance, testID: string) =>
  root.findAll(
    (node) => typeof node.type === "string" && node.props.testID === testID,
  );
const textOf = (root: ReactTestInstance, testID: string) =>
  root
    .findAll((node) => node.type === Text && node.props.testID === testID)
    .map((node) => node.props.children)[0];

const focus = (root: ReactTestInstance, episodeNumber: number) =>
  act(() => card(root, episodeNumber).props.onFocus());
const press = (root: ReactTestInstance, episodeNumber: number) =>
  act(() => card(root, episodeNumber).props.onPress());
const back = (root: ReactTestInstance) =>
  act(() => root.findByType(Modal).props.onRequestClose());
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));
/** Lets what the player was asked to do settle. */
const settle = () => act(async () => {});
/** The focus rests on a card until its clip is asked for. */
const rest = async (root: ReactTestInstance, episodeNumber: number) => {
  focus(root, episodeNumber);
  wait(PREVIEW_REST_MS);
  await settle();
};
const firstPicture = () => act(() => mockClipView.onFirstFrameRender?.());
const report = (player: MockPlayer, event: string, payload: unknown) =>
  act(() => player.emit(event, payload));
/**
 * The player's error for a request the server refused. The patched player
 * names the status and passes `Retry-After` on; `named: false` is a player
 * that only writes the status into its message.
 */
const refuses = (
  player: MockPlayer,
  status: number,
  { retryAfter = null as string | null, named = true } = {},
) =>
  report(player, "statusChange", {
    status: "error",
    error: {
      message: `A playback exception has occurred: Source error [ERROR_CODE_IO_BAD_HTTP_STATUS] InvalidResponseCodeException: Response code: ${status}`,
      ...(named ? { httpStatus: status, retryAfter } : {}),
    },
  });

const stageUp = (root: ReactTestInstance) =>
  marks(root, "preview-stage-up").length === 1;
/** What the stage's still shows. */
const still = (root: ReactTestInstance) =>
  marks(root, "preview-stage")[0]
    ?.findAll(
      (node) =>
        typeof node.type === "string" &&
        node.props.testID === "episode-picture",
    )
    .map((node) => node.props.accessibilityHint)[0];
const last = <T,>(list: T[]) => list[list.length - 1];

describe("the episode picker's preview", () => {
  it("draws no stage without a player, with previews switched off, or before the choice is read", () => {
    expect(marks(open({ previewPlayer: null }).root, "preview-stage")).toEqual(
      [],
    );

    // (The store answers a write with a promise: not handed to `act`.)
    act(() => {
      usePreviewPreferencesStore.setState({ episodePreviews: false });
    });
    const off = open();
    expect(marks(off.root, "preview-stage")).toEqual([]);
    focus(off.root, 4);
    wait(PREVIEW_REST_MS + PREVIEW_PATIENCE_MS);
    expect(off.episodePlayer.playing).toBe(true);
    expect(mockMade).toEqual([]);

    act(() => {
      usePreviewPreferencesStore.setState({
        episodePreviews: true,
        hasHydrated: false,
      });
    });
    expect(marks(open().root, "preview-stage")).toEqual([]);
  });

  it("makes the clip's player with no media session, and to ask for a clip once", () => {
    const { clip } = open();
    expect(clip().options).toEqual({
      hasMediaSession: false,
      retriesFailedLoads: false,
    });
    expect(clip().volume).toBe(0);
    expect(clip().loop).toBe(false);
  });

  it("asks for nothing as the picker opens, or while the focus passes over cards", () => {
    const { root, clip, episodePlayer } = open();
    wait(PREVIEW_REST_MS * 4);
    for (const episodeNumber of [4, 5, 6]) {
      focus(root, episodeNumber);
      wait(PREVIEW_REST_MS - 1);
    }
    expect(clip().sources).toEqual([]);
    expect(stageUp(root)).toBe(false);
    expect(episodePlayer.playing).toBe(true);
  });

  it("asks once the focus has rested 0.3 s, and the episode plays on until the clip's first picture", async () => {
    const { root, clip, episodePlayer } = open();
    await rest(root, 4);
    expect(clip().sources).toEqual([`${clipAddress(4)}&start=15&end=30`]);
    expect(clip().playing).toBe(true);
    // Only the line above the cards has changed so far.
    expect(stageUp(root)).toBe(false);
    expect(episodePlayer.playing).toBe(true);

    wait(1200);
    expect(stageUp(root)).toBe(false);
    expect(episodePlayer.playing).toBe(true);

    firstPicture();
    expect(stageUp(root)).toBe(true);
    expect(textOf(root, "preview-stage-name")).toBe("Low Tide");
    expect(textOf(root, "preview-stage-facts")).toBe("S1 · E4 · 39 min");
    expect(textOf(root, "preview-stage-note")).toBe("Preview");
    expect(textOf(root, "preview-stage-paused")).toBe(
      "Paused · E3 · The Ferry",
    );

    // The episode's sound goes as the stage comes, then it pauses, and
    // its volume stays at nothing under the stage.
    wait(STAGE_FADE_MS / 2);
    expect(episodePlayer.playing).toBe(true);
    expect(episodePlayer.volume).toBeLessThan(1);
    expect(episodePlayer.volume).toBeGreaterThan(0);
    wait(STAGE_FADE_MS / 2);
    expect(episodePlayer.playing).toBe(false);
    expect(episodePlayer.volume).toBe(0);
    expect(episodePlayer.pauses).toBe(1);
    // Nothing more is done to it while the clip plays.
    wait(STAGE_FADE_MS * 4);
    expect(episodePlayer.volume).toBe(0);
    expect(episodePlayer.pauses).toBe(1);
  });

  it("asks for the part of the episode this viewer should see", async () => {
    const { root, clip } = open();
    // Left part-way, at 555 s: the 15 s that end there.
    await rest(root, 2);
    expect(last(clip().sources)).toBe(`${clipAddress(2)}&start=540&end=555`);
    firstPicture();
    expect(textOf(root, "preview-stage-note")).toBe("Where you left off");
    expect(textOf(root, "preview-stage-facts")).toBe(
      "S1 · E2 · 37 min · 28 min left",
    );
    // Finished, 36 min long: where the server's own clip of it starts.
    await rest(root, 1);
    expect(last(clip().sources)).toBe(`${clipAddress(1)}&start=720&end=735`);
  });

  it("fades the clip's sound in, and out before the end when the file says how long it is", async () => {
    const { root, clip } = open();
    await rest(root, 4);
    expect(clip().volume).toBe(0);
    firstPicture();
    wait(350);
    expect(clip().volume).toBeGreaterThan(0);
    expect(clip().volume).toBeLessThan(1);
    wait(SOUND_IN_FULL_MS - 350);
    expect(clip().volume).toBe(1);

    // Being made: no length yet, so nothing is done ahead of the end.
    report(clip(), "timeUpdate", { currentTime: 0.25 });
    report(clip(), "timeUpdate", { currentTime: 14.5 });
    wait(600);
    expect(clip().volume).toBe(1);
    // Made: 15 s long.
    clip().duration = 15;
    report(clip(), "timeUpdate", { currentTime: 14.5 });
    wait(600);
    expect(clip().volume).toBe(0);
  });

  it("takes the clip's end from what has arrived when the file does not say", async () => {
    const { root, clip } = open();
    await rest(root, 4);
    firstPicture();
    wait(SOUND_IN_FULL_MS);

    // More is still arriving: nothing is done, however near the end of
    // what is held the clip has played.
    report(clip(), "timeUpdate", { currentTime: 0.25, bufferedPosition: 6 });
    wait(1000);
    report(clip(), "timeUpdate", { currentTime: 5.8, bufferedPosition: 6 });
    wait(600);
    expect(clip().volume).toBe(1);

    // All of it is here, 15.2 s, and has been for a moment.
    report(clip(), "timeUpdate", { currentTime: 6, bufferedPosition: 15.2 });
    wait(1500);
    report(clip(), "timeUpdate", { currentTime: 14.3, bufferedPosition: 15.2 });
    wait(600);
    expect(clip().volume).toBe(1);
    report(clip(), "timeUpdate", { currentTime: 14.4, bufferedPosition: 15.2 });
    wait(600);
    expect(clip().volume).toBe(0);
  });

  it("brings the clip's sound back when more of it arrives after all", async () => {
    const { root, clip } = open();
    await rest(root, 4);
    firstPicture();
    wait(SOUND_IN_FULL_MS);

    // The sending stood still with the clip at the end of what is held.
    report(clip(), "timeUpdate", { currentTime: 0.25, bufferedPosition: 6 });
    wait(1500);
    report(clip(), "timeUpdate", { currentTime: 5.5, bufferedPosition: 6 });
    wait(600);
    expect(clip().volume).toBe(0);

    report(clip(), "timeUpdate", { currentTime: 5.9, bufferedPosition: 9 });
    wait(SOUND_IN_FULL_MS);
    expect(clip().volume).toBe(1);
  });

  it("plays the clip to its own end, and the still stays", async () => {
    const { root, clip, episodePlayer } = open();
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS);
    // A clip the media processor made can begin up to 5 s early.
    report(clip(), "timeUpdate", { currentTime: 0.25 });
    report(clip(), "timeUpdate", { currentTime: 19.5 });
    expect(last(clip().sources)).not.toBeNull();

    report(clip(), "playToEnd", {});
    expect(last(clip().sources)).toBeNull();
    expect(stageUp(root)).toBe(true);
    expect(still(root)).toBe("https://files.test/tv/Show/S01E4.jpg");
    expect(textOf(root, "preview-stage-name")).toBe("Low Tide");
    expect(textOf(root, "preview-stage-note")).toBe(" ");
    expect(episodePlayer.playing).toBe(false);
  });

  it("ends what runs longer than any clip of its window", async () => {
    const { root, clip } = open();
    await rest(root, 4);
    firstPicture();
    report(clip(), "timeUpdate", { currentTime: 0.25 });
    report(clip(), "timeUpdate", { currentTime: 20.75 });
    expect(last(clip().sources)).not.toBeNull();
    report(clip(), "timeUpdate", { currentTime: 21 });
    expect(last(clip().sources)).toBeNull();
    expect(stageUp(root)).toBe(true);
  });

  it("stops the clip and closes its request when the focus moves on", async () => {
    const { root, clip } = open();
    await rest(root, 4);
    firstPicture();
    wait(SOUND_IN_FULL_MS);

    focus(root, 5);
    expect(last(clip().sources)).toBeNull();
    expect(clip().playing).toBe(false);
    expect(clip().volume).toBe(0);
    // The stage is up: the still and the words follow the focus at once.
    expect(stageUp(root)).toBe(true);
    expect(textOf(root, "preview-stage-name")).toBe("Lanterns");
    expect(still(root)).toBe("https://files.test/tv/Show/S01E5.jpg");
    expect(textOf(root, "preview-stage-note")).toBe(" ");

    // And the next clip waits for the same rest.
    wait(PREVIEW_REST_MS - 1);
    expect(clip().sources).toHaveLength(2);
    wait(1);
    await settle();
    expect(last(clip().sources)).toBe(`${clipAddress(5)}&start=15&end=30`);
  });

  it("closes a request that has shown nothing when the focus moves on, and starts nothing", async () => {
    const { root, clip, episodePlayer } = open();
    await rest(root, 4);
    focus(root, 5);
    expect(last(clip().sources)).toBeNull();
    // A picture that arrives after that belongs to nothing.
    firstPicture();
    expect(stageUp(root)).toBe(false);
    expect(episodePlayer.playing).toBe(true);
  });

  it("shows the still and the facts of an episode with no clip address, and asks nobody", async () => {
    const { root, clip, episodePlayer } = open({ episodes: season(false) });
    focus(root, 4);
    wait(PREVIEW_REST_MS - 1);
    expect(stageUp(root)).toBe(false);
    wait(1);
    expect(stageUp(root)).toBe(true);
    expect(still(root)).toBe("https://files.test/tv/Show/S01E4.jpg");
    expect(textOf(root, "preview-stage-name")).toBe("Low Tide");
    expect(textOf(root, "preview-stage-note")).toBe(" ");
    wait(STAGE_FADE_MS);
    expect(episodePlayer.playing).toBe(false);
    expect(clip().sources).toEqual([]);
  });

  it("gives a clip up after 4 s: the still and the facts, and the episode pauses then", async () => {
    const { root, clip, episodePlayer } = open();
    await rest(root, 4);
    wait(PREVIEW_PATIENCE_MS - 1);
    expect(stageUp(root)).toBe(false);
    expect(episodePlayer.playing).toBe(true);
    expect(last(clip().sources)).not.toBeNull();

    wait(1);
    expect(last(clip().sources)).toBeNull();
    expect(stageUp(root)).toBe(true);
    expect(textOf(root, "preview-stage-name")).toBe("Low Tide");
    expect(textOf(root, "preview-stage-note")).toBe(" ");
    wait(STAGE_FADE_MS);
    expect(episodePlayer.playing).toBe(false);

    // A picture that comes too late shows nothing.
    firstPicture();
    expect(textOf(root, "preview-stage-note")).toBe(" ");
    // It may be asked for again on a later rest.
    await rest(root, 5);
    await rest(root, 4);
    expect(last(clip().sources)).toBe(`${clipAddress(4)}&start=15&end=30`);
  });

  it("keeps the still when the server refuses, and does not ask for that episode again", async () => {
    for (const status of [400, 404, 422, 501]) {
      previewMemory.clear();
      const { root, clip, episodePlayer, close } = open();
      await rest(root, 4);
      refuses(clip(), status);
      expect(last(clip().sources)).toBeNull();
      expect(stageUp(root)).toBe(true);
      wait(STAGE_FADE_MS);
      expect(episodePlayer.playing).toBe(false);

      // Another episode is asked for as usual.
      await rest(root, 5);
      expect(last(clip().sources)).toBe(`${clipAddress(5)}&start=15&end=30`);
      const asked = clip().sources.length;
      // The refused one is not, here or when the picker is opened again.
      focus(root, 4);
      wait(PREVIEW_REST_MS + PREVIEW_PATIENCE_MS);
      await settle();
      expect(clip().sources).toHaveLength(asked + 1); // the emptying alone
      expect(textOf(root, "preview-stage-name")).toBe("Low Tide");
      close();

      const again = open();
      await rest(again.root, 4);
      expect(again.clip().sources).toEqual([]);
      expect(stageUp(again.root)).toBe(true);
      again.close();
    }
  });

  it("asks a busy server for nothing until 30 s have passed", async () => {
    const { root, clip } = open();
    await rest(root, 4);
    refuses(clip(), 429);
    expect(stageUp(root)).toBe(true);
    const asked = clip().sources.length;

    await rest(root, 5);
    expect(clip().sources).toHaveLength(asked);
    expect(textOf(root, "preview-stage-name")).toBe("Lanterns");

    wait(PREVIEW_BUSY_WAIT_MS);
    // The episode it was busy for is asked for again as well.
    await rest(root, 4);
    expect(last(clip().sources)).toBe(`${clipAddress(4)}&start=15&end=30`);
  });

  it("leaves a busy server alone for as long as it asks", async () => {
    const { root, clip } = open();
    await rest(root, 4);
    refuses(clip(), 429, { retryAfter: "5" });
    const asked = clip().sources.length;

    // 4.5 s on: still left alone.
    wait(4_000);
    await rest(root, 5);
    expect(clip().sources).toHaveLength(asked);

    // 5 s have passed: asked again, long before the usual 30 s.
    wait(500);
    await rest(root, 4);
    expect(last(clip().sources)).toBe(`${clipAddress(4)}&start=15&end=30`);
  });

  it("still reads a refusal from a player that only writes the status in its message", async () => {
    const { root, clip } = open();
    await rest(root, 4);
    refuses(clip(), 404, { named: false });
    await rest(root, 5);
    const asked = clip().sources.length;
    focus(root, 4);
    wait(PREVIEW_REST_MS + PREVIEW_PATIENCE_MS);
    await settle();
    expect(clip().sources).toHaveLength(asked + 1); // the emptying alone
  });

  it("remembers nothing of a clip that broke off", async () => {
    const { root, clip } = open();
    await rest(root, 4);
    report(clip(), "statusChange", {
      status: "error",
      error: {
        message:
          "A playback exception has occurred: Source error [ERROR_CODE_IO_NETWORK_CONNECTION_FAILED] HttpDataSourceException: unexpected end of stream",
      },
    });
    expect(stageUp(root)).toBe(true);
    await rest(root, 5);
    await rest(root, 4);
    expect(last(clip().sources)).toBe(`${clipAddress(4)}&start=15&end=30`);
  });

  it("ends a clip on screen that stands still for 2 s", async () => {
    const { root, clip } = open();
    await rest(root, 4);
    firstPicture();
    // A stall that goes on is not one.
    report(clip(), "statusChange", { status: "loading" });
    wait(PREVIEW_STALL_MS - 1);
    report(clip(), "statusChange", { status: "readyToPlay" });
    wait(PREVIEW_STALL_MS);
    expect(last(clip().sources)).not.toBeNull();

    report(clip(), "statusChange", { status: "loading" });
    wait(PREVIEW_STALL_MS);
    expect(last(clip().sources)).toBeNull();
    expect(stageUp(root)).toBe(true);
    expect(textOf(root, "preview-stage-note")).toBe(" ");
  });

  it("takes the stage down on the card of the episode that is playing, which stays paused", async () => {
    const { root, clip, episodePlayer } = open();
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS);

    focus(root, 3);
    expect(stageUp(root)).toBe(false);
    expect(last(clip().sources)).toBeNull();
    wait(PREVIEW_REST_MS + PREVIEW_PATIENCE_MS);
    await settle();
    // No clip of the episode that is playing, and it has not gone on.
    expect(clip().sources).toHaveLength(2);
    expect(episodePlayer.playing).toBe(false);
  });

  it("gives the episode its volume back on its own card, and takes it again on another", async () => {
    const { root, episodePlayer } = open();
    act(() => {
      episodePlayer.volume = 0.6;
    });
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS);
    expect(episodePlayer.volume).toBe(0);

    focus(root, 3);
    expect(episodePlayer.volume).toBe(0.6);
    expect(episodePlayer.playing).toBe(false);

    // The stage comes back for another card: the still at once, then the
    // rest. The episode is paused already and stays silent.
    await rest(root, 5);
    firstPicture();
    expect(stageUp(root)).toBe(true);
    expect(episodePlayer.volume).toBe(0);
    expect(episodePlayer.playing).toBe(false);
  });

  it("pauses the episode and gives its volume back when its card is reached while its sound is going", async () => {
    const { root, episodePlayer } = open();
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS / 2);
    expect(episodePlayer.playing).toBe(true);

    focus(root, 3);
    expect(episodePlayer.playing).toBe(false);
    expect(episodePlayer.volume).toBe(1);
    // The fade is over: nothing turns it down afterwards.
    wait(STAGE_FADE_MS * 2);
    expect(episodePlayer.volume).toBe(1);
  });

  it("lets the episode go on when the viewer closes the picker with BACK", async () => {
    const { root, calls, episodePlayer, close } = open();
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS);
    expect(episodePlayer.playing).toBe(false);

    back(root);
    expect(calls.onClose).toHaveBeenCalledTimes(1);
    close();
    expect(episodePlayer.playing).toBe(true);
    expect(episodePlayer.volume).toBe(1);
  });

  it("lets the episode go on when OK is pressed on its own card", async () => {
    const { root, episodePlayer, close } = open();
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS);
    focus(root, 3);
    press(root, 3);
    close();
    expect(episodePlayer.playing).toBe(true);
  });

  it("leaves the episode paused for the switch when another is chosen", async () => {
    const { root, calls, episodePlayer, close } = open();
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS);

    press(root, 4);
    expect(calls.onSelect).toHaveBeenCalledTimes(1);
    close();
    expect(episodePlayer.playing).toBe(false);
    // The same player plays the episode chosen: its volume is back.
    expect(episodePlayer.volume).toBe(1);
  });

  it("still lets the episode go on at BACK after a choice the player did not take", async () => {
    const { root, calls, episodePlayer, close } = open();
    calls.onSelect.mockReturnValue(false);
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS);

    press(root, 4);
    back(root);
    close();
    expect(episodePlayer.playing).toBe(true);
  });

  it("leaves the episode paused when something else closes the picker", async () => {
    const { root, episodePlayer, close } = open();
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS);

    // The screensaver covers the player: nothing may start under it.
    close();
    expect(episodePlayer.playing).toBe(false);
    expect(episodePlayer.volume).toBe(1);
  });

  it("does not start an episode the viewer had paused", async () => {
    const { root, calls, episodePlayer, close } = open(
      {},
      { episodePlaying: false },
    );
    await rest(root, 4);
    firstPicture();
    // Silent at once under the stage: there is no sound to fade.
    expect(stageUp(root)).toBe(true);
    expect(episodePlayer.volume).toBe(0);
    wait(STAGE_FADE_MS);
    back(root);
    close();
    expect(episodePlayer.playing).toBe(false);
    expect(episodePlayer.volume).toBe(1);
    expect(episodePlayer.pauses).toBe(0);
    // The stage did not pause it, and never says it did.
    expect(calls.onPreviewHold).not.toHaveBeenCalled();
  });

  it("pauses the episode again when it starts under the stage, and it is not heard", async () => {
    const { root, episodePlayer } = open();
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS);
    // The remote's play/pause key goes to the episode's media session.
    const heard: number[] = [];
    episodePlayer.addListener("playingChange", (() => {
      heard.push(episodePlayer.volume);
    }) as never);
    act(() => episodePlayer.play());
    expect(episodePlayer.playing).toBe(false);
    // Started and stopped, at no volume both times.
    expect(heard).toEqual([0, 0]);
    expect(episodePlayer.volume).toBe(0);
  });

  it("pauses an episode the viewer had paused when it starts under the stage, unheard", async () => {
    const { root, episodePlayer, close } = open({}, { episodePlaying: false });
    await rest(root, 4);
    firstPicture();
    const heard: number[] = [];
    episodePlayer.addListener("playingChange", (() => {
      heard.push(episodePlayer.volume);
    }) as never);
    act(() => episodePlayer.play());
    expect(episodePlayer.playing).toBe(false);
    expect(heard).toEqual([0, 0]);
    // It was the viewer's pause, and still is.
    back(root);
    close();
    expect(episodePlayer.playing).toBe(false);
    expect(episodePlayer.volume).toBe(1);
  });

  it("says when it has paused the episode, and when the viewer has it back", async () => {
    const { root, calls, episodePlayer, close } = open();
    await rest(root, 4);
    expect(calls.onPreviewHold).not.toHaveBeenCalled();
    firstPicture();
    // As the stage comes, before the pause itself.
    expect(calls.onPreviewHold.mock.calls).toEqual([[true]]);
    wait(STAGE_FADE_MS);

    // Started under the stage and paused again: still the stage's pause.
    act(() => episodePlayer.play());
    // On its own card, and on to another: nothing new to say.
    focus(root, 3);
    await rest(root, 5);
    firstPicture();
    expect(calls.onPreviewHold.mock.calls).toEqual([[true]]);

    // The viewer starts it on its own card: theirs again.
    focus(root, 3);
    act(() => episodePlayer.play());
    expect(calls.onPreviewHold.mock.calls).toEqual([[true], [false]]);

    // Another card pauses it again.
    await rest(root, 4);
    firstPicture();
    expect(calls.onPreviewHold.mock.calls).toEqual([[true], [false], [true]]);

    // Closing says nothing: the player sees that for itself.
    back(root);
    close();
    expect(calls.onPreviewHold).toHaveBeenCalledTimes(3);
  });

  it("leaves the episode to the viewer on its own card", async () => {
    const { root, episodePlayer, close } = open();
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS);
    focus(root, 3);

    // The key starts it, and is not undone; then the viewer pauses it.
    act(() => episodePlayer.play());
    expect(episodePlayer.playing).toBe(true);
    act(() => episodePlayer.pause());
    back(root);
    close();
    expect(episodePlayer.playing).toBe(false);
  });

  it("puts the episode's volume back when the picker closes while its sound is going", async () => {
    const { root, episodePlayer, close } = open();
    await rest(root, 4);
    firstPicture();
    wait(STAGE_FADE_MS / 2);
    expect(episodePlayer.volume).toBeLessThan(1);

    back(root);
    close();
    expect(episodePlayer.volume).toBe(1);
    expect(episodePlayer.playing).toBe(true);
    expect(episodePlayer.pauses).toBe(0);
    // And nothing touches it afterwards.
    wait(STAGE_FADE_MS * 2);
    expect(episodePlayer.volume).toBe(1);
    expect(episodePlayer.playing).toBe(true);
  });
});
