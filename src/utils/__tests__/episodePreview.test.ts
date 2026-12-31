// The episode picker's preview, without a screen: which seconds of an
// episode are asked for, the address that asks, and what a server's refusal
// means for the next ask.
import type { WatchHistory } from "@/src/data/types/content.types";
import {
  PREVIEW_BUSY_MAX_WAIT_MS,
  PREVIEW_BUSY_MIN_WAIT_MS,
  PREVIEW_BUSY_WAIT_MS,
  PREVIEW_PATIENCE_MS,
  PREVIEW_REST_MS,
  addressOrigin,
  clipBusyWaitMs,
  clipEpisodeKey,
  clipErrorStatus,
  clipPlayLimitSeconds,
  clipVerdict,
  clipWindowURL,
  createPreviewMemory,
  pausedLine,
  planPreviewClip,
  previewFacts,
  previewName,
  previewNote,
  previewWindow,
  serverClipStart,
} from "@/src/utils/episodePreview";

const MIN = 60_000;

const history = (
  playbackTime: number,
  rest: Partial<WatchHistory> = {},
): WatchHistory => ({
  playbackTime,
  lastWatched: "2026-12-28T00:00:00.000Z",
  isWatched: true,
  normalizedVideoId: null,
  ...rest,
});

// The two kinds of address the server sends (the hand-off doc).
const TRANSCODER =
  "https://transcoder.example.com/stream/a2V5/clip.mp4?priority=low";
const PROCESSOR =
  "https://media.example.com/videoClip/tv/Show%20Name/1/3/clip.mp4?priority=low";

describe("the waits", () => {
  it("asks after 0.3 s on a card and gives up after 4 s", () => {
    expect(PREVIEW_REST_MS).toBe(300);
    expect(PREVIEW_PATIENCE_MS).toBe(4000);
  });
});

describe("serverClipStart", () => {
  // The same answers as nextjs-stream's clipWindow gives for `start`.
  it("starts at 3200 s when five minutes follow the clip", () => {
    expect(serverClipStart(3600)).toBe(3200);
  });

  it("starts a third of the way into a shorter video", () => {
    expect(serverClipStart(52 * 60)).toBe(1040);
    expect(serverClipStart(22 * 60)).toBe(440);
  });

  it("keeps clear of the last five minutes when it can", () => {
    // 3500 s: 3200 is inside the last five minutes; a third is 1166.
    expect(serverClipStart(3500)).toBe(1166);
    // 400 s: a third is 133, but only 50 s lie before the last five minutes.
    expect(serverClipStart(400)).toBe(50);
  });

  it("starts at the beginning of a video too short for that", () => {
    expect(serverClipStart(300)).toBe(0);
    expect(serverClipStart(40)).toBe(0);
  });
});

describe("previewWindow", () => {
  it("is null for an episode whose length is not known", () => {
    expect(previewWindow({ durationMs: 0 })).toBeNull();
    expect(previewWindow({ durationMs: null })).toBeNull();
    expect(previewWindow({ durationMs: undefined })).toBeNull();
  });

  it("shows 15 to 30 s of an episode not yet started", () => {
    expect(previewWindow({ durationMs: 52 * MIN })).toEqual({
      start: 15,
      end: 30,
      kind: "not-started",
    });
  });

  it("shows the 15 s that end where the viewer stopped", () => {
    expect(
      previewWindow({ durationMs: 52 * MIN, watchHistory: history(1294.7) }),
    ).toEqual({ start: 1279, end: 1294, kind: "in-progress" });
  });

  it("shows the first 15 s for a viewer who stopped inside them", () => {
    expect(
      previewWindow({ durationMs: 52 * MIN, watchHistory: history(9) }),
    ).toEqual({ start: 0, end: 15, kind: "in-progress" });
  });

  it("shows the server's moment of an episode that was finished", () => {
    expect(
      previewWindow({
        durationMs: 52 * MIN,
        watchHistory: history(3100, { completed: true }),
      }),
    ).toEqual({ start: 1040, end: 1055, kind: "finished" });
  });

  it("goes by the server's verdict, not the position", () => {
    // Almost at the end, and the server says not finished.
    expect(
      previewWindow({
        durationMs: 52 * MIN,
        watchHistory: history(3100, { completed: false }),
      }),
    ).toEqual({ start: 3085, end: 3100, kind: "in-progress" });
  });

  it("never runs past the end of the episode", () => {
    // 20 s long: the last 15 s.
    expect(previewWindow({ durationMs: 20_000 })).toEqual({
      start: 5,
      end: 20,
      kind: "not-started",
    });
    // Shorter than a clip: all of it.
    expect(previewWindow({ durationMs: 8_000 })).toEqual({
      start: 0,
      end: 8,
      kind: "not-started",
    });
    // A position past the catalog's length, which the server calls unfinished.
    expect(
      previewWindow({
        durationMs: 10 * MIN,
        watchHistory: history(9999, { completed: false }),
      }),
    ).toEqual({ start: 585, end: 600, kind: "in-progress" });
  });
});

describe("addressOrigin", () => {
  it("is the scheme, host and port", () => {
    expect(addressOrigin("https://Media.Example:8443/stream/a/clip.mp4")).toBe(
      "https://media.example:8443",
    );
    expect(addressOrigin("http://10.0.2.2:8787/clip.mp4?x=1")).toBe(
      "http://10.0.2.2:8787",
    );
  });

  it("is null for what is not an address", () => {
    expect(addressOrigin("/relative/path")).toBeNull();
    expect(addressOrigin(null)).toBeNull();
    expect(addressOrigin(undefined)).toBeNull();
  });
});

describe("clipWindowURL", () => {
  it("adds the window to the server's clip address and changes nothing else", () => {
    expect(clipWindowURL(TRANSCODER, { start: 1277, end: 1292 })).toBe(
      `${TRANSCODER}&start=1277&end=1292`,
    );
    expect(clipWindowURL(PROCESSOR, { start: 15, end: 30 })).toBe(
      `${PROCESSOR}&start=15&end=30`,
    );
  });

  it("asks in whole seconds", () => {
    expect(clipWindowURL(TRANSCODER, { start: 0.9, end: 15.9 })).toBe(
      `${TRANSCODER}&start=0&end=15`,
    );
  });

  it("replaces a window the address already had", () => {
    expect(
      clipWindowURL(`${TRANSCODER}&start=1&end=2`, { start: 15, end: 30 }),
    ).toBe(`${TRANSCODER}&start=15&end=30`);
  });

  it("writes an address that had no query", () => {
    expect(
      clipWindowURL("https://t.example.com/stream/k/clip.mp4", {
        start: 15,
        end: 30,
      }),
    ).toBe("https://t.example.com/stream/k/clip.mp4?start=15&end=30");
  });

  it("is null without an address or with nothing in the window", () => {
    expect(clipWindowURL(undefined, { start: 0, end: 15 })).toBeNull();
    expect(clipWindowURL("", { start: 0, end: 15 })).toBeNull();
    expect(
      clipWindowURL("/stream/k/clip.mp4", { start: 0, end: 15 }),
    ).toBeNull();
    expect(clipWindowURL(TRANSCODER, { start: 15, end: 15 })).toBeNull();
    expect(clipWindowURL(TRANSCODER, { start: -1, end: 14 })).toBeNull();
  });
});

describe("clipPlayLimitSeconds", () => {
  it("leaves room for a clip that begins up to 5 s early", () => {
    expect(clipPlayLimitSeconds({ start: 15, end: 30 })).toBe(21);
    expect(clipPlayLimitSeconds({ start: 0, end: 8 })).toBe(14);
  });
});

describe("clipErrorStatus", () => {
  it("reads the status from what the player says of a failed load", () => {
    expect(
      clipErrorStatus(
        "A playback exception has occurred: Source error [ERROR_CODE_IO_BAD_HTTP_STATUS] InvalidResponseCodeException: Response code: 429",
      ),
    ).toBe(429);
    expect(clipErrorStatus("Response code: 404")).toBe(404);
  });

  it("is null when no status is named", () => {
    expect(
      clipErrorStatus(
        "A playback exception has occurred: Source error [ERROR_CODE_IO_NETWORK_CONNECTION_FAILED] HttpDataSourceException: unexpected end of stream",
      ),
    ).toBeNull();
    expect(clipErrorStatus(undefined)).toBeNull();
    expect(clipErrorStatus(null)).toBeNull();
  });

  it("takes the status the player names before the one in its message", () => {
    expect(clipErrorStatus("Source error", 429)).toBe(429);
    expect(clipErrorStatus("Response code: 404", 422)).toBe(422);
    expect(clipErrorStatus(undefined, 501)).toBe(501);
  });

  it("falls back to the message when the player names none", () => {
    expect(clipErrorStatus("Response code: 404", null)).toBe(404);
    expect(clipErrorStatus("Response code: 404", undefined)).toBe(404);
    // Not a status.
    expect(clipErrorStatus("Response code: 404", 0)).toBe(404);
    expect(clipErrorStatus("unexpected end of stream", null)).toBeNull();
  });
});

describe("clipBusyWaitMs", () => {
  const NOW = Date.parse("2026-12-31T20:00:00Z");

  it("waits as many seconds as the server asked", () => {
    expect(clipBusyWaitMs("5", NOW)).toBe(5_000);
    expect(clipBusyWaitMs(" 45 ", NOW)).toBe(45_000);
  });

  it("reads a date as the time until it", () => {
    expect(clipBusyWaitMs("Thu, 31 Dec 2026 20:00:20 GMT", NOW)).toBe(20_000);
  });

  it("waits the usual 30 s when the server did not say, or said nothing readable", () => {
    for (const header of [undefined, null, "", "  ", "soon", "-5", "1.5"]) {
      expect(clipBusyWaitMs(header, NOW)).toBe(PREVIEW_BUSY_WAIT_MS);
    }
  });

  it("never waits less than 1 s or more than 5 min", () => {
    expect(clipBusyWaitMs("0", NOW)).toBe(PREVIEW_BUSY_MIN_WAIT_MS);
    // A date that has passed.
    expect(clipBusyWaitMs("Thu, 31 Dec 2026 19:59:00 GMT", NOW)).toBe(
      PREVIEW_BUSY_MIN_WAIT_MS,
    );
    expect(clipBusyWaitMs("3600", NOW)).toBe(PREVIEW_BUSY_MAX_WAIT_MS);
    expect(clipBusyWaitMs("Fri, 01 Jan 2027 20:00:00 GMT", NOW)).toBe(
      PREVIEW_BUSY_MAX_WAIT_MS,
    );
  });
});

describe("clipVerdict", () => {
  it("takes 429 for a busy server", () => {
    expect(clipVerdict(429)).toBe("busy");
  });

  it("takes the servers' refusals as final for the episode", () => {
    for (const status of [400, 404, 422, 501]) {
      expect(clipVerdict(status)).toBe("refused");
    }
    // Any other answer that says the request itself is wrong.
    expect(clipVerdict(403)).toBe("refused");
    expect(clipVerdict(406)).toBe("refused");
  });

  it("remembers nothing of a failure that says nothing of the clip", () => {
    for (const status of [null, 408, 500, 502, 503, 504]) {
      expect(clipVerdict(status)).toBe("failed");
    }
  });
});

describe("what is remembered of the servers' answers", () => {
  it("names an episode's clip by its address without the query", () => {
    expect(clipEpisodeKey(`${TRANSCODER}&start=15&end=30`)).toBe(
      "https://transcoder.example.com/stream/a2V5/clip.mp4",
    );
  });

  it("keeps a refusal for that episode, whatever the window", () => {
    const memory = createPreviewMemory();
    memory.refuse(`${TRANSCODER}&start=15&end=30`);
    expect(memory.isRefused(TRANSCODER)).toBe(true);
    expect(memory.isRefused(`${TRANSCODER}&start=100&end=115`)).toBe(true);
    expect(
      memory.isRefused(
        "https://transcoder.example.com/stream/b3RoZXI/clip.mp4?priority=low",
      ),
    ).toBe(false);
  });

  it("leaves a busy server alone for 30 s, and its other episodes with it", () => {
    const memory = createPreviewMemory();
    const other =
      "https://transcoder.example.com/stream/b3RoZXI/clip.mp4?priority=low";
    memory.busy(TRANSCODER, 1_000);
    expect(memory.isBusy(TRANSCODER, 1_001)).toBe(true);
    expect(memory.isBusy(other, 1_000 + PREVIEW_BUSY_WAIT_MS - 1)).toBe(true);
    expect(memory.isBusy(other, 1_000 + PREVIEW_BUSY_WAIT_MS)).toBe(false);
    // Another server was never busy.
    expect(memory.isBusy(PROCESSOR, 1_001)).toBe(false);
  });

  it("waits as long as the server asked, when that is known", () => {
    const memory = createPreviewMemory();
    memory.busy(TRANSCODER, 1_000, 5_000);
    expect(memory.isBusy(TRANSCODER, 5_999)).toBe(true);
    expect(memory.isBusy(TRANSCODER, 6_000)).toBe(false);
  });

  it("forgets everything when cleared", () => {
    const memory = createPreviewMemory();
    memory.refuse(TRANSCODER);
    memory.busy(PROCESSOR, 0);
    memory.clear();
    expect(memory.isRefused(TRANSCODER)).toBe(false);
    expect(memory.isBusy(PROCESSOR, 1)).toBe(false);
  });
});

describe("planPreviewClip", () => {
  const episode = (overrides: {
    clipBaseURL?: string;
    duration?: number;
    watchHistory?: WatchHistory;
  }) => ({
    clipBaseURL: TRANSCODER,
    duration: 52 * MIN,
    ...overrides,
  });

  it("asks for the viewer's window of the episode", () => {
    const memory = createPreviewMemory();
    expect(planPreviewClip(episode({}), memory, 0)).toEqual({
      clip: {
        uri: `${TRANSCODER}&start=15&end=30`,
        window: { start: 15, end: 30, kind: "not-started" },
        clipBaseURL: TRANSCODER,
      },
      why: null,
    });
    expect(
      planPreviewClip(episode({ watchHistory: history(1294.7) }), memory, 0)
        .clip?.uri,
    ).toBe(`${TRANSCODER}&start=1279&end=1294`);
  });

  it("asks nobody for an episode the server sent no clip address with", () => {
    const memory = createPreviewMemory();
    expect(planPreviewClip({ duration: 52 * MIN }, memory, 0)).toEqual({
      clip: null,
      why: "no-address",
    });
    expect(
      planPreviewClip(episode({ clipBaseURL: "/not/an/address" }), memory, 0),
    ).toEqual({ clip: null, why: "no-address" });
  });

  it("asks for nothing when the episode's length is not known", () => {
    expect(
      planPreviewClip(episode({ duration: 0 }), createPreviewMemory(), 0),
    ).toEqual({ clip: null, why: "no-length" });
  });

  it("does not ask again for an episode that was refused", () => {
    const memory = createPreviewMemory();
    memory.refuse(`${TRANSCODER}&start=15&end=30`);
    expect(planPreviewClip(episode({}), memory, 0)).toEqual({
      clip: null,
      why: "refused",
    });
  });

  it("asks a busy server for nothing until its wait is over", () => {
    const memory = createPreviewMemory();
    memory.busy(TRANSCODER, 10_000);
    expect(planPreviewClip(episode({}), memory, 20_000)).toEqual({
      clip: null,
      why: "busy",
    });
    expect(
      planPreviewClip(episode({}), memory, 10_000 + PREVIEW_BUSY_WAIT_MS).clip,
    ).not.toBeNull();
  });
});

describe("previewNote", () => {
  it("says which part of the episode the clip is", () => {
    expect(previewNote("in-progress")).toBe("Where you left off");
    expect(previewNote("finished")).toBe("Preview");
    expect(previewNote("not-started")).toBe("Preview");
  });
});

describe("pausedLine", () => {
  it("names the episode under the stage", () => {
    expect(pausedLine({ episodeNumber: 3, title: "The Ferry" })).toBe(
      "Paused · E3 · The Ferry",
    );
    expect(pausedLine({ episodeNumber: 3, title: "" })).toBe(
      "Paused · Episode 3",
    );
  });

  it("names its season for a show that offers more than one", () => {
    expect(pausedLine({ episodeNumber: 3, title: "The Ferry" }, 2)).toBe(
      "Paused · S2 · E3 · The Ferry",
    );
    expect(pausedLine({ episodeNumber: 1, title: "Behind It" }, 0)).toBe(
      "Paused · Specials · E1 · Behind It",
    );
  });
});

describe("previewName", () => {
  it("is the episode's own name, or its number for one without", () => {
    expect(previewName({ episodeNumber: 3, title: " The Ferry " })).toBe(
      "The Ferry",
    );
    expect(previewName({ episodeNumber: 3, title: "" })).toBe("Episode 3");
  });
});

describe("previewFacts", () => {
  it("names the episode and its length", () => {
    expect(
      previewFacts({ seasonNumber: 1, episodeNumber: 3, durationMs: 52 * MIN }),
    ).toBe("S1 · E3 · 52 min");
  });

  it("says how much is left of one in progress", () => {
    expect(
      previewFacts({
        seasonNumber: 2,
        episodeNumber: 7,
        durationMs: 52 * MIN,
        watchHistory: history(30 * 60),
      }),
    ).toBe("S2 · E7 · 52 min · 22 min left");
  });

  it("says an episode was watched", () => {
    expect(
      previewFacts({
        seasonNumber: 0,
        episodeNumber: 1,
        durationMs: 52 * MIN,
        watchHistory: history(3100, { completed: true }),
      }),
    ).toBe("Specials · E1 · 52 min · Watched");
  });

  it("leaves out what is not known", () => {
    expect(
      previewFacts({ seasonNumber: null, episodeNumber: 4, durationMs: 0 }),
    ).toBe("E4");
  });
});
