// src/utils/episodeOverlay.ts
//
// The TV player's episode overlay: a band of episode cards along the bottom
// of the picture, opened from the Episodes button under the seek bar. These
// are its rules that need no screen: its measures, how the row of cards
// moves under the focus, what is written about an episode, and the seasons
// of a show that has more than one.

import type {
  TVDeviceEpisode,
  TVDeviceMediaResponse,
  WatchHistory,
} from "@/src/data/types/content.types";
import {
  hasResumableProgress,
  isWatchCompleted,
  watchProgressPercent,
} from "@/src/utils/watchProgress";

/** A card's picture, in dp: four and part of a fifth across a TV screen. */
export const EPISODE_CARD_WIDTH = 196;
export const EPISODE_CARD_HEIGHT = 110;
export const EPISODE_CARD_GAP = 14;
/** From one card's left edge to the next. */
export const EPISODE_CARD_STEP = EPISODE_CARD_WIDTH + EPISODE_CARD_GAP;
/** The row starts and ends this far from the picture's edges. */
export const EPISODE_ROW_PADDING = 40;

/**
 * The band, top to bottom: a little air under a caption drawn above it, the
 * line about the episode in focus, the cards, a card's name under it, and
 * the room below.
 */
export const EPISODE_BAND_TOP = 8;
export const EPISODE_META_HEIGHT = 28;
export const EPISODE_META_GAP = 10;
export const EPISODE_TITLE_GAP = 8;
export const EPISODE_TITLE_HEIGHT = 20;
export const EPISODE_BAND_BOTTOM = 26;
/** How far up from the bottom of the picture the overlay reaches. */
export const EPISODE_OVERLAY_HEIGHT =
  EPISODE_BAND_TOP +
  EPISODE_META_HEIGHT +
  EPISODE_META_GAP +
  EPISODE_CARD_HEIGHT +
  EPISODE_TITLE_GAP +
  EPISODE_TITLE_HEIGHT +
  EPISODE_BAND_BOTTOM;

/**
 * The card in focus keeps a whole card in view on each side of it, and
 * that card its distance from the edge. The focus then always moves to a
 * card that is already whole on screen, and the row is moved for the one
 * after: the platform never has to jump the row to show the focus.
 */
const EPISODE_ROW_LEAD = EPISODE_CARD_STEP + EPISODE_ROW_PADDING;

/** A card's left edge, from the start of the row. */
export function episodeCardLeft(index: number): number {
  return EPISODE_ROW_PADDING + index * EPISODE_CARD_STEP;
}

/** The width of a row of `count` cards, padding included. */
export function episodeRowWidth(count: number): number {
  return (
    EPISODE_ROW_PADDING * 2 +
    Math.max(0, count) * EPISODE_CARD_STEP -
    (count > 0 ? EPISODE_CARD_GAP : 0)
  );
}

function clampRowOffset(offset: number, count: number, viewport: number) {
  const max = Math.max(0, episodeRowWidth(count) - viewport);
  return Math.min(max, Math.max(0, Math.round(offset)));
}

/**
 * How far the row is scrolled when it opens on the card at `index`: that
 * card second, the one before it whole, and the ones that follow filling
 * the rest. A season is mostly watched forwards.
 */
export function episodeRowEntryOffset(
  index: number,
  count: number,
  viewport: number,
): number {
  return clampRowOffset(
    episodeCardLeft(index) - EPISODE_ROW_LEAD,
    count,
    viewport,
  );
}

/**
 * How far the row is scrolled once the focus is on the card at `index`,
 * given how far it was: unchanged while the card and its neighbours are in
 * view, otherwise moved by as little as shows them.
 */
export function episodeRowOffset({
  index,
  offset,
  count,
  viewport,
}: {
  index: number;
  offset: number;
  count: number;
  viewport: number;
}): number {
  const left = episodeCardLeft(index);
  const right = left + EPISODE_CARD_WIDTH;
  let next = offset;
  if (left - EPISODE_ROW_LEAD < offset) {
    next = left - EPISODE_ROW_LEAD;
  } else if (right + EPISODE_ROW_LEAD > offset + viewport) {
    next = right + EPISODE_ROW_LEAD - viewport;
  }
  return clampRowOffset(next, count, viewport);
}

/**
 * Cards this far either side of the focus have their pictures loaded; the
 * rest are drawn without until the focus comes near. A long season then
 * holds a dozen pictures, not one for every episode.
 */
export const EPISODE_PICTURE_WINDOW = 6;

export function episodePictureLoaded(index: number, focusIndex: number) {
  return Math.abs(index - focusIndex) <= EPISODE_PICTURE_WINDOW;
}

/**
 * The card a season's row opens on. The card the focus was last on comes
 * first, while the same episode is still playing. After that, the season
 * that is playing opens on the episode that is playing, and any other on
 * the first episode the viewer has not finished: a season is taken up
 * where it was left. `playingEpisodeNumber` is null for a season that is
 * not the one playing.
 */
export function episodeEntryIndex(
  episodes: readonly (Pick<TVDeviceEpisode, "episodeNumber"> &
    Partial<Pick<TVDeviceEpisode, "watchHistory" | "duration">>)[],
  playingEpisodeNumber: number | null,
  lastFocusedEpisodeNumber?: number | null,
): number {
  const find = (episodeNumber: number | null | undefined) =>
    episodeNumber == null
      ? -1
      : episodes.findIndex(
          (episode) => episode.episodeNumber === episodeNumber,
        );
  const remembered = find(lastFocusedEpisodeNumber);
  if (remembered >= 0) return remembered;
  if (playingEpisodeNumber != null) {
    return Math.max(0, find(playingEpisodeNumber));
  }
  const unfinished = episodes.findIndex(
    (episode) => !isWatchCompleted(episode.watchHistory, episode.duration),
  );
  return Math.max(0, unfinished);
}

/** An episode named only by its number: "Episode 4". */
const NUMBERED_NAME = /^episode\s+\d+$/i;

/** The name under a card: "2. Lodging", or "Episode 2" for one without. */
export function episodeCardName(
  episode: Pick<TVDeviceEpisode, "episodeNumber" | "title">,
): string {
  const title = episode.title?.trim();
  if (!title || NUMBERED_NAME.test(title)) {
    return `Episode ${episode.episodeNumber}`;
  }
  return `${episode.episodeNumber}. ${title}`;
}

/** The episode in focus, above the row: "E2 · Lodging". */
export function episodeHeading(
  episode: Pick<TVDeviceEpisode, "episodeNumber" | "title">,
): string {
  const title = episode.title?.trim();
  if (!title || NUMBERED_NAME.test(title)) {
    return `Episode ${episode.episodeNumber}`;
  }
  return `E${episode.episodeNumber} · ${title}`;
}

/**
 * The title row while the overlay is open: what is playing, above the row
 * of what could be. "Now playing · E1 · Welcome to Widow's Bay!", and with
 * the season for a show that has more than one, whose row may be showing
 * another: "Now playing · S2 · E1 · …".
 */
export function nowPlayingLine(
  episodeNumber: number,
  title: string | null | undefined,
  seasonNumber?: number | null,
): string {
  const heading = episodeHeading({ episodeNumber, title: title ?? "" });
  if (seasonNumber == null || !Number.isFinite(seasonNumber)) {
    return `Now playing · ${heading}`;
  }
  const season = seasonNumber === 0 ? "Specials" : `S${seasonNumber}`;
  return `Now playing · ${season} · ${heading}`;
}

/** "36 min", "1 h 12 min". Null for an episode whose length is not known. */
export function formatEpisodeLength(
  durationMs: number | null | undefined,
): string | null {
  if (!durationMs || !(durationMs > 0)) return null;
  const minutes = Math.max(1, Math.round(durationMs / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
}

/** The catalog's name for a picture that is not high dynamic range. */
const SDR_LABEL = "10-bit SDR (BT.709)";

/** Whether an episode's file is high dynamic range, from the catalog. */
export function isHdrEpisode(hdr: string | null | undefined): boolean {
  return !!hdr && hdr !== SDR_LABEL;
}

/** "Season 2"; season 0 holds a show's specials. Null when not known. */
export function seasonLabel(
  seasonNumber: number | null | undefined,
): string | null {
  if (seasonNumber == null || !Number.isFinite(seasonNumber)) return null;
  return seasonNumber === 0 ? "Specials" : `Season ${seasonNumber}`;
}

/**
 * How far through an episode the viewer is, 0 to 100, for the bar on its
 * card, or null for no bar: nothing watched, or all of it. The episode that
 * is playing is where the player is, not where the list last heard it was.
 */
export function episodeCardProgress({
  watchHistory,
  durationMs,
  playing,
  playingPercent,
}: {
  watchHistory?: WatchHistory | null;
  durationMs?: number | null;
  playing: boolean;
  /** The player's position in the playing episode, 0 to 100. */
  playingPercent?: number | null;
}): number | null {
  if (playing && playingPercent != null && Number.isFinite(playingPercent)) {
    return Math.min(100, Math.max(0, playingPercent));
  }
  if (isWatchCompleted(watchHistory, durationMs)) return null;
  const percent = watchProgressPercent(watchHistory, durationMs);
  return percent !== null && percent >= 1 ? percent : null;
}

/**
 * What OK does on a card, as the hint beside the row says it. The episode
 * that is playing is only returned to; one that was left part of the way
 * through is taken up where it was left.
 */
export function episodeActionLabel({
  playing,
  watchHistory,
  durationMs,
}: {
  playing: boolean;
  watchHistory?: WatchHistory | null;
  durationMs?: number | null;
}): string {
  if (playing) return "Keep watching";
  if (
    hasResumableProgress(watchHistory) &&
    !isWatchCompleted(watchHistory, durationMs)
  ) {
    return "Resume";
  }
  return "Play";
}

// The seasons of a show that has more than one.
//
// The line above the row is about whatever has the focus. On a card it is
// about the episode; UP from the cards puts the focus on the season that is
// showing, and the line then holds the seasons as tabs. A season shows when
// its tab takes the focus, as a tab of the settings panel does, and DOWN
// goes into its episodes.

/** A season's tab, in dp: wide enough for "Season 10". */
export const SEASON_TAB_WIDTH = 96;
export const SEASON_TAB_GAP = 4;
/** From one tab's left edge to the next. */
export const SEASON_TAB_STEP = SEASON_TAB_WIDTH + SEASON_TAB_GAP;

/**
 * How long the focus rests on a season's tab before its episodes are asked
 * for: a viewer passing along the tabs asks for the one they stop on, not
 * for each on the way. A season already held shows at once.
 */
export const SEASON_LOAD_WAIT_MS = 250;

/**
 * The seasons to offer, in the server's order: the numbers of the seasons
 * with something to play, each once. The season that is playing is always
 * among them, at its place by number. Fewer than two means there is no
 * selector to draw.
 */
export function overlaySeasons(
  availableSeasons: readonly unknown[] | null | undefined,
  playingSeason: number | null | undefined,
): number[] {
  const seasons: number[] = [];
  for (const season of availableSeasons ?? []) {
    if (
      typeof season === "number" &&
      Number.isInteger(season) &&
      season >= 0 &&
      !seasons.includes(season)
    ) {
      seasons.push(season);
    }
  }
  if (
    playingSeason != null &&
    Number.isInteger(playingSeason) &&
    !seasons.includes(playingSeason)
  ) {
    const after = seasons.findIndex((season) => season > playingSeason);
    seasons.splice(after < 0 ? seasons.length : after, 0, playingSeason);
  }
  return seasons;
}

/** The width of a strip of `count` season tabs. */
export function seasonStripWidth(count: number): number {
  return (
    Math.max(0, count) * SEASON_TAB_STEP - (count > 0 ? SEASON_TAB_GAP : 0)
  );
}

/**
 * How far the strip of tabs is moved once the focus is on the tab at
 * `index`, given how far it was. As the row of cards: the tab in focus
 * keeps a whole tab in view on each side, so the focus always moves to a
 * tab that is already on screen.
 */
export function seasonStripOffset({
  index,
  offset,
  count,
  viewport,
}: {
  index: number;
  offset: number;
  count: number;
  viewport: number;
}): number {
  const left = index * SEASON_TAB_STEP;
  const right = left + SEASON_TAB_WIDTH;
  let next = offset;
  if (left - SEASON_TAB_STEP < offset) {
    next = left - SEASON_TAB_STEP;
  } else if (right + SEASON_TAB_STEP > offset + viewport) {
    next = right + SEASON_TAB_STEP - viewport;
  }
  const max = Math.max(0, seasonStripWidth(count) - viewport);
  return Math.min(max, Math.max(0, Math.round(next)));
}

/**
 * The episodes in the server's answer for a season, or null when the answer
 * is not a season's: without a list, or holding something that is not an
 * episode.
 */
export function seasonEpisodesOf(answer: unknown): TVDeviceEpisode[] | null {
  const episodes = (answer as Partial<TVDeviceMediaResponse> | null)?.episodes;
  if (!Array.isArray(episodes)) return null;
  const numbered = episodes.every(
    (episode) =>
      !!episode &&
      typeof episode === "object" &&
      typeof episode.episodeNumber === "number",
  );
  return numbered ? episodes : null;
}

/** What the row says in place of cards for a season it cannot show. */
export function seasonUnavailableLine(
  seasonNumber: number,
  reason: "failed" | "empty",
): string {
  const season = seasonLabel(seasonNumber) ?? "This season";
  return reason === "failed"
    ? `${season} could not be loaded`
    : `${season} has nothing to play`;
}

/**
 * An episode chosen from a season that is not the one playing: the season,
 * and its episodes as the overlay showed them, which become the player's
 * list once the episode plays.
 */
export interface EpisodeSeasonChoice {
  seasonNumber: number;
  episodes: TVDeviceEpisode[];
}
