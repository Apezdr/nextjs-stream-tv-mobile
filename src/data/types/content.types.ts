/**
 * Type definitions for content based on the actual API structure
 */

// Watch history data structure
export interface WatchHistory {
  playbackTime: number; // seconds from start
  lastWatched: string; // ISO-8601
  // True for ANY stored row (the server sets it whenever a row exists), so it
  // is "has history", not "finished". Read `completed` / `progressPercent`
  // (server-computed at join time from the catalog duration) via
  // `src/utils/watchProgress.ts`, which falls back to the local rule on
  // servers that predate those fields.
  isWatched: boolean;
  completed?: boolean;
  progressPercent?: number; // 0-100
  normalizedVideoId: string | null;
  mediaId?: string | null;
}

// Core media item as returned by the API
export interface MediaItem {
  id: string;
  tmdbId?: number | null; // null on watchlist rows for a library title with no TMDB id
  title: string;
  posterURL?: string;
  posterBlurhash?: string; // data:image/png;base64, encoded blurhash for poster
  thumbnail?: string; // Thumbnail URL (optional, for episodes)
  thumbnailUrl?: string; // Thumbnail/poster URL (new API key)
  thumbnailBlurhash?: string; // data:image/png;base64, encoded blurhash for thumbnail
  type: "movie" | "tv";
  backdrop?: string;
  backdropUrl?: string; // Backdrop URL (new API key)
  backdropBlurhash?: string; // data:image/png;base64, encoded blurhash for backdrop
  lastWatchedDate: string;
  link: string;
  hdr?: string; // HDR format (e.g., "HDR10", "10-bit SDR (BT.709)")
  logo?: string; // Logo URL (typically for TV shows)
  releaseDate?: string; // Release date (from metadata)
  isAvailable?: boolean;
  isComingSoon?: boolean;
  comingSoonDate?: string | null;
  available?: boolean;
  unavailable?: boolean;
  libraryMissing?: boolean; // Watchlist rows only: the title has left the library
  metadata?: {
    tmdbId?: number;
    tmdb_id?: number;
    release_date?: string;
    first_air_date?: string;
    overview?: string;
    genres?: Array<{ id: number; name: string }>;
    [key: string]: unknown;
  };
  episodeNumber?: number; // For TV shows
  seasonNumber?: number; // For TV shows
  isTrailer?: boolean; // Whether this item is a trailer
  duration?: number; // Milliseconds, when the list row carries it
  watchHistory?: WatchHistory; // Optional watch history data
}

// Response from horizontal-list endpoint
export interface ContentListResponse {
  currentItems: MediaItem[];
  previousItem: MediaItem | null;
  nextItem: MediaItem | null;
}

// Parameters for horizontal-list endpoint
export interface HorizontalListParams {
  type?:
    | "movie"
    | "tv"
    | "recentlyWatched"
    | "recentlyAdded"
    | "recommendations"
    | "all";
  sort?: "id" | "title" | "date";
  sortOrder?: "asc" | "desc";
  page?: number;
  limit?: number;
  includeWatchHistory?: boolean; // Optional parameter to include watch history
  isTVdevice?: boolean; // Optional parameter to specify if the request is from a TV device
}

// Episode picker response structure
export interface EpisodePickerResponse {
  // This would need to be defined based on the actual API response
  // for the episode-picker endpoint
  [key: string]: unknown;
}

// Parameters for episode-picker endpoint
export interface EpisodePickerParams {
  title: string;
  season: number;
}

// Enhanced TV Device Response Types
export interface TVDeviceEpisode {
  episodeNumber: number;
  title: string;
  thumbnail?: string;
  thumbnailBlurhash?: string;
  duration: number;
  description: string;
  videoURL: string;
  hdr: string;
  dimensions: string;
  watchHistory?: WatchHistory; // Optional watch history data for episodes
  /**
   * The address of the episode's clip file, for the episode picker's
   * preview (contract §7.1). The app adds `start` and `end` in whole seconds
   * and changes nothing else. Left out when there is no clip to ask for.
   */
  clipBaseURL?: string;
}

export interface TVDeviceMetadata {
  overview: string;
  genres: Array<{
    id: number;
    name: string;
  }>;
  rating: string; // Content rating (e.g., "R", "PG-13", "TV-MA")
  vote_average: number; // Popularity rating (0-10 scale)
  releaseDate: string;
  trailer_url: string;
  // Not sent since the 2026-10-24 server release; read the top-level `cast`
  cast?: Array<{
    id: number;
    name: string;
    character: string;
    profile_path: string;
  }>;
  // Added for dual overview support
  showOverview?: string; // Show-level overview (separate from season overview)
}

export interface TVDeviceNavigation {
  seasons: {
    current: number;
    total: number;
    hasPrevious: boolean;
    hasNext: boolean;
  };
}

/**
 * Credits & licenses, resolved by the server for display (CREDITS_SIDECAR.md
 * §6). A show's credits already have the episode's own file applied when the
 * request names an episode, so the app never merges them itself.
 */
export type CreditsKind =
  | "film"
  | "episode"
  | "trailer"
  | "poster"
  | "backdrop"
  | "logo"
  | "thumbnail"
  | "artwork"
  | "music"
  | "audio"
  | "subtitles"
  | "other";

export interface CreditsAsset {
  id: string;
  kind: CreditsKind;
  path?: string;
  label?: string;
  derivedFrom?: { libraryPath: string; note?: string }[];
}

export interface CreditsEntry {
  id: string; // unique within its scope only
  // `show` = inherited by an episode from its show; `library` = the
  // library's own credits (shared artwork such as the poster collage).
  scope: "title" | "show" | "episode" | "library";
  assets: CreditsAsset[];
  kind?: CreditsKind; // grouping; when absent, use assets[0].kind
  work?: string;
  author?: string;
  authorUrl?: string;
  attributionText?: string;
  copyrightNotice?: string;
  license?: string;
  licenseUrl?: string;
  sourceUrl?: string;
  notices?: string[];
  historicalNotices?: string[];
  modification?: string;
  previousModifications?: string[];
  exclusions?: string[];
  evidenceId?: string; // internal reference; never shown
  note?: string;
}

export interface Credits {
  schemaVersion: 1;
  entries: CreditsEntry[];
}

/** GET /api/authenticated/credits/availability */
export interface CreditsAvailability {
  available: boolean; // show the menu item
  library: boolean; // the library has credits
  titles: number; // credited titles this user may see
}

export type CreditedTitle =
  | { type: "movie"; id: string; title: string; originalTitle: string }
  | {
      type: "tv";
      id: string;
      title: string;
      originalTitle: string;
      hasCredits: boolean; // the show has credits of its own
      episodes: {
        seasonNumber: number;
        episodeNumber: number;
        title: string | null;
      }[];
    };

/** GET /api/authenticated/credits */
export interface CreditsCatalog {
  library: Credits | null;
  titles: CreditedTitle[];
}

export interface TVDeviceMediaResponse {
  id: string;
  title: string;
  type: string;
  posterURL: string;
  backdrop: string;
  posterBlurhash: string;
  backdropBlurhash: string; // data:image/png;base64, encoded blurhash for backdrop
  metadata: TVDeviceMetadata;
  availableSeasons: number[];
  totalSeasons: number;
  logo?: string; // Logo URL (typically for TV shows)
  seasonNumber: number;
  episodes: TVDeviceEpisode[];
  navigation: TVDeviceNavigation;
  airDate?: string; // Air date for TV shows
  duration?: number; // Duration in MILLISECONDS (movies and episodes alike)
  watchHistory?: WatchHistory; // Optional watch history data
  credits?: Credits; // Credits & licenses; absent when there are none
}

/** The transcoder feature that makes `?range=pq|sdr` masters available. */
export const STREAM_FEATURE_RANGE_FILTER = "master-video-range-filter-v1";

// Media details response (from /media endpoint)
export interface MediaDetailsResponse {
  id?: string;
  title?: string;
  link?: string; // Path to media content (legacy field)
  videoURL?: string; // Full URL to video content (current API field)
  posterURL?: string; // Poster image URL
  backdrop?: string; // Backdrop image URL
  hdr?: string; // HDR format (e.g., "HDR10", "10-bit SDR (BT.709)")
  logo?: string; // Logo URL (typically for TV shows)
  type?: "movie" | "tv"; // Content type
  duration?: number; // Duration in MILLISECONDS — every consumer divides by 1000
  releaseDate?: string; // Release date
  // How the server is delivering `videoURL`: a JIT-transcoded master, or the
  // raw file because the transcoder cannot take this title. Emitted by the
  // server's sanitizeTVData; older servers omit it.
  playbackSource?: string;
  // The transcoder's `/health.features` verbatim, sent only when
  // `playbackSource` is "jit" (live since 2026-10-14). The app may only send
  // `?range=` when it lists STREAM_FEATURE_RANGE_FILTER.
  streamFeatures?: string[];
  // "<width>x<height>" of the first video stream, from the sync's ffprobe.
  dimensions?: string;
  // The static file URL behind `videoURL`, and the transcoder's own
  // eligibility verdict for this title. Not consumed by the player yet.
  rawVideoURL?: string;
  jitEligible?: boolean;
  jitUrl?: string;
  description?: string; // Content description
  episodeNumber?: number; // For TV shows
  seasonNumber?: number; // For TV shows
  lastWatchedDate?: string; // When the content was last watched
  overview: string; // Overview of the content
  watchHistory?: WatchHistory; // Optional watch history data
  metadata?: {
    overview?: string; // Overview of the content
    rating?: string; // Content rating (e.g., "PG-13")
    release_date?: string; // Release date
    genres?: [
      {
        id: number; // Genre ID
        name: string; // Genre name
      },
    ];
    [key: string]: unknown; // Additional metadata fields
  };
  mediaQuality?: {
    format?: string; // Video format (e.g., "8-bit SDR (BT.709)", "HDR10")
    bitDepth?: number; // Bit depth (e.g., 8, 10)
    colorSpace?: string; // Color space (e.g., "YUV")
    transferCharacteristics?: string; // Transfer characteristics (e.g., "BT.709")
    isHDR?: boolean; // Whether the content is HDR
    viewingExperience?: {
      enhancedColor?: boolean; // Whether the content has enhanced color
      highDynamicRange?: boolean; // Whether the content has high dynamic range
      dolbyVision?: boolean; // Whether the content supports Dolby Vision
      hdr10Plus?: boolean; // Whether the content supports HDR10+
      standardHDR?: boolean; // Whether the content is standard HDR
    };
    [key: string]: unknown; // Additional media quality fields
  };
  cast?: [
    {
      character?: string; // Character name
      id?: number; // Actor ID
      name?: string; // Actor name
      profile_path?: string; // Actor profile image URL
      [key: string]: unknown; // Additional cast fields
    },
  ];
  castCount?: number; // everyone in the cast; `cast` holds the first 24
  credits?: Credits; // Credits & licenses; absent when there are none
  // Additional fields that might be returned by the API
  [key: string]: unknown;
}

// Parameters for media endpoint
export interface MediaParams {
  mediaType: string;
  mediaTitle?: string;
  mediaId?: string;
  season?: number;
  episode?: number;
  card?: boolean;
  isTVdevice?: boolean; // New parameter for enhanced TV responses
  includeWatchHistory?: boolean; // Optional parameter to include watch history
}

// Content count response
export interface MediaCountResponse {
  // When type=recentlyWatched
  hasWatchHistory?: boolean;
  count?: number;

  // Default response
  moviesCount?: number;
  tvShowsCount?: number;
  total?: number;
  movieHours?: number;
  tvHours?: number;
  totalHours?: number;
}

// Parameters for subtitles endpoint
export interface SubtitlesParams {
  name: string;
  language: string;
  type: "movie" | "tv";
  season?: number; // Required for TV
  episode?: number; // Required for TV
}

// Parameters for thumbnails endpoint
export interface ThumbnailsParams {
  name: string;
  type: "movie" | "tv";
  season?: number; // Required for TV
  episode?: number; // Required for TV
}

// Parameters for chapter endpoint
export interface ChapterParams {
  name: string;
  type: "movie" | "tv";
  season?: number; // Required for TV
  episode?: number; // Required for TV
}

// Banner response (for landing page) - array of banner items
export type BannerResponse = BannerItem[];

export interface BannerItem {
  title: string;
  type: string;
  backdrop: string;
  backdropBlurhash: string;
  logo: string;
  id: string;
  // Preview clip for the TV banner: an MP4 file or an HLS playlist. Play it as
  // sent. The link can stop working while the app is open (contract §8).
  clipVideoURL?: string | null;
  // Who makes the clip. For logs only; never decide anything on it.
  clipSource?: "transcoder" | "processor";
  metadata: {
    trailer_url: string;
    overview: string;
    genres: Array<{
      id: number;
      name: string;
    }>;
    vote_average: number;
    release_date: string;
  };
}

// Contrast analysis for screensaver
export interface ContrastAnalysis {
  needsAdjustment: boolean;
  recommendedOverlay?: {
    color: string;
    opacity: number;
  };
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
}

// Animation placement for screensaver
export interface AnimationPlacement {
  verticalPosition: "top" | "center" | "bottom";
  horizontalPosition: "left" | "center" | "right";
  startSide: "left" | "right" | "top" | "bottom";
  animationPath: "linear" | "curved" | "wave" | "diagonal";
  contrastRatios?: {
    [key: string]: number;
  };
  regionLuminances?: {
    [key: string]: number;
  };
  horizontalContrast?: boolean;
  luminanceVariance?: number;
  reason?: string;
}

// Screensaver response
export interface ScreensaverResponse {
  _id: string; // Always available unique identifier
  type: "movie" | "tv"; // Always available content type
  title: string;
  // Not sent today. If the server ever hoists the viewer's in-progress
  // episode onto the payload, the screensaver's Watch button uses it directly
  // instead of resolving it from the Continue Watching list.
  seasonNumber?: number;
  episodeNumber?: number;
  logo?: string;
  backdrop: string;
  backdropBlurhash?: string; // Optional blurhash for backdrop
  network?: {
    name: string;
    logo_url: string;
  };
  contrastAnalysis?: ContrastAnalysis;
  animationPlacement?: AnimationPlacement;
}

// Sync validation update request
export interface SyncValidationUpdateRequest {
  videoId: string;
  isValid: boolean;
}

// Type aliases for commonly used content list types
export type ContentListType = HorizontalListParams["type"];

// Enhanced content selection options for UI components
export interface ContentSelectionOptions {
  shows: Array<{ label: string; value: string }>;
  seasons: Array<{ label: string; value: number }>;
  episodes: Array<{
    id: string;
    title: string;
    videoURL: string;
  }>;
}

// Genre-related types for the genres API
export interface Genre {
  id: number;
  name: string;
  movieCount?: number;
  tvShowCount?: number;
  totalCount?: number;
}

// Response from genres list endpoint (action=list)
export interface GenresListResponse {
  availableGenres: Genre[];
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

// Parameters for genres list endpoint
export interface GenresListParams {
  action?: "list";
  type?: "all" | "movie" | "tv";
  includeCounts?: boolean;
  isTVdevice?: boolean;
}

// Response from genres content endpoint (action=content)
export interface GenresContentResponse {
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

// Parameters for genres content endpoint
export interface GenresContentParams {
  action: "content";
  genre: string; // Genre name(s), comma-separated for multiple
  type?: "all" | "movie" | "tv";
  page?: number;
  limit?: number;
  sort?: "newest" | "oldest" | "title" | "rating";
  sortOrder?: "asc" | "desc";
  includeWatchHistory?: boolean;
  isTVdevice?: boolean;
}

// Combined genres API parameters
export type GenresApiParams = GenresListParams | GenresContentParams;

// Watchlist/playlist related types for watchlist-content API
export interface PlaylistItemCounts {
  total: number;
  available: number;
  unavailable: number;
  movie?: number;
  tv?: number;
}

export interface WatchlistPlaylist {
  id: string;
  name: string;
  description?: string;
  privacy?: "private" | "public" | string;
  isDefault?: boolean;
  hideUnavailable?: boolean;
  itemCounts?: PlaylistItemCounts;
  dateCreated?: string;
  dateUpdated?: string;
}

export interface WatchlistPlaylistsResponse {
  playlists: WatchlistPlaylist[];
  defaultPlaylistId?: string;
}

export interface WatchlistPlaylistsParams {
  action?: "playlists";
  includeItemCounts?: boolean;
  includeDefaultPlaylist?: boolean;
  visibilityFilter?: string;
}

export interface WatchlistPaginationInfo {
  currentPage: number;
  totalResults: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface WatchlistPlaylistInfo {
  id: string;
  name: string;
  description?: string;
  hideUnavailable?: boolean;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export interface WatchlistContentResponse {
  currentItems: MediaItem[];
  previousItem: MediaItem | null;
  nextItem: MediaItem | null;
  pagination: WatchlistPaginationInfo;
  playlistInfo: WatchlistPlaylistInfo;
}

export interface WatchlistContentParams {
  action?: "content";
  playlistId: string;
  page?: number;
  limit?: number;
  mediaType?: "movie" | "tv";
  isTVdevice?: boolean;
  includeWatchHistory?: boolean;
  includeUnavailable?: boolean;
  hideUnavailable?: boolean;
}

export interface WatchlistWritePayload {
  tmdbId?: number;
  mediaId?: string;
  mediaType: "movie" | "tv";
  title: string;
  playlistId?: string;
}

export interface WatchlistWriteResponse {
  success: boolean;
  action?: "added" | "removed";
  message?: string;
  item?: Record<string, unknown>;
}

export interface WatchlistStatusParams {
  tmdbId?: number;
  mediaId?: string;
  mediaType: "movie" | "tv";
  playlistId?: string;
}

export interface WatchlistStatusResponse {
  success: boolean;
  inWatchlist: boolean;
  item?: Record<string, unknown>;
}

// Episode-specific API response (when fetching with episode parameter)
export interface EpisodeSpecificResponse {
  id: string;
  title: string;
  showTitle: string;
  type: string;
  posterURL: string;
  backdrop: string;
  posterBlurhash: string;
  backdropBlurhash: string;
  totalSeasons: number;
  seasonNumber: number;
  metadata: TVDeviceMetadata;
  logo?: string;
  hdr?: string;
  duration?: number;
  watchHistory?: WatchHistory;
  // The show's credits with this episode's own file applied; absent when
  // there are none.
  credits?: Credits;
  episode: {
    episodeNumber: number;
    title: string;
    thumbnail?: string;
    thumbnailBlurhash?: string;
    duration: number;
    description: string;
    videoURL: string;
    hdr: string;
    dimensions: string;
    watchHistory?: WatchHistory;
  };
  cast?: Array<{
    id: number;
    name: string;
    character: string;
    profile_path: string;
  }>;
  guestStars?: Array<{
    id: number;
    name: string;
    character: string;
    profile_path: string;
  }>;
  castCount?: number; // everyone in the cast; `cast` holds the first 24
  guestStarsCount?: number; // every guest star; `guestStars` holds the first 24
}

// One page of `POST /api/authenticated/search` results (contract §11)
export interface SearchPage {
  items: MediaItem[];
  total: number; // every match, not just this page
  hasNextPage: boolean;
}
