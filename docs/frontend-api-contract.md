# Frontend API Contract

> **Client:** `nextjs-stream-tv-mobile` (React Native / Expo — mobile + TV)  
> **Purpose:** Document exactly what this app **sends** and **consumes** so backend authors and other clients can preserve compatibility.  
> **Sources of truth in this repo:**
>
> - `src/data/api/endpoints.ts`
> - `src/data/types/content.types.ts`, `auth.types.ts`
> - `src/stores/serverHealthStore.ts` (the §14 probe)
> - `src/data/services/contentService.ts`
> - `src/data/hooks/queries/*`, `src/data/hooks/useContent.ts`
> - UI consumers under `src/app/` and `src/components/`
>
> Related: [`auto-captions-client-architecture.md`](./auto-captions-client-architecture.md) for subtitle/auto-caption flows.

---

## Table of contents

1. [Global conventions](#1-global-conventions)
2. [Shared types](#2-shared-types)
3. [Cross-cutting flags](#3-cross-cutting-flags)
4. [Authentication](#4-authentication)
5. [Browse lists — horizontal-list](#5-browse-lists--horizontal-list)
6. [Genres](#6-genres)
7. [Media detail](#7-media-detail) · [7.4 Credits & licenses](#74-credits--licenses--credits-credits-creditsavailability)
8. [Banner](#8-banner)
9. [Screensaver](#9-screensaver)
10. [Watchlist](#10-watchlist)
11. [Search](#11-search)
12. [Playback & presence](#12-playback--presence)
13. [Player support assets](#13-player-support-assets)
14. [Server health probe](#14-server-health-probe)
15. [Counts & calendar](#15-counts--calendar)
16. [Endpoint inventory](#16-endpoint-inventory)
17. [Known client quirks](#17-known-client-quirks)
18. [Field usage matrix (MediaItem)](#18-field-usage-matrix-mediaitem)
19. [Change stamps](#19-change-stamps)

---

## 1. Global conventions

### Base URL

Set at runtime via `enhancedApiClient.setBaseUrl(serverUrl)` after the user picks a server. All paths below are relative to that origin.

### Auth header

```
Authorization: Bearer <access_token>
```

Applied by the Axios request interceptor for every authenticated call. Some system checks use `skipAuth` (no Authorization header).

### Content type

```
Content-Type: application/json
```

### Query string builder

`buildQueryParams()`:

- Omits keys whose value is `undefined` or `null`
- Coerces other values with `.toString()` (booleans become `"true"` / `"false"`)
- Returns `""` or `?<query>`

### Errors

Client expects JSON error bodies with either:

```json
{ "message": "..." }
```

or

```json
{ "error": "..." }
```

| Status | Client behavior |
|---|---|
| `401` | Attempt token refresh via AuthProvider callback, then retry once |
| `5xx` / network | Retry up to 3 times with exponential backoff; may trigger debounced server-status check |
| Circuit breaker | After 5 consecutive 5xx failures on an endpoint, open for 60s |

### Timeouts

- Default request timeout: **30s**
- Server-status probe timeout: **5s**

### Auth-related fetch (device flow)

Better Auth client uses:

- `credentials: "omit"` (Bearer tokens, not cookies)
- Explicit `Origin: <server-origin>` header (RN fetch does not send Origin; better-auth CSRF requires it)

### Caching and revalidation (ETags)

Since the 27 September 2026 server release, these GETs return a **weak** ETag
(`ETag: W/"<md5 of body>"`) with `Cache-Control: no-cache`:

| Endpoint | Notes |
| --- | --- |
| `/banner` | ETag changes only when the banner list changes |
| `/horizontal-list` | With `includeWatchHistory=true` the ETag changes whenever progress changes |
| `/notifications`, `HEAD /notifications?count=true` | Not called by the app yet |
| `/sync/pullPlayback` | Not called by the app yet |
| `/watchlist?action=status` | Rate-limited: `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `Retry-After` on 429 |
| `/media/cast` | `Cache-Control: private, no-cache`. In the server's main since 2026-12-27; not confirmed deployed (§7.3) |
| `/api/status` | `Cache-Control: no-store` from server commit `0fe6d6a` (2026-10-10; live once the production image is rebuilt). Before that it sent no `Cache-Control` at all; the client defeats OS caches itself either way (§14) |

Everything else is `no-store, private` (including `/media` and
`/media/direct-info`, whose playback URLs rotate). `/screensaver` is never cached.

The app does **not** handle ETags itself. The OS HTTP cache does (NSURLCache on
iOS/tvOS, OkHttp's 10 MB disk cache on Android): it stores `no-cache` responses
and sends `If-None-Match` on the next request, and the server answers 304 when
the body is unchanged. To keep that working:

- Never add `Cache-Control` or `Pragma` request headers, `cache: "no-store"`,
  or cache-busting parameters to the ETag endpoints above. The only request-side
  `Cache-Control: no-cache` in the app goes to `/media` and
  `/media/direct-info`, which are `no-store` routes anyway.
- Build query strings the same way every time (`buildQueryParams`, fixed key
  order). Each distinct URL has its own ETag.
- Weak vs strong makes no difference to the app: the OS sends the value back
  verbatim, and the server also tolerates the `-gzip`/`-br`/`-zstd` suffixes
  proxies append.

---

## 2. Shared types

### 2.1 `WatchHistory`

Returned on list items, media detail, and episodes when `includeWatchHistory=true` (or when the server always includes it).

```ts
interface WatchHistory {
  playbackTime: number;      // seconds from start
  lastWatched: string;       // ISO-8601 datetime
  isWatched: boolean;        // true for ANY stored row — "has history", not "finished"
  completed?: boolean;       // server-computed at join time from the catalog duration
  progressPercent?: number;  // 0–100, same source
  normalizedVideoId: string | null;
  mediaId?: string | null;   // the server's resolved catalog id
}
```

**How the client uses it** (see `src/utils/watchProgress.ts`)

| Field | Usage |
|---|---|
| `playbackTime` | Resume seek: `Math.max(0, playbackTime - 2)`. Progress bars: `playbackTime / (duration / 1000)` when `progressPercent` is absent. |
| `completed` / `progressPercent` | Bars, the carousel check badge and the Watched / Continue Watching labels read these first; without them the client falls back to a local 95% rule. |
| `isWatched` | No longer drives any badge (it is true for every row). |
| `lastWatched` | Mobile focus refresh: a row newer than this session's last write is another device's progress and is applied in both directions. |
| `normalizedVideoId` | Typed; identity / sync |

**Critical:** If `playbackTime > 0`, watch screens seek before showing controls. Omitting `watchHistory` is fine (start from 0).

---

### 2.2 `MediaItem` (list / card payload)

Core unit of every paginated list (`horizontal-list`, genres content, watchlist content, search results).

```ts
interface MediaItem {
  id: string;
  tmdbId?: number | null;        // null on watchlist rows for a library title with no TMDB id (§10.4)
  title: string;
  type: "movie" | "tv";

  // Poster / thumbnail (dual keys — see below)
  posterURL?: string;
  posterBlurhash?: string;       // base64 PNG payload (often without data: prefix)
  thumbnail?: string;
  thumbnailUrl?: string;
  thumbnailBlurhash?: string;

  // Backdrop (dual keys)
  backdrop?: string;
  backdropUrl?: string;
  backdropBlurhash?: string;

  lastWatchedDate: string;
  link: string;                  // media path / availability signal
  hdr?: string;                  // e.g. "HDR10", "10-bit SDR (BT.709)"
  logo?: string;
  releaseDate?: string;

  isAvailable?: boolean;
  isComingSoon?: boolean;
  comingSoonDate?: string | null;
  available?: boolean;           // legacy alias
  unavailable?: boolean;         // legacy alias
  libraryMissing?: boolean;      // watchlist rows only: the title has left the library (§10.4)

  metadata?: {                   // row items carry a fixed list; see below
    tmdbId?: number;
    tmdb_id?: number;
    release_date?: string;
    first_air_date?: string;
    overview?: string;           // typed, but not on horizontal-list items since 2026-10-23
    genres?: Array<{ id: number; name: string }>;  // same
    [key: string]: unknown;
  };

  episodeNumber?: number;        // recently watched TV
  seasonNumber?: number;
  isTrailer?: boolean;
  duration?: number;             // milliseconds, when the list row carries it (resume bar, §17 #1)
  watchHistory?: WatchHistory;
}
```

#### `metadata` on list items

`metadata` (optional object). On `horizontal-list` items it holds only `id`,
`tmdbId`, `tmdb_id`, `release_date`, `first_air_date`, `runtime`, `logo_path`,
each present when the title has it (server `CARD_METADATA_FIELDS` in
`src/utils/cardMetadataFields.js`, since the 2026-10-23 release; before that a
row carried each title's whole TMDB document). Overview, genres and rating are
not on row items; read them from `/media` or `/banner`. `watchlist-content`
items carry no `metadata`.

This client reads only `metadata.tmdbId` / `metadata.tmdb_id` from list items,
as a fallback behind the top-level `tmdbId`. Search results (§11) also read
`metadata.release_date` / `metadata.first_air_date` for the year. The server
list is pinned by a test naming each field's reader, so a field this app starts
reading from row items must be added there first (as with `BANNER_FIELDS`).

#### Dual image keys (required compatibility)

Every list mapper does fallbacks like:

```ts
thumbnailUrl: item.thumbnailUrl || item.posterURL
backdropUrl:  item.backdropUrl  || item.backdrop
```

**Backend should populate at least one of each pair.** Safest: populate both.

| Purpose | Preferred | Legacy fallback |
|---|---|---|
| Card image | `thumbnailUrl` | `posterURL` |
| Card blurhash | `thumbnailBlurhash` | `posterBlurhash` |
| Backdrop | `backdropUrl` | `backdrop` |
| Backdrop blurhash | `backdropBlurhash` | — |

Blurhashes are rendered as:

```
data:image/png;base64,${blurhash}
```

Send **raw base64** (no `data:` prefix). Some type comments mention a full data-URI; UI code usually prefixes itself.

#### Availability

UI treats an item as unavailable when:

```ts
item.isAvailable === false || !item.link
```

Also surfaces `isComingSoon` / `comingSoonDate` and `isTrailer` badges.

#### Search ID normalization

Search may return Mongo `_id` instead of `id`. Client normalizes:

```ts
id: rest.id ?? _id ?? ""
```

Prefer always returning `id`.

---

### 2.3 Paginated list envelope

Used by `horizontal-list`, genres `action=content`, and watchlist `action=content`:

```ts
interface ContentListResponse {
  currentItems: MediaItem[];
  previousItem: MediaItem | null;
  nextItem: MediaItem | null;
}
```

| Field | Client usage |
|---|---|
| `currentItems` | Flattened into rows / grids |
| `previousItem` | Typed; **not used** for UI pagination |
| `nextItem` | **Primary end-of-list signal** |

**Pagination algorithm (0-based pages):**

```
hasNextPage =
  currentItems.length >= limit
  AND nextItem !== null

nextPageParam = allPages.length   // 0, 1, 2, ...
```

Watchlist additionally reads `pagination.hasNextPage` when present (preferred over `nextItem` for that endpoint).

**Contract implication:** On the last page, set `nextItem` to `null` (even if you still return a full page of items). Do not rely only on short pages.

---

## 3. Cross-cutting flags

### 3.1 `isTVdevice`

Boolean query/body flag. This RN/TV app **does send it** on many routes.

When `true`, the client expects:

| Endpoint | Expected effect |
|---|---|
| `/media` | Enhanced `TVDeviceMediaResponse` (seasons, episodes[], navigation, blurhashes, cast, etc.) |
| `/banner` | Include `clipVideoURL` for TV banner video clips |
| Lists / genres | TV-oriented payload optimizations (whatever the server attaches) |

**Who sends what**

| Path | Typical value |
|---|---|
| `useInfiniteContentList` (home, TV browse) | **Hardcoded `true`** on the wire |
| TV genre / movies / shows pages | `true` |
| Mobile genre / my-list | `false` |
| Mobile movies/shows tabs (`getContentList`) | **not sent** (§17 #2) |
| Banner | always `true` |
| Search body | `true` on both search screens |

### 3.2 `includeWatchHistory`

When `true`, attach `watchHistory` on list items / media / episodes.

| Path | Sent? |
|---|---|
| Genres content | Yes (`true` by default in service) |
| Media detail / watch | Yes (`true`) |
| Watchlist content | Yes (`true` by default) |
| Mobile movies/shows tabs (`useInfiniteQuery` over `getContentList`) | **No.** The screens pass `true`; the service drops it (§17 #2) |
| `useInfiniteContentList` | **Yes, always on the wire:** the caller's value, else `true` for `recentlyWatched` and `false` for other types (§17 #1) |
| `contentService.getContentList` / `useContentList` | **Not sent** |

Backend should still support the flag for all list endpoints; some code paths do send it.

---

## 4. Authentication

Better-auth **device authorization** flow.

### 4.1 `POST /api/auth/device/code`

**Request:** better-auth device plugin body (no custom app fields).

**Response (`DeviceCodeResponse`):**

```ts
{
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;  // preferred for QR codes
  expires_in: number;                 // seconds
  interval: number;                   // poll interval seconds; server min 5s
}
```

### 4.2 `POST /api/auth/device/token`

Poll until authorized.

**Success (`DeviceTokenSuccess`):**

```ts
{
  access_token: string;
  token_type: "bearer";
  expires_in: number;
}
```

**Pending / error (`DeviceTokenError`):**

```ts
{
  error:
    | "authorization_pending"
    | "slow_down"
    | "access_denied"
    | "expired_token";
}
```

### 4.3 `GET /api/auth/get-session`

**Headers:** `Authorization: Bearer <token>`

**Response (`GetSessionResponse`):**

```ts
{
  session: {
    id: string;
    userId: string;
    token: string;
    expiresAt: string;
  };
  user: {
    id: string;
    name: string;
    email: string;
    approved: boolean;
    limitedAccess?: boolean;
    role?: "user" | "admin";
    admin?: boolean;          // derived client-side from role === "admin" if needed
  };
}
```

**Client usage:** `approved === false` → pending-approval screen. `role` / `admin` for admin UI gates.

### 4.4 `POST /api/auth/sign-out`

**Headers:** `Authorization: Bearer <token>`  
Invalidates session server-side. Client clears local token regardless of response.

---

## 5. Browse lists — horizontal-list

### `GET /api/authenticated/horizontal-list`

Primary home / browse carousels and “all movies/shows” grids.

#### Request query

| Param | Type | Default (service) | Values |
|---|---|---|---|
| `type` | string | `"all"` | `movie` \| `tv` \| `recentlyWatched` \| `recentlyAdded` \| `recommendations` \| `all` |
| `sort` | string | `"id"` | `id` \| `title` \| `date` — see **Sort** below |
| `sortOrder` | string | `"desc"` | `asc` \| `desc` |
| `page` | number | `0` | 0-based |
| `limit` | number | `30` | Mobile home rows **20**, TV home rows **15**, TV Movies/Shows pages **30**, mobile Movies/Shows tabs **20** |
| `includeWatchHistory` | boolean | — | `useInfiniteContentList` always sends it (§3.2); `getContentList` never does |
| `isTVdevice` | boolean | — | `useInfiniteContentList` hardcodes `true`; `getContentList` never sends it |

**Example**

```
GET /api/authenticated/horizontal-list?type=recentlyWatched&sort=id&sortOrder=desc&page=0&limit=20&isTVdevice=true&includeWatchHistory=true
```

#### Sort (`type=movie` and `type=tv`)

Since the 2026-10-24 server release the sort runs in the database before paging, so each page continues the one before it. Ties end on `_id`.

| `sort` | Order |
|---|---|
| `id` | Date added to the library (`initialDiscoveryDate`) |
| `title` | Title, ignoring case, numbers in numeric order |
| `date` | Release date; for a show, its latest air date (`last_air_date`) |

`sortOrder` is `asc` or `desc`. Any other `sort` is a 400. The other list types keep their server order.

What that means here: the TV browse Movies and TV rows (`sort=title`) are A-Z across every page, not just within each page of 15, and the mobile Movies and Shows tabs' Newest/Oldest toggle (`sort=id`) orders by the date a title was added, where before `id` did not sort. Nothing in this client sends `sort=date` for `movie` or `tv`.

#### Response

```ts
{
  currentItems: MediaItem[];
  previousItem: MediaItem | null;
  nextItem: MediaItem | null;
}
```

#### Fields consumed from each item

`id`, `title`, `type`, `posterURL` / `thumbnailUrl`, `thumbnail` (episode rows),
`posterBlurhash` / `thumbnailBlurhash`, `backdrop` / `backdropUrl`,
`backdropBlurhash`, `link`, `hdr`, `logo`, `seasonNumber`, `episodeNumber`,
`isAvailable` / `available` / `unavailable`, `isComingSoon`, `comingSoonDate`,
`isTrailer`, `duration` (ms, resume bar), `watchHistory` (when present),
`tmdbId` with `metadata.tmdbId` / `metadata.tmdb_id` as its fallback (watchlist
status/toggle, action sheet). Nothing else under `metadata` is read from row
items (§2.2).

#### Call sites (representative)

| Surface | type | limit | isTVdevice on wire | includeWatchHistory on wire |
|---|---|---|---|---|
| Mobile home rows (`useInfiniteContentList`) | recentlyWatched / recentlyAdded / movie / tv | 20 | `true` (the hook hardcodes it; the screen's `false` is ignored) | `true` |
| TV home rows (`useInfiniteContentList`) | same | 15 | `true` | `true` for recentlyWatched, `false` for the rest |
| TV Movies / Shows pages (`useInfiniteContentList`) | movie / tv | 30 | `true` | `false` |
| Mobile Movies / Shows tabs (`getContentList`) | movie / tv | 20 | not sent | not sent (the screen passes `true`; the service drops it) |

---

## 6. Genres

### 6.1 List genres

### `GET /api/authenticated/genres?action=list`

#### Request

| Param | Default | Values |
|---|---|---|
| `action` | `"list"` | `list` |
| `type` | `"movie"` | `all` \| `movie` \| `tv` |
| `includeCounts` | `true` | boolean |
| `isTVdevice` | `true` | boolean |

#### Response (`GenresListResponse`)

```ts
{
  availableGenres: Array<{
    id: number;
    name: string;
    movieCount?: number;
    tvShowCount?: number;
    totalCount?: number;
  }>;
  totalGenres: number;
  mediaTypeCounts: {
    movies: number;
    tvShows: number;
    total: number;
  };
  filters: {
    type: "all" | "movie" | "tv";
    includeCounts: boolean;
  };
}
```

**UI usage:** genre grids/cards; counts for labels; preview posters fetched separately via content action.

---

### 6.2 Genre content

### `GET /api/authenticated/genres?action=content`

#### Request

| Param | Default | Notes |
|---|---|---|
| `action` | `"content"` | required |
| `genre` | — | Genre name; comma-separated for multiple |
| `type` | `"movie"` | `all` \| `movie` \| `tv` |
| `page` | `0` | 0-based |
| `limit` | `30` | |
| `sort` | `"newest"` | `newest` \| `oldest` \| `title` \| `rating` |
| `sortOrder` | `"desc"` | `asc` \| `desc` |
| `includeWatchHistory` | `true` | |
| `isTVdevice` | `true` | mobile genre pages may send `false` |

#### Response (`GenresContentResponse`)

```ts
{
  currentItems: MediaItem[];
  previousItem: MediaItem | null;
  nextItem: MediaItem | null;
  genreInfo: {
    requestedGenres: string[];
    totalResults: number;
    currentPage: number;
    totalPages: number;
  };
  filters: {
    type: "all" | "movie" | "tv";
    sort: "newest" | "oldest" | "title" | "rating";
    sortOrder: "asc" | "desc";
  };
}
```

**Pagination:** same `nextItem` + `currentItems.length` rules as horizontal-list.  
**Genre card previews:** may request small `limit` with `includeWatchHistory=false` and only use first N `posterURL`/`thumbnailUrl` values.

---

## 7. Media detail

### `GET /api/authenticated/media`

Detail screens, player bootstrap, season/episode switching.

#### Request query

| Param | Required | Notes |
|---|---|---|
| `mediaType` | yes | `movie` \| `tv` |
| `mediaId` | preferred | Internal id |
| `mediaTitle` | alternate | Title-based lookup |
| `season` | TV season fetch | number |
| `episode` | Episode-specific | number |
| `card` | no | Compact card payload |
| `isTVdevice` | no | **true** for enhanced layout (primary path in this app) |
| `includeWatchHistory` | no | **true** on watch + media-info |

Also supports `POST /api/authenticated/media` with body `{ mediaType, mediaTitle }` (legacy alternate; rarely used).

---

### 7.1 Enhanced response (`isTVdevice=true`) — `TVDeviceMediaResponse`

```ts
{
  id: string;
  title: string;
  type: string;
  posterURL: string;
  backdrop: string;
  posterBlurhash: string;
  backdropBlurhash: string;
  logo?: string;
  metadata: {
    overview: string;
    genres: Array<{ id: number; name: string }>;
    rating: string;              // content rating e.g. "PG-13", "TV-MA"
    vote_average: number;        // 0–10
    releaseDate: string;
    trailer_url: string;
    cast?: Array<{
      id: number;
      name: string;
      character: string;
      profile_path: string;
    }>;
    showOverview?: string;       // client may merge show-level overview here
  };
  availableSeasons: number[];
  totalSeasons: number;
  seasonNumber: number;
  episodes: Array<{
    episodeNumber: number;
    title: string;
    thumbnail?: string;
    thumbnailBlurhash?: string;
    duration: number;            // see duration note below
    description: string;
    videoURL: string;
    hdr: string;
    dimensions: string;
    watchHistory?: WatchHistory;
    clipBaseURL?: string;        // preview clip address; see "Episode preview clips" below
  }>;
  navigation: {
    seasons: {
      current: number;
      total: number;
      hasPrevious: boolean;
      hasNext: boolean;
    };
  };
  airDate?: string;
  duration?: number;             // movie / aggregate
  watchHistory?: WatchHistory;
  // Runtime extras used by player (may appear even if not in strict types):
  // captionURLs, videoURL (movies), etc.
}
```

#### Two-stage TV show fetch (client pattern)

1. **Show root** (no season):  
   `?mediaType=tv&mediaId=<id>&isTVdevice=true`  
   → `availableSeasons`, `navigation.seasons.current`, show metadata, cast, logo, backdrop.

2. **Season** (and optional episode):  
   `?mediaType=tv&mediaId=<id>&season=<n>&isTVdevice=true&includeWatchHistory=true`  
   → `episodes[]`, season poster, season overview.

Client merges: season overview into `metadata.overview`, preserves show overview as `metadata.showOverview`.

#### Episode preview clips (`episodes[].clipBaseURL`)

The TV episode picker previews the episode whose card has the focus (`src/utils/episodePreview.ts`, `EpisodePreviewStage.tsx`). For that, each entry of `episodes` may carry `clipBaseURL`: the address of the episode's clip file, with `priority=low` already set.

| Who makes the clip | `clipBaseURL` |
|---|---|
| The transcoder | `…/stream/<key>/clip.mp4?priority=low` |
| The media processor, where there is no transcoder and an admin has turned Episode Previews on | `…/videoClip/tv/<show>/<season>/<episode>/clip.mp4?priority=low` |
| Nobody | field left out: the client shows the episode's still and asks nobody |

The client adds `start` and `end`, in whole seconds on the episode's own timeline and at most 120 s apart, and changes nothing else. It chooses the 15 seconds from the `watchHistory` and `duration` it already holds:

| The episode, for this viewer | Window |
|---|---|
| In progress | the 15 s that end at the viewer's position (the first 15 s for a position under 15 s) |
| Finished | 15 s from where the server's own clip of that length starts (a copy of `clipWindow`) |
| Not started | 15 s to 30 s |

The episode that is playing is never asked for.

What the client relies on in the answer:

- **One MP4** (SDR picture, stereo AAC sound) that plays while it is being sent. A clip that is still being made needs no `Content-Length` and no ranges.
- **It ends on time.** The transcoder's clip begins at `start`; the media processor's may begin up to 5 s earlier. The client plays the file to its own end and never stops it after `end` minus `start` seconds.
- **Closing the request stops the work.** The client closes it as soon as the focus leaves the card, and asks for nothing ahead.
- **First picture within 4 s** of the request, or the client gives the clip up and keeps the still. It asks 0.3 s after the focus comes to rest on a card.
- **A request is never repeated.** A clip that is being made is one plain `GET`: no `HEAD`, no `Range`. The clip's player is made to ask once (`retriesFailedLoads: false`, the app's expo-video patch). Left to itself the player (media3) repeats a refused request three more times within about 3 s before it reports anything, and goes on from a broken connection with a `Range`.
- **A clip that is already made** comes with its length, and the player reads it as it reads any file: the `GET` is followed by range requests for the index at the file's end and then for the rest (three on the emulator, for a file with an `mfra` box: the last 16 bytes, the index, the rest).
- **`429`** (no room): the client asks that server for no clip until the answer's `Retry-After` has passed (a number of seconds or a date), kept between 1 s and 5 min, or for 30 s when the header is missing or unreadable. A `429` that comes later than the 4 s limit is not heard: the client has closed the request by then, remembers nothing, and asks as usual at the next card.
- **`400`, `404`, `422`, `501`** (and any other `4xx` but `408`): the client does not ask for that episode's clip again while the app runs.
- **A connection that breaks off**: the part that arrived plays, then the still. Nothing is remembered, and the clip is asked for from its beginning the next time the focus rests on the card. A clip on screen that stands still for 2 s without breaking off is given up the same way.

#### Episode-specific response (`episode` set)

May return `EpisodeSpecificResponse`:

```ts
{
  id, title, showTitle, type,
  posterURL, backdrop, posterBlurhash, backdropBlurhash,
  totalSeasons, seasonNumber,
  metadata: TVDeviceMetadata,
  logo?, hdr?, duration?, watchHistory?,
  episode: {
    episodeNumber, title, thumbnail?, thumbnailBlurhash?,
    duration, description, videoURL, hdr, dimensions,
    watchHistory?
  },
  cast?, guestStars?
}
```

**Player-critical fields:** `episode.videoURL` or top-level `videoURL`, `watchHistory.playbackTime`, ids, season/episode numbers for presence metadata, `captionURLs` when present.

#### `captionURLs` (on media / player payload)

Not fully modeled in `content.types.ts` but **required by the player UI**:

```ts
captionURLs?: {
  [displayLabel: string]: {
    srcLang: string;           // "en" or "eng"
    url: string;               // fully-qualified subtitle URL
    lastModified?: string;
    sourceServerId?: string;
    autoGenerated?: boolean;   // auto-caption pipeline
    pending?: boolean;         // stub not yet on disk
  };
};
```

See [`auto-captions-client-architecture.md`](./auto-captions-client-architecture.md).

---

### 7.2 Non-TV / flat response — `MediaDetailsResponse`

When `isTVdevice` is omitted/false:

```ts
{
  id?: string;
  title?: string;
  link?: string;                 // legacy path
  videoURL?: string;             // preferred stream URL
  posterURL?: string;
  backdrop?: string;
  hdr?: string;
  logo?: string;
  type?: "movie" | "tv";
  duration?: number;
  releaseDate?: string;
  description?: string;
  episodeNumber?: number;
  seasonNumber?: number;
  lastWatchedDate?: string;
  overview: string;
  watchHistory?: WatchHistory;
  metadata?: {
    overview?: string;
    rating?: string;
    release_date?: string;
    genres?: Array<{ id: number; name: string }>;
    [key: string]: unknown;
  };
  mediaQuality?: {
    format?: string;
    bitDepth?: number;
    colorSpace?: string;
    transferCharacteristics?: string;
    isHDR?: boolean;
    viewingExperience?: {
      enhancedColor?: boolean;
      highDynamicRange?: boolean;
      dolbyVision?: boolean;
      hdr10Plus?: boolean;
      standardHDR?: boolean;
    };
    [key: string]: unknown;
  };
  cast?: Array<{
    character?: string;
    id?: number;
    name?: string;
    profile_path?: string;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;        // open for captionURLs, etc.
}
```

#### Duration units (important)

`duration` is **milliseconds** everywhere the server sends it — movies, episodes and list rows alike. Every consumer in this client divides by 1000 before comparing with `playbackTime` (seconds); `src/utils/watchProgress.ts` is the one place that conversion lives. Only the server's `metadata.runtime` mixes minutes and milliseconds, and no code here reads it. Do not "fix" a bar by treating movie duration as seconds — that is what breaks movie progress.

#### Delivery semantics (server-emitted, optional)

`sanitizeTVData` also emits `playbackSource` (how `videoURL` is being delivered: a JIT master, or the raw file because the transcoder cannot take the title), the `mid:` resolved catalog id stamped on presence rows, and `rawVideoURL`. The client reads `playbackSource === "raw"` to label the quality menu when `direct-info` answers 404 for a raw-served title. The web repository's copy of this contract is the tracked source for those fields; this file carries only what the client consumes.

### 7.3 Cast in responses

Since the 2026-10-24 server release every `/media` response carries at most 24 people in `cast`, and at most 24 in an episode's `guestStars`, main cast first. Each person has only `id`, `name`, `character` and `profile_path`. `castCount` and `guestStarsCount` hold the full totals. `metadata.cast`, `metadata.guest_stars` and `metadata.recurring_cast` are not sent. Read `cast` and `guestStars` at the top level.

This client: the info screens read `cast || metadata.cast`, so the first operand wins and the mobile one still shows its first 10. The mobile episode screen shows a "+N" tile after the guest stars (and after the cast) when the count exceeds the people sent.

**The rest of a list: `GET /api/authenticated/media/cast`.** One of the two lists, a page at a time. In the server's main since 2026-12-27 (`nextjs-stream` PR #50, commit `2c2a14d`); whether that build is deployed was not confirmed when this was written. A server without the route answers 404.

| Parameter | Values |
| --- | --- |
| `mediaType` | `movie` or `tv` |
| `mediaId` | The id sent to `/media`. `mediaOriginalTitle` works too, and wins when both are sent |
| `season`, `episode` | Both for an episode's lists; neither for the film's or the show's |
| `group` | `cast` or `guestStars`: the `/media` field the list continues |
| `offset` | Default 0. The app sends the number of people it has received |
| `limit` | Default 48, at most 100. A value out of range is brought into range, not refused |

Response: `{ total, people: [{ id, name, character, profile_path }] }`. The server reads the list with the code that cuts `/media`'s, so the people, their order, their fields and the count are the same, and `offset=24` continues the list `/media` cut.

| Case | Answer |
| --- | --- |
| The title has no such group, or `offset` is at or past the end | 200 with `people: []` and the true `total` |
| `mediaType` or `group` missing or unknown, no title named, `season` without `episode` | 400 |
| No such title, or one outside the caller's library scope | 404 |
| The read failed | 500, never an empty list |

Two rules for a client:

- Move `offset` on by the people received, not the people shown. The list and `total` include people without a name, whom no client shows.
- One person can be listed twice, for two roles, and both entries count in `total`. Do not drop a repeated `id`.

This client (TV only; the mobile app does not call the route): `useCastGroup` in `src/data/hooks/queries/useCastQueries.ts`, with the rules in `src/utils/cast.ts`. A cast view opens on the people `/media` sent and asks for nothing. The next 48 are asked for when the focus is in one of the last two rows of the people held, and there is nothing to press. Pages stay in the query cache for an hour, so opening the list again asks for nothing. Any failure, the 404 of a server without the route included, ends the asking while that view is open: the list keeps its people and ends with "The first 24 of 183".

### 7.4 Credits & licenses — `credits`, `/credits`, `/credits/availability`

Server contract: `CREDITS_SIDECAR.md` at the root of the `nextjs-stream` repo (§6–7 are the clients' part). Client rules: `src/utils/credits.ts`; queries: `src/data/hooks/queries/useCreditsQueries.ts`. The server side is on that repo's `feat/credits-sidecar`, committed but not deployed as of 2026-10-30; until it is, responses lack `credits` and both endpoints answer 404.

**`credits` on `GET /api/authenticated/media`** (both shapes, §7.1 and §7.2), top level, already resolved for display:

| Request | `credits` holds |
| --- | --- |
| `mediaType=movie` | the movie's credits |
| `mediaType=tv`, with or without `season=N` | the show's credits — a season has none of its own |
| `mediaType=tv&season=N&episode=M` | the show's credits with the episode's own file applied: some hidden, some replaced, some added |
| `card=1` | never sent |

Absent when there is nothing to show. The app renders only `schemaVersion: 1` with a non-empty `entries`, ignores fields it does not know, and never merges a show's and an episode's credits itself. Types: `Credits`, `CreditsEntry`, `CreditsAsset`, `CreditsKind` in `content.types.ts`. Every entry field but `id`, `scope` and `assets` is optional, and an absent one is left out of the view, never filled in. `scope` is `title`, `show` (inherited by an episode from its show; shown as "Series credit"), `episode` or `library`. Asset kinds: `film`, `episode`, `trailer`, `poster`, `backdrop`, `logo`, `thumbnail`, `artwork`, `music`, `audio`, `subtitles`, `other`. `evidenceId` is internal and never shown.

**`GET /api/authenticated/credits/availability`** → `{ available: boolean, library: boolean, titles: number }`. Shows or hides the **Credits & licenses** menu item (TV Settings, mobile Profile). Client rules: hidden before the first answer and whenever `available` is false; any error (non-2xx, including the 404 of a server without the feature, or no response) keeps the last answer — an error is not "no credits"; asked again when the app returns to the foreground and when the menu screen gains focus. The server already applies every rule: it counts only credits that can be shown, keeps the last valid credits through a failed sync, counts a show whose episodes have credits, and leaves out titles the user may not see (a limited-access user gets `titles: 0`).

**`GET /api/authenticated/credits`** → `{ library: Credits | null, titles: CreditedTitle[] }`, `titles` sorted by `title`. `library` is the library's own credits (`scope: "library"`, shared artwork such as the poster collage), rendered with the same rules as a title's; `null` means no section. `titles` is an index to navigate, not more credits: `{ type: "movie", id, title, originalTitle }` or `{ type: "tv", id, title, originalTitle, hasCredits, episodes: [{ seasonNumber, episodeNumber, title | null }] }`. A show with `hasCredits: false` is a label whose `episodes` are the links; episodes are listed either way. A 500 keeps whatever the page showed, with a retry, never an empty "no credits" state.

**Where it shows.** TV: a `Credits` tile after `Trailer` on the movie and show screens opens `media-info/credits`; the `Credits` object travels through `creditsViewStore`, so the view makes no request. The Settings row opens `(protected)/credits`, whose rows re-request the title (`isTVdevice=true`; `season` + `episode` for an episode). URLs are shown as plain text without the scheme — no dependable browser on Fire TV. Mobile: a `CreditsSection` below the synopsis on media-info and episode-info; the Profile row opens `(protected)/credits`, whose rows deep-link to those screens with `scrollTo=credits`. Rendering on all three clients matches the web's `CreditsPanel`: groups Video / Artwork / Music & audio / Subtitles / Other, rows By · Attribution · Copyright · License · Source · Derived from · Changes · Earlier changes · Not covered, a collapsed "Notices and conditions (N)", text verbatim with line breaks, never clamped or parsed as markup, and a link only for an http(s) URL.

---

## 8. Banner

### `GET /api/authenticated/banner?isTVdevice=true`

Client **always** sends `isTVdevice=true` so the server exposes `clipVideoURL`.
Returns up to 8 movies, newest `metadata.release_date` first. Every user gets
the same list; the server caches it and drops the cache when a sync or an
admin edit changes movies (other changes show within 30 s).

#### Response (`BannerItem[]`)

Since 27 September 2026 the server sends a **fixed field list**
(`BANNER_FIELDS` on the server) instead of the whole movie record. Nothing
outside this table is sent; a new field has to be added on the server first.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Database id |
| `title` | string | Display title. **Show this one.** |
| `originalTitle` | string | Library key (folder name). For lookups and links; don't display |
| `type` | string | `"movie"` |
| `backdrop` | string (URL) | Falls back to TMDB's original-size backdrop |
| `backdropBlurhash` | string | Placeholder while the backdrop loads |
| `backdropFocal`, `backdropFocalSuggested` | string, optional | `left`, `left-center`, `center`, `right-center`, `right`. `backdropFocal` is an admin override and wins |
| `logo` | string (URL), optional | Title logo |
| `videoURL`, `duration`, `videoSource`, `videoInfoSource` | string, number (ms), string, string | Sent so the server can build `clipVideoURL`. **Don't play from these**; get playback URLs from `/media` |
| `metadata.id` | number | TMDB id |
| `metadata.overview` | string | Synopsis |
| `metadata.genres` | `Array<{ id, name }>` | |
| `metadata.vote_average` | number | TMDB rating, 0–10 |
| `metadata.release_date` | string | `YYYY-MM-DD`, the sort key |
| `metadata.trailer_url` | string, optional | |
| `metadata.logo_path`, `metadata.backdrop_path` | string, optional | TMDB image paths (relative) |
| `clipVideoURL` | string or `null`, optional | Only with `isTVdevice=true`, and only for movies with a video and a duration. Up to 50 s clip for the background preview. **Play it exactly as sent.** Its form follows `clipSource`: an MP4 file (`video/mp4` with a `Content-Length`) or an HLS playlist (`master.m3u8?…`). The link can stop working while the app is open; see "When a clip fails" below |
| `clipSource` | `"transcoder"` \| `"processor"`, optional | Who makes the clip. Sent only with a `clipVideoURL`. **For logs, not for decisions in the app** |

#### Who makes the clip

Since 25 December 2026 the server picks the maker of each clip at the moment
the banner is asked for:

| `clipSource` | Who makes the clip | `clipVideoURL` is |
| --- | --- | --- |
| `transcoder` | The transcoder, where the server has one and it is up | An HLS playlist, SDR, 1080p or the title's own height if that is lower |
| `processor` | The media processor, in every other case | An MP4 file. May run longer than 50 s, because the clip starts on the keyframe before the requested start. The first request for a clip the server has not made yet takes a few seconds (copy) or 20 s or more (encode); after that it is served from the server's cache |

#### When a clip fails

A `transcoder` link stops working when the transcoder goes down. The server
would hand out `processor` links for the same movies, so the TV banner asks
for the banner again when it gives up on a clip (`refreshLinks` in
`TVBanner.tsx`):

- It gives up when the player reports an error, before or during the clip, or
  when the clip is not playable 10 s after it was selected.
- **At most one such request every 30 seconds.** The server trusts its last
  "transcoder is up" answer for up to 30 s, so the first answer can still
  carry the dead links; the next failure after that gets good ones.
- The slides keep rotating meanwhile. The banner does not hold a slide or
  retry the same clip, and a failed request leaves the list as it is.
- A failure is not always a dead link: a clip that is still being made can
  answer `429` or take longer than 10 s. The answer then carries the same
  link, and the clip usually plays the next time round.
- `processor` links keep working after the transcoder returns; the app gets
  `transcoder` links again the next time it asks.
- No cache-busting: the endpoint answers with an `ETag` and `no-cache`, and
  the answer changes when the links do.
- A new list shorter than the current slide's position goes on from the
  first slide.

The phone banner does not play clips and never asks again for this reason.

The app's `BannerItem` type declares the subset it reads: `id`, `title`,
`type`, `backdrop`, `backdropBlurhash`, `logo`, `clipVideoURL`, `clipSource`, and
`metadata.overview` / `genres` / `vote_average` / `release_date` / `trailer_url`.

#### Empty library and errors

- No movies: **200** with an object, not an array:
  `{ "error": "No media found for banner", "status": 404 }`.
  `contentService.getBanner` normalises any non-array body to `[]`.
- Server failure: **500** with `{ "error": "Failed to fetch banner media", "details": "…" }`.

**UI usage:** rotating hero; optional video clip when `clipVideoURL` present; logo + backdrop + overview/genres/rating.
Fetched on mount, on app foreground and, on TV, after a clip fails (at most
once every 30 s). No interval polling.

---

## 9. Screensaver

### `GET /api/authenticated/screensaver`

#### Request

```
?analyzeContrast=true&animationPlacement=true&preferPosition=bottom
```

#### Response (`ScreensaverResponse`)

```ts
{
  _id: string;
  type: "movie" | "tv";
  title: string;
  logo?: string;
  backdrop: string;
  backdropBlurhash?: string;
  network?: {
    name: string;
    logo_url: string;
  };
  contrastAnalysis?: {
    needsAdjustment: boolean;
    recommendedOverlay?: { color: string; opacity: number };
    logoLuminance?: number;
    backdropLuminance?: number;
    contrastRatio?: number;
    logoHasTransparency?: boolean;
    logoTransparencyRatio?: number;
    backdropDominantArea?: "dark" | "light" | "mixed";
    backdropHasContrastingRegions?: boolean;
    regionLuminances?: number[];
    contrastThreshold?: number;
    imageSources?: {
      logo?: "cache" | "remote" | "unknown";
      backdrop?: "cache" | "remote" | "unknown";
    };
  };
  animationPlacement?: {
    verticalPosition: "top" | "center" | "bottom";
    horizontalPosition: "left" | "center" | "right";
    startSide: "left" | "right" | "top" | "bottom";
    animationPath: "linear" | "curved" | "wave" | "diagonal";
    contrastRatios?: Record<string, number>;
    regionLuminances?: Record<string, number>;
    horizontalContrast?: boolean;
    luminanceVariance?: number;
    reason?: string;
  };
}
```

**Caching:** client uses `staleTime: 0` / `gcTime: 0` — always fetch fresh for variety.

---

## 10. Watchlist

Two route families:

- `/api/authenticated/watchlist-content` — read playlists + playlist items  
- `/api/authenticated/watchlist` — status / add / toggle / remove  

---

### 10.1 Playlists metadata

### `GET /api/authenticated/watchlist-content?action=playlists`

| Param | Default |
|---|---|
| `action` | `"playlists"` |
| `includeItemCounts` | `true` |
| `includeDefaultPlaylist` | `true` |
| `visibilityFilter` | optional string |

#### Response

```ts
{
  playlists: Array<{
    id: string;
    name: string;
    description?: string;
    privacy?: "private" | "public" | string;
    isDefault?: boolean;
    hideUnavailable?: boolean;
    itemCounts?: {
      total: number;
      available: number;
      unavailable: number;
      movie?: number;
      tv?: number;
    };
    dateCreated?: string;
    dateUpdated?: string;
  }>;
  defaultPlaylistId?: string;
}
```

---

### 10.2 Playlist content

### `GET /api/authenticated/watchlist-content?action=content`

| Param | Default | Notes |
|---|---|---|
| `action` | `"content"` | |
| `playlistId` | required | |
| `page` | `0` | |
| `limit` | `30` | |
| `mediaType` | optional | `movie` \| `tv` |
| `isTVdevice` | `false` in service default; TV my-list may pass `true` | |
| `includeWatchHistory` | `true` | |
| `includeUnavailable` | optional | my-list often `true` |
| `hideUnavailable` | optional | my-list often `false` |

#### Response

```ts
{
  currentItems: MediaItem[];
  previousItem: MediaItem | null;
  nextItem: MediaItem | null;
  pagination: {
    currentPage: number;
    totalResults: number;
    totalPages: number;
    hasNextPage: boolean;      // preferred by infinite watchlist hook
    hasPreviousPage: boolean;
  };
  playlistInfo: {
    id: string;
    name: string;
    description?: string;
    hideUnavailable?: boolean;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
  };
}
```

---

### 10.3 Status / mutations — `/api/authenticated/watchlist`

#### Status — `GET .../watchlist?action=status`

Query: `tmdbId` and/or `mediaId`, `mediaType`, optional `playlistId`.

```ts
// Response
{ success: boolean; inWatchlist: boolean; item?: Record<string, unknown> }
```

#### Add — `POST .../watchlist?action=add`

```ts
// Body
{
  tmdbId?: number;
  mediaId?: string;
  mediaType: "movie" | "tv";
  title: string;
  playlistId?: string;
}
```

#### Toggle — `POST .../watchlist?action=toggle`

Same body as add.

```ts
// Response
{
  success: boolean;
  action?: "added" | "removed";
  message?: string;
  item?: Record<string, unknown>;
}
```

#### Remove — `DELETE .../watchlist?action=remove`

Query: `tmdbId` / `mediaId`, `mediaType`, optional `playlistId`.

```ts
// Response
{ success: boolean; action?: "added" | "removed"; message?: string; item?: ... }
```

### 10.4 Watchlist items for library titles with no TMDB id

A library title may have no TMDB id. Its watchlist items are keyed on the
library's own id for the title, and its rows carry `tmdbId: null`.

- Name such a title to `status`, `add`, `toggle` and `remove` by `mediaId`
  (the row's or the title's `id`) and `mediaType`. Never derive a TMDB id
  from an `id`: ids are hex strings, and `parseInt("6a4f…", 10)` reads as 6.
- A row whose title has left the library stays on the list with
  `isAvailable: false`, `libraryMissing: true`, `link: null`, the title it
  stored, `thumbnailUrl` set to the stock "not available" image,
  `thumbnailBlurhash` as stored (raw base64, no `data:` prefix), and `id`
  set to the list row's own id. `status`, `toggle` and `remove` accept that
  `id` as `mediaId` within the playlist asked about; `toggle` removes the
  row. `add` refuses it (400, `MISSING_TMDB_ID`).
- `libraryMissing` is absent on every other row.
- A title that is later given a TMDB id has its items moved to the TMDB key
  by the server; its rows then carry the TMDB id like any other.
- A refused write answers `{ success: false, error, message, code }`.
  `message` says what was wrong; `error` is the status text.

This client: with no TMDB id every write sends `mediaId` = the row's `id`
(`useWatchlistToggle`, `useActionSheetConfig`). The mobile details screen
stopped parsing the route id as a TMDB id on 2026-11-14. A `libraryMissing`
row reads "No longer in library" on the TV tile overlay and "No longer in the
library" / "No Longer in Library" in the mobile action sheet, which also drops
"Add to another list...". Server change: `feat/watchlist-library-key` in
`nextjs-stream`, not deployed as of 2026-11-14.

---

## 11. Search

### `POST /api/authenticated/search`

#### Request body

```ts
{
  query: string;                 // matched literally, ignoring case; "" = Recently Added
  page?: number;                 // 0-based; default 0
  limit?: number;                // default 30, max 50
  types?: Array<"movie" | "tv">; // default both; [] or an unknown kind is a 400
  isTVdevice?: boolean;
}
```

#### Response

```ts
{ results: MediaItem[]; total: number; hasNextPage: boolean }
```

Results are ranked best match first: the whole title (leaving out a leading The/A/An), then titles starting with the query as whole words, then titles starting with it, then later words, then anywhere. Within a rank, titles are A-Z. Movies and shows are mixed. Recently Added (empty query) holds at most 100 titles. A query that isn't a string is a 400. Paging, `total`, `hasNextPage` and `types` arrived with the 2026-10-24 server release; an app that sends no `page` gets page 0.

#### How this client calls it

Both search screens fetch through `contentService.searchPage` with `useInfiniteQuery`, keyed on the debounced query and the `types` filter, always with `limit` 30 and `isTVdevice: true`. Page `n` is requested when page `n-1` said `hasNextPage` and the list nears its end: on mobile through `onEndReached` (threshold 0.5), on TV once focus is within 15 posters of the end, with a velocity fallback. Mobile's Movies / TV Shows toggles send `types` and the last one left on cannot be turned off; TV's All / Movies / TV Shows chips are single-select. TV also keeps the empty-query page (Recently added) as a second query, shown under its no-results panel, and holds the previous results on screen (`keepPreviousData`) while the next query loads. The results header shows `total`. Against a server from before that release the response carries only `results`; the service then reports `total = results.length` and `hasNextPage = false`.

Client maps `_id` → `id` if needed. Search UI often maps:

```ts
thumbnailUrl: item.posterURL
backdropUrl: item.backdrop
```

---

## 12. Playback & presence

### 12.1 Update playback

### `POST /api/authenticated/sync/updatePlayback`

#### Headers

- `Authorization: Bearer ...`
- `User-Agent: <device-generated>` (platform-specific string from `generateUserAgent()`)

#### Body (`PlaybackUpdateRequest`)

```ts
{
  videoId: string;           // typically the full video URL string
  playbackTime?: number;     // seconds; present on progress/final, ABSENT on keepalive
  kind?: "progress" | "keepalive" | "final";  // default progress
  sessionId?: string;        // presence session; OMIT on final flush paired with presence/end
  isPaused: boolean;
  mediaMetadata: {
    mediaType: "tv" | "movie";
    mediaId: string;         // the client's best guess; the server discards it and stamps its own resolved id
    showId?: string;         // TV
    seasonNumber?: number;   // TV; 0 is a real season (specials)
    episodeNumber?: number;  // TV
  };
}
```

**Write kinds.** `keepalive` is liveness only: the server MUST NOT write a position or `lastWriter` for it (a paused device would otherwise drag the row back over progress made on another device). `final` marks the exit flush so a mid-session beat and an exit can be told apart. Older builds send neither field; the server treats a paused write whose position equals the session's last presence position as liveness only, which covers them.

#### Client cadence

| State | Behavior |
|---|---|
| Playing | `progress` every ~**30s** of media time, or on a seek of more than 10s |
| Pause | Immediate `progress` with the paused position |
| Paused | `keepalive` every ~**180s**, no position |
| Exit, info, episode switch | `final` flush **without** `sessionId`, then `presence/end`; tracking detached before navigating |
| Background | `progress` (playing — PiP stays alive) or `final` + `presence/end` (paused) |
| Unclean unmount | `final` + `presence/end`, fire-and-forget |
| Resume seek pending | No writes until the seek lands (`isResumePending`) |
| Not started | No position write of any kind (`progress`, pause, exit `final`, unmount `final`) until the title has played **8 s** of media time (`WATCH_START_THRESHOLD_S`, `src/utils/watchStart.ts`), unless the server already holds a row for it: `watchHistory.isWatched`, or `playbackTime > 0` on servers that predate it. Once crossed in a session, a seek back under it keeps writing. `presence/end` still goes out on exit. |

**Start threshold (client, since 2026-10-27).** Both watch screens auto-play as soon as the player is ready, before the first frame is on screen, so an accidental open backed out of while the picture was still loading was already a few seconds in. The exit `final` wrote that position, the server's floor (2 s) let it through, and a title the viewer never watched landed in Continue Watching on every device. The client now holds its own writes as described in the row above.

**Server rule (recommended, not yet implemented).** Ignore a `progress` or `final` write that would **create** a row when `playbackTime` is below the start threshold; keep applying writes to rows that already exist, so a viewer who seeks back to the opening after forty minutes keeps their row. That makes the rule hold for the web app and for builds that predate the client gate. A way to remove a row from watch history is the agreed follow-up for rows that do get created by mistake.

**Resurrection footgun:** If a final `updatePlayback` includes `sessionId` while a concurrent `presence/end` runs, whichever lands last wins. Client deliberately omits `sessionId` on that final pair.

---

### 12.2 End presence

### `POST /api/authenticated/sync/presence/end`

```ts
// Body
{ sessionId: string }
```

Idempotent — safe if session already gone.

---

### 12.3 Validation status

### `POST /api/authenticated/sync/updateValidationStatus`

```ts
// Body
{ videoId: string; isValid: boolean }
```

Used to mark watch-history entries valid/invalid after playback checks.

---

### 12.4 Delivery-tier verdict (proxied direct.json)

### `GET /api/authenticated/media/direct-info?mediaType=&mediaId=&season=&episode=`

The authenticated proxy of jit-transcoder's `GET /stream/{key}/direct.json`
(see `FRONTEND_PLAYBACK_REQUIREMENTS.md` §3). The server resolves the stream
key from the media identity, forwards the verdict, and enriches it with
display fields so all client surfaces share one mapping.

```ts
// Response (DirectPlayInfo — src/data/types/directPlay.types.ts)
{
  hls: {
    offered: boolean;              // Original-over-HLS copy rung exists on ?direct=1
    reason?: string;               // withhold reason when offered=false (open-gop-avc, …,
                                   //   codec-unsupported, unmappable-codec)
    variantIndex?: number;
    codecs?: string;               // RFC 6381, "video,audio" ("avc1.640028" …)
    bandwidth?: number;
    averageBandwidth?: number;
    videoRange?: string;           // "PQ" on HDR10/DV base layers
    supplementalCodecs?: string;   // presence ⇒ Dolby Vision
  };
  file: {
    available: boolean;            // GET /stream/{key}/file serves original bytes
    sizeBytes?: number;
    container?: string;
    videoCodec?: string;           // ffprobe name ("av1", "h264", "hevc")
    // Exact source facts (jit-transcoder, live 2026-10-14) — what the app
    // asks the device's decoder about before offering a pinned tier:
    videoCodecs?: string;          // RFC 6381 string of the video stream
                                   //   ("av01.0.12M.10"); ONE string despite the name
    width?: number;
    height?: number;
    frameRate?: number;            // 23.976
    bitDepth?: number;             // 8 | 10
  };
  badgeLabel?: string;             // enriched: "Original (Dolby Vision)" | "Original (HDR10)" | "Original"
  reasonCopy?: string;             // enriched: user copy for `reason`
}
```

Withhold reasons and the app's fallback copy (the enriched `reasonCopy` wins
when present; `src/utils/qualityTiers.ts` `reasonToUserCopy`):

| `hls.reason` | Meaning | App copy |
|---|---|---|
| `open-gop-avc` | Recovery-point random access | "This file's format can't stream reliably without processing. Playing in high-quality transcode." |
| `segment-floor`, `segment-budget` | Keyframe spacing / segment count outside limits | "This file's structure exceeds streaming limits." |
| `unscannable` | Probe failed | "The original stream couldn't be analyzed." |
| `ineligible-source`, `unmappable-codec` | Structural refusal / no codec string | "This format can't be streamed unmodified." |
| `codec-unsupported` | The copy rung does not handle this codec (AV1 today). Split out of `ineligible-source` 2026-10-14 | "This file's video codec can't be streamed unmodified." |
| `poisoned` | Disabled after a playback fault | "Original streaming was disabled for this title after a playback fault." |
| `disabled` / absent | Feature off / pre-deploy server | (no Original row) |

**Device-side codec gate (app, Android).** The server never rules on a codec
name; the app asks the device's decoder about the exact format and withholds
only on its answer. From `file.videoCodecs` (fallback `file.videoCodec`),
`file.width`, `file.height` and `file.frameRate` the app builds the raw
file's format, and from `hls.codecs` the Original rung's (same size and
rate), then asks the patched expo-video probe (`isVideoFormatSupported`,
media3's own `MediaCodecInfo.isFormatSupported`) or, on an unpatched
runtime, react-native-video's MIME + size check. `unsupported` (no decoder
at all — media3 would play audio over a black screen) and `exceeds` (a
decoder, but not for this profile, size or rate) grey the Direct Play and
Original rows with "This device can't decode AV1 10-bit video at
3840×2160."; `hardware`, `software` and `unknown` do not. Apple platforms
are never gated (the probe cannot be asked). Audio is never pre-judged:
DTS/TrueHD/E-AC-3 play through HDMI passthrough, which only the sink knows.

Client behavior (both watch screens, `useDirectPlayInfo`):

- Fetched at **playback-open only** — never from browse/info surfaces, because
  the first request for an eligible title triggers the server's one-time
  keyframe derivation (seconds on MP4, minutes on a huge un-indexed MKV).
- `season`/`episode` are sent for shows — the verdict is per playable file.
- `404` (pre-deploy server, or feature off) is treated as
  `{ hls: { offered: false }, file: { available: false } }`: the quality menu
  simply lacks Original and nothing else regresses.
- Timeouts/5xx are treated as "no verdict yet"; the client re-queries at a
  generous interval while the watch screen stays open.
- The proxy SHOULD use a long upstream timeout (derivation), cache in line
  with the transcoder's memoization, and send `Cache-Control: no-store` like
  the media routes.

Related client source policy (app-local, not server contract; the
authoritative statement is `FRONTEND_PLAYBACK_REQUIREMENTS.md` §11.1 and
`src/utils/qualityTiers.ts`): on every native platform **Auto** (default) is
the `?direct=1` master (on Android the bare master when the Original rung is
Dolby Vision and the device cannot show it, §11.1 item 10), **Original** is
the `?direct=only` master, **Direct
Play** (Android only) is `/stream/{key}/file` when `file.available` and the
device does not veto it, and **Transcoded only** is the bare master.
Heartbeat `videoId` stays the canonical un-suffixed `videoURL` (quirk #8).

A **504** with `Retry-After` means the verdict is still being derived, never
"nothing offered": the client keeps polling on that interval for as long as
the watch screen is open, without counting it as a failure.

---

#### 12.4.1 Audio surfaces and index facts (jit-transcoder commit e84afb9, not yet deployed)

Additive fields on the same verdict. Nothing existing changed shape; production currently
runs a server build that predates all of them, so clients treat every one as optional.

| Field | Meaning | Native-app use |
|---|---|---|
| `file.audioTracks[]` | Every audio track the container holds: `index` (ffmpeg `0:a:{n}`), `codec`, `channels`, `language` (BCP-47 or null), `title`, `default`, `descriptive` (commentary / audio description, from dispositions or the four title keywords) | Joined into audio ranking on the raw-file tier: a track the server marks `descriptive` ranks below every main mix even when its title carries no keyword |
| `original.audio[]` | The renditions an Original master carries: `groupId` (`aud-aac`, `aud-ec3`, `aud-ac3`), `language`, `channels`, `codecs`, `bitrate`, `default`, `sourceTrack` (joins to `file.audioTracks[].index`) | Not consumed yet; would let the audio menu render without fetching the master |
| `file.dvProfile` | The source's Dolby Vision profile (5, 7, 8) or null. Not `hls.supplementalCodecs`, which is what the server signals and reads null for a profile-7 source | Device-side veto on Android against the decoder's advertised profiles (native probe); profile 7 is withheld even before the probe answers |
| `file.audioCodecs`, `file.moovBytes`, `file.sampleCount`, `file.indexClass` | Raw-file index facts. Matroska reports `moovBytes: null`, `sampleCount: null`, `indexClass: "not-applicable"` (no whole-file sample table) | MP4-family files with `sampleCount` above 10 M are withheld from the raw-file tier on Android (ExoPlayer's sample table ≈ 24 bytes/sample on a 512 MB heap); without a count, TrueHD in MP4 is withheld. `indexClass` values are not yet documented and are not consulted |

`GET /stream/{key}/master.m3u8?direct=only` (jit-transcoder commit c35deea, same deploy) lists
the Original copy rung and nothing transcoded — one `EXT-X-STREAM-INF` per audio group, all the
same URI, each `STABLE-VARIANT-ID="original"`; the audio groups are exactly `original.audio`.
The native app's **Original** tier is this master, requested only when `hls.offered` is true
and the verdict carries the `original` block (same-deploy marker). A 404 carries
`{"error": "original not available for this source: <reason>"}` and the app descends at once,
never retrying the URL. One further correction in that deploy: a source whose codec string
cannot be expressed now reports `offered: false, reason: "unmappable-codec"` (treated like
`ineligible-source`) instead of `offered: true` with a null `variantIndex`.

Still open with the transcoder side: the `indexClass` enum and its thresholds.

#### 12.4.2 Range-filtered masters and `streamFeatures` (live 2026-10-14)

The transcoder advertises `master-video-range-filter-v1` in its
`/health.features`; the flat `/api/authenticated/media` response relays that
list verbatim as `streamFeatures: string[]` whenever `playbackSource` is
`"jit"` (the `isTVdevice=true` shapes do not carry it; the player only reads
the flat shape). With it, a master can be filtered to one dynamic range:

- `GET /stream/{key}/master.m3u8?range=pq` → only the PQ (HDR10 / DV base
  layer) variants; `?range=sdr` → only the SDR ones. `range` is written
  BEFORE `direct` (`…?range=sdr&direct=1`), lowercase, once.
- **406** `range_unavailable` when the filter leaves nothing (a sub-4K HDR
  source has no PQ transcode rungs; a Dolby Vision profile 5 source has no
  PQ base); **400** `invalid_range` for an empty, unknown, uppercase or
  repeated value; **400** `range_with_original` for `direct=only` + `range`.
  All are answered before the source is probed. A refusal is a negotiation
  answer, never retried on the same URL.
- The pinned tiers (`?direct=only`, `/file`) never carry `range`.

Client rule (`src/utils/videoRange.ts` `resolveVideoRange`, Android /
Android TV only in this pass — Apple keeps the mixed master): no `range`
unless `streamFeatures` lists the feature and the device's "HDR and 4K
Auto" preference is on; `sdr` for a non-PQ source (`mediaQuality.
transferCharacteristics` is not `PQ` / `SMPTE 2084`) or a PQ source below
4K-class (`dimensions` width ≥ 3600, height ≥ 2160 or ≥ 6.5 Mpx); `pq` for
a 4K-class PQ source on an HDR10-capable display (`getDisplayHdrTypes`);
`sdr` on an SDR display; no `range` when the display cannot be asked (an
unpatched runtime), so HDR viewers keep the PQ rungs of the mixed master.
On a refusal the app re-opens the same tier at position one step down,
`pq → sdr → none` (`useQualityTier.downgradeRange`), and only descends a
tier when nothing is left to ask for.

Why the app wants it: media3's track selector never adapts across video
MIME types by default, so on the mixed master the lone HEVC 2160 rung is
unreachable under Auto (the AVC rungs win on count). The app enables
mixed-codec adaptation (`allowMixedCodecAdaptation` on the expo-video source,
patched) ONLY on an `sdr`-filtered master, where every rung shares one
dynamic range; never on `pq` (it can carry a Dolby Vision rung with its
own MIME type) and never on the unfiltered master.

## 13. Player support assets

### 13.1 Subtitles

### `GET /api/authenticated/subtitles`

| Param | Notes |
|---|---|
| `name` | Original title |
| `language` | Label key, e.g. `"English"` or `"English - Auto Generated"` |
| `type` | `movie` \| `tv` |
| `season` | TV required |
| `episode` | TV required |
| `auto` | `true` engages auto-caption pathway |
| `_t` | optional cache-bust timestamp |

**Responses (auto path):**

| Status | Body | Meaning |
|---|---|---|
| `200` | `text/vtt` | Ready — render cues |
| `202` | JSON job stub | Generating — poll job |
| `401` / `429` / `503` / `5xx` | JSON error | See auto-captions doc |

Full auto-caption state machine: [`auto-captions-client-architecture.md`](./auto-captions-client-architecture.md).

Job poll (referenced by that doc):

```
GET /api/authenticated/captions/jobs/:jobId?serverId=<optional>
```

---

### 13.2 Thumbnails

### `GET /api/authenticated/thumbnails`

Query: `name`, `type`, `season?`, `episode?`  
Response: loosely typed (`Record<string, unknown>`) — sprite / VTT style payload for scrub previews.

---

### 13.3 Chapters

### `GET /api/authenticated/chapter`

Query: `name`, `type`, `season?`, `episode?`  
Response: loosely typed chapter markers.

---

### 13.4 Episode picker

### `GET /api/authenticated/episode-picker?title=<show>&season=<n>`

Response typed as open object (`EpisodePickerResponse`). Prefer `/media` with `isTVdevice=true` for structured episode lists in this app.

---

## 14. Server health probe

### `GET /api/status`

**Unauthenticated.** A Mongo ping: `200` when the database answers, `503` when
it does not. This is the only liveness check the app makes; it does **not**
call `/api/authenticated/system-status` (that route needs a session, fans out
to every file server per request, and is the admin dashboard's concern).

#### Response

```ts
// 200
{ ok: true; status: string; db: { statusText: "Up"; details: string } }
// 503
{ ok: false; error: string; db: { statusText: "Down"; details: string } }
```

The client reads only the status code.

#### When the client calls it

`src/stores/serverHealthStore.ts` owns this. A request that gets no response
or a 5xx makes the server a *suspect*; one probe goes out 1 s later. If it
fails, a second goes out 3 s after that; two failures in a row show the TV
banner ("Can't reach the server"), after which the probe repeats every 10 s.
A `503` shows a separate "database isn't responding" notice **only when its
body is `/api/status`'s own JSON** (`ok: false`, `db.statusText: "Down"`).
Any other 503 is a failed probe like any other: when the app container is
stopped, Caddy serves its outage page as a 503 on purpose (Cloudflare passes
an origin 503 through but replaces 502 and 504 with its own page), and that
must read as "can't reach the server", not as a database problem. Any
successful response from any endpoint, including the session poll, clears
everything at once. While the device reports itself offline nothing is probed and nothing
is blamed on the server.

Request details: `cache: "no-store"`, `credentials: "omit"`, an 8 s abort,
and a unique `?_=<timestamp>` query: until server commit `0fe6d6a` ships,
the route sends no `Cache-Control`, and NSURLCache on tvOS would otherwise
keep answering an old `200` for the length of an outage. Nothing is sent
while signed out.

Server side, merged 2026-10-10 as commit `0fe6d6a` (not live until the
production image is rebuilt): the route sends `Cache-Control: no-store`;
`db.details` is a fixed phrase ("MongoDB is not responding"), never the
driver's error text; and the ping is capped at 2 s, so a dead or saturated
Mongo returns `503` within about 2 s, well inside the client's 8 s abort.
Response shapes are unchanged.

For the record, since the old client code expected otherwise:
`/api/authenticated/system-status` reports `overall.level` and
`servers[].level` from `normal | elevated | heavy | critical | unknown`,
never `warning` or `error`.

---

## 15. Counts & calendar

### `GET /api/authenticated/count`

Optional `?type=recentlyWatched`.

```ts
// Default-ish
{
  moviesCount?: number;
  tvShowsCount?: number;
  total?: number;
  movieHours?: number;
  tvHours?: number;
  totalHours?: number;
}

// type=recentlyWatched
{
  hasWatchHistory?: boolean;
  count?: number;
}
```

### `GET /api/authenticated/calendar/sonarr`  
### `GET /api/authenticated/calendar/radarr`

Response: **iCal string** (`text` / string body).

---

## 16. Endpoint inventory

### Used by this client (primary)

| Method | Path | Role |
|---|---|---|
| POST | `/api/auth/device/code` | Device login start |
| POST | `/api/auth/device/token` | Device login poll |
| GET | `/api/auth/get-session` | Session / user |
| POST | `/api/auth/sign-out` | Logout |
| GET | `/api/authenticated/horizontal-list` | Browse rows / grids |
| GET | `/api/authenticated/genres` | Genre list + content |
| GET | `/api/authenticated/media` | Detail + player |
| GET | `/api/authenticated/media/direct-info` | Delivery-tier verdict (proxied direct.json, §12.4) |
| POST | `/api/authenticated/media` | Legacy detail |
| GET | `/api/authenticated/banner` | Home banner |
| GET | `/api/authenticated/screensaver` | TV idle |
| GET | `/api/authenticated/watchlist-content` | Playlists + items |
| GET/POST/DELETE | `/api/authenticated/watchlist` | Status / mutate |
| POST | `/api/authenticated/search` | Search |
| POST | `/api/authenticated/sync/updatePlayback` | Progress + presence heartbeat |
| POST | `/api/authenticated/sync/presence/end` | End presence |
| POST | `/api/authenticated/sync/updateValidationStatus` | Validate history entry |
| GET | `/api/authenticated/subtitles` | Captions / auto |
| GET | `/api/authenticated/thumbnails` | Scrub sprites |
| GET | `/api/authenticated/chapter` | Chapters |
| GET | `/api/authenticated/episode-picker` | Legacy picker |
| GET | `/api/authenticated/count` | Library stats |
| GET | `/api/authenticated/calendar/:endpoint` | iCal |
| GET | `/api/status` | Server health probe (unauthenticated, §14) |

### Declared but secondary / admin

Defined in `API_ENDPOINTS` for completeness unless noted; not primary browse UI:

- Change stamps: `GET /api/authenticated/changes` (§19). Live since 2026-10-23; not called by this client yet, and not in `API_ENDPOINTS`.
- Notifications: `/api/authenticated/notifications`, `.../mark-read`, `.../dismiss` (keys exist; no UI yet). Server behaviour to design against, from the frontend's checkpoint-B hand-off (2026-10-17):
  - A sync run with more than 5 new titles sends one digest instead of per-title notices: `type: 'new_content'`, `subtype: 'new_content_digest'`, `actionUrl: '/list'`, `data.contentType: 'digest'`, `data.movieCount` / `episodeCount` / `showCount`, `data.items` (at most 24, movies first then shows, each sorted by title: `kind` `movie`|`show`, `title` for display, `originalTitle` to navigate on, `posterURL` or null, `newEpisodes` on shows) and `data.moreCount` for the titles left out (show as "+N more"). Build the app route from `kind` + `originalTitle`; `href` is the web app's path. Until a digest view exists, show it like any notification (title, message).
  - Other new-content notices keep their shape: up to 5 movies per notice, one notice per show. Their movie links are `/list/movie/<originalTitle>`; the old `/list/movies/...` returned 404.
  - Retention: a read notification is deleted 30 days after `readAt` (set by `mark-read`); an unread new-content notice or digest 90 days after it was sent; any other unread notification never. A list can shrink between refreshes, so never assume a notification still exists.
  - New-content notices go only to approved accounts without limited access; a title is announced once, when it first becomes visible after the deploy. Details: `NOTIFICATION_FRAMEWORK_DESIGN.md` in the frontend repo.
- Admin: `/api/authenticated/admin/*` (media, users, radarr, sonarr, sabnzbd, tdarr, servers, sync, wipe-db, etc.)

---

## 17. Known client quirks

Document these so backend changes don’t “fix” the app unexpectedly.

1. **`useInfiniteContentList` always sends `isTVdevice=true`** and always sends `includeWatchHistory` (the caller's value, else `true` for `recentlyWatched` and `false` otherwise). Continue Watching cards draw a resume bar from `watchHistory` when the row also carries `duration` (ms) or `progressPercent`.

2. **`contentService.getContentList` / non-infinite `useContentList`** only send `type, sort, sortOrder, page, limit` — no device/history flags.

3. **Pagination depends on `nextItem`**, not only page size. Last page must set `nextItem: null`.

4. **Dual image keys** — always support `posterURL`/`thumbnailUrl` and `backdrop`/`backdropUrl` fallbacks.

5. **Search `_id` vs `id`** — client normalizes, but prefer `id`.

6. **Banner `clipVideoURL`** only requested via `isTVdevice=true`.

7. **Duration is milliseconds** for movies and episodes alike; the client divides by 1000 everywhere. Keep server units stable.

8. **`videoId` in playback updates is the stream URL string**, not necessarily the media document id. `mediaMetadata.mediaId` is the client's guess at the catalog id; the server discards it and stamps its own resolved `mid:`. **Delivery-tiers amendment:** the client always sends the *canonical* master URL — `videoURL` exactly as the media payload delivered it, with any tier surgery reversed (`?direct=1` stripped, a `/file` path mapped back to `master.m3u8`; see `src/utils/streamUrls.ts` `canonicalVideoId()`). The server hashes the pathname and folds every `/stream/<key>/…` tail itself, so this keeps stored ids tidy rather than preventing a split.

9. **Presence finalization** omits `sessionId` on the last progress write when paired with `presence/end`.

10. **Auth Origin header** — RN clients send `Origin: <server origin>` and `credentials: omit` for better-auth CSRF compatibility.

---

## 18. Field usage matrix (`MediaItem`)

| Field | Required for basic card | Progress / resume | Nav / deep link | Watchlist | Notes |
|---|---|---|---|---|---|
| `id` | ✅ | | ✅ | | |
| `title` | ✅ | | | ✅ (write body) | |
| `type` | ✅ | | ✅ | ✅ | |
| `posterURL` or `thumbnailUrl` | ✅ | | | | one required |
| `posterBlurhash` / `thumbnailBlurhash` | nice | | | | |
| `backdrop` or `backdropUrl` | nice | | focus transitions | | |
| `backdropBlurhash` | nice | | | | |
| `link` | ✅ for playable | | availability | | empty ⇒ unavailable |
| `hdr` | nice | | | | subtitle chrome |
| `logo` | nice | | | | |
| `tmdbId` | | | | ✅ status/toggle | `null` for a library title with no TMDB id; the client sends `mediaId` instead (§10.4) |
| `seasonNumber` / `episodeNumber` | recently watched | | ✅ | | |
| `watchHistory` | | ✅ | | | when flag/default on |
| `duration` | | ✅ | | | ms; the resume bar needs it with `watchHistory` (§17 #1, #7) |
| `isAvailable` / coming soon | nice | | | | |
| `libraryMissing` | | | | label | watchlist rows only; the title has left the library (§10.4) |
| `isTrailer` | nice | | | | badge |
| `metadata` | | | | fallback for `tmdbId` | `tmdbId` / `tmdb_id` fallback only; row items carry the fixed list in §2.2 |
| `lastWatchedDate` | typed | | | | |

---

## 19. Change stamps

### `GET /api/authenticated/changes`

Live since the 2026-10-23 server release (nextjs-stream main `6cffde8`, image
`membersolo/nextjs-stream:2026.10.23`). **This client does not call it yet.**

One request returns an opaque stamp per list. Repeat a list request only when
its stamp differs from the one seen when that list was last loaded. A poll costs
the session check plus memory reads (11–17 ms measured over the internet); no
list is built. Bearer auth like every `/api/authenticated` route;
`Cache-Control: no-store`.

```json
{
  "horizontal-list": {
    "recentlyWatched": "e5bd73cc.4.12", "recentlyAdded": "e5bd73cc.12", "movie": "e5bd73cc.12",
    "tv": "e5bd73cc.12", "all": "e5bd73cc.12", "recommendations": "e5bd73cc.4.12", "playlist": "e5bd73cc.3.12"
  },
  "watchlist-content": "e5bd73cc.3.12",
  "banner": "e5bd73cc.12",
  "home-rows": "e5bd73cc.1.3"
}
```

| Stamp | Moves when |
|---|---|
| `horizontal-list.recentlyWatched`, `.recommendations` | your own playback writes (every `updatePlayback`, cast playback, a validation flip), or the library |
| `horizontal-list.recentlyAdded`, `.movie`, `.tv`, `.all`, `banner` | the library: a sync that changed titles, an admin media edit, a wipe |
| `horizontal-list.playlist`, `watchlist-content` | any playlist or watchlist write by anyone (add, remove, toggle, move, share, sort, reorder, delete, Coming Soon), or the library |
| `home-rows` | your home-row settings, or any playlist write |

- **Compare stamps for equality only;** their contents mean nothing.
- **One `playlist` stamp covers every playlist row,** and one `watchlist-content` stamp covers every playlist page.
- **A row fetched with `includeWatchHistory=true` also changes with your playback,** so follow `recentlyWatched` as well as its own stamp.
- **Every stamp changes when the server restarts.** Expect one refetch of everything then.
- **When the library stamp moves, the server has already expired its cached list windows,** so the refetch returns the new rows, never a stale copy.
- **Conditional requests still apply.** `horizontal-list` and `banner` answer `If-None-Match` with 304, so a refetch of an unchanged list sends no body.

#### Where this client would use it (not adopted yet)

My List polls `watchlist-content` today: TV every 15 s
(`MyListPageContent.tsx`), mobile every 5 s (`my-list.tsx`), both with
`refetchIntervalInBackground: true`, so the polls go on while the app is in the
background. `watchlist-content` sends no ETag, so each poll builds and sends the
whole page. The server team's suggested replacement, which is how the desktop
web app already works (one `/changes` poll every 4 s while its home screen is
visible, rows refetched only when their stamp moved, nothing while minimized):

1. Poll `/changes` at the same interval while My List is on screen.
2. Refetch the playlist pages only when `watchlist-content` differs from the stamp seen at the last load.
3. Stop polling while the app is in the background.

---

## Appendix A — Minimal backend checklist for this client

- [ ] Bearer auth on `/api/authenticated/*`
- [ ] Device auth endpoints for login
- [ ] `horizontal-list` with `type/sort/sortOrder/page/limit` + `nextItem` pagination
- [ ] `isTVdevice` changes `/media` and `/banner` shapes
- [ ] `includeWatchHistory` attaches `WatchHistory` where requested
- [ ] Dual poster/backdrop keys (or reliable single key per pair)
- [ ] Genres list + content actions
- [ ] Watchlist content + status/toggle
- [ ] Search POST `{ query, page?, limit?, types?, isTVdevice? }` → `{ results, total, hasNextPage }`
- [ ] `updatePlayback` + `presence/end` contract
- [ ] `updatePlayback` does not create a watch-history row below the start threshold (§12.1; recommended)
- [ ] Media payload includes `videoURL` / episode `videoURL` and optional `captionURLs`
- [ ] Subtitles endpoint (incl. auto 200/202 behavior)

---

## Appendix B — TypeScript source map

| Concern | File |
|---|---|
| Paths | `src/data/api/endpoints.ts` |
| Content types | `src/data/types/content.types.ts` |
| Auth types | `src/data/types/auth.types.ts` |
| Server health probe | `src/stores/serverHealthStore.ts` |
| HTTP service | `src/data/services/contentService.ts` |
| React Query hooks | `src/data/hooks/queries/useContentQueries.ts` |
| Infinite lists | `src/data/hooks/queries/useInfiniteContentQueries.ts` |
| Legacy/state hooks | `src/data/hooks/useContent.ts` |
| Axios / auth interceptors | `src/data/api/axiosClient.ts`, `enhancedClient.ts` |
| Presence heartbeats | `src/hooks/usePlaybackPresenceTracking.ts` |
| Resume apply | `src/hooks/useWatchHistoryApplication.ts` |

---

*Generated from the `nextjs-stream-tv-mobile` client codebase. Update this doc when request params or consumed response fields change.*
