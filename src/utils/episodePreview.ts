// src/utils/episodePreview.ts
//
// The rules of the TV episode picker's preview that need no screen: which 15
// seconds of an episode its clip shows for this viewer, the address that
// asks for them, what a server's refusal means for the next ask, and what is
// written beside the clip. The stage that plays it is
// src/components/Video/EpisodeOverlay/EpisodePreviewStage.tsx.
//
// Each episode of a season list comes with `clipBaseURL` (contract §7.1):
// the address of that episode's clip file, on the transcoder or, where there
// is none, on the media processor. The app adds `start` and `end` in whole
// seconds, changes nothing else, and gets one MP4 that is sent while it is
// being made. An episode without the field has no clip to ask for.

import type {
  TVDeviceEpisode,
  WatchHistory,
} from "@/src/data/types/content.types";
import {
  episodeHeading,
  formatEpisodeLength,
} from "@/src/utils/episodeOverlay";
import {
  hasResumableProgress,
  isWatchCompleted,
} from "@/src/utils/watchProgress";

/** How long a preview runs, in seconds. */
export const PREVIEW_CLIP_SECONDS = 15;

/**
 * How long the focus rests on a card before its clip is asked for. Passing
 * over cards asks for nothing.
 */
export const PREVIEW_REST_MS = 300;

/**
 * How long a clip may take to show its first picture, counted from the ask.
 * After that the still is kept. A clip nobody has asked for before shows in
 * about 0.5 to 1.6 s; one that has to wait for room on the server can take
 * longer than this, and is given up.
 */
export const PREVIEW_PATIENCE_MS = 4000;

/**
 * Where the clip of an episode not yet started begins. Not at 0: most
 * episodes open on black, a logo or a recap.
 */
export const PREVIEW_OPENING_SKIP_SECONDS = 15;

/**
 * How much earlier than `start` a clip may begin. The media processor copies
 * most episodes instead of converting them, and a copy begins on a key
 * frame. It still ends on time, so a clip is played to its own end and never
 * stopped after `end` minus `start` seconds.
 */
export const PREVIEW_EARLY_SECONDS = 5;

/**
 * How long a server that answered that it is busy (`429`) is asked for no
 * clip, when it did not say how long to leave it alone (`Retry-After`), or
 * the player did not pass that on.
 */
export const PREVIEW_BUSY_WAIT_MS = 30_000;
/**
 * The least and the most a busy server is left alone, whatever it asked
 * for. One that says 0 was still busy a moment ago; one that names an hour
 * would cost the evening's previews for one answer.
 */
export const PREVIEW_BUSY_MIN_WAIT_MS = 1_000;
export const PREVIEW_BUSY_MAX_WAIT_MS = 5 * 60_000;

/**
 * How long a clip that is on screen may stand still before it is ended: a
 * server that stopped sending without closing the connection. One that
 * broke off is the player's error at the end of what arrived, and is not
 * picked up part of the way through: the clip's player repeats no request
 * (`retriesFailedLoads: false`), and the next answer can be another encode,
 * with other bytes.
 */
export const PREVIEW_STALL_MS = 2000;

/** Which rule chose the window. */
export type PreviewWindowKind = "in-progress" | "finished" | "not-started";

export interface PreviewWindow {
  /** Whole seconds on the episode's own timeline. */
  start: number;
  end: number;
  kind: PreviewWindowKind;
}

/**
 * Where the server's own clip of a video starts (nextjs-stream
 * src/utils/clipWindow.js, which cuts 50 s): at 3200 s when the video has
 * five minutes after that clip, otherwise a third of the way in, clear of
 * the last five minutes when it can be, and from the beginning for a video
 * too short for that.
 */
export function serverClipStart(lengthSeconds: number): number {
  const SERVER_CLIP_SECONDS = 50;
  let start = 3200;
  let end = start + SERVER_CLIP_SECONDS;
  if (lengthSeconds <= end || start >= lengthSeconds - 300) {
    const third = Math.floor(lengthSeconds / 3);
    start = Math.max(
      Math.min(third, lengthSeconds - SERVER_CLIP_SECONDS - 300),
      0,
    );
    end = Math.min(start + SERVER_CLIP_SECONDS, lengthSeconds);
    if (end - start < 2 || end >= lengthSeconds) start = 0;
  }
  return start;
}

/**
 * The 15 seconds of an episode its preview shows for this viewer:
 *
 * - left part of the way through: the 15 s that end where the viewer
 *   stopped, a reminder of where that was (the first 15 s for a viewer who
 *   stopped inside them);
 * - finished: 15 s from where the server's own clip of it starts;
 * - not started: from 15 s to 30 s.
 *
 * The app chooses, because it wrote the position and holds the newest one.
 * Null for an episode whose length is not known.
 */
export function previewWindow({
  durationMs,
  watchHistory,
}: {
  durationMs: number | null | undefined;
  watchHistory?: WatchHistory | null;
}): PreviewWindow | null {
  const length = Math.floor((durationMs ?? 0) / 1000);
  if (!Number.isFinite(length) || length <= 0) return null;

  let start: number;
  let kind: PreviewWindowKind;
  if (isWatchCompleted(watchHistory, durationMs)) {
    kind = "finished";
    start = serverClipStart(length);
  } else if (hasResumableProgress(watchHistory)) {
    kind = "in-progress";
    start = Math.floor(watchHistory?.playbackTime ?? 0) - PREVIEW_CLIP_SECONDS;
  } else {
    kind = "not-started";
    start = PREVIEW_OPENING_SKIP_SECONDS;
  }

  start = Math.max(0, Math.min(start, length - PREVIEW_CLIP_SECONDS));
  return { start, end: Math.min(start + PREVIEW_CLIP_SECONDS, length), kind };
}

/** "https://host:port" of an address, or null for one that has none. */
export function addressOrigin(url: string | null | undefined): string | null {
  const match = url?.match(/^(https?:\/\/[^/?#]+)/i);
  return match ? match[1].toLowerCase() : null;
}

/** An address without its query and fragment. */
function addressPath(url: string): string {
  const hash = url.indexOf("#");
  const bare = hash >= 0 ? url.slice(0, hash) : url;
  const mark = bare.indexOf("?");
  return mark >= 0 ? bare.slice(0, mark) : bare;
}

/**
 * The address of a window of an episode, from the clip address the server
 * sends with it. Only `start` and `end` are added, in whole seconds; what
 * the server put on the address (`priority=low`) is kept as it is. Null for
 * what is not an address, and for a window with nothing in it.
 */
export function clipWindowURL(
  clipBaseURL: string | null | undefined,
  window: Pick<PreviewWindow, "start" | "end">,
): string | null {
  if (!clipBaseURL || !addressOrigin(clipBaseURL)) return null;
  if (!(window.end > window.start) || window.start < 0) return null;
  const hash = clipBaseURL.indexOf("#");
  const bare = hash >= 0 ? clipBaseURL.slice(0, hash) : clipBaseURL;
  const mark = bare.indexOf("?");
  const kept = (mark >= 0 ? bare.slice(mark + 1) : "")
    .split("&")
    .filter((param) => param !== "" && !/^(start|end)(=|$)/.test(param));
  const query = [
    ...kept,
    `start=${Math.floor(window.start)}`,
    `end=${Math.floor(window.end)}`,
  ].join("&");
  return `${addressPath(clipBaseURL)}?${query}`;
}

/**
 * How long a clip is let to run at most: its window, the seconds it may
 * begin early, and one more. A clip ends by itself before this. The limit is
 * for a server that answers with more than was asked for.
 */
export function clipPlayLimitSeconds(
  window: Pick<PreviewWindow, "start" | "end">,
): number {
  return window.end - window.start + PREVIEW_EARLY_SECONDS + 1;
}

/**
 * The HTTP status of a load the player says has failed, or null when there
 * is none (a connection that broke off, a file it could not read). The
 * patched player names it (`httpStatus`); failing that, it is read from
 * the message, where media3 writes "Response code: 404".
 */
export function clipErrorStatus(
  message: string | null | undefined,
  httpStatus?: number | null,
): number | null {
  if (typeof httpStatus === "number" && httpStatus >= 100 && httpStatus < 600) {
    return httpStatus;
  }
  const match = message?.match(/Response code: (\d{3})\b/);
  return match ? Number(match[1]) : null;
}

/**
 * How long a busy server is left alone: what its `Retry-After` header asks
 * (a number of seconds, or a date), kept within the bounds above, or the
 * usual wait when there is no header that can be read.
 */
export function clipBusyWaitMs(
  retryAfter: string | null | undefined,
  now: number,
): number {
  const text = retryAfter?.trim();
  if (!text) return PREVIEW_BUSY_WAIT_MS;
  let asked: number;
  if (/^\d+$/.test(text)) {
    asked = Number(text) * 1000;
  } else {
    // An HTTP date names a month and a time of day. Anything else ("-5",
    // "1.5") is not one, though the date parser would make a date of it.
    const dated = /[A-Za-z]{3}/.test(text) && /\d{1,2}:\d{2}/.test(text);
    const at = dated ? Date.parse(text) : NaN;
    if (Number.isNaN(at)) return PREVIEW_BUSY_WAIT_MS;
    asked = at - now;
  }
  return Math.min(
    PREVIEW_BUSY_MAX_WAIT_MS,
    Math.max(PREVIEW_BUSY_MIN_WAIT_MS, asked),
  );
}

/**
 * What a failed clip means for the next ask:
 *
 * - `busy` (`429`): the server has no room. It is asked for no clip for as
 *   long as it says (clipBusyWaitMs);
 * - `refused` (`400`, `404`, `422`, `501`, and any other answer that says
 *   the request itself is wrong): that episode is not asked for again while
 *   the app runs;
 * - `failed` (anything else: no answer, a connection that broke off, a
 *   server error): nothing is remembered.
 *
 * Each leaves the still.
 */
export type ClipVerdict = "busy" | "refused" | "failed";

export function clipVerdict(status: number | null): ClipVerdict {
  if (status === null) return "failed";
  if (status === 429) return "busy";
  if (status === 501) return "refused";
  // 408: the server gave up waiting for the request, which says nothing of
  // the clip.
  if (status >= 400 && status < 500 && status !== 408) return "refused";
  return "failed";
}

/**
 * What names an episode's clip whatever its window: the clip address
 * without its query.
 */
export function clipEpisodeKey(clipBaseURL: string): string {
  return addressPath(clipBaseURL);
}

/**
 * What the app remembers of the servers' answers while it runs: the
 * episodes whose clip was refused, and until when each busy server is left
 * alone.
 */
export interface PreviewMemory {
  /** The episode's clip was refused: it is not asked for again. */
  refuse: (clipBaseURL: string) => void;
  isRefused: (clipBaseURL: string) => boolean;
  /** The server of this address is busy: no clip is asked of it for `waitMs`. */
  busy: (clipBaseURL: string, now: number, waitMs?: number) => void;
  isBusy: (clipBaseURL: string, now: number) => boolean;
  /** Forget everything (tests). */
  clear: () => void;
}

export function createPreviewMemory(): PreviewMemory {
  const refused = new Set<string>();
  const busyUntil = new Map<string, number>();
  return {
    refuse: (clipBaseURL) => {
      refused.add(clipEpisodeKey(clipBaseURL));
    },
    isRefused: (clipBaseURL) => refused.has(clipEpisodeKey(clipBaseURL)),
    busy: (clipBaseURL, now, waitMs = PREVIEW_BUSY_WAIT_MS) => {
      const origin = addressOrigin(clipBaseURL);
      if (origin) busyUntil.set(origin, now + Math.max(0, waitMs));
    },
    isBusy: (clipBaseURL, now) => {
      const origin = addressOrigin(clipBaseURL);
      if (!origin) return false;
      const until = busyUntil.get(origin);
      if (until === undefined) return false;
      if (now < until) return true;
      busyUntil.delete(origin);
      return false;
    },
    clear: () => {
      refused.clear();
      busyUntil.clear();
    },
  };
}

/** The one memory of the app's run. */
export const previewMemory = createPreviewMemory();

/** Why an episode's clip is not asked for. */
export type NoClipReason =
  /** The server sent no clip address: nobody is asked. */
  | "no-address"
  /** The episode's length is not known, so no window can be chosen. */
  | "no-length"
  /** Its clip was refused before. */
  | "refused"
  /** Its server said it was busy, and the wait is not over. */
  | "busy";

export interface PreviewClip {
  /** The address the player is given. */
  uri: string;
  window: PreviewWindow;
  /** The episode's `clipBaseURL`, for what is remembered about it. */
  clipBaseURL: string;
}

export type PreviewPlan =
  { clip: PreviewClip; why: null } | { clip: null; why: NoClipReason };

/**
 * The clip to ask for when the focus has rested on an episode's card, or
 * why there is none. The episode that is playing is never asked for: its
 * card shows no clip.
 */
export function planPreviewClip(
  episode: Pick<TVDeviceEpisode, "clipBaseURL" | "duration" | "watchHistory">,
  memory: Pick<PreviewMemory, "isRefused" | "isBusy">,
  now: number,
): PreviewPlan {
  const clipBaseURL = episode.clipBaseURL;
  if (!clipBaseURL || !addressOrigin(clipBaseURL)) {
    return { clip: null, why: "no-address" };
  }
  const window = previewWindow({
    durationMs: episode.duration,
    watchHistory: episode.watchHistory,
  });
  const uri = window ? clipWindowURL(clipBaseURL, window) : null;
  if (!window || !uri) return { clip: null, why: "no-length" };
  if (memory.isRefused(clipBaseURL)) return { clip: null, why: "refused" };
  if (memory.isBusy(clipBaseURL, now)) return { clip: null, why: "busy" };
  return { clip: { uri, window, clipBaseURL }, why: null };
}

/**
 * What is said above an episode's name while its clip plays: which part of
 * it this is.
 */
export function previewNote(kind: PreviewWindowKind): string {
  return kind === "in-progress" ? "Where you left off" : "Preview";
}

/**
 * What the stage says of the episode under it: "Paused · E3 · The Ferry".
 * The season is named for a show that offers more than one, whose row may
 * be showing another: "Paused · S2 · E3 · The Ferry".
 */
export function pausedLine(
  episode: Pick<TVDeviceEpisode, "episodeNumber" | "title">,
  seasonNumber?: number | null,
): string {
  const heading = episodeHeading(episode);
  if (seasonNumber == null || !Number.isFinite(seasonNumber)) {
    return `Paused · ${heading}`;
  }
  const season = seasonNumber === 0 ? "Specials" : `S${seasonNumber}`;
  return `Paused · ${season} · ${heading}`;
}

/** The name on the stage: the episode's own, or "Episode 4" for one without. */
export function previewName(
  episode: Pick<TVDeviceEpisode, "episodeNumber" | "title">,
): string {
  return episode.title?.trim() || `Episode ${episode.episodeNumber}`;
}

/**
 * The line of facts under a previewed episode's name: "S1 · E3 · 52 min",
 * then where the viewer is with it, when there is something to say.
 */
export function previewFacts({
  seasonNumber,
  episodeNumber,
  durationMs,
  watchHistory,
}: {
  seasonNumber: number | null | undefined;
  episodeNumber: number;
  durationMs: number | null | undefined;
  watchHistory?: WatchHistory | null;
}): string {
  const parts: string[] = [];
  if (seasonNumber != null && Number.isFinite(seasonNumber)) {
    parts.push(seasonNumber === 0 ? "Specials" : `S${seasonNumber}`);
  }
  parts.push(`E${episodeNumber}`);
  const length = formatEpisodeLength(durationMs);
  if (length) parts.push(length);

  if (isWatchCompleted(watchHistory, durationMs)) {
    parts.push("Watched");
  } else if (hasResumableProgress(watchHistory) && durationMs) {
    const left = durationMs - (watchHistory?.playbackTime ?? 0) * 1000;
    const leftText = formatEpisodeLength(left);
    if (leftText) parts.push(`${leftText} left`);
  }
  return parts.join(" · ");
}
