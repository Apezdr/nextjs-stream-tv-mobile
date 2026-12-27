// src/utils/cast.ts
//
// The cast of a title as the TV app shows it: who is listed, in which
// groups, under what names and in what order. The rules are the website's
// (nextjs-stream: MediaPages/details/CastTabs.js, CastRail.js and
// usableCastTabs.js), so that a viewer finds the same groups on both:
//
// - an episode has "Guest stars", then "Series cast"; a film or a show has
//   "Cast"
// - a person without a name is not listed, and a group with no one is
//   left out
// - a heading says how many there are in all: "Guest stars · 21"
// - a person without a photo is drawn as initials
//
// The server sends the first 24 of each list and the count of all of them
// (`castCount`, `guestStarsCount`). The website's "See all" reads the rest
// from its own database; nothing serves them to the apps, so a group here
// says when it is not showing everyone.

/** A media record as it arrives: read field by field. */
type CastSource = Record<string, unknown> | null | undefined;

export interface CastPerson {
  /** Unique within its group: a person can be listed twice. */
  key: string;
  name: string;
  /** Who they play. Null when the server does not say. */
  character: string | null;
  /** The photo's address, sized for a small portrait. Null without one. */
  photo: string | null;
}

export type CastGroupId = "guests" | "series" | "cast";

export interface CastGroup {
  id: CastGroupId;
  /** "Guest stars", "Series cast", "Cast" */
  label: string;
  /** The people the server sent: at most the first 24. */
  people: CastPerson[];
  /** How many there are in all. */
  total: number;
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/";
/** A TMDB image address with its size: the parts before, at and after it. */
const TMDB_SIZED_URL = /^(https?:\/\/image\.tmdb\.org\/t\/p\/)([^/]+)(\/.+)$/i;

/**
 * The size asked of TMDB for a portrait: the website's, so that the server
 * resizes one picture for both.
 */
export const CAST_PHOTO_SIZE = "h632";

/**
 * A cast member's photo. The server sends `profile_path` as a full TMDB
 * address for some people (at its original size) and as a bare path for
 * others: either way the address asks TMDB for `size`.
 */
export function castPhotoUrl(
  profilePath: unknown,
  size: string = CAST_PHOTO_SIZE,
): string | null {
  const path = text(profilePath);
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) {
    const sized = TMDB_SIZED_URL.exec(path);
    return sized ? `${sized[1]}${size}${sized[3]}` : path;
  }
  return `${TMDB_IMAGE_BASE}${size}${path.startsWith("/") ? "" : "/"}${path}`;
}

/** "RF" for "Rebecca Ferguson": what stands in for a missing photo. */
export function castInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

/** The named people of a list, in the server's order. */
export function castPeople(list: unknown): CastPerson[] {
  if (!Array.isArray(list)) return [];
  const people: CastPerson[] = [];
  list.forEach((entry, index) => {
    if (!entry || typeof entry !== "object") return;
    const person = entry as Record<string, unknown>;
    const name = text(person.name);
    if (!name) return;
    people.push({
      key: `${typeof person.id === "number" ? person.id : name}-${index}`,
      name,
      character: text(person.character),
      photo: castPhotoUrl(person.profile_path),
    });
  });
  return people;
}

function group(
  id: CastGroupId,
  label: string,
  list: unknown,
  count: unknown,
): CastGroup | null {
  const people = castPeople(list);
  if (people.length === 0) return null;
  const counted =
    typeof count === "number" && Number.isFinite(count) ? count : 0;
  return { id, label, people, total: Math.max(counted, people.length) };
}

/**
 * The groups a title's cast is shown in, in order. An episode's guests come
 * before the series cast, as on the website's episode page, where the
 * guests are the tab it opens on.
 */
export function castGroups(
  media: CastSource,
  { isEpisode }: { isEpisode: boolean },
): CastGroup[] {
  const groups = isEpisode
    ? [
        group(
          "guests",
          "Guest stars",
          media?.guestStars,
          media?.guestStarsCount,
        ),
        group("series", "Series cast", media?.cast, media?.castCount),
      ]
    : [group("cast", "Cast", media?.cast, media?.castCount)];
  return groups.filter((entry): entry is CastGroup => !!entry);
}

/** "Guest stars · 21": a group's name and how many are in it. */
export function castGroupHeading(group: CastGroup): string {
  return `${group.label} · ${group.total}`;
}

/**
 * What a group says under its faces when it is not showing everyone:
 * "The first 24 of 183". Null when all of them are there.
 */
export function castRemainderLine(group: CastGroup): string | null {
  return group.total > group.people.length
    ? `The first ${group.people.length} of ${group.total}`
    : null;
}

/** The most names on one line of a summary. */
export const CAST_SUMMARY_NAMES = 3;

/**
 * About what fits on one line of the player's panel. A summary names fewer
 * people, down to one, to stay within it.
 */
export const CAST_SUMMARY_LENGTH = 50;

/**
 * A group in one line, for where there is no room for faces: "Series cast:
 * Rebecca Ferguson, Common +181".
 */
export function castSummaryLine(
  group: CastGroup,
  maxLength: number = CAST_SUMMARY_LENGTH,
): string {
  const line = (count: number): string => {
    const shown = group.people.slice(0, count);
    const more = group.total - shown.length;
    return `${group.label}: ${shown.map((person) => person.name).join(", ")}${
      more > 0 ? ` +${more}` : ""
    }`;
  };
  let count = Math.min(CAST_SUMMARY_NAMES, group.people.length);
  while (count > 1 && line(count).length > maxLength) count -= 1;
  return line(count);
}
