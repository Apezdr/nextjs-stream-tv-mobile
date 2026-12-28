// A season of a show for the episode overlay: when it is asked for, what is
// held meanwhile, and what the title page's copy of it is worth.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import {
  SeasonEpisodes,
  heldSeasonEpisodes,
  useSeasonEpisodes,
} from "@/src/data/hooks/queries/useSeasonEpisodes";
import { queryKeys } from "@/src/data/query/queryKeys";
import { contentService } from "@/src/data/services/contentService";

jest.mock("@/src/data/services/contentService", () => ({
  contentService: { getTVMediaDetails: jest.fn() },
}));

const request = contentService.getTVMediaDetails as jest.Mock;

const episodes = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    episodeNumber: index + 1,
    title: `Part ${index + 1}`,
  }));

const mounted = new Set<ReactTestRenderer>();
let queryClient: QueryClient;

beforeEach(() => {
  queryClient = new QueryClient();
  request.mockReset();
});
afterEach(() => {
  act(() => mounted.forEach((renderer) => renderer.unmount()));
  mounted.clear();
  queryClient.clear();
});

interface Asked {
  showId: string | null;
  season: number | null;
  ask: boolean;
}

/** The hook in a view of its own, as the overlay holds it. */
function open(first: Asked) {
  const held: { current: SeasonEpisodes | null } = { current: null };
  const View = ({ showId, season, ask }: Asked) => {
    held.current = useSeasonEpisodes(showId, season, ask);
    return null;
  };
  const tree = (asked: Asked) => (
    <QueryClientProvider client={queryClient}>
      <View {...asked} />
    </QueryClientProvider>
  );
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(tree(first));
  });
  mounted.add(renderer);
  return {
    get now() {
      return held.current as SeasonEpisodes;
    },
    show: (next: Asked) => act(() => renderer.update(tree(next))),
  };
}

/** Lets a request finish and the view take its answer. */
async function settle(view: { now: SeasonEpisodes }) {
  for (let turn = 0; turn < 100; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
    if (!view.now.loading) return;
  }
  throw new Error("The request never finished");
}

describe("useSeasonEpisodes", () => {
  it("holds and asks for nothing without a season, or a show", () => {
    const none = open({ showId: "show-1", season: null, ask: true });
    expect(none.now).toEqual({ episodes: null, loading: false, failed: false });
    const unnamed = open({ showId: null, season: 2, ask: true });
    expect(unnamed.now).toEqual({
      episodes: null,
      loading: false,
      failed: false,
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("waits to be told to ask, then asks for the season with the viewer's history", async () => {
    request.mockResolvedValue({ episodes: episodes(6) });
    const view = open({ showId: "show-1", season: 2, ask: false });
    expect(view.now).toEqual({ episodes: null, loading: true, failed: false });
    expect(request).not.toHaveBeenCalled();

    view.show({ showId: "show-1", season: 2, ask: true });
    await settle(view);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({
      mediaType: "tv",
      mediaId: "show-1",
      season: 2,
      includeWatchHistory: true,
    });
    expect(view.now.episodes).toHaveLength(6);
    expect(view.now.failed).toBe(false);
  });

  it("shows the title page's copy of a season at once, asked or not", () => {
    queryClient.setQueryData(queryKeys.tvSeason("show-1", 3), {
      episodes: episodes(4),
    });
    const view = open({ showId: "show-1", season: 3, ask: false });
    expect(view.now.episodes).toHaveLength(4);
    expect(view.now.loading).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(heldSeasonEpisodes(queryClient, "show-1", 3)).toHaveLength(4);
    expect(heldSeasonEpisodes(queryClient, "show-1", 2)).toBeNull();
    expect(heldSeasonEpisodes(queryClient, null, 3)).toBeNull();
  });

  it("fails on an answer the server refuses, and on one that is not a season's", async () => {
    request.mockRejectedValueOnce(
      Object.assign(new Error("Not found"), { status: 404 }),
    );
    const refused = open({ showId: "show-1", season: 2, ask: true });
    await settle(refused);
    expect(refused.now).toEqual({
      episodes: null,
      loading: false,
      failed: true,
    });

    request.mockResolvedValueOnce({ title: "The show, without episodes" });
    const unreadable = open({ showId: "show-1", season: 4, ask: true });
    await settle(unreadable);
    expect(unreadable.now).toEqual({
      episodes: null,
      loading: false,
      failed: true,
    });
  });
});
