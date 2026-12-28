import {
  CastPage,
  castGroupHeading,
  castGroups,
  castGroupWithPages,
  castHasMore,
  castInitials,
  castPeople,
  castPhotoUrl,
  castRail,
  castRemainderLine,
  castRequestGroup,
  castRows,
  castSummaryLine,
  castWantsMore,
  nextCastOffset,
  parseCastPage,
} from "@/src/utils/cast";

const person = (id: number, name: string, extra: object = {}) => ({
  id,
  name,
  character: `Role ${id}`,
  profile_path: `/p${id}.jpg`,
  ...extra,
});

/** An episode as the watch page receives it. */
const EPISODE = {
  cast: [
    person(1, "Rebecca Ferguson"),
    person(2, "Common"),
    person(3, "Tim Robbins"),
    person(4, "Harriet Walter"),
  ],
  castCount: 183,
  guestStars: [person(10, "Shane McRae"), person(11, "Will Patton")],
  guestStarsCount: 21,
};

describe("castGroups", () => {
  it("puts an episode's guest stars before the series cast, as the website does", () => {
    const groups = castGroups(EPISODE, { isEpisode: true });
    expect(groups.map((group) => [group.id, group.label])).toEqual([
      ["guests", "Guest stars"],
      ["series", "Series cast"],
    ]);
    expect(groups.map(castGroupHeading)).toEqual([
      "Guest stars · 21",
      "Series cast · 183",
    ]);
  });

  it("calls a film's or a show's cast Cast", () => {
    const groups = castGroups(EPISODE, { isEpisode: false });
    expect(groups.map(castGroupHeading)).toEqual(["Cast · 183"]);
  });

  it("leaves out a group with no one in it", () => {
    expect(
      castGroups(
        { cast: EPISODE.cast, guestStars: [] },
        { isEpisode: true },
      ).map((group) => group.id),
    ).toEqual(["series"]);
    expect(
      castGroups({ guestStars: [{ name: "" }] }, { isEpisode: true }),
    ).toEqual([]);
    expect(castGroups(null, { isEpisode: false })).toEqual([]);
    expect(castGroups({ cast: "nobody" }, { isEpisode: false })).toEqual([]);
  });

  it("counts the people it has when the server sends no count", () => {
    const [group] = castGroups({ cast: EPISODE.cast }, { isEpisode: false });
    expect(group.total).toBe(4);
    expect(castRemainderLine(group)).toBeNull();
  });

  it("says when a group is not showing everyone", () => {
    const [guests, series] = castGroups(EPISODE, { isEpisode: true });
    expect(castRemainderLine(guests)).toBe("The first 2 of 21");
    expect(castRemainderLine(series)).toBe("The first 4 of 183");
  });

  it("knows how much of the server's list arrived, the unnamed included", () => {
    const [group] = castGroups(
      {
        cast: [person(1, "Rebecca Ferguson"), { id: 2 }, person(3, "Common")],
        castCount: 3,
      },
      { isEpisode: false },
    );
    expect(group.people).toHaveLength(2);
    expect(group.received).toBe(3);
    // The whole list is here: two faces under a count of three is not
    // "the first 2 of 3".
    expect(castHasMore(group)).toBe(false);
    expect(castRemainderLine(group)).toBeNull();
  });
});

describe("the pages after a group's first people", () => {
  const page = (total: number, ...people: unknown[]): CastPage => ({
    total,
    people,
  });
  const [, SERIES] = castGroups(EPISODE, { isEpisode: true });

  it("asks the server for the list each group continues", () => {
    expect(castRequestGroup("guests")).toBe("guestStars");
    expect(castRequestGroup("series")).toBe("cast");
    expect(castRequestGroup("cast")).toBe("cast");
  });

  it("reads an answer, and refuses a body that is not one", () => {
    expect(
      parseCastPage({ total: 183, people: [person(5, "Avi Nash")] }),
    ).toEqual({ total: 183, people: [person(5, "Avi Nash")] });
    expect(parseCastPage({ total: 0, people: [] })).toEqual({
      total: 0,
      people: [],
    });
    expect(parseCastPage({ people: [] })).toBeNull();
    expect(parseCastPage({ total: 183 })).toBeNull();
    expect(parseCastPage({ error: "Media not found" })).toBeNull();
    expect(parseCastPage("<html>")).toBeNull();
    expect(parseCastPage(null)).toBeNull();
  });

  it("moves on by the people received, and stops at the end", () => {
    const three = page(183, person(5, "A"), { id: 6 }, person(7, "C"));
    // One of the three has no name and is not shown: it is still in the
    // server's list.
    expect(nextCastOffset(24, three)).toBe(27);
    expect(nextCastOffset(180, three)).toBeNull();
    expect(nextCastOffset(181, three)).toBeNull();
    // An empty page ends the list whatever its total says.
    expect(nextCastOffset(24, page(183))).toBeNull();
  });

  it("joins the pages to the group, in order", () => {
    const grown = castGroupWithPages(SERIES, [
      page(183, person(5, "Avi Nash"), { id: 6 }, person(7, "Rick Gomez")),
      page(183, person(8, "Clare Perkins")),
    ]);
    expect(grown.people.map((entry) => entry.name)).toEqual([
      "Rebecca Ferguson",
      "Common",
      "Tim Robbins",
      "Harriet Walter",
      "Avi Nash",
      "Rick Gomez",
      "Clare Perkins",
    ]);
    expect(grown.received).toBe(8);
    expect(grown.total).toBe(183);
    expect(castRemainderLine(grown)).toBe("The first 7 of 183");
    // The group it grew from is not changed.
    expect(SERIES.people).toHaveLength(4);
    expect(castGroupWithPages(SERIES, [])).toBe(SERIES);
  });

  it("keeps a person listed twice, each under a key of their own", () => {
    // Two roles: the server lists and counts both.
    const grown = castGroupWithPages(SERIES, [
      page(7, person(1, "Rebecca Ferguson"), person(9, "Iain Glen")),
      page(7, person(9, "Iain Glen")),
    ]);
    expect(grown.people.map((entry) => entry.name)).toEqual([
      "Rebecca Ferguson",
      "Common",
      "Tim Robbins",
      "Harriet Walter",
      "Rebecca Ferguson",
      "Iain Glen",
      "Iain Glen",
    ]);
    expect(new Set(grown.people.map((entry) => entry.key)).size).toBe(7);
    expect(castHasMore(grown)).toBe(false);
    expect(castRemainderLine(grown)).toBeNull();
  });

  it("takes the count from the last page, and never below the faces it has", () => {
    expect(
      castGroupWithPages(SERIES, [page(190, person(5, "Avi Nash"))]).total,
    ).toBe(190);
    // The list got shorter on the server after the title was loaded.
    const shrunk = castGroupWithPages(SERIES, [page(2)]);
    expect(shrunk.total).toBe(4);
    expect(castRemainderLine(shrunk)).toBeNull();
  });

  it("hands a page's people back as the same objects when another page joins", () => {
    const first = page(183, person(5, "Avi Nash"));
    const one = castGroupWithPages(SERIES, [first]);
    const two = castGroupWithPages(SERIES, [
      first,
      page(183, person(6, "Rick Gomez")),
    ]);
    expect(two.people[4]).toBe(one.people[4]);
    expect(two.people[0]).toBe(SERIES.people[0]);
  });
});

describe("castRail", () => {
  const [guests, series] = castGroups(EPISODE, { isEpisode: true });

  it("shows a group's first people and counts the rest of it", () => {
    const rail = castRail(series, 3);
    expect(rail.people.map((entry) => entry.name)).toEqual([
      "Rebecca Ferguson",
      "Common",
      "Tim Robbins",
    ]);
    // Of everyone in the group, not of the people that have arrived.
    expect(rail.more).toBe(180);
  });

  it("counts the people the server has not sent yet", () => {
    expect(castRail(series, 24)).toMatchObject({ more: 179 });
    expect(castRail(guests, 24).people).toHaveLength(2);
    expect(castRail(guests, 24).more).toBe(19);
  });

  it("leaves nothing out of a group it holds whole", () => {
    const [whole] = castGroups(
      { cast: [person(1, "Rebecca Ferguson"), person(2, "Common")] },
      { isEpisode: false },
    );
    expect(castRail(whole)).toEqual({ people: whole.people, more: 0 });
    expect(castRail(whole, 0)).toEqual({ people: [], more: 2 });
  });
});

describe("castRows", () => {
  const people = castPeople(
    Array.from({ length: 12 }, (_, index) =>
      person(index + 1, `P${index + 1}`),
    ),
  );

  it("puts the people in rows, the last one as short as it is", () => {
    const rows = castRows(people.slice(0, 9), 5);
    expect(rows.map((row) => row.people.map((entry) => entry.name))).toEqual([
      ["P1", "P2", "P3", "P4", "P5"],
      ["P6", "P7", "P8", "P9"],
    ]);
    expect(rows.map((row) => row.first)).toEqual([0, 5]);
  });

  it("keeps a row's key when the row fills up, and the rows that did not change", () => {
    const before = castRows(people.slice(0, 9), 5);
    const after = castRows(people, 5, before);
    expect(after.map((row) => row.key)).toEqual(["row-0", "row-1", "row-2"]);
    expect(after[1].key).toBe(before[1].key);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(after[1].people).toHaveLength(5);
  });

  it("does not hand back a row for other people or another width", () => {
    const before = castRows(people.slice(0, 10), 5);
    expect(castRows(people.slice(1, 11), 5, before)[0]).not.toBe(before[0]);
    expect(castRows(people.slice(0, 10), 4, before)[0]).not.toBe(before[0]);
    expect(castRows([], 5, before)).toEqual([]);
  });
});

describe("castWantsMore", () => {
  it("asks when the focus is in one of the last two rows", () => {
    // 24 people, five to a row: rows of 5, 5, 5, 5 and 4.
    expect(castWantsMore(0, 24, 5)).toBe(false);
    expect(castWantsMore(14, 24, 5)).toBe(false);
    expect(castWantsMore(15, 24, 5)).toBe(true);
    expect(castWantsMore(23, 24, 5)).toBe(true);
    // Eight to a row: three rows, and the first DOWN asks.
    expect(castWantsMore(7, 24, 8)).toBe(false);
    expect(castWantsMore(8, 24, 8)).toBe(true);
  });

  it("asks at once for a list of one or two rows, and never for an empty one", () => {
    expect(castWantsMore(0, 8, 8)).toBe(true);
    expect(castWantsMore(0, 0, 8)).toBe(false);
  });
});

describe("castPeople", () => {
  it("lists only people with a name, in the server's order", () => {
    const people = castPeople([
      person(1, "Rebecca Ferguson"),
      { id: 2, character: "Unnamed" },
      null,
      "Common",
      person(3, "  Tim Robbins  ", { character: "" }),
    ]);
    expect(people.map((entry) => [entry.name, entry.character])).toEqual([
      ["Rebecca Ferguson", "Role 1"],
      ["Tim Robbins", null],
    ]);
  });

  it("gives a person listed twice two keys", () => {
    const keys = castPeople([
      person(1, "Iain Glen"),
      person(1, "Iain Glen"),
    ]).map((entry) => entry.key);
    expect(new Set(keys).size).toBe(2);
  });
});

describe("castPhotoUrl", () => {
  it("asks TMDB for the portrait size, whichever form the path arrives in", () => {
    expect(castPhotoUrl("/abc.jpg")).toBe(
      "https://image.tmdb.org/t/p/h632/abc.jpg",
    );
    expect(castPhotoUrl("https://image.tmdb.org/t/p/original/abc.jpg")).toBe(
      "https://image.tmdb.org/t/p/h632/abc.jpg",
    );
    expect(
      castPhotoUrl("https://image.tmdb.org/t/p/w500/abc.jpg", "w185"),
    ).toBe("https://image.tmdb.org/t/p/w185/abc.jpg");
  });

  it("leaves another host's address alone, and has none for no path", () => {
    expect(castPhotoUrl("https://files.example/people/abc.jpg")).toBe(
      "https://files.example/people/abc.jpg",
    );
    expect(castPhotoUrl(null)).toBeNull();
    expect(castPhotoUrl("")).toBeNull();
    expect(castPhotoUrl(42)).toBeNull();
  });
});

describe("castInitials", () => {
  it("takes the first letters of the first two words", () => {
    expect(castInitials("Rebecca Ferguson")).toBe("RF");
    expect(castInitials("Common")).toBe("C");
    expect(castInitials("matt gomez hidaka")).toBe("MG");
  });
});

describe("castSummaryLine", () => {
  it("names up to three and counts the rest", () => {
    const [group] = castGroups(
      {
        cast: [
          person(1, "Matthew Rhys"),
          person(2, "Stephen Root"),
          person(3, "Kate O'Flynn"),
          person(4, "Dale Dickey"),
        ],
        castCount: 21,
      },
      { isEpisode: false },
    );
    expect(castSummaryLine(group)).toBe(
      "Cast: Matthew Rhys, Stephen Root, Kate O'Flynn +18",
    );
  });

  it("names fewer to keep to one line of the panel", () => {
    const [guests, series] = castGroups(EPISODE, { isEpisode: true });
    expect(castSummaryLine(guests)).toBe(
      "Guest stars: Shane McRae, Will Patton +19",
    );
    // Three names would run to 55 characters.
    expect(castSummaryLine(series)).toBe(
      "Series cast: Rebecca Ferguson, Common +181",
    );
    // One name stays, however long.
    expect(castSummaryLine(series, 10)).toBe(
      "Series cast: Rebecca Ferguson +182",
    );
  });

  it("counts nobody when everyone is named", () => {
    const [group] = castGroups(
      { cast: EPISODE.cast.slice(0, 2) },
      { isEpisode: false },
    );
    expect(castSummaryLine(group)).toBe("Cast: Rebecca Ferguson, Common");
  });
});
