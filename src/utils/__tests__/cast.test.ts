import {
  castGroupHeading,
  castGroups,
  castInitials,
  castPeople,
  castPhotoUrl,
  castRemainderLine,
  castSummaryLine,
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
