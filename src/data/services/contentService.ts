/**
 * Content service for handling all content-related API operations
 */
import { API_ENDPOINTS, buildQueryParams } from "@/src/data/api/endpoints";
import { enhancedApiClient } from "@/src/data/api/enhancedClient";
import {
  ContentListResponse,
  HorizontalListParams,
  EpisodePickerResponse,
  EpisodePickerParams,
  MediaDetailsResponse,
  MediaParams,
  MediaCountResponse,
  SubtitlesParams,
  ThumbnailsParams,
  ChapterParams,
  BannerResponse,
  ScreensaverResponse,
  SyncValidationUpdateRequest,
  TVDeviceMediaResponse,
  GenresListResponse,
  GenresListParams,
  GenresContentResponse,
  GenresContentParams,
  WatchlistPlaylistsResponse,
  WatchlistPlaylistsParams,
  WatchlistContentResponse,
  WatchlistContentParams,
  WatchlistWritePayload,
  WatchlistWriteResponse,
  WatchlistStatusParams,
  WatchlistStatusResponse,
  MediaItem,
  SearchPage,
  CreditsAvailability,
  CreditsCatalog,
} from "@/src/data/types/content.types";
import {
  DirectPlayInfo,
  DirectPlayInfoParams,
} from "@/src/data/types/directPlay.types";
import type { CastRequest } from "@/src/utils/cast";
import { generateUserAgent } from "@/src/utils/deviceInfo";

// Media details responses carry the playback videoURL, which the server can
// rotate at any time. The native HTTP stack (NSURLCache on iOS/tvOS) may
// otherwise serve a stale cached copy of these GETs, so playback would start
// from an outdated URL. The server also sends `Cache-Control: no-store` on
// these routes; this is the client-side half of that contract.
const NO_CACHE_HEADERS = {
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
};

// Environment-controlled debug logging for horizontal list fetches
const HORIZONTAL_LIST_DEBUG_ENABLED =
  process.env.EXPO_PUBLIC_HORIZONTAL_LIST_DEBUG === "true";
const WATCHLIST_DEBUG_ENABLED = __DEV__;

/**
 * Debug logger for horizontal list requests
 */
function logHorizontalListRequest(
  source: string,
  endpoint: string,
  queryParams: string,
  params: unknown,
) {
  if (!HORIZONTAL_LIST_DEBUG_ENABLED) return;

  const baseURL = enhancedApiClient.getBaseUrl();
  const fullURL = `${baseURL}${endpoint}${queryParams}`;

  console.log(`[${source}] Horizontal List Request:`, {
    baseURL,
    endpoint,
    queryParams,
    fullURL,
    requestParams: params,
    timestamp: new Date().toISOString(),
  });
}

// Types for playback tracking
/**
 * What a playback update means, so the server can tell them apart:
 * - `progress` (default when omitted): a real position write.
 * - `keepalive`: the paused "still here" ping. Carries NO `playbackTime` —
 *   a paused device must never drag the row back over progress another
 *   device made in the meantime. Presence liveness only.
 * - `final`: the exit flush. Sent without a `sessionId` (see below).
 */
export type PlaybackUpdateKind = "progress" | "keepalive" | "final";

export interface PlaybackUpdateRequest {
  videoId: string;
  // Seconds. Required for `progress` and `final`; omitted on `keepalive`.
  playbackTime?: number;
  kind?: PlaybackUpdateKind;
  // Optional: omitting this skips the presence write for this call (WatchHistory
  // still updates normally). Deliberately omitted on any "final position" update
  // that's paired with an endPlaybackPresence() call for the same session, since
  // the presence upsert has no awareness of a concurrent presence/end delete and
  // whichever request lands last on the server wins.
  sessionId?: string;
  isPaused: boolean;
  mediaMetadata: {
    mediaType: "tv" | "movie";
    mediaId: string;
    showId?: string;
    seasonNumber?: number;
    episodeNumber?: number;
  };
}

export const contentService = {
  /**
   * Fetch a horizontal content list
   */
  getContentList: async (
    params: HorizontalListParams = {},
  ): Promise<ContentListResponse> => {
    const {
      type = "all",
      sort = "id",
      sortOrder = "desc",
      page = 0,
      limit = 30,
    } = params;

    const requestParams = { type, sort, sortOrder, page, limit };
    const queryParams = buildQueryParams(requestParams);

    // Debug logging for horizontal list fetch
    logHorizontalListRequest(
      "contentService.getContentList",
      API_ENDPOINTS.CONTENT.HORIZONTAL_LIST,
      queryParams,
      requestParams,
    );

    // Use regular get method - React Query will handle caching
    return enhancedApiClient.get<ContentListResponse>(
      `${API_ENDPOINTS.CONTENT.HORIZONTAL_LIST}${queryParams}`,
    );
  },

  /**
   * Fetch episode picker data for a specific show and season
   */
  getEpisodePicker: async (
    params: EpisodePickerParams,
  ): Promise<EpisodePickerResponse> => {
    const { title, season } = params;

    const queryParams = buildQueryParams({ title, season });

    // Use regular get method - React Query will handle caching
    return enhancedApiClient.get<EpisodePickerResponse>(
      `${API_ENDPOINTS.CONTENT.EPISODE_PICKER}${queryParams}`,
    );
  },

  /**
   * Get content counts and durations
   */
  getContentCounts: async (
    type?: "recentlyWatched",
  ): Promise<MediaCountResponse> => {
    const queryParams = type ? buildQueryParams({ type }) : "";

    return enhancedApiClient.get<MediaCountResponse>(
      `${API_ENDPOINTS.CONTENT.COUNT}${queryParams}`,
    );
  },

  /**
   * Fetch media details
   */
  getMediaDetails: async (
    params: MediaParams,
  ): Promise<MediaDetailsResponse> => {
    const {
      mediaType,
      mediaTitle,
      mediaId,
      season,
      episode,
      card,
      isTVdevice,
      includeWatchHistory,
    } = params;

    const queryParams = buildQueryParams({
      mediaType,
      mediaTitle,
      mediaId,
      season,
      episode,
      card,
      isTVdevice,
      includeWatchHistory,
    });

    // Use regular get method - React Query will handle caching
    return enhancedApiClient.get<MediaDetailsResponse>(
      `${API_ENDPOINTS.CONTENT.MEDIA}${queryParams}`,
      { headers: NO_CACHE_HEADERS },
    );
  },

  /**
   * Fetch the delivery-tier verdict for a playable item. The server proxies
   * jit-transcoder's `direct.json` (with auth) and enriches it with display
   * fields. The first call for a title can block on upstream keyframe
   * derivation — callers must treat a timeout as "no verdict yet", not an
   * error surface.
   */
  getDirectPlayInfo: async (
    params: DirectPlayInfoParams,
  ): Promise<DirectPlayInfo> => {
    const { mediaType, mediaId, season, episode } = params;

    const queryParams = buildQueryParams({
      mediaType,
      mediaId,
      season,
      episode,
    });

    return enhancedApiClient.get<DirectPlayInfo>(
      `${API_ENDPOINTS.CONTENT.DIRECT_INFO}${queryParams}`,
      {
        headers: NO_CACHE_HEADERS,
        // 504 = "derivation pending, Retry-After: N". The hook polls on that
        // schedule; the transport must not retry it or trip the breaker.
        expectedStatuses: [504],
      },
    );
  },

  /**
   * One page of one group of a title's cast, from `offset` in the list
   * `/media` cut its first people from (contract §7.3). The body is returned
   * as it arrived; `parseCastPage` reads it. A 404 is a server without the
   * route, or a title this viewer may not see: a normal outcome, with no
   * transport retry and no health report.
   */
  getCastPage: async (
    params: CastRequest & {
      group: "cast" | "guestStars";
      offset: number;
      limit: number;
    },
    signal?: AbortSignal,
  ): Promise<unknown> => {
    const { mediaType, mediaId, season, episode, group, offset, limit } =
      params;

    const queryParams = buildQueryParams({
      mediaType,
      mediaId,
      season,
      episode,
      group,
      offset,
      limit,
    });

    return enhancedApiClient.get<unknown>(
      `${API_ENDPOINTS.CONTENT.MEDIA_CAST}${queryParams}`,
      { expectedStatuses: [404], signal },
    );
  },

  /**
   * Fetch enhanced media details for TV devices
   */
  getTVMediaDetails: async (
    params: Omit<MediaParams, "isTVdevice">,
  ): Promise<TVDeviceMediaResponse> => {
    const {
      mediaType,
      mediaTitle,
      mediaId,
      season,
      episode,
      card,
      includeWatchHistory,
    } = params;

    const queryParams = buildQueryParams({
      mediaType,
      mediaTitle,
      mediaId,
      season,
      episode,
      card,
      isTVdevice: true,
      includeWatchHistory,
    });

    console.log(":::::", `${API_ENDPOINTS.CONTENT.MEDIA}${queryParams}`);

    // Use regular get method - React Query will handle caching
    return enhancedApiClient.get<TVDeviceMediaResponse>(
      `${API_ENDPOINTS.CONTENT.MEDIA}${queryParams}`,
      { headers: NO_CACHE_HEADERS },
    );
  },

  /**
   * Fetch root show data to get available seasons (TV shows only)
   */
  getRootShowData: async (
    mediaId: string,
    mediaType: "tv",
  ): Promise<TVDeviceMediaResponse> => {
    const queryParams = buildQueryParams({
      mediaType,
      mediaId,
      isTVdevice: true,
    });

    return enhancedApiClient.get<TVDeviceMediaResponse>(
      `${API_ENDPOINTS.CONTENT.MEDIA}${queryParams}`,
      { headers: NO_CACHE_HEADERS },
    );
  },

  /**
   * Post media details (alternative method)
   */
  postMediaDetails: async (
    data: Pick<MediaParams, "mediaType" | "mediaTitle">,
  ): Promise<MediaDetailsResponse> => {
    return enhancedApiClient.post<MediaDetailsResponse>(
      API_ENDPOINTS.CONTENT.MEDIA,
      data,
    );
  },

  /**
   * Fetch subtitle data
   */
  getSubtitles: async (
    params: SubtitlesParams,
  ): Promise<Record<string, unknown>> => {
    const { name, language, type, season, episode } = params;

    const queryParams = buildQueryParams({
      name,
      language,
      type,
      season,
      episode,
    });

    return enhancedApiClient.get(
      `${API_ENDPOINTS.CONTENT.SUBTITLES}${queryParams}`,
    );
  },

  /**
   * Fetch thumbnail sprite sheet VTT files
   */
  getThumbnails: async (
    params: ThumbnailsParams,
  ): Promise<Record<string, unknown>> => {
    const { name, type, season, episode } = params;

    const queryParams = buildQueryParams({
      name,
      type,
      season,
      episode,
    });

    return enhancedApiClient.get(
      `${API_ENDPOINTS.CONTENT.THUMBNAILS}${queryParams}`,
    );
  },

  /**
   * Fetch chapter data
   */
  getChapters: async (
    params: ChapterParams,
  ): Promise<Record<string, unknown>> => {
    const { name, type, season, episode } = params;

    const queryParams = buildQueryParams({
      name,
      type,
      season,
      episode,
    });

    return enhancedApiClient.get(
      `${API_ENDPOINTS.CONTENT.CHAPTER}${queryParams}`,
    );
  },

  /**
   * Whether there are any credits to show (CREDITS_SIDECAR.md §7). Cheap:
   * the server already applies every rule, so the app never downloads the
   * catalog or scans titles to decide. A 404 is a server without the feature
   * and is a normal outcome here: no transport retry, no health report.
   */
  getCreditsAvailability: async (): Promise<CreditsAvailability> => {
    return enhancedApiClient.get<CreditsAvailability>(
      API_ENDPOINTS.CONTENT.CREDITS_AVAILABILITY,
      { expectedStatuses: [404] },
    );
  },

  /**
   * The credits page: the library's own credits plus the list of credited
   * titles this user may see. Titles are an index to navigate, not credits.
   */
  getCreditsCatalog: async (): Promise<CreditsCatalog> => {
    return enhancedApiClient.get<CreditsCatalog>(
      API_ENDPOINTS.CONTENT.CREDITS,
      { expectedStatuses: [404] },
    );
  },

  /**
   * Fetch banner media for landing page
   */
  getBanner: async (): Promise<BannerResponse> => {
    // Add isTVdevice=true parameter to expose clipVideoURL field
    const queryParams = buildQueryParams({
      isTVdevice: true,
    });

    const result = await enhancedApiClient.get<BannerResponse | unknown>(
      `${API_ENDPOINTS.CONTENT.BANNER}${queryParams}`,
    );

    // An empty library answers 200 with an object, not an array:
    // `{ error: "No media found for banner", status: 404 }`. The banners index
    // into the response, so normalise anything that isn't an array to empty.
    return Array.isArray(result) ? (result as BannerResponse) : [];
  },

  /**
   * Fetch screensaver content for TV idle mode
   * No caching to ensure different content each time
   *
   * Includes query parameters for:
   * - analyzeContrast: analyze backdrop/logo contrast and suggest overlay adjustments
   * - animationPlacement: determine optimal animation path and positioning
   */
  getScreensaver: async (): Promise<ScreensaverResponse> => {
    const queryParams = buildQueryParams({
      analyzeContrast: true,
      animationPlacement: true,
      preferPosition: "bottom",
    });

    console.log(
      "[contentService] Fetching screensaver with params:",
      queryParams,
    );
    return enhancedApiClient.get<ScreensaverResponse>(
      `${API_ENDPOINTS.CONTENT.SCREENSAVER}${queryParams}`,
    );
  },

  /**
   * Fetch calendar data (iCal format)
   */
  getCalendar: async (endpoint: "sonarr" | "radarr"): Promise<string> => {
    return enhancedApiClient.get<string>(
      API_ENDPOINTS.CONTENT.CALENDAR(endpoint),
    );
  },

  /**
   * Update validation status of a video in watch history
   */
  updateValidationStatus: async (
    params: SyncValidationUpdateRequest,
  ): Promise<void> => {
    await enhancedApiClient.post(API_ENDPOINTS.SYSTEM.SYNC_VALIDATION, params, {
      retries: 2,
    });
  },

  /**
   * Update playback progress for a video
   */
  updatePlaybackProgress: async (
    data: PlaybackUpdateRequest,
  ): Promise<void> => {
    // Generate platform-specific user agent for tracking
    const userAgent = generateUserAgent();

    await enhancedApiClient.post(API_ENDPOINTS.SYSTEM.UPDATE_PLAYBACK, data, {
      headers: {
        "User-Agent": userAgent,
      },
      // Nothing above this call retries it, and a lost write here is a lost
      // resume position.
      retries: 2,
    });
  },

  /**
   * End a playback presence session (e.g. player closed, app backgrounded while paused).
   * Idempotent — safe to call even if the session is already gone.
   */
  endPlaybackPresence: async (sessionId: string): Promise<void> => {
    await enhancedApiClient.post(
      API_ENDPOINTS.SYSTEM.PRESENCE_END,
      { sessionId },
      { retries: 2 },
    );
  },

  /**
   * Fetch available genres with optional content counts
   */
  getGenresList: async (
    params: GenresListParams = {},
  ): Promise<GenresListResponse> => {
    const {
      action = "list",
      type = "movie", // Default to movies for the movies page
      includeCounts = true,
      isTVdevice = true, // Enable TV device optimizations
    } = params;

    const queryParams = buildQueryParams({
      action,
      type,
      includeCounts,
      isTVdevice,
    });

    return enhancedApiClient.get<GenresListResponse>(
      `${API_ENDPOINTS.CONTENT.GENRES}${queryParams}`,
    );
  },

  /**
   * Fetch content for a specific genre with pagination
   */
  getGenreContent: async (
    params: GenresContentParams,
  ): Promise<GenresContentResponse> => {
    const {
      action = "content",
      genre,
      type = "movie", // Default to movies for the movies page
      page = 0,
      limit = 30,
      sort = "newest",
      sortOrder = "desc",
      includeWatchHistory = true,
      isTVdevice = true, // Enable TV device optimizations
    } = params;

    const queryParams = buildQueryParams({
      action,
      genre,
      type,
      page,
      limit,
      sort,
      sortOrder,
      includeWatchHistory,
      isTVdevice,
    });

    const endpoint = `${API_ENDPOINTS.CONTENT.GENRES}${queryParams}`;
    const baseURL = enhancedApiClient.getBaseUrl();

    console.log(`[contentService.getGenreContent] Requesting:`, {
      fullURL: `${baseURL}${endpoint}`,
      params: { genre, type, page, limit, sort, sortOrder },
    });

    const response =
      await enhancedApiClient.get<GenresContentResponse>(endpoint);

    console.log(`[contentService.getGenreContent] Response for ${genre}:`, {
      itemsReceived: response.currentItems?.length || 0,
      hasNextItem: !!response.nextItem,
      nextItem: response.nextItem,
    });

    return response;
  },

  /**
   * Fetch available watchlist playlists for the current user
   */
  getWatchlistPlaylists: async (
    params: WatchlistPlaylistsParams = {},
  ): Promise<WatchlistPlaylistsResponse> => {
    const {
      action = "playlists",
      includeItemCounts = true,
      includeDefaultPlaylist = true,
      visibilityFilter,
    } = params;

    const queryParams = buildQueryParams({
      action,
      includeItemCounts,
      includeDefaultPlaylist,
      visibilityFilter,
    });

    return enhancedApiClient.get<WatchlistPlaylistsResponse>(
      `${API_ENDPOINTS.CONTENT.WATCHLIST_CONTENT}${queryParams}`,
    );
  },

  /**
   * Fetch paginated content for a specific watchlist playlist
   */
  getWatchlistContent: async (
    params: WatchlistContentParams,
  ): Promise<WatchlistContentResponse> => {
    const {
      action = "content",
      playlistId,
      page = 0,
      limit = 30,
      mediaType,
      isTVdevice = false,
      includeWatchHistory = true,
      includeUnavailable,
      hideUnavailable,
    } = params;

    const queryParams = buildQueryParams({
      action,
      playlistId,
      page,
      limit,
      mediaType,
      isTVdevice,
      includeWatchHistory,
      includeUnavailable,
      hideUnavailable,
    });

    return enhancedApiClient.get<WatchlistContentResponse>(
      `${API_ENDPOINTS.CONTENT.WATCHLIST_CONTENT}${queryParams}`,
    );
  },

  /**
   * Check if an item is already in watchlist
   */
  getWatchlistStatus: async (
    params: WatchlistStatusParams,
  ): Promise<WatchlistStatusResponse> => {
    const { tmdbId, mediaId, mediaType, playlistId } = params;

    const queryParams = buildQueryParams({
      action: "status",
      tmdbId,
      mediaId,
      mediaType,
      playlistId,
    });

    const endpoint = `${API_ENDPOINTS.CONTENT.WATCHLIST}${queryParams}`;

    if (WATCHLIST_DEBUG_ENABLED) {
      console.log("[contentService.watchlist.status] Request", {
        endpoint,
        tmdbId,
        mediaId,
        mediaType,
        playlistId,
      });
    }

    const response =
      await enhancedApiClient.get<WatchlistStatusResponse>(endpoint);

    if (WATCHLIST_DEBUG_ENABLED) {
      console.log("[contentService.watchlist.status] Response", {
        tmdbId,
        mediaType,
        playlistId,
        success: response.success,
        inWatchlist: response.inWatchlist,
      });
    }

    return response;
  },

  /**
   * Add item to watchlist
   */
  addToWatchlist: async (
    payload: WatchlistWritePayload,
  ): Promise<WatchlistWriteResponse> => {
    const queryParams = buildQueryParams({ action: "add" });
    return enhancedApiClient.post<WatchlistWriteResponse>(
      `${API_ENDPOINTS.CONTENT.WATCHLIST}${queryParams}`,
      payload,
    );
  },

  /**
   * Toggle watchlist item state (add/remove)
   */
  toggleWatchlistItem: async (
    payload: WatchlistWritePayload,
  ): Promise<WatchlistWriteResponse> => {
    const queryParams = buildQueryParams({ action: "toggle" });
    const endpoint = `${API_ENDPOINTS.CONTENT.WATCHLIST}${queryParams}`;

    if (WATCHLIST_DEBUG_ENABLED) {
      console.log("[contentService.watchlist.toggle] Request", {
        endpoint,
        payload,
      });
    }

    const response = await enhancedApiClient.post<WatchlistWriteResponse>(
      endpoint,
      payload,
    );

    if (WATCHLIST_DEBUG_ENABLED) {
      console.log("[contentService.watchlist.toggle] Response", {
        tmdbId: payload.tmdbId,
        mediaType: payload.mediaType,
        playlistId: payload.playlistId,
        success: response.success,
        action: response.action,
        message: response.message,
      });
    }

    return response;
  },

  /**
   * Remove item from watchlist
   */
  removeFromWatchlist: async (
    params: WatchlistStatusParams,
  ): Promise<WatchlistWriteResponse> => {
    const { tmdbId, mediaId, mediaType, playlistId } = params;
    const queryParams = buildQueryParams({
      action: "remove",
      tmdbId,
      mediaId,
      mediaType,
      playlistId,
    });

    return enhancedApiClient.delete<WatchlistWriteResponse>(
      `${API_ENDPOINTS.CONTENT.WATCHLIST}${queryParams}`,
    );
  },

  /**
   * One page of search results; page 0 first. An empty query is Recently Added.
   * The server pages at `limit` (default 30, at most 50) and answers with the
   * total match count and whether another page follows.
   */
  searchPage: async ({
    query = "",
    page = 0,
    limit = 30,
    types,
    isTVdevice = false,
  }: {
    query?: string;
    page?: number;
    limit?: number; // the server allows up to 50
    types?: Array<"movie" | "tv">; // both when absent
    isTVdevice?: boolean;
  }): Promise<SearchPage> => {
    const response = await enhancedApiClient.post<{
      results: MediaItem[];
      total?: number;
      hasNextPage?: boolean;
    }>(API_ENDPOINTS.CONTENT.SEARCH, {
      query,
      page,
      limit,
      isTVdevice,
      ...(types && { types }),
    });

    const raw = response.results || [];

    console.log(`[contentService.searchPage] Response:`, {
      query: query || "(recently added)",
      page,
      itemsReceived: raw.length,
      total: response.total,
      hasNextPage: response.hasNextPage,
    });

    // The search API returns `_id` (MongoDB ObjectId) instead of `id`.
    // Normalize so downstream consumers always have `id`.
    const items = raw.map((item) => {
      const { _id, ...rest } = item as MediaItem & { _id?: string };
      return {
        ...rest,
        id: (rest.id as string | undefined) ?? _id ?? "",
      } as MediaItem;
    });

    // A server from before the 2026-10-24 release answers with `results` only:
    // treat that as a single complete page.
    return {
      items,
      total: response.total ?? items.length,
      hasNextPage: response.hasNextPage ?? false,
    };
  },
};
