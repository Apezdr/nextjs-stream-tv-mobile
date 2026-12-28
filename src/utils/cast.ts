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
// The server sends the first 24 of each list with the title and the count
// of all of them (`castCount`, `guestStarsCount`). The rest come a page at a
// time from `/media/cast` (contract §7.3), asked for as the focus nears the
// end of the people held: there is no "See all" to press. A server without
// that route, or a failed request, leaves a group saying that it is not
// showing everyone.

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
  /** The named people held so far, in the server's order. */
  people: CastPerson[];
  /** How many the server counts in all: its count includes the unnamed. */
  total: number;
  /**
   * How many of the server's list have arrived, named or not: where the
   * next page starts.
   */
  received: number;
}

/** What names a title to the server, as on `/media`. */
export interface CastRequest {
  mediaType: "movie" | "tv";
  mediaId: string;
  /** Both for an episode's lists; neither for the film's or the show's. */
  season?: number;
  episode?: number;
}

/** A page of one group, as `/media/cast` answers. */
export interface CastPage {
  /** How many the group has in all. */
  total: number;
  /** The people of this page, as they arrive: read by `castPeople`. */
  people: unknown[];
}

/** People asked for at a time: six rows of the full-screen grid. */
export const CAST_PAGE_LIMIT = 48;

/**
 * The next page is asked for when the focus is this many rows from the end
 * of the people held, so that they are there before the focus arrives.
 */
export const CAST_LOAD_AHEAD_ROWS = 2;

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

/**
 * The named people of a list, in the server's order. `start` is where the
 * list begins in its group (a later page's offset), so that a key is unique
 * in the group and not only in its page.
 */
export function castPeople(list: unknown, start: number = 0): CastPerson[] {
  if (!Array.isArray(list)) return [];
  const people: CastPerson[] = [];
  list.forEach((entry, index) => {
    if (!entry || typeof entry !== "object") return;
    const person = entry as Record<string, unknown>;
    const name = text(person.name);
    if (!name) return;
    people.push({
      key: `${typeof person.id === "number" ? person.id : name}-${start + index}`,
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
  return {
    id,
    label,
    people,
    total: Math.max(counted, people.length),
    received: Array.isArray(list) ? list.length : 0,
  };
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

/** People a cast rail on the phone shows on a title's page. */
export const CAST_RAIL_LIMIT = 10;

/**
 * What a rail on the phone shows of a group: its first `limit` people, and
 * how many of the group that leaves for the full list ("+159", "See all
 * 183"). Zero when the rail holds everyone.
 */
export function castRail(
  group: CastGroup,
  limit: number = CAST_RAIL_LIMIT,
): { people: CastPerson[]; more: number } {
  const people = group.people.slice(0, Math.max(0, limit));
  return { people, more: Math.max(0, group.total - people.length) };
}

/** "Guest stars · 21": a group's name and how many are in it. */
export function castGroupHeading(group: CastGroup): string {
  return `${group.label} · ${group.total}`;
}

/** Whether the server's list goes on past the people that have arrived. */
export function castHasMore(group: CastGroup): boolean {
  return group.received < group.total;
}

/**
 * What a group says under its faces when the rest cannot be had: "The first
 * 24 of 183". Null when the whole list has arrived, whoever in it had no
 * name.
 */
export function castRemainderLine(group: CastGroup): string | null {
  return castHasMore(group)
    ? `The first ${group.people.length} of ${group.total}`
    : null;
}

/** The list `/media/cast` knows a group by: the `/media` field it continues. */
export function castRequestGroup(id: CastGroupId): "cast" | "guestStars" {
  return id === "guests" ? "guestStars" : "cast";
}

/** A `/media/cast` answer, or null when the body is not one. */
export function parseCastPage(body: unknown): CastPage | null {
  if (!body || typeof body !== "object") return null;
  const { total, people } = body as Record<string, unknown>;
  if (typeof total !== "number" || !Number.isFinite(total)) return null;
  if (!Array.isArray(people)) return null;
  return { total, people };
}

/**
 * Where the page after `page` starts, `page` having started at `offset`.
 * Null when the list has ended. The offset moves on by the people received,
 * not the people shown: the unnamed are in the server's list too. An empty
 * page ends the list whatever its total says, or it would be asked for
 * again and again.
 */
export function nextCastOffset(offset: number, page: CastPage): number | null {
  const next = offset + page.people.length;
  return page.people.length > 0 && next < page.total ? next : null;
}

// A page's people are read once. A list that grows by a page then hands the
// faces already drawn the same objects, and only the new ones are drawn.
const pagePeople = new WeakMap<
  CastPage,
  { start: number; people: CastPerson[] }
>();

function peopleOfPage(page: CastPage, start: number): CastPerson[] {
  const held = pagePeople.get(page);
  if (held && held.start === start) return held.people;
  const people = castPeople(page.people, start);
  pagePeople.set(page, { start, people });
  return people;
}

/**
 * A group with the pages that follow its first people, in order. A person
 * listed twice (two roles) stays twice, as in the server's list and its
 * count. The count is the last page's: the server's latest word.
 */
export function castGroupWithPages(
  group: CastGroup,
  pages: readonly CastPage[],
): CastGroup {
  if (pages.length === 0) return group;
  const people = [...group.people];
  let received = group.received;
  for (const page of pages) {
    people.push(...peopleOfPage(page, received));
    received += page.people.length;
  }
  return {
    ...group,
    people,
    received,
    total: Math.max(pages[pages.length - 1].total, people.length),
  };
}

/** One row of a grid of faces. */
export interface CastRow {
  /** The same for a row however many people it holds. */
  key: string;
  /** Where its first person is in the group's people. */
  first: number;
  people: CastPerson[];
}

/**
 * A group's people in rows of `columns`. A row that holds the same people
 * as it did in `previous` is that same object, so that a list which grows
 * redraws only its last row and the new ones. A row's key does not depend
 * on who is in it: a last row that fills up is the same row, and a face in
 * it that has the focus keeps it.
 */
export function castRows(
  people: readonly CastPerson[],
  columns: number,
  previous: readonly CastRow[] = [],
): CastRow[] {
  const rows: CastRow[] = [];
  for (let first = 0; first < people.length; first += columns) {
    const index = rows.length;
    const held = previous[index];
    const count = Math.min(columns, people.length - first);
    const unchanged =
      !!held &&
      held.first === first &&
      held.people.length === count &&
      held.people.every((person, at) => person === people[first + at]);
    rows.push(
      unchanged
        ? held
        : {
            key: `row-${index}`,
            first,
            people: people.slice(first, first + count),
          },
    );
  }
  return rows;
}

/**
 * Whether the focus on the person at `index`, of the `count` held, is close
 * enough to their end for the next page to be asked for: in one of the last
 * `CAST_LOAD_AHEAD_ROWS` rows.
 */
export function castWantsMore(
  index: number,
  count: number,
  columns: number,
): boolean {
  if (count <= 0 || columns <= 0) return false;
  const lastRow = Math.floor((count - 1) / columns);
  return lastRow - Math.floor(index / columns) < CAST_LOAD_AHEAD_ROWS;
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
