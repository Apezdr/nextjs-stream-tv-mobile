/**
 * The rest of a title's cast (contract §7.3).
 *
 * `/media` sends the first 24 people of a group and the count of all of
 * them. The others come from `/media/cast` a page at a time, and only when
 * a viewer walks toward them: a cast view opens on what the title's own
 * answer held and asks for nothing.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import { queryKeys } from "@/src/data/query/queryKeys";
import { shouldRetryQuery } from "@/src/data/query/queryState";
import { contentService } from "@/src/data/services/contentService";
import {
  CAST_PAGE_LIMIT,
  CastGroup,
  CastPage,
  CastRequest,
  castGroupWithPages,
  castHasMore,
  castRequestGroup,
  nextCastOffset,
  parseCastPage,
} from "@/src/utils/cast";

// Pages are kept this long after their view closes, so that opening the
// list again asks for nothing.
const CAST_PAGES_KEPT_MS = 60 * 60 * 1000;

const NO_PAGES: readonly CastPage[] = [];

/** An answer that is not a page: asking again would get the same. */
class UnreadableCastPage extends Error {}

export interface LoadedCastGroup {
  /** The group with every page that has arrived. Null without a group. */
  group: CastGroup | null;
  /** There are people past the ones held, and they can be asked for. */
  hasMore: boolean;
  /** A page is on its way. */
  loadingMore: boolean;
  /** Ask for the next page. Does nothing when there is none to ask for. */
  loadMore: () => void;
}

/**
 * One group of a cast and the pages that follow it. `group` is the one the
 * title's own answer held; `request` names the title (null: nothing is
 * asked for, and the group stays as it is).
 *
 * A request that fails ends the asking for as long as this view is open:
 * the list keeps its people and says it is not showing everyone. A server
 * without the route fails this way. Opening the view again asks again.
 */
export function useCastGroup(
  group: CastGroup | null | undefined,
  request: CastRequest | null | undefined,
): LoadedCastGroup {
  const start = group?.received ?? 0;
  const list = group ? castRequestGroup(group.id) : "cast";
  const mediaType = request?.mediaType ?? "movie";
  const mediaId = request?.mediaId ?? "";
  const season = request?.season;
  const episode = request?.episode;

  const query = useInfiniteQuery({
    queryKey: queryKeys.castPages({
      mediaType,
      mediaId,
      season,
      episode,
      group: list,
      start,
    }),
    queryFn: async ({ pageParam, signal }): Promise<CastPage> => {
      const page = parseCastPage(
        await contentService.getCastPage(
          {
            mediaType,
            mediaId,
            season,
            episode,
            group: list,
            offset: pageParam,
            limit: CAST_PAGE_LIMIT,
          },
          signal,
        ),
      );
      if (!page) {
        throw new UnreadableCastPage(
          "The cast page is not in the expected form",
        );
      }
      return page;
    },
    initialPageParam: start,
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      nextCastOffset(lastOffset, lastPage) ?? undefined,
    // Never by itself: only `loadMore` asks. A refetch would also ask for
    // every page again, one after another.
    enabled: false,
    staleTime: Infinity,
    gcTime: CAST_PAGES_KEPT_MS,
    retry: (failureCount, error) =>
      !(error instanceof UnreadableCastPage) &&
      shouldRetryQuery(failureCount, error, 2),
  });

  // Which list a failure belongs to: the hook outlives a change of group.
  const listId = `${mediaType}:${mediaId}:${season ?? ""}:${episode ?? ""}:${list}:${start}`;
  const [failedList, setFailedList] = useState<string | null>(null);
  const failed = failedList === listId;

  const pages = query.data?.pages ?? NO_PAGES;
  const loaded = useMemo(
    () => (group ? castGroupWithPages(group, pages) : null),
    [group, pages],
  );

  const hasMore =
    !!group &&
    !!request &&
    !failed &&
    (query.data ? query.hasNextPage : castHasMore(group));
  const loadingMore = query.isFetching;

  const { fetchNextPage } = query;
  const loadMore = useCallback(() => {
    if (!hasMore || loadingMore) return;
    // Without a page yet this asks for the first, from `start`.
    void fetchNextPage({ cancelRefetch: false }).then((result) => {
      if (result.isError) setFailedList(listId);
    });
  }, [hasMore, loadingMore, fetchNextPage, listId]);

  return { group: loaded, hasMore, loadingMore, loadMore };
}
