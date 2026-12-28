/**
 * A season of a show for the TV player's episode overlay.
 *
 * The player holds the episodes of the season that is playing. Another
 * season is asked for when the viewer rests on its tab in the overlay, and
 * not before: opened on the season that is playing, the overlay asks for
 * nothing. The answer is the one
 * the title page keeps for its own episode list (`queryKeys.tvSeason`), so
 * a season looked at there is shown here at once, and the other way round.
 */
import { QueryClient, useQuery } from "@tanstack/react-query";

import { queryKeys } from "@/src/data/query/queryKeys";
import { shouldRetryQuery } from "@/src/data/query/queryState";
import { contentService } from "@/src/data/services/contentService";
import type { TVDeviceEpisode } from "@/src/data/types/content.types";
import { seasonEpisodesOf } from "@/src/utils/episodeOverlay";

// A season held this long is shown as it is. Past it, the season is shown
// and asked for again behind what is on screen: the viewer's progress in
// its episodes may have moved since.
const SEASON_FRESH_MS = 30 * 1000;
const SEASON_KEPT_MS = 10 * 60 * 1000;

export interface SeasonEpisodes {
  /** The season's episodes. Null while they are not held. */
  episodes: TVDeviceEpisode[] | null;
  /** They are on their way, with nothing to show meanwhile. */
  loading: boolean;
  /** They could not be had, and there is nothing to show. */
  failed: boolean;
}

/**
 * The episodes of `season` of the show `showId`. With `season` null nothing
 * is held or asked for. `ask` false holds the request back while a season
 * already held is still shown: the overlay keeps it false until the focus
 * has rested on the season's tab.
 */
export function useSeasonEpisodes(
  showId: string | null | undefined,
  season: number | null,
  ask: boolean,
): SeasonEpisodes {
  const wanted = !!showId && season != null;
  const query = useQuery({
    queryKey: queryKeys.tvSeason(showId ?? null, season ?? undefined),
    queryFn: () =>
      contentService.getTVMediaDetails({
        mediaType: "tv",
        mediaId: showId ?? "",
        season: season ?? undefined,
        includeWatchHistory: true,
      }),
    enabled: wanted && ask,
    staleTime: SEASON_FRESH_MS,
    gcTime: SEASON_KEPT_MS,
    // One more try, and none once the server is known down: the viewer is
    // looking at the row's empty place meanwhile.
    retry: (failureCount, error) => shouldRetryQuery(failureCount, error, 1),
  });

  const episodes = wanted ? seasonEpisodesOf(query.data) : null;
  // An answer that is not a season's fails as an error does. Until one or
  // the other, the season is on its way: waiting to be asked for counts,
  // since the row shows the same thing.
  const failed =
    wanted && !episodes && ask && (query.isError || query.isSuccess);
  return { episodes, loading: wanted && !episodes && !failed, failed };
}

/** The episodes of a season already held, without asking for anything. */
export function heldSeasonEpisodes(
  queryClient: QueryClient,
  showId: string | null | undefined,
  season: number | null | undefined,
): TVDeviceEpisode[] | null {
  if (!showId || season == null) return null;
  return seasonEpisodesOf(
    queryClient.getQueryData(queryKeys.tvSeason(showId, season)),
  );
}
