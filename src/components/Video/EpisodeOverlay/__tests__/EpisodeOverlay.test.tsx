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

import React from "react";
import { Animated, Dimensions, Modal, StyleSheet, Text } from "react-native";
import {
  ReactTestInstance,
  ReactTestRenderer,
  act,
  create,
} from "react-test-renderer";

import EpisodeOverlay, {
  EPISODE_ROW_MOVE_MS,
  EpisodeOverlayProps,
} from "@/src/components/Video/EpisodeOverlay/EpisodeOverlay";
import type {
  TVDeviceEpisode,
  WatchHistory,
} from "@/src/data/types/content.types";
import {
  EPISODE_PICTURE_WINDOW,
  episodeRowEntryOffset,
  episodeRowOffset,
  episodeRowWidth,
} from "@/src/utils/episodeOverlay";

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

const opened = new Set<ReactTestRenderer>();
afterEach(() => {
  act(() => opened.forEach((renderer) => renderer.unmount()));
  opened.clear();
  jest.useRealTimers();
});

function open(overrides: Partial<EpisodeOverlayProps> = {}) {
  const calls = {
    onSelect: jest.fn(),
    onClose: jest.fn(),
    onFocusEpisode: jest.fn(),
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
    renderer = create(<EpisodeOverlay {...props} />);
  });
  opened.add(renderer);
  return { renderer, root: renderer.root, calls, props };
}

/** The components of one kind, by name: Pressable is wrapped on export. */
const named = (root: ReactTestInstance, name: string) =>
  root.findAll((node) => {
    if (typeof node.type === "string") return false;
    const type = node.type as { displayName?: string; name?: string };
    return (type.displayName ?? type.name) === name;
  });
const cards = (root: ReactTestInstance) => named(root, "Pressable");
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

const focus = (root: ReactTestInstance, episodeNumber: number) =>
  act(() => card(root, episodeNumber).props.onFocus());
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

  it("opens on the card the focus was last on", () => {
    const { root } = open({ lastFocusedEpisodeNumber: 6 });
    expect(asking(root)).toEqual(["episode-card-6"]);
    expect(textOf(root, "episode-overlay-heading")).toBe("E6 · The Cannery");
  });

  it("leaves the season out when it is not known", () => {
    const { root } = open({ seasonNumber: undefined });
    expect(lines(root).some((line) => line.startsWith("Season"))).toBe(false);
  });

  it("says what the card in focus is, and what OK does on it", () => {
    const { root, calls, props } = open();
    focus(root, 2);
    expect(focused(root)).toEqual(["episode-card-2"]);
    expect(textOf(root, "episode-overlay-heading")).toBe("E2 · Lodging");
    expect(textOf(root, "episode-overlay-action")).toBe("Resume");
    expect(lines(root)).toEqual(expect.arrayContaining(["37 min", "HDR"]));
    expect(calls.onFocusEpisode).toHaveBeenLastCalledWith(props.episodes[1]);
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

  it("starts the row where the entry card is in view, and moves it under the focus", () => {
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
});
