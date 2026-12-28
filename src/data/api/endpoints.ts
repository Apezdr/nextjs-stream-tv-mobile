/**
 * Centralized API endpoint definitions
 */

export const API_ENDPOINTS = {
  // Authentication endpoints (better-auth device authorization flow)
  AUTH: {
    DEVICE_CODE: "/api/auth/device/code", // POST — get device_code + user_code
    DEVICE_TOKEN: "/api/auth/device/token", // POST — poll for access_token
    GET_SESSION: "/api/auth/get-session", // GET  — validate token + fetch user
    SIGN_OUT: "/api/auth/sign-out", // POST — invalidate session server-side
  },

  // Content-related endpoints
  CONTENT: {
    HORIZONTAL_LIST: "/api/authenticated/horizontal-list",
    EPISODE_PICKER: "/api/authenticated/episode-picker",
    COUNT: "/api/authenticated/count",
    MEDIA: "/api/authenticated/media",
    DIRECT_INFO: "/api/authenticated/media/direct-info",
    // One group of a title's cast past the people /media sends, a page at a
    // time (contract §7.3). 404 on a server without the route.
    MEDIA_CAST: "/api/authenticated/media/cast",
    SUBTITLES: "/api/authenticated/subtitles",
    // State of a caption generation job: `${CAPTION_JOBS}/<jobId>` (contract §13.1)
    CAPTION_JOBS: "/api/authenticated/captions/jobs",
    THUMBNAILS: "/api/authenticated/thumbnails",
    CHAPTER: "/api/authenticated/chapter",
    BANNER: "/api/authenticated/banner",
    SCREENSAVER: "/api/authenticated/screensaver",
    GENRES: "/api/authenticated/genres",
    WATCHLIST: "/api/authenticated/watchlist",
    WATCHLIST_CONTENT: "/api/authenticated/watchlist-content",
    SEARCH: "/api/authenticated/search",
    // Credits & licenses (CREDITS_SIDECAR.md §7). Both answer 404 on a server
    // without the feature; the app treats that like any other error.
    CREDITS: "/api/authenticated/credits",
    CREDITS_AVAILABILITY: "/api/authenticated/credits/availability",
    CALENDAR: (endpoint: "sonarr" | "radarr") =>
      `/api/authenticated/calendar/${endpoint}`,
  },

  // Notification endpoints
  NOTIFICATIONS: {
    LIST: "/api/authenticated/notifications",
    MARK_READ: "/api/authenticated/notifications/mark-read",
    DISMISS: "/api/authenticated/notifications/dismiss",
  },

  // System endpoints
  SYSTEM: {
    // GET — unauthenticated Mongo ping, 200 or 503. The server-health probe;
    // /system-status is the admin dashboard's aggregate and needs a session.
    HEALTH: "/api/status",
    SYNC_VALIDATION: "/api/authenticated/sync/updateValidationStatus",
    UPDATE_PLAYBACK: "/api/authenticated/sync/updatePlayback",
    PRESENCE_END: "/api/authenticated/sync/presence/end",
    CLIENT_ERROR: "/api/authenticated/client-error",
  },

  // Admin endpoints
  ADMIN: {
    MEDIA: "/api/authenticated/admin/media",
    USERS: "/api/authenticated/admin/users",
    USER_RECENTLY_WATCHED: (userId: string) =>
      `/api/authenticated/admin/user-recently-watched/${userId}`,
    RECENTLY_WATCHED: "/api/authenticated/admin/recently-watched",
    LAST_SYNCED: "/api/authenticated/admin/lastsynced",
    SABNZBD: "/api/authenticated/admin/sabnzbd",
    RADARR: "/api/authenticated/admin/radarr",
    SONARR: "/api/authenticated/admin/sonarr",
    TDARR: "/api/authenticated/admin/tdarr",
    SERVERS: "/api/authenticated/admin/servers",
    DOCKERHUB: "/api/authenticated/admin/dockerhub-lastupdated",
    SERVER_LOAD: "/api/authenticated/admin/server-load",
    SERVER_PROCESSES: "/api/authenticated/admin/server-processes",
    SYNC_VERIFICATION: "/api/authenticated/admin/sync-verification",
    SYNC: "/api/authenticated/admin/sync",
    SYSTEM_STATUS_NOTIFICATION:
      "/api/authenticated/admin/system-status-notification",
    WIPE_DB: "/api/authenticated/admin/wipe-db",
  },
};

// Helper function to build query parameters
export function buildQueryParams(params: Record<string, unknown>): string {
  const searchParams = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      searchParams.append(key, value.toString());
    }
  });

  const queryString = searchParams.toString();
  return queryString ? `?${queryString}` : "";
}
