// src/utils/playerInfo.ts
//
// What the TV player's Info tab says about the title that is playing and
// about the file it comes from. Rules only: InfoTab.tsx and
// FileInfoList.tsx draw them.
//
// The title's record is the server's answer to the media request the watch
// page makes (the full form, without `isTVdevice`), which is the stored
// document of the film or the episode. It is read field by field and
// nothing is assumed to be there: a record from before a field existed
// simply has one line fewer.
import type { TVDeviceEpisode } from "@/src/data/types/content.types";
import type {
  DirectPlayAudioTrack,
  DirectPlayInfo,
} from "@/src/data/types/directPlay.types";
import { audioLanguageName, channelLabel } from "@/src/hooks/useAudioTracks";
import {
  episodeHeading,
  formatEpisodeLength,
} from "@/src/utils/episodeOverlay";
import { resolutionClass } from "@/src/utils/qualityTiers";

/** The server's record of the playing title, as it arrives. */
export type TitleRecord = Record<string, unknown> | null | undefined;

const SEPARATOR = " · ";

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const joined = (parts: (string | null | undefined)[]): string | null => {
  const kept = parts.filter((part): part is string => !!part);
  return kept.length > 0 ? kept.join(SEPARATOR) : null;
};

/** An episode named only by its number: "Episode 4". */
const NUMBERED_NAME = /^episode\s+\d+$/i;

/**
 * The line under the show's title: "S1 · E3 · The Long Night". An episode
 * without a name of its own is "Season 1 · Episode 3"; season 0 holds a
 * show's specials. Null for a film.
 */
export function infoEpisodeLine({
  seasonNumber,
  episodeNumber,
  title,
}: {
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  title?: string | null;
}): string | null {
  const name = text(title);
  if (episodeNumber == null || !Number.isFinite(episodeNumber)) return name;
  const hasSeason = seasonNumber != null && Number.isFinite(seasonNumber);
  if (!name || NUMBERED_NAME.test(name)) {
    const season = !hasSeason
      ? null
      : seasonNumber === 0
        ? "Specials"
        : `Season ${seasonNumber}`;
    return joined([season, `Episode ${episodeNumber}`]);
  }
  const season = !hasSeason
    ? null
    : seasonNumber === 0
      ? "Specials"
      : `S${seasonNumber}`;
  return joined([season, `E${episodeNumber}`, name]);
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** The year, month and day a date string names, read without a time zone. */
function dateParts(
  value: unknown,
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(value) ?? "");
  if (!match) return null;
  const [year, month, day] = [match[1], match[2], match[3]].map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/** "Mar 12, 2024", or null for anything that is not a date. */
export function formatInfoDate(value: unknown): string | null {
  const parts = dateParts(value);
  return parts
    ? `${MONTHS[parts.month - 1]} ${parts.day}, ${parts.year}`
    : null;
}

/**
 * The line of facts under the titles: when it came out, its rating, its
 * length and what kind of thing it is. "2017 · R · 2 h 44 min · Sci-Fi ·
 * Drama" for a film; an episode gives the day it aired.
 */
export function infoFactsLine(
  media: TitleRecord,
  { isEpisode }: { isEpisode: boolean },
): string | null {
  const metadata = record(media?.metadata);
  const released = isEpisode
    ? formatInfoDate(metadata?.air_date ?? media?.airDate)
    : (dateParts(
        media?.releaseDate ?? metadata?.release_date ?? metadata?.releaseDate,
      )?.year.toString() ?? null);
  const genres = list(metadata?.genres)
    .map((genre) => text(record(genre)?.name))
    .filter((name): name is string => !!name)
    .slice(0, 2);
  return joined([
    released,
    text(metadata?.rating),
    formatEpisodeLength(number(media?.duration)),
    ...genres,
  ]);
}

/** "10:42 PM", in the device's own way of writing the time where it has one. */
function formatClock(date: Date): string {
  try {
    const written = date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
    if (written) return written;
  } catch {
    // An engine without the formatter: written by hand below.
  }
  const hours = date.getHours();
  const minutes = date.getMinutes().toString().padStart(2, "0");
  return `${hours % 12 === 0 ? 12 : hours % 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

/** Less than this is left: the title is ending, and the line says nothing. */
const TIME_LINE_FLOOR_SECONDS = 30;

/**
 * How much is left and when it ends: "31 min left · Ends at 10:42 PM". A
 * paused title ends at no particular time, so only what is left is said.
 * Null before the length is known and in the last half minute.
 */
export function infoTimeLine({
  positionSeconds,
  durationSeconds,
  playing,
  now,
}: {
  positionSeconds: number;
  durationSeconds: number;
  playing: boolean;
  now: Date;
}): string | null {
  if (!(durationSeconds > 0) || !Number.isFinite(positionSeconds)) return null;
  const left = durationSeconds - Math.max(0, positionSeconds);
  if (left < TIME_LINE_FLOOR_SECONDS) return null;
  const length = formatEpisodeLength(left * 1000);
  if (!length) return null;
  const end = playing
    ? `Ends at ${formatClock(new Date(now.getTime() + left * 1000))}`
    : null;
  return joined([`${length} left`, end]);
}

/** The most names on one line of cast. */
export const INFO_CAST_NAMES = 3;

function peopleLine(
  label: string,
  people: unknown,
  count: unknown,
): string | null {
  const names = list(people)
    .map((person) => text(record(person)?.name))
    .filter((name): name is string => !!name);
  if (names.length === 0) return null;
  const shown = names.slice(0, INFO_CAST_NAMES);
  // The server sends the first 24 and says how many there are in all.
  const more = Math.max(number(count) ?? 0, names.length) - shown.length;
  return `${label}: ${shown.join(", ")}${more > 0 ? ` +${more}` : ""}`;
}

/**
 * Who is in it, a line each for the cast and for an episode's guests:
 * "Cast: Matthew Rhys, Stephen Root, Kate O'Flynn +18".
 */
export function infoCastLines(media: TitleRecord): string[] {
  return [
    peopleLine("Cast", media?.cast, media?.castCount),
    peopleLine("Guests", media?.guestStars, media?.guestStarsCount),
  ].filter((line): line is string => !!line);
}

/** The episode after the one playing in the season's list, if there is one. */
export function nextEpisodeOf(
  episodes: readonly TVDeviceEpisode[] | null | undefined,
  playingEpisodeNumber: number | null | undefined,
): TVDeviceEpisode | null {
  if (!episodes || playingEpisodeNumber == null) return null;
  let next: TVDeviceEpisode | null = null;
  for (const episode of episodes) {
    if (episode.episodeNumber <= playingEpisodeNumber) continue;
    if (!next || episode.episodeNumber < next.episodeNumber) next = episode;
  }
  return next;
}

/** The "Up next" row, named as the episode overlay names it: "Next: E4 · Lodging". */
export function nextEpisodeLabel(episode: TVDeviceEpisode): string {
  return `Next: ${episodeHeading(episode)}`;
}

// ---------------------------------------------------------------------------
// The file

/** The file's entry among the title's sources: the one that is served. */
function primarySource(media: TitleRecord): Record<string, unknown> | null {
  const sources = list(media?.sources)
    .map(record)
    .filter((source): source is Record<string, unknown> => !!source);
  return (
    sources.find((source) => source.isPrimary === true) ?? sources[0] ?? null
  );
}

function parseDimensions(
  value: unknown,
): { width: number; height: number } | null {
  const match = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(text(value) ?? "");
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** The picture's size: the transcoder's reading of the file, else the catalog's. */
function fileSize(
  media: TitleRecord,
  info: DirectPlayInfo | null | undefined,
): { width: number; height: number } | null {
  const width = number(info?.file?.width);
  const height = number(info?.file?.height);
  if (width && height) return { width, height };
  return (
    parseDimensions(media?.dimensions) ??
    parseDimensions(primarySource(media)?.dimensions)
  );
}

const VIDEO_CODEC_NAMES: [RegExp, string][] = [
  [/^(hevc|h265|hvc1|hev1)/i, "HEVC"],
  [/^(h264|avc)/i, "H.264"],
  [/^(av1|av01)/i, "AV1"],
  [/^(vp9|vp09)/i, "VP9"],
  [/^vp8/i, "VP8"],
  [/^mpeg2/i, "MPEG-2"],
  [/^mpeg4/i, "MPEG-4"],
  [/^vc-?1/i, "VC-1"],
];

/** "HEVC" for "hevc"; a name not known here is shown as the file has it. */
export function videoCodecName(codec: unknown): string | null {
  const name = text(codec);
  if (!name) return null;
  return (
    VIDEO_CODEC_NAMES.find(([pattern]) => pattern.test(name))?.[1] ??
    name.toUpperCase()
  );
}

const AUDIO_CODEC_NAMES: [RegExp, string][] = [
  [/true-?hd|mlp/i, "TrueHD"],
  [/e-?ac-?3|ec-3/i, "Dolby Digital+"],
  [/ac-?3/i, "Dolby Digital"],
  [/dts/i, "DTS"],
  [/flac/i, "FLAC"],
  [/opus/i, "Opus"],
  [/vorbis/i, "Vorbis"],
  [/aac|mp4a/i, "AAC"],
  [/mp3|mp2/i, "MP3"],
  [/pcm/i, "PCM"],
];

/** "TrueHD" for "truehd"; a name not known here is shown as the file has it. */
export function audioCodecName(codec: unknown): string | null {
  const name = text(codec);
  if (!name) return null;
  return (
    AUDIO_CODEC_NAMES.find(([pattern]) => pattern.test(name))?.[1] ??
    name.toUpperCase()
  );
}

/** The catalog's names for a picture that is not high dynamic range. */
const SDR_NAME = /\bSDR\b/i;

/**
 * The file's dynamic range in a word or two: "Dolby Vision", "HDR10",
 * "SDR". The catalog's own name is kept for anything else it says.
 */
export function fileRangeName(
  media: TitleRecord,
  info: DirectPlayInfo | null | undefined,
): string | null {
  const quality = record(media?.mediaQuality);
  const experience = record(quality?.viewingExperience);
  if (
    number(info?.file?.dvProfile) != null ||
    experience?.dolbyVision === true
  ) {
    return "Dolby Vision";
  }
  const named = text(media?.hdr) ?? text(quality?.format);
  if (!named) return null;
  return SDR_NAME.test(named) ? "SDR" : named;
}

function bitDepthOf(
  media: TitleRecord,
  info: DirectPlayInfo | null | undefined,
): number | null {
  const depth =
    number(info?.file?.bitDepth) ??
    number(record(media?.mediaQuality)?.bitDepth);
  if (depth) return depth;
  // "yuv420p10le" is ten bits a sample; a format with no number is eight.
  const pixFmt = text(primarySource(media)?.pixFmt);
  if (!pixFmt) return null;
  const match = /p(\d{2})(le|be)?$/i.exec(pixFmt);
  return match ? Number(match[1]) : 8;
}

/** The track a viewer hears by default: the main mix, not a commentary. */
function mainAudioTrack(
  tracks: readonly DirectPlayAudioTrack[],
): DirectPlayAudioTrack | null {
  const main = tracks.filter((track) => track.descriptive !== true);
  return (
    main.find((track) => track.default === true) ?? main[0] ?? tracks[0] ?? null
  );
}

function audioFormatName(track: DirectPlayAudioTrack): string | null {
  const format = [audioCodecName(track.codec), channelLabel(track.channels)]
    .filter((part): part is string => !!part)
    .join(" ");
  return format || null;
}

const countOf = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** Language codes as names, each once, in the order given. */
function languageNames(codes: unknown): string[] {
  const names: string[] = [];
  for (const code of list(codes)) {
    const tag = text(code);
    if (!tag) continue;
    const name = audioLanguageName(tag) ?? tag.toUpperCase();
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/** The file's picture and sound, a line each, for beside what is playing. */
export interface FileFacts {
  /** "4K · Dolby Vision · HEVC 10-bit" */
  picture: string | null;
  /** "English · TrueHD 7.1 · 4 tracks" */
  sound: string | null;
}

/**
 * What the original file is, in the same words as what is playing. The
 * picture is the catalog's record of it, sharpened by the transcoder's own
 * reading where there is one; the sound's format is known only from the
 * transcoder, and without it the line counts the tracks and names their
 * languages.
 */
export function fileFacts(
  media: TitleRecord,
  info: DirectPlayInfo | null | undefined,
): FileFacts {
  const source = primarySource(media);
  const codec = videoCodecName(info?.file?.videoCodec ?? source?.videoCodec);
  const depth = bitDepthOf(media, info);
  const picture = joined([
    resolutionClass(fileSize(media, info)),
    fileRangeName(media, info),
    codec && depth && depth > 8 ? `${codec} ${depth}-bit` : codec,
  ]);

  const tracks = info?.file?.audioTracks ?? [];
  const main = mainAudioTrack(tracks);
  let sound: string | null;
  if (main) {
    sound = joined([
      audioLanguageName(main.language),
      audioFormatName(main),
      tracks.length > 1 ? countOf(tracks.length, "track") : null,
    ]);
  } else {
    const count = number(source?.audioTrackCount);
    sound = joined([
      count ? countOf(count, "track") : null,
      languageNames(source?.audioLanguages).join(", ") || null,
    ]);
  }
  return { picture, sound };
}

/** What the player is playing, in the words of its badge and its Audio tab. */
export interface PlayingFacts {
  /** "Auto · 1080p · HDR", "Original · Dolby Vision" */
  picture: string | null;
  /** "English · Dolby Digital+ 5.1" */
  sound: string | null;
  /** The file itself is what plays: nothing was re-encoded on the way. */
  isOriginal: boolean;
}

/**
 * The sound that is playing: its language and its format, "English · Dolby
 * Digital+ 5.1". The format is the Audio tab's name for it where the tab
 * lists formats, else what the track itself reports.
 */
export function playingSoundLine(
  track:
    | {
        language?: string | null;
        label?: string | null;
        sampleMimeType?: string | null;
        channelCount?: number | null;
      }
    | null
    | undefined,
  formatLabel?: string | null,
): string | null {
  if (!track) return text(formatLabel);
  const format =
    text(formatLabel) ??
    ([audioCodecName(track.sampleMimeType), channelLabel(track.channelCount)]
      .filter((part): part is string => !!part)
      .join(" ") ||
      null);
  return joined([
    audioLanguageName(track.language) ?? text(track.label),
    format,
  ]);
}

/** A side of the comparison: its heading and its two lines. */
export interface PlaybackFactsColumn {
  heading: string;
  picture: string | null;
  sound: string | null;
}

const pick = (facts: {
  picture: string | null;
  sound: string | null;
}): { picture: string | null; sound: string | null } => ({
  picture: facts.picture,
  sound: facts.sound,
});

/**
 * The picture and sound that are playing beside the file's. While the file
 * itself plays there is nothing to compare, and one column says so: its
 * picture is the file's (the badge only names the tier), its sound what the
 * viewer chose among the file's tracks. Empty when neither side has
 * anything to say.
 */
export function playbackFactsColumns(
  playing: PlayingFacts,
  file: FileFacts,
): PlaybackFactsColumn[] {
  if (playing.isOriginal) {
    const picture = file.picture ?? playing.picture;
    const sound = playing.sound ?? file.sound;
    return picture || sound
      ? [{ heading: "Playing the original file", picture, sound }]
      : [];
  }
  const columns: PlaybackFactsColumn[] = [];
  if (playing.picture || playing.sound) {
    columns.push({ heading: "Playing", ...pick(playing) });
  }
  if (file.picture || file.sound) {
    columns.push({ heading: "Original file", ...pick(file) });
  }
  return columns;
}

// ---------------------------------------------------------------------------
// File information: everything the server holds about the file

export interface FileInfoRow {
  label: string;
  value: string;
}

export interface FileInfoSection {
  title: string;
  rows: FileInfoRow[];
}

/** "12.4 GB", "850 MB": in the binary units a file browser shows. */
export function formatBytes(bytes: unknown): string | null {
  const size = number(bytes);
  if (!size || size <= 0) return null;
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = size;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

/** "2:44:07", "48:12": a length to the second. */
export function formatExactLength(durationMs: unknown): string | null {
  const length = number(durationMs);
  if (!length || length <= 0) return null;
  const total = Math.round(length / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = (total % 60).toString().padStart(2, "0");
  return hours > 0
    ? `${hours}:${minutes.toString().padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

function resolutionRow(
  size: { width: number; height: number } | null,
): string | null {
  if (!size) return null;
  const name = resolutionClass(size);
  return `${size.width} × ${size.height}${name ? ` (${name})` : ""}`;
}

function frameRateRow(rate: unknown): string | null {
  const value = number(rate);
  if (!value || value <= 0) return null;
  return `${Number(value.toFixed(3))} fps`;
}

function scanRow(fieldOrder: unknown): string | null {
  const order = text(fieldOrder);
  if (!order) return null;
  return /^progressive$/i.test(order) ? "Progressive" : `Interlaced (${order})`;
}

function audioTrackRow(track: DirectPlayAudioTrack): string | null {
  const title = text(track.title);
  return joined([
    audioLanguageName(track.language) ??
      (text(track.language)?.toUpperCase() || null),
    audioFormatName(track),
    title ? `“${title}”` : null,
    track.default === true ? "Default" : null,
    track.descriptive === true ? "Commentary or description" : null,
  ]);
}

/** A caption track's label with what kind it is, where the server says. */
function captionRow(label: string, track: unknown): string {
  const flags = record(track);
  if (flags?.pending === true) return `${label} (not generated yet)`;
  return label;
}

const rowsOf = (rows: [string, string | null | undefined][]): FileInfoRow[] =>
  rows
    .filter((row): row is [string, string] => !!row[1])
    .map(([label, value]) => ({ label, value }));

/**
 * Everything the server holds about the playing file, for the viewer who
 * wants to look: the catalog's stored record, and the transcoder's reading
 * of the file where the player has one. Rows with nothing to say are left
 * out, and so are sections. Addresses and the names of servers are never
 * shown.
 */
export function fileInfoSections(
  media: TitleRecord,
  info: DirectPlayInfo | null | undefined,
): FileInfoSection[] {
  const source = primarySource(media);
  const quality = record(media?.mediaQuality);
  const file = info?.file;
  const size = fileSize(media, info);
  const depth = bitDepthOf(media, info);
  const codecString = Array.isArray(file?.videoCodecs)
    ? text(file?.videoCodecs[0])
    : text(file?.videoCodecs);
  const codec = videoCodecName(file?.videoCodec ?? source?.videoCodec);
  const container =
    text(media?.primaryContainer) ??
    text(source?.container) ??
    text(file?.container);
  const formatName = text(source?.formatName);
  const dvProfile = number(file?.dvProfile);

  const sections: FileInfoSection[] = [
    {
      title: "File",
      rows: rowsOf([
        ["Name", text(source?.filename)],
        [
          "Container",
          container
            ? formatName && formatName.toLowerCase() !== container.toLowerCase()
              ? `${container.toUpperCase()} (${formatName})`
              : container.toUpperCase()
            : null,
        ],
        ["Size", formatBytes(media?.size ?? source?.size ?? file?.sizeBytes)],
        ["Length", formatExactLength(media?.duration ?? source?.length)],
        [
          "Added",
          formatInfoDate(media?.initialDiscoveryDate ?? media?.createdAt),
        ],
        [
          "Modified",
          formatInfoDate(media?.mediaLastModified ?? source?.mediaLastModified),
        ],
      ]),
    },
    {
      title: "Video",
      rows: rowsOf([
        ["Resolution", resolutionRow(size)],
        ["Codec", codec && codecString ? `${codec} (${codecString})` : codec],
        ["Bit depth", depth ? `${depth}-bit` : null],
        ["Pixel format", text(source?.pixFmt)],
        ["Frame rate", frameRateRow(file?.frameRate)],
        ["Scan", scanRow(source?.fieldOrder)],
        ["Dynamic range", text(quality?.format) ?? text(media?.hdr)],
        ["Dolby Vision", dvProfile != null ? `Profile ${dvProfile}` : null],
        [
          "Color",
          joined([
            text(quality?.colorSpace),
            text(quality?.transferCharacteristics),
          ]),
        ],
      ]),
    },
  ];

  const tracks = file?.audioTracks ?? [];
  const trackCount = tracks.length || number(source?.audioTrackCount);
  const languages = tracks.length
    ? languageNames(tracks.map((track) => track.language))
    : languageNames(source?.audioLanguages);
  sections.push({
    title: "Audio",
    rows: [
      ...rowsOf([
        ["Tracks", trackCount ? String(trackCount) : null],
        ["Languages", languages.join(", ") || null],
      ]),
      ...rowsOf(
        tracks.map((track, index): [string, string | null] => [
          `Track ${index + 1}`,
          audioTrackRow(track),
        ]),
      ),
    ],
  });

  const captions = record(media?.captionURLs);
  const captionNames = captions
    ? Object.keys(captions).map((label) => captionRow(label, captions[label]))
    : [];
  sections.push({
    title: "Subtitles and chapters",
    rows: rowsOf([
      ["Subtitles", captionNames.join(", ") || null],
      ["Chapters", text(media?.chapterURL) ? "Yes" : null],
    ]),
  });

  const playbackSource = text(media?.playbackSource);
  sections.push({
    title: "Delivery",
    rows: rowsOf([
      [
        "Served as",
        playbackSource === "jit"
          ? "A stream made from the file"
          : playbackSource === "raw"
            ? "The file itself"
            : null,
      ],
      [
        "Original stream",
        info
          ? info.hls.offered
            ? "Offered"
            : (text(info.reasonCopy) ??
              (text(info.hls.reason) ? `Withheld (${info.hls.reason})` : null))
          : null,
      ],
      ["Direct file", info ? (file?.available ? "Offered" : null) : null],
    ]),
  });

  const others = list(media?.sources)
    .map(record)
    .filter(
      (other): other is Record<string, unknown> => !!other && other !== source,
    );
  sections.push({
    title: "Other versions",
    rows: rowsOf(
      others.map((other, index): [string, string | null] => [
        `Version ${index + 2}`,
        joined([
          text(other.filename),
          text(other.container)?.toUpperCase(),
          formatBytes(other.size),
          resolutionRow(parseDimensions(other.dimensions)),
        ]),
      ]),
    ),
  });

  return sections.filter((section) => section.rows.length > 0);
}

/**
 * The most rows in one block of the file information: enough for any
 * section but a long list of audio tracks to stay whole.
 */
export const FILE_INFO_BLOCK_ROWS = 10;

/** A run of rows that takes the focus as one, so that it can be read. */
export interface FileInfoBlock {
  /** The section's title, on its first block only. */
  title: string | null;
  rows: FileInfoRow[];
}

/**
 * The sections cut into blocks short enough to be seen whole. A remote
 * cannot scroll, only move the focus, so a long section (a file with a
 * dozen audio tracks) is read a block at a time.
 */
export function fileInfoBlocks(
  sections: readonly FileInfoSection[],
  maxRows: number = FILE_INFO_BLOCK_ROWS,
): FileInfoBlock[] {
  const blocks: FileInfoBlock[] = [];
  for (const section of sections) {
    for (let start = 0; start < section.rows.length; start += maxRows) {
      blocks.push({
        title: start === 0 ? section.title : null,
        rows: section.rows.slice(start, start + maxRows),
      });
    }
  }
  return blocks;
}
