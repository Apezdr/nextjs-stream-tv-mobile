// The TV player's episode overlay: how its row of cards moves under the
// focus, where it opens, and what it says about an episode.
import {
  EPISODE_CARD_STEP,
  EPISODE_CARD_WIDTH,
  EPISODE_OVERLAY_HEIGHT,
  EPISODE_PICTURE_WINDOW,
  EPISODE_ROW_PADDING,
  episodeActionLabel,
  episodeCardLeft,
  episodeCardName,
  episodeCardProgress,
  episodeEntryIndex,
  episodeHeading,
  episodePictureLoaded,
  episodeRowEntryOffset,
  episodeRowOffset,
  episodeRowWidth,
  formatEpisodeLength,
  isHdrEpisode,
  SEASON_TAB_STEP,
  SEASON_TAB_WIDTH,
  nowPlayingLine,
  overlaySeasons,
  seasonEpisodesOf,
  seasonLabel,
  seasonStripOffset,
  seasonStripWidth,
  seasonUnavailableLine,
} from "../episodeOverlay";

import type { WatchHistory } from "@/src/data/types/content.types";

// The SHIELD's picture is 960 dp wide.
const VIEWPORT = 960;

const history = (overrides: Partial<WatchHistory>): WatchHistory => ({
  playbackTime: 0,
  lastWatched: "2026-12-26T00:00:00.000Z",
  isWatched: true,
  normalizedVideoId: null,
  ...overrides,
});

/** Whether the card at `index` is whole on screen at `offset`. */
const whole = (index: number, offset: number) =>
  episodeCardLeft(index) >= offset &&
  episodeCardLeft(index) + EPISODE_CARD_WIDTH <= offset + VIEWPORT;

describe("the row's measures", () => {
  it("shows four cards and part of a fifth on a TV screen", () => {
    expect(whole(3, 0)).toBe(true);
    expect(whole(4, 0)).toBe(false);
    expect(episodeCardLeft(4)).toBeLessThan(VIEWPORT);
  });

  it("is as wide as its cards, their gaps and the padding at both ends", () => {
    expect(episodeRowWidth(1)).toBe(
      EPISODE_ROW_PADDING * 2 + EPISODE_CARD_WIDTH,
    );
    expect(episodeRowWidth(8)).toBe(1746);
    expect(episodeRowWidth(0)).toBe(EPISODE_ROW_PADDING * 2);
  });

  it("leaves more than half of the picture clear above it", () => {
    expect(EPISODE_OVERLAY_HEIGHT).toBeLessThan(540 * 0.4);
  });
});

describe("episodeRowEntryOffset", () => {
  it("starts at the beginning for the first two episodes", () => {
    expect(episodeRowEntryOffset(0, 8, VIEWPORT)).toBe(0);
    expect(episodeRowEntryOffset(1, 8, VIEWPORT)).toBe(0);
  });

  it("puts a later episode in the middle of the picture", () => {
    const offset = episodeRowEntryOffset(4, 12, VIEWPORT);
    expect(episodeCardLeft(4) - offset + EPISODE_CARD_WIDTH / 2).toBe(
      VIEWPORT / 2,
    );
    // As much of the row before it as after: a whole card and part of
    // another on each side.
    expect(whole(3, offset)).toBe(true);
    expect(whole(5, offset)).toBe(true);
    expect(whole(2, offset)).toBe(false);
    expect(whole(6, offset)).toBe(false);
  });

  it("opens the same way on any episode the row can centre", () => {
    const place = (index: number) =>
      episodeCardLeft(index) - episodeRowEntryOffset(index, 12, VIEWPORT);
    expect(place(2)).toBe(place(4));
    expect(place(9)).toBe(place(4));
  });

  it("leaves the row where it is when the entry card takes the focus", () => {
    for (const index of [0, 1, 2, 5, 10, 11]) {
      const offset = episodeRowEntryOffset(index, 12, VIEWPORT);
      expect(
        episodeRowOffset({ index, offset, count: 12, viewport: VIEWPORT }),
      ).toBe(offset);
    }
  });

  it("stops at the end of the row", () => {
    const offset = episodeRowEntryOffset(7, 8, VIEWPORT);
    expect(offset).toBe(episodeRowWidth(8) - VIEWPORT);
    expect(whole(7, offset)).toBe(true);
  });

  it("does not scroll a row that fits", () => {
    expect(episodeRowEntryOffset(2, 3, VIEWPORT)).toBe(0);
  });
});

describe("episodeRowOffset", () => {
  const move = (index: number, offset: number, count = 8) =>
    episodeRowOffset({ index, offset, count, viewport: VIEWPORT });

  it("stays put while the card in focus has a whole card on each side", () => {
    expect(move(1, 0)).toBe(0);
    expect(move(2, 0)).toBe(0);
  });

  it("moves on before the focus reaches the last whole card, so the next is whole too", () => {
    const offset = move(3, 0);
    expect(offset).toBe(156);
    expect(whole(4, offset)).toBe(true);
    // One more step each time.
    expect(move(4, offset) - offset).toBe(EPISODE_CARD_STEP);
  });

  it("moves back the same way", () => {
    expect(move(3, 366)).toBe(366);
    const offset = move(2, 366);
    expect(offset).toBe(210);
    expect(whole(1, offset)).toBe(true);
    expect(move(0, offset)).toBe(0);
  });

  it("always has the card the focus goes to next whole on screen", () => {
    let offset = 0;
    for (let index = 0; index < 23; index++) {
      offset = move(index, offset, 24);
      expect(whole(index, offset)).toBe(true);
      expect(whole(index + 1, offset)).toBe(true);
    }
    for (let index = 23; index > 0; index--) {
      offset = move(index, offset, 24);
      expect(whole(index, offset)).toBe(true);
      expect(whole(index - 1, offset)).toBe(true);
    }
  });

  it("stops at both ends of the row", () => {
    expect(move(7, 500)).toBe(episodeRowWidth(8) - VIEWPORT);
    expect(move(0, 100)).toBe(0);
    expect(move(2, 0, 3)).toBe(0);
  });
});

describe("episodePictureLoaded", () => {
  it("loads the pictures near the focus and leaves the rest", () => {
    expect(episodePictureLoaded(10, 10)).toBe(true);
    expect(episodePictureLoaded(10 + EPISODE_PICTURE_WINDOW, 10)).toBe(true);
    expect(episodePictureLoaded(10 - EPISODE_PICTURE_WINDOW, 10)).toBe(true);
    expect(episodePictureLoaded(11 + EPISODE_PICTURE_WINDOW, 10)).toBe(false);
    expect(episodePictureLoaded(0, 40)).toBe(false);
  });
});

describe("episodeEntryIndex", () => {
  const episodes = [3, 4, 5, 6].map((episodeNumber) => ({ episodeNumber }));

  it("opens on the episode that is playing", () => {
    expect(episodeEntryIndex(episodes, 5)).toBe(2);
  });

  it("opens on the first card when the one playing is not in the list", () => {
    expect(episodeEntryIndex(episodes, 1)).toBe(0);
    expect(episodeEntryIndex([], 1)).toBe(0);
  });

  // A season that is not the one playing (no playing episode to open on).
  it("opens another season on the first episode not finished", () => {
    const done = history({ playbackTime: 2390, completed: true });
    const season = [1, 2, 3, 4].map((episodeNumber) => ({
      episodeNumber,
      duration: 40 * 60_000,
      watchHistory: episodeNumber <= 2 ? done : undefined,
    }));
    expect(episodeEntryIndex(season, null)).toBe(2);
    // One left part-way counts as not finished.
    season[1].watchHistory = history({
      playbackTime: 600,
      progressPercent: 25,
    });
    expect(episodeEntryIndex(season, null)).toBe(1);
  });

  it("opens another season on its first episode when none or all are finished", () => {
    const done = history({ playbackTime: 2390, completed: true });
    const fresh = [1, 2, 3].map((episodeNumber) => ({ episodeNumber }));
    expect(episodeEntryIndex(fresh, null)).toBe(0);
    const finished = fresh.map((episode) => ({
      ...episode,
      duration: 40 * 60_000,
      watchHistory: done,
    }));
    expect(episodeEntryIndex(finished, null)).toBe(0);
    expect(episodeEntryIndex([], null)).toBe(0);
  });
});

describe("the seasons of a show", () => {
  it("offers the seasons with something to play, in the server's order", () => {
    expect(overlaySeasons([0, 1, 2, 3], 2)).toEqual([0, 1, 2, 3]);
    expect(overlaySeasons([1, 2, 5], 5)).toEqual([1, 2, 5]);
  });

  it("drops what is not a season's number, and a season listed twice", () => {
    expect(overlaySeasons([1, "2", null, 2.5, -1, 2, 2, NaN], 1)).toEqual([
      1, 2,
    ]);
  });

  it("always has the season that is playing, at its place", () => {
    expect(overlaySeasons([1, 3], 2)).toEqual([1, 2, 3]);
    expect(overlaySeasons([1, 2], 4)).toEqual([1, 2, 4]);
    expect(overlaySeasons(null, 1)).toEqual([1]);
    expect(overlaySeasons(undefined, null)).toEqual([]);
  });

  it("keeps a whole tab in view each side of the one in focus", () => {
    const count = 20;
    const viewport = 800;
    expect(seasonStripWidth(count)).toBeGreaterThan(viewport);
    const visible = (index: number, offset: number) =>
      index * SEASON_TAB_STEP >= offset &&
      index * SEASON_TAB_STEP + SEASON_TAB_WIDTH <= offset + viewport;

    let offset = 0;
    for (let index = 0; index < count; index += 1) {
      offset = seasonStripOffset({ index, offset, count, viewport });
      expect(visible(index, offset)).toBe(true);
      if (index + 1 < count) expect(visible(index + 1, offset)).toBe(true);
    }
    expect(offset).toBe(seasonStripWidth(count) - viewport);
    for (let index = count - 1; index >= 0; index -= 1) {
      offset = seasonStripOffset({ index, offset, count, viewport });
      expect(visible(index, offset)).toBe(true);
      if (index > 0) expect(visible(index - 1, offset)).toBe(true);
    }
    expect(offset).toBe(0);
  });

  it("does not move a strip that fits", () => {
    for (let index = 0; index < 5; index += 1) {
      expect(
        seasonStripOffset({ index, offset: 0, count: 5, viewport: 800 }),
      ).toBe(0);
    }
    expect(seasonStripWidth(0)).toBe(0);
  });

  it("reads the episodes out of a season's answer, and nothing out of another", () => {
    const episodes = [{ episodeNumber: 1 }, { episodeNumber: 2 }];
    expect(seasonEpisodesOf({ episodes })).toBe(episodes);
    expect(seasonEpisodesOf({ episodes: [] })).toEqual([]);
    expect(seasonEpisodesOf({ title: "A show" })).toBeNull();
    expect(seasonEpisodesOf({ episodes: [{ title: "No number" }] })).toBeNull();
    expect(seasonEpisodesOf({ episodes: [null] })).toBeNull();
    expect(seasonEpisodesOf(null)).toBeNull();
    expect(seasonEpisodesOf(undefined)).toBeNull();
  });

  it("says why a season has no row", () => {
    expect(seasonUnavailableLine(3, "failed")).toBe(
      "Season 3 could not be loaded",
    );
    expect(seasonUnavailableLine(0, "empty")).toBe(
      "Specials has nothing to play",
    );
  });
});

describe("what is written about an episode", () => {
  it("numbers a card and names it", () => {
    expect(episodeCardName({ episodeNumber: 2, title: "Lodging" })).toBe(
      "2. Lodging",
    );
    expect(episodeHeading({ episodeNumber: 2, title: "Lodging" })).toBe(
      "E2 · Lodging",
    );
  });

  it("does not repeat the number of an episode named by it", () => {
    for (const title of ["Episode 4", "episode 4", "", "  "]) {
      expect(episodeCardName({ episodeNumber: 4, title })).toBe("Episode 4");
      expect(episodeHeading({ episodeNumber: 4, title })).toBe("Episode 4");
    }
  });

  it("says what is playing in the title row", () => {
    expect(nowPlayingLine(1, "Welcome to Widow's Bay!")).toBe(
      "Now playing · E1 · Welcome to Widow's Bay!",
    );
    expect(nowPlayingLine(3, null)).toBe("Now playing · Episode 3");
    // With its season, for a show whose row can be showing another.
    expect(nowPlayingLine(1, "Welcome to Widow's Bay!", 2)).toBe(
      "Now playing · S2 · E1 · Welcome to Widow's Bay!",
    );
    expect(nowPlayingLine(4, "", 0)).toBe("Now playing · Specials · Episode 4");
    expect(nowPlayingLine(3, "Low Tide", null)).toBe(
      "Now playing · E3 · Low Tide",
    );
  });

  it("gives an episode's length in minutes, and hours past the hour", () => {
    expect(formatEpisodeLength(36 * 60_000)).toBe("36 min");
    expect(formatEpisodeLength(72 * 60_000)).toBe("1 h 12 min");
    expect(formatEpisodeLength(120 * 60_000)).toBe("2 h");
    expect(formatEpisodeLength(20_000)).toBe("1 min");
    expect(formatEpisodeLength(0)).toBeNull();
    expect(formatEpisodeLength(undefined)).toBeNull();
  });

  it("marks a high dynamic range file and nothing else", () => {
    expect(isHdrEpisode("HDR10")).toBe(true);
    expect(isHdrEpisode("Dolby Vision")).toBe(true);
    expect(isHdrEpisode("10-bit SDR (BT.709)")).toBe(false);
    expect(isHdrEpisode("")).toBe(false);
    expect(isHdrEpisode(undefined)).toBe(false);
  });

  it("names the season, and season 0 as the specials", () => {
    expect(seasonLabel(2)).toBe("Season 2");
    expect(seasonLabel(0)).toBe("Specials");
    expect(seasonLabel(undefined)).toBeNull();
    expect(seasonLabel(NaN)).toBeNull();
  });
});

describe("episodeCardProgress", () => {
  const durationMs = 40 * 60_000;

  it("draws no bar on an episode that was not started", () => {
    expect(episodeCardProgress({ durationMs, playing: false })).toBeNull();
    expect(
      episodeCardProgress({
        watchHistory: history({ playbackTime: 5 }),
        durationMs,
        playing: false,
      }),
    ).toBeNull();
  });

  it("draws how far a part-watched episode got", () => {
    expect(
      episodeCardProgress({
        watchHistory: history({ playbackTime: 600 }),
        durationMs,
        playing: false,
      }),
    ).toBe(25);
    expect(
      episodeCardProgress({
        watchHistory: history({ playbackTime: 600, progressPercent: 31 }),
        durationMs,
        playing: false,
      }),
    ).toBe(31);
  });

  it("draws no bar on a finished one: it has its tick", () => {
    expect(
      episodeCardProgress({
        watchHistory: history({ playbackTime: 2390, completed: true }),
        durationMs,
        playing: false,
      }),
    ).toBeNull();
  });

  it("follows the player on the episode that is playing", () => {
    expect(
      episodeCardProgress({
        watchHistory: history({ playbackTime: 600 }),
        durationMs,
        playing: true,
        playingPercent: 62.5,
      }),
    ).toBe(62.5);
    // Even one the list says was finished: it is being watched again.
    expect(
      episodeCardProgress({
        watchHistory: history({ completed: true }),
        durationMs,
        playing: true,
        playingPercent: 4,
      }),
    ).toBe(4);
    // Until the player has a length, what the list knows.
    expect(
      episodeCardProgress({
        watchHistory: history({ playbackTime: 600 }),
        durationMs,
        playing: true,
        playingPercent: null,
      }),
    ).toBe(25);
  });
});

describe("episodeActionLabel", () => {
  const durationMs = 40 * 60_000;

  it("only returns to the episode that is playing", () => {
    expect(episodeActionLabel({ playing: true, durationMs })).toBe(
      "Keep watching",
    );
  });

  it("resumes an episode left part of the way through", () => {
    expect(
      episodeActionLabel({
        playing: false,
        watchHistory: history({ playbackTime: 600 }),
        durationMs,
      }),
    ).toBe("Resume");
  });

  it("plays one that was not started, or was finished", () => {
    expect(episodeActionLabel({ playing: false, durationMs })).toBe("Play");
    expect(
      episodeActionLabel({
        playing: false,
        watchHistory: history({ playbackTime: 2390, completed: true }),
        durationMs,
      }),
    ).toBe("Play");
  });
});
