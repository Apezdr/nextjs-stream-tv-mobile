// The TV player's episode overlay: where it opens, what it says about the
// card in focus, what is drawn on each card and what a press does.
//
// The icon font loads on a promise, which would resolve after the test.
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
// A card's picture goes through the app server's image optimizer, which
// needs a server. Here it is only counted.
jest.mock("@/src/components/common/OptimizedImage", () => {
  const { View } = jest.requireActual("react-native");
  const Picture = (props: { source?: string }) => (
    <View testID="episode-picture" accessibilityHint={props.source} />
  );
  return { __esModule: true, default: Picture };
});

// Another season's episodes come from the server: here, from the test.
jest.mock("@/src/data/services/contentService", () => ({
  contentService: { getTVMediaDetails: jest.fn() },
}));
// The overlay's preview plays through the video library, which needs a
// device. None of these tests hands the overlay a player to preview with
// (EpisodePreview.test.tsx does), so nothing of it is used here.
jest.mock("expo-video", () => ({
  useVideoPlayer: () => null,
  VideoView: () => null,
}));
// The preview's switch is kept on the device.
jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import {
  Animated,
  Dimensions,
  Modal,
  StyleSheet,
  Text,
  TVFocusGuideView,
} from "react-native";
import {
  ReactTestInstance,
  ReactTestRenderer,
  act,
  create,
} from "react-test-renderer";

import EpisodeOverlay, {
  EPISODE_ROW_MOVE_MS,
  EpisodeOverlayProps,
  SEASON_LINE_FADE_MS,
} from "@/src/components/Video/EpisodeOverlay/EpisodeOverlay";
import { queryKeys } from "@/src/data/query/queryKeys";
import { contentService } from "@/src/data/services/contentService";
import type {
  TVDeviceEpisode,
  WatchHistory,
} from "@/src/data/types/content.types";
import {
  EPISODE_CARD_WIDTH,
  EPISODE_PICTURE_WINDOW,
  SEASON_LOAD_WAIT_MS,
  episodeCardLeft,
  episodeRowEntryOffset,
  episodeRowOffset,
  episodeRowWidth,
} from "@/src/utils/episodeOverlay";

const seasonRequest = contentService.getTVMediaDetails as jest.Mock;

const VIEWPORT = Dimensions.get("window").width;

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

/** A season: the first episode finished, the second left part-way. */
function season(count = NAMES.length): TVDeviceEpisode[] {
  return Array.from({ length: count }, (_, index) => ({
    episodeNumber: index + 1,
    title: NAMES[index] ?? `Chapter ${index + 1}`,
    thumbnail: `https://files.test/tv/Show/S01E${index + 1}.jpg`,
    duration: (36 + index) * 60_000,
    description: "",
    videoURL: `https://files.test/tv/Show/S01E${index + 1}.mp4`,
    hdr: index === 1 ? "HDR10" : "10-bit SDR (BT.709)",
    dimensions: "1920x1080",
    watchHistory:
      index === 0
        ? history({ playbackTime: 2100, completed: true })
        : index === 1
          ? history({ playbackTime: 555, progressPercent: 25 })
          : undefined,
  }));
}

/**
 * Another season of the show: `finished` episodes watched to the end, the
 * rest not started.
 */
function otherSeason(count: number, finished = 0): TVDeviceEpisode[] {
  return Array.from({ length: count }, (_, index) => ({
    episodeNumber: index + 1,
    title: `Part ${index + 1}`,
    thumbnail: `https://files.test/tv/Show/S02E${index + 1}.jpg`,
    duration: 40 * 60_000,
    description: "",
    videoURL: `https://files.test/tv/Show/S02E${index + 1}.mp4`,
    hdr: "10-bit SDR (BT.709)",
    dimensions: "1920x1080",
    watchHistory:
      index < finished
        ? history({ playbackTime: 2390, completed: true })
        : undefined,
  }));
}

const opened = new Set<ReactTestRenderer>();
let queryClient: QueryClient;
beforeEach(() => {
  queryClient = new QueryClient();
  seasonRequest.mockReset();
});
afterEach(() => {
  act(() => opened.forEach((renderer) => renderer.unmount()));
  opened.clear();
  queryClient.clear();
  jest.useRealTimers();
});

function open(overrides: Partial<EpisodeOverlayProps> = {}) {
  const calls = {
    onSelect: jest.fn(),
    onClose: jest.fn(),
    onActivity: jest.fn(),
  };
  const props: EpisodeOverlayProps = {
    open: true,
    episodes: season(),
    playingEpisodeNumber: 3,
    playingPercent: 40,
    seasonNumber: 1,
    ...calls,
    ...overrides,
  };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <QueryClientProvider client={queryClient}>
        <EpisodeOverlay {...props} />
      </QueryClientProvider>,
    );
  });
  opened.add(renderer);
  /** Closes the overlay and opens it again, as the Episodes button does. */
  const reopen = () => {
    for (const shown of [false, true]) {
      act(() =>
        renderer.update(
          <QueryClientProvider client={queryClient}>
            <EpisodeOverlay {...props} open={shown} />
          </QueryClientProvider>,
        ),
      );
    }
  };
  return { renderer, root: renderer.root, calls, props, reopen };
}

/** A show of three seasons and its specials, the first season playing. */
const SHOW = { showId: "show-1", seasons: [0, 1, 2, 3] };

/** The components of one kind, by name: Pressable is wrapped on export. */
const named = (root: ReactTestInstance, name: string) =>
  root.findAll((node) => {
    if (typeof node.type === "string") return false;
    const type = node.type as { displayName?: string; name?: string };
    return (type.displayName ?? type.name) === name;
  });
const pressables = (root: ReactTestInstance, prefix: string) =>
  named(root, "Pressable").filter((node) =>
    String(node.props.testID).startsWith(prefix),
  );
const cards = (root: ReactTestInstance) => pressables(root, "episode-card-");
const tabs = (root: ReactTestInstance) => pressables(root, "season-tab-");
const tab = (root: ReactTestInstance, seasonNumber: number) => {
  const found = tabs(root).find(
    (node) => node.props.testID === `season-tab-${seasonNumber}`,
  );
  if (!found) throw new Error(`No tab for season ${seasonNumber}`);
  return found;
};
const card = (root: ReactTestInstance, episodeNumber: number) => {
  const found = cards(root).find(
    (node) => node.props.testID === `episode-card-${episodeNumber}`,
  );
  if (!found) throw new Error(`No card for episode ${episodeNumber}`);
  return found;
};
/** Native views with a test id, under `node`. */
const marks = (node: ReactTestInstance, testID: string) =>
  node.findAll(
    (child) => typeof child.type === "string" && child.props.testID === testID,
  );
const textOf = (root: ReactTestInstance, testID: string) =>
  root
    .findAll((node) => node.type === Text && node.props.testID === testID)
    .map((node) => node.props.children)[0];
const lines = (node: ReactTestInstance) =>
  node
    .findAllByType(Text)
    .map((text) => text.props.children)
    .filter((children): children is string => typeof children === "string");

/** Icons with a test id, under `node` (an icon is not drawn here). */
const icons = (node: ReactTestInstance, testID: string) =>
  node.findAll(
    (child) => typeof child.type !== "string" && child.props.testID === testID,
  );
/** The up chevron before the season's name. */
const seasonsMark = (root: ReactTestInstance) =>
  icons(root, "episode-overlay-seasons-mark");
const focus = (root: ReactTestInstance, episodeNumber: number) =>
  act(() => card(root, episodeNumber).props.onFocus());
const focusSeason = (root: ReactTestInstance, seasonNumber: number) =>
  act(() => tab(root, seasonNumber).props.onFocus());
/** The focus rests on a tab long enough for its season to be asked for. */
const rest = () =>
  act(async () => {
    await new Promise((resolve) =>
      setTimeout(resolve, SEASON_LOAD_WAIT_MS + 40),
    );
  });
/** Lets a request finish and the overlay take its answer. */
async function settle(done: () => boolean) {
  for (let turn = 0; turn < 100; turn += 1) {
    if (done()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
  }
  throw new Error("The overlay never settled");
}
/**
 * What a focus guide sends the focus to, by test id. (A view here is the
 * test's stand-in, which keeps the props it was drawn with.)
 */
const sendsFocusTo = (root: ReactTestInstance) =>
  root
    .findAllByType(TVFocusGuideView)
    .flatMap((guide) => guide.props.destinations ?? [])
    .map((node: { props: { testID?: string } }) => node.props.testID);
/** The episode whose card is drawn with the focus. */
const focused = (root: ReactTestInstance) =>
  cards(root)
    .filter((node) => marks(node, "episode-card-focus").length > 0)
    .map((node) => node.props.testID);
/** The episode whose card asks for the focus as it is drawn. */
const asking = (root: ReactTestInstance) =>
  cards(root)
    .filter((node) => node.props.hasTVPreferredFocus)
    .map((node) => node.props.testID);

describe("EpisodeOverlay", () => {
  it("draws nothing while closed, or for a title with no episodes", () => {
    expect(open({ open: false }).renderer.toJSON()).toBeNull();
    expect(open({ episodes: [] }).renderer.toJSON()).toBeNull();
  });

  it("opens with the focus on the episode that is playing", () => {
    const { root } = open();
    expect(asking(root)).toEqual(["episode-card-3"]);
    expect(focused(root)).toEqual(["episode-card-3"]);
    expect(textOf(root, "episode-overlay-heading")).toBe("E3 · The Ferry");
    expect(textOf(root, "episode-overlay-action")).toBe("Keep watching");
    expect(lines(root)).toContain("Season 1");
  });

  it("opens on the episode that is playing every time, wherever the focus was left", () => {
    const { root, reopen } = open();
    focus(root, 6);
    expect(focused(root)).toEqual(["episode-card-6"]);
    reopen();
    expect(asking(root)).toEqual(["episode-card-3"]);
    expect(focused(root)).toEqual(["episode-card-3"]);
    expect(textOf(root, "episode-overlay-heading")).toBe("E3 · The Ferry");
  });

  it("leaves the season out when it is not known", () => {
    const { root } = open({ seasonNumber: undefined });
    expect(lines(root).some((line) => line.startsWith("Season"))).toBe(false);
  });

  it("says what the card in focus is, and what OK does on it", () => {
    const { root, calls } = open();
    focus(root, 2);
    expect(focused(root)).toEqual(["episode-card-2"]);
    expect(textOf(root, "episode-overlay-heading")).toBe("E2 · Lodging");
    expect(textOf(root, "episode-overlay-action")).toBe("Resume");
    expect(lines(root)).toEqual(expect.arrayContaining(["37 min", "HDR"]));
    expect(calls.onActivity).toHaveBeenCalled();

    focus(root, 5);
    expect(focused(root)).toEqual(["episode-card-5"]);
    expect(textOf(root, "episode-overlay-action")).toBe("Play");
    expect(lines(root)).not.toContain("HDR");
  });

  it("stops asking for the focus once a card has it", () => {
    const { root } = open();
    focus(root, 3);
    expect(asking(root)).toEqual([]);
    focus(root, 4);
    expect(asking(root)).toEqual([]);
  });

  it("hands the episode chosen to the player, whichever it is", () => {
    const { root, calls, props } = open();
    act(() => card(root, 5).props.onPress());
    expect(calls.onSelect).toHaveBeenLastCalledWith(props.episodes[4]);
    act(() => card(root, 3).props.onPress());
    expect(calls.onSelect).toHaveBeenLastCalledWith(props.episodes[2]);
    expect(calls.onClose).not.toHaveBeenCalled();
  });

  it("closes at BACK", () => {
    const { root, calls } = open();
    act(() => root.findByType(Modal).props.onRequestClose());
    expect(calls.onClose).toHaveBeenCalledTimes(1);
  });

  it("marks the episode that is playing, and no other", () => {
    const { root } = open();
    const playing = cards(root).filter(
      (node) => marks(node, "episode-card-playing").length > 0,
    );
    expect(playing.map((node) => node.props.testID)).toEqual([
      "episode-card-3",
    ]);
    expect(card(root, 3).props.accessibilityLabel).toBe(
      "3. The Ferry, playing",
    );
  });

  it("ticks a finished episode and draws how far the others got", () => {
    const { root } = open();
    expect(marks(card(root, 1), "episode-card-watched")).toHaveLength(1);
    expect(marks(card(root, 1), "episode-card-progress")).toHaveLength(0);
    expect(card(root, 1).props.accessibilityLabel).toBe(
      "1. Welcome to Widow's Bay!, watched",
    );

    const width = (episodeNumber: number) =>
      marks(card(root, episodeNumber), "episode-card-progress-done")[0]?.props
        .style;
    expect(marks(card(root, 2), "episode-card-progress")).toHaveLength(1);
    expect(JSON.stringify(width(2))).toContain('"width":"25%"');
    // The playing episode is where the player is.
    expect(JSON.stringify(width(3))).toContain('"width":"40%"');
    expect(marks(card(root, 4), "episode-card-progress")).toHaveLength(0);
    expect(marks(card(root, 4), "episode-card-watched")).toHaveLength(0);
  });

  // A bar drawn straight on the picture was lost on water, sky and snow.
  it("draws the bar on a plate of its own, not on the picture", () => {
    const { root } = open();
    const [plate] = marks(card(root, 2), "episode-card-progress");
    const [done] = marks(card(root, 2), "episode-card-progress-done");
    const rest = plate
      .findAll((node) => typeof node.type === "string")
      .find((node) => node !== plate && node !== done);
    const colour = (node?: ReactTestInstance) =>
      StyleSheet.flatten(node?.props.style).backgroundColor;

    // Dark and close to solid behind; white for what was watched; the rest
    // a third colour, so where the bar ends shows on a white picture too.
    expect(colour(plate)).toMatch(/^rgba\(1\d, 1\d, 2\d, 0\.[89]\d*\)$/);
    expect(colour(done)).toBe("#FFFFFF");
    expect(colour(rest)).toBeDefined();
    expect(colour(rest)).not.toBe(colour(done));
    expect(colour(rest)).not.toBe(colour(plate));
  });

  it("loads only the pictures near the focus", () => {
    const { root } = open({ episodes: season(30), playingEpisodeNumber: 3 });
    const pictured = () =>
      cards(root)
        .filter((node) => marks(node, "episode-picture").length > 0)
        .map((node) => Number(node.props.testID.replace("episode-card-", "")));
    // Episode 3 is the third card: the two before it and six after.
    expect(pictured()).toEqual(
      Array.from({ length: 3 + EPISODE_PICTURE_WINDOW }, (_, i) => i + 1),
    );
    focus(root, 20);
    expect(pictured()[0]).toBe(20 - EPISODE_PICTURE_WINDOW);
    expect(pictured()).toHaveLength(EPISODE_PICTURE_WINDOW * 2 + 1);
    // Every episode is still a card that can take the focus.
    expect(cards(root)).toHaveLength(30);
  });

  it("starts the row with the entry card in the middle, and moves it under the focus", () => {
    // The row is moved on the native side, which a test does not run:
    // what is checked is where it is sent.
    const timing = jest.spyOn(Animated, "timing");
    const { root } = open({ episodes: season(30), playingEpisodeNumber: 12 });
    const [row] = marks(root, "episode-overlay-row");
    // The view is handed the value the row starts at as a plain number.
    const [{ translateX }] = StyleSheet.flatten(row.props.style).transform as [
      { translateX: number },
    ];
    const entry = episodeRowEntryOffset(11, 30, VIEWPORT);
    expect(entry).toBeGreaterThan(0);
    expect(translateX).toBe(-entry);
    expect(episodeCardLeft(11) - entry + EPISODE_CARD_WIDTH / 2).toBe(
      VIEWPORT / 2,
    );
    const sentTo = () => {
      const [, config] = timing.mock.calls[timing.mock.calls.length - 1];
      return -(config.toValue as number);
    };

    // Still in view with its neighbours: the row keeps still.
    focus(root, 12);
    expect(timing).not.toHaveBeenCalled();

    focus(root, 20);
    const next = episodeRowOffset({
      index: 19,
      offset: entry,
      count: 30,
      viewport: VIEWPORT,
    });
    expect(next).toBeGreaterThan(entry);
    expect(sentTo()).toBe(next);
    expect(timing.mock.calls[0][1]).toMatchObject({
      duration: EPISODE_ROW_MOVE_MS,
      useNativeDriver: true,
    });

    // The key held: the focus runs ahead of the row, which is sent on to
    // where the last card it reached needs it.
    for (const episodeNumber of [21, 22, 23, 24, 25, 26, 27, 28, 29, 30]) {
      focus(root, episodeNumber);
    }
    expect(sentTo()).toBe(episodeRowWidth(30) - VIEWPORT);
    timing.mockRestore();
  });

  describe("the seasons of a show with more than one", () => {
    const answer = (episodes: TVDeviceEpisode[]) => ({ episodes });

    it("offers none for a show with one season, or one it cannot ask about", () => {
      const single = open({ showId: "show-1", seasons: [1] }).root;
      expect(tabs(single)).toHaveLength(0);
      expect(seasonsMark(single)).toHaveLength(0);

      const unnamed = open({ seasons: [1, 2, 3] }).root;
      expect(tabs(unnamed)).toHaveLength(0);
      expect(lines(unnamed)).toContain("Season 1");
    });

    it("says UP changes the season, and has a tab for each to take the focus", () => {
      const { root } = open(SHOW);
      expect(seasonsMark(root)).toHaveLength(1);
      expect(textOf(root, "episode-overlay-season")).toBe("Season 1");
      expect(tabs(root).map((node) => node.props.testID)).toEqual([
        "season-tab-0",
        "season-tab-1",
        "season-tab-2",
        "season-tab-3",
      ]);
      expect(lines(tab(root, 0))).toEqual(["Specials"]);
      // The season that is playing is marked on its tab, and only there.
      expect(
        tabs(root)
          .filter((node) => icons(node, "season-tab-playing").length > 0)
          .map((node) => node.props.testID),
      ).toEqual(["season-tab-1"]);
      expect(tab(root, 1).props.accessibilityLabel).toBe("Season 1, playing");
      // The card still takes the focus as the overlay opens; no tab asks.
      expect(asking(root)).toEqual(["episode-card-3"]);
      expect(tabs(root).some((node) => node.props.hasTVPreferredFocus)).toBe(
        false,
      );
      // Opening asks the server for nothing.
      expect(seasonRequest).not.toHaveBeenCalled();
    });

    it("sends the focus from the cards to the tab of the season showing, and back to the card it left", () => {
      const { root } = open(SHOW);
      focus(root, 5);
      expect(sendsFocusTo(root)).toEqual(["season-tab-1", "episode-card-5"]);
    });

    it("keeps the season's row, with no card in focus, while the focus is on its tab", () => {
      const timing = jest.spyOn(Animated, "timing");
      const { root, calls } = open(SHOW);
      focus(root, 3);
      focusSeason(root, 1);
      expect(cards(root)).toHaveLength(8);
      expect(focused(root)).toEqual([]);
      expect(calls.onActivity).toHaveBeenCalledTimes(2);
      // The line gives way to the seasons, and comes back with a card.
      expect(timing.mock.calls[0][1]).toMatchObject({
        toValue: 1,
        duration: SEASON_LINE_FADE_MS,
        useNativeDriver: true,
      });
      focus(root, 3);
      expect(focused(root)).toEqual(["episode-card-3"]);
      expect(timing.mock.calls[timing.mock.calls.length - 1][1]).toMatchObject({
        toValue: 0,
      });
      expect(seasonRequest).not.toHaveBeenCalled();
      timing.mockRestore();
    });

    it("shows another season once the focus has rested on its tab", async () => {
      seasonRequest.mockResolvedValue(answer(otherSeason(6, 2)));
      const { root } = open(SHOW);
      focusSeason(root, 2);
      // At once: the season's name, and its row's place without cards.
      expect(textOf(root, "episode-overlay-season")).toBe("Season 2");
      expect(cards(root)).toHaveLength(0);
      expect(marks(root, "episode-overlay-loading")).toHaveLength(1);
      expect(seasonRequest).not.toHaveBeenCalled();

      await rest();
      await settle(() => cards(root).length > 0);
      expect(seasonRequest).toHaveBeenCalledTimes(1);
      expect(seasonRequest).toHaveBeenCalledWith({
        mediaType: "tv",
        mediaId: "show-1",
        season: 2,
        includeWatchHistory: true,
      });
      expect(cards(root)).toHaveLength(6);
      // Not the season that is playing: no card is, and none has the focus
      // or asks for it. DOWN goes to the first episode not yet finished.
      expect(
        cards(root).filter(
          (node) => marks(node, "episode-card-playing").length > 0,
        ),
      ).toEqual([]);
      expect(focused(root)).toEqual([]);
      expect(asking(root)).toEqual([]);
      expect(sendsFocusTo(root)).toEqual(["season-tab-2", "episode-card-3"]);

      focus(root, 3);
      expect(textOf(root, "episode-overlay-heading")).toBe("E3 · Part 3");
      expect(textOf(root, "episode-overlay-action")).toBe("Play");
    });

    it("asks only for the season the focus stops on", async () => {
      seasonRequest.mockResolvedValue(answer(otherSeason(4)));
      const { root } = open(SHOW);
      focusSeason(root, 2);
      focusSeason(root, 3);
      await rest();
      await settle(() => cards(root).length > 0);
      expect(seasonRequest).toHaveBeenCalledTimes(1);
      expect(seasonRequest.mock.calls[0][0]).toMatchObject({ season: 3 });
      expect(textOf(root, "episode-overlay-season")).toBe("Season 3");
    });

    it("shows a season it already holds at once", () => {
      queryClient.setQueryData(
        queryKeys.tvSeason("show-1", 2),
        answer(otherSeason(5)),
      );
      const { root } = open(SHOW);
      focusSeason(root, 2);
      expect(cards(root)).toHaveLength(5);
      // And comes back to the season that is playing as it was.
      focusSeason(root, 1);
      expect(cards(root)).toHaveLength(8);
      expect(
        cards(root)
          .filter((node) => marks(node, "episode-card-playing").length > 0)
          .map((node) => node.props.testID),
      ).toEqual(["episode-card-3"]);
    });

    it("hands the player the season with an episode chosen from it", async () => {
      const second = otherSeason(6);
      seasonRequest.mockResolvedValue(answer(second));
      const { root, calls } = open(SHOW);
      focusSeason(root, 2);
      await rest();
      await settle(() => cards(root).length > 0);
      // Episode 3 of another season is not the episode 3 that is playing.
      act(() => card(root, 3).props.onPress());
      expect(calls.onSelect).toHaveBeenLastCalledWith(second[2], {
        seasonNumber: 2,
        episodes: second,
      });
    });

    it("says so when a season cannot be loaded, or has nothing to play", async () => {
      seasonRequest.mockRejectedValueOnce(
        Object.assign(new Error("Not found"), { status: 404 }),
      );
      const { root } = open(SHOW);
      focusSeason(root, 2);
      await rest();
      await settle(
        () => textOf(root, "episode-overlay-unavailable") !== undefined,
      );
      expect(textOf(root, "episode-overlay-unavailable")).toBe(
        "Season 2 could not be loaded",
      );
      expect(cards(root)).toHaveLength(0);

      seasonRequest.mockResolvedValueOnce(answer([]));
      focusSeason(root, 0);
      await rest();
      await settle(
        () =>
          textOf(root, "episode-overlay-unavailable") ===
          "Specials has nothing to play",
      );
      expect(seasonRequest).toHaveBeenCalledTimes(2);
    });

    it("opens on the season that is playing every time, whichever the focus was left in", () => {
      queryClient.setQueryData(
        queryKeys.tvSeason("show-1", 2),
        answer(otherSeason(6)),
      );
      const { root, reopen } = open(SHOW);
      focusSeason(root, 2);
      focus(root, 4);
      expect(textOf(root, "episode-overlay-season")).toBe("Season 2");
      expect(textOf(root, "episode-overlay-heading")).toBe("E4 · Part 4");

      reopen();
      expect(textOf(root, "episode-overlay-season")).toBe("Season 1");
      expect(asking(root)).toEqual(["episode-card-3"]);
      expect(textOf(root, "episode-overlay-heading")).toBe("E3 · The Ferry");
      expect(seasonRequest).not.toHaveBeenCalled();
    });
  });
});
