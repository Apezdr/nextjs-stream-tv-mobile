// The people of a cast past the ones a title's own answer held: when they
// are asked for, from where, and what a failure leaves on screen.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { ReactTestRenderer, act, create } from "react-test-renderer";

import {
  LoadedCastGroup,
  useCastGroup,
} from "@/src/data/hooks/queries/useCastQueries";
import { contentService } from "@/src/data/services/contentService";
import {
  CastGroup,
  CastRequest,
  castGroups,
  castRemainderLine,
} from "@/src/utils/cast";

jest.mock("@/src/data/services/contentService", () => ({
  contentService: { getCastPage: jest.fn() },
}));

const request = contentService.getCastPage as jest.Mock;

const person = (id: number) => ({
  id,
  name: `Person ${id}`,
  character: `Role ${id}`,
  profile_path: null,
});
const peopleFrom = (first: number, count: number) =>
  Array.from({ length: count }, (_, index) => person(first + index));

/** An episode as the watch page holds it: 24 of 100, and 24 of 30 guests. */
const [GUESTS, SERIES] = castGroups(
  {
    cast: peopleFrom(1, 24),
    castCount: 100,
    guestStars: peopleFrom(500, 24),
    guestStarsCount: 30,
  },
  { isEpisode: true },
);
const EPISODE: CastRequest = {
  mediaType: "tv",
  mediaId: "show-1",
  season: 1,
  episode: 3,
};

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

/** The hook in a view of its own, as a cast view holds it. */
function open(group: CastGroup | null, title: CastRequest | null = EPISODE) {
  const held: { current: LoadedCastGroup | null } = { current: null };
  const View = (props: { group: CastGroup | null }) => {
    held.current = useCastGroup(props.group, title);
    return null;
  };
  const tree = (shown: CastGroup | null) => (
    <QueryClientProvider client={queryClient}>
      <View group={shown} />
    </QueryClientProvider>
  );
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(tree(group));
  });
  mounted.add(renderer);
  return {
    get now() {
      return held.current as LoadedCastGroup;
    },
    show: (next: CastGroup | null) => act(() => renderer.update(tree(next))),
    close: () => {
      act(() => renderer.unmount());
      mounted.delete(renderer);
    },
  };
}

/** Lets a request finish and the view take its answer. */
async function settle(view: { now: LoadedCastGroup }) {
  for (let turn = 0; turn < 100; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
    if (!view.now.loadingMore) return;
  }
  throw new Error("The request never finished");
}

const more = async (view: { now: LoadedCastGroup }) => {
  act(() => view.now.loadMore());
  await settle(view);
};

const names = (view: { now: LoadedCastGroup }) =>
  view.now.group?.people.map((entry) => entry.name) ?? [];

describe("useCastGroup", () => {
  it("opens on the people it was handed and asks for nothing", () => {
    const view = open(SERIES);
    expect(view.now.group).toBe(SERIES);
    expect(view.now.hasMore).toBe(true);
    expect(view.now.loadingMore).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it("has nothing more for a group that arrived whole, or without a title to ask about", () => {
    const [whole] = castGroups(
      { cast: peopleFrom(1, 5) },
      { isEpisode: false },
    );
    const complete = open(whole);
    expect(complete.now.hasMore).toBe(false);
    act(() => complete.now.loadMore());

    const untitled = open(SERIES, null);
    expect(untitled.now.hasMore).toBe(false);
    act(() => untitled.now.loadMore());

    const none = open(null);
    expect(none.now.group).toBeNull();
    act(() => none.now.loadMore());

    expect(request).not.toHaveBeenCalled();
  });

  it("asks for the page after the people it holds, of the list the group continues", async () => {
    request.mockResolvedValue({ total: 100, people: peopleFrom(25, 48) });
    const view = open(SERIES);
    await more(view);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toEqual({
      mediaType: "tv",
      mediaId: "show-1",
      season: 1,
      episode: 3,
      group: "cast",
      offset: 24,
      limit: 48,
    });
    expect(names(view)).toHaveLength(72);
    expect(names(view).slice(22, 26)).toEqual([
      "Person 23",
      "Person 24",
      "Person 25",
      "Person 26",
    ]);
    expect(view.now.hasMore).toBe(true);
  });

  it("asks for an episode's guests by their own list", async () => {
    request.mockResolvedValue({ total: 30, people: peopleFrom(524, 6) });
    const view = open(GUESTS);
    await more(view);
    expect(request.mock.calls[0][0]).toMatchObject({
      group: "guestStars",
      offset: 24,
    });
    expect(names(view)).toHaveLength(30);
    expect(view.now.hasMore).toBe(false);
  });

  it("moves on by the people received and stops when the list ends", async () => {
    request
      // One of the 48 has no name: it is not shown, and it still counts.
      .mockResolvedValueOnce({
        total: 100,
        people: [{ id: 25 }, ...peopleFrom(26, 47)],
      })
      .mockResolvedValueOnce({ total: 100, people: peopleFrom(73, 28) });
    const view = open(SERIES);
    await more(view);
    expect(names(view)).toHaveLength(71);
    await more(view);

    expect(request.mock.calls.map(([params]) => params.offset)).toEqual([
      24, 72,
    ]);
    expect(names(view)).toHaveLength(99);
    expect(view.now.group?.received).toBe(100);
    expect(view.now.hasMore).toBe(false);
    // Everyone has arrived: nothing says "the first 99 of 100".
    expect(castRemainderLine(view.now.group as CastGroup)).toBeNull();

    await more(view);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("asks once while a page is on its way", async () => {
    let answer!: (body: unknown) => void;
    request.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const view = open(SERIES);
    act(() => view.now.loadMore());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
    expect(view.now.loadingMore).toBe(true);
    act(() => view.now.loadMore());
    act(() => view.now.loadMore());
    expect(request).toHaveBeenCalledTimes(1);

    answer({ total: 100, people: peopleFrom(25, 48) });
    await settle(view);
    expect(names(view)).toHaveLength(72);
  });

  it("keeps its people and stops asking when the server has no such route", async () => {
    request.mockRejectedValue(
      Object.assign(new Error("Not found"), { status: 404 }),
    );
    const view = open(SERIES);
    await more(view);

    expect(view.now.group).toBe(SERIES);
    expect(view.now.hasMore).toBe(false);
    expect(castRemainderLine(view.now.group as CastGroup)).toBe(
      "The first 24 of 100",
    );
    await more(view);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("counts an answer that is not a page as a failure, and does not repeat it", async () => {
    request.mockResolvedValue({ error: "Media not found" });
    const view = open(SERIES);
    await more(view);
    expect(view.now.group).toBe(SERIES);
    expect(view.now.hasMore).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("keeps the pages it has when a later one fails", async () => {
    request
      .mockResolvedValueOnce({ total: 100, people: peopleFrom(25, 48) })
      .mockRejectedValueOnce(
        Object.assign(new Error("Not found"), { status: 404 }),
      );
    const view = open(SERIES);
    await more(view);
    await more(view);
    expect(names(view)).toHaveLength(72);
    expect(view.now.hasMore).toBe(false);
    expect(castRemainderLine(view.now.group as CastGroup)).toBe(
      "The first 72 of 100",
    );
  });

  it("asks again when the view is opened again after a failure", async () => {
    request
      .mockRejectedValueOnce(
        Object.assign(new Error("Not found"), { status: 404 }),
      )
      .mockResolvedValueOnce({ total: 100, people: peopleFrom(25, 48) });
    const first = open(SERIES);
    await more(first);
    first.close();

    const second = open(SERIES);
    expect(second.now.hasMore).toBe(true);
    await more(second);
    expect(names(second)).toHaveLength(72);
    expect(request.mock.calls.map(([params]) => params.offset)).toEqual([
      24, 24,
    ]);
  });

  it("shows the pages it already has when the view is opened again, without asking", async () => {
    request.mockResolvedValue({ total: 100, people: peopleFrom(25, 48) });
    const first = open(SERIES);
    await more(first);
    first.close();

    const second = open(SERIES);
    expect(names(second)).toHaveLength(72);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("keeps each group's pages apart when the view changes group", async () => {
    request.mockImplementation(async ({ group }: { group: string }) =>
      group === "cast"
        ? { total: 100, people: peopleFrom(25, 48) }
        : { total: 30, people: peopleFrom(524, 6) },
    );
    const view = open(SERIES);
    await more(view);
    view.show(GUESTS);
    expect(names(view)).toHaveLength(24);
    expect(view.now.hasMore).toBe(true);
    await more(view);
    expect(names(view)).toHaveLength(30);

    view.show(SERIES);
    expect(names(view)).toHaveLength(72);
    expect(request).toHaveBeenCalledTimes(2);
  });
});
