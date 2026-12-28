/**
 * Type-safe query keys factory for React Query
 * This ensures consistent key structure and makes cache invalidation easier
 */

export const queryKeys = {
  all: ["api"] as const,

  // Auth-related queries
  auth: () => [...queryKeys.all, "auth"] as const,
  authSession: (sessionId: string) =>
    [...queryKeys.auth(), "session", sessionId] as const,
  authToken: () => [...queryKeys.auth(), "token"] as const,
  userStatus: () => [...queryKeys.auth(), "userStatus"] as const,

  // Content queries
  content: () => [...queryKeys.all, "content"] as const,

  // Horizontal list queries
  contentList: (params: {
    type?: string;
    sort?: string;
    sortOrder?: string;
    page?: number;
    limit?: number;
    isTVdevice?: boolean; // Optional parameter to specify if the request is from a TV device
  }) => [...queryKeys.content(), "list", params] as const,

  // Infinite content list queries
  infiniteContentList: (params: {
    type?: string;
    sort?: string;
    sortOrder?: string;
    limit?: number;
    isTVdevice?: boolean; // Optional parameter to specify if the request is from a TV device
    includeWatchHistory?: boolean;
  }) => [...queryKeys.content(), "infiniteList", params] as const,

  // Episode picker queries
  episodePicker: (title: string, season: number) =>
    [...queryKeys.content(), "episodePicker", title, season] as const,

  // One season of a show as the TV asks for it: its episodes, each with the
  // viewer's watch history. The title page and the player's episode overlay
  // read the same entry, so a season one has loaded is there for the other.
  // (The key's shape is the title page's own, from before this file.)
  tvSeason: (mediaId: string | null, season: number | undefined) =>
    ["tvSeason", mediaId, season] as const,

  // Media details queries
  media: (mediaType: string, identifier: string) =>
    [...queryKeys.content(), "media", mediaType, identifier] as const,

  // Delivery-tier verdict (proxied direct.json) for one playable item
  directPlayInfo: (params: {
    mediaType: string;
    mediaId: string;
    season?: number;
    episode?: number;
  }) => [...queryKeys.content(), "directPlayInfo", params] as const,

  // Content count queries
  contentCount: (type?: string) =>
    [...queryKeys.content(), "count", type || "all"] as const,

  // Genre queries
  genresList: (params: {
    type?: string;
    includeCounts?: boolean;
    isTVdevice?: boolean;
  }) => [...queryKeys.content(), "genres", "list", params] as const,

  genreContent: (params: {
    genre: string;
    type?: string;
    page?: number;
    limit?: number;
    sort?: string;
    sortOrder?: string;
  }) => [...queryKeys.content(), "genres", "content", params] as const,

  // Watchlist content queries
  watchlistPlaylists: (params: {
    includeItemCounts?: boolean;
    includeDefaultPlaylist?: boolean;
    visibilityFilter?: string;
  }) => [...queryKeys.content(), "watchlist", "playlists", params] as const,

  watchlistContent: (params: {
    playlistId: string;
    page?: number;
    limit?: number;
    mediaType?: string;
    isTVdevice?: boolean;
    includeWatchHistory?: boolean;
    includeUnavailable?: boolean;
    hideUnavailable?: boolean;
  }) => [...queryKeys.content(), "watchlist", "content", params] as const,

  watchlistStatus: (params: {
    tmdbId?: number;
    mediaId?: string;
    mediaType: "movie" | "tv";
    playlistId?: string;
  }) => [...queryKeys.content(), "watchlist", "status", params] as const,

  // Banner and screensaver
  banner: () => [...queryKeys.content(), "banner"] as const,
  screensaver: () => [...queryKeys.content(), "screensaver"] as const,

  // Subtitles, thumbnails, chapters
  subtitles: (params: {
    name: string;
    language?: string;
    type: string;
    season?: number;
    episode?: number;
  }) => [...queryKeys.content(), "subtitles", params] as const,

  thumbnails: (params: {
    name: string;
    type: string;
    season?: number;
    episode?: number;
  }) => [...queryKeys.content(), "thumbnails", params] as const,

  chapters: (params: {
    name: string;
    type: string;
    season?: number;
    episode?: number;
  }) => [...queryKeys.content(), "chapters", params] as const,

  // Credits & licenses: the menu-item gate and the page's catalog
  creditsAvailability: () =>
    [...queryKeys.content(), "credits", "availability"] as const,
  creditsCatalog: () => [...queryKeys.content(), "credits", "catalog"] as const,
  // One title's credits, fetched fresh for the TV credits view when it was
  // opened from the credits page rather than handed from a media-info screen
  titleCredits: (params: {
    mediaType: string;
    mediaId: string;
    season?: number;
    episode?: number;
  }) => [...queryKeys.content(), "credits", "title", params] as const,

  // The rest of one group of a title's cast, a page at a time, from where
  // the people /media sent end (`start`)
  castPages: (params: {
    mediaType: string;
    mediaId: string;
    season?: number;
    episode?: number;
    group: string;
    start: number;
  }) => [...queryKeys.content(), "cast", params] as const,

  // Calendar queries
  calendar: (endpoint: "sonarr" | "radarr") =>
    [...queryKeys.content(), "calendar", endpoint] as const,

  // Notification queries
  notifications: () => [...queryKeys.all, "notifications"] as const,
  notificationList: (page: number, limit: number, unreadOnly: boolean) =>
    [
      ...queryKeys.notifications(),
      "list",
      { page, limit, unreadOnly },
    ] as const,
  notificationUnreadCount: () =>
    [...queryKeys.notifications(), "unreadCount"] as const,

  // System queries
  system: () => [...queryKeys.all, "system"] as const,
  systemStatus: () => [...queryKeys.system(), "status"] as const,

  // Admin queries
  admin: () => [...queryKeys.all, "admin"] as const,
  adminMedia: () => [...queryKeys.admin(), "media"] as const,
  adminUsers: () => [...queryKeys.admin(), "users"] as const,
  adminRecentlyWatched: (userId?: string) =>
    userId
      ? ([...queryKeys.admin(), "recentlyWatched", userId] as const)
      : ([...queryKeys.admin(), "recentlyWatched"] as const),
  adminServers: () => [...queryKeys.admin(), "servers"] as const,
  adminServerLoad: () => [...queryKeys.admin(), "serverLoad"] as const,
  adminSyncVerification: () =>
    [...queryKeys.admin(), "syncVerification"] as const,
};

// Helper functions for cache invalidation patterns
export const invalidatePatterns = {
  // Invalidate all content-related queries
  allContent: () => queryKeys.content(),

  // Invalidate all auth-related queries
  allAuth: () => queryKeys.auth(),

  // Invalidate all admin queries
  allAdmin: () => queryKeys.admin(),

  // Invalidate all notifications
  allNotifications: () => queryKeys.notifications(),

  // Invalidate specific content type
  contentByType: (type: string) =>
    ["api", "content", "list", { type }] as const,

  // Invalidate specific media
  mediaById: (mediaType: string, identifier: string) =>
    queryKeys.media(mediaType, identifier),
};

// Type-safe query key helpers
export type QueryKeyFactory = typeof queryKeys;
export type InvalidatePatterns = typeof invalidatePatterns;
