import type { TVDeviceEpisode } from "@/src/data/types/content.types";
import type { DirectPlayInfo } from "@/src/data/types/directPlay.types";
import {
  fileFacts,
  fileInfoSections,
  fileRangeName,
  formatBytes,
  formatExactLength,
  formatInfoDate,
  infoCastLines,
  infoEpisodeLine,
  infoFactsLine,
  infoTimeLine,
  fileInfoBlocks,
  nextEpisodeLabel,
  nextEpisodeOf,
  playbackFactsColumns,
  playingSoundLine,
} from "@/src/utils/playerInfo";

const episode = (episodeNumber: number, title = ""): TVDeviceEpisode =>
  ({ episodeNumber, title, duration: 48 * 60_000 }) as TVDeviceEpisode;

/** A 4K Dolby Vision remux, as the catalog stores it. */
const FILM = {
  type: "movie",
  title: "Blade Runner 2049",
  duration: 9_847_000,
  releaseDate: "2017-10-04",
  hdr: "Dolby Vision",
  dimensions: "3840x2160",
  size: 66_571_993_088,
  primaryContainer: "mkv",
  mediaLastModified: "2024-05-01T10:00:00.000Z",
  initialDiscoveryDate: "2024-03-12T08:30:00.000Z",
  chapterURL: "https://files.example/chapters.vtt",
  playbackSource: "jit",
  mediaQuality: {
    format: "Dolby Vision",
    bitDepth: 10,
    colorSpace: "YUV",
    transferCharacteristics: "PQ",
    viewingExperience: { dolbyVision: true },
  },
  metadata: {
    rating: "R",
    genres: [{ name: "Sci-Fi" }, { name: "Drama" }, { name: "Mystery" }],
  },
  captionURLs: {
    English: { srcLang: "en", url: "https://files.example/en.srt" },
    "Spanish - Auto Generated": {
      srcLang: "es",
      url: "https://files.example/es",
      pending: true,
    },
  },
  sources: [
    {
      url: "https://files.example/br2049-1080.mp4",
      filename: "Blade.Runner.2049.1080p.mp4",
      container: "mp4",
      size: 8_589_934_592,
      dimensions: "1920x800",
    },
    {
      url: "https://files.example/br2049.mkv",
      filename: "Blade.Runner.2049.2160p.mkv",
      container: "mkv",
      formatName: "matroska,webm",
      videoCodec: "hevc",
      pixFmt: "yuv420p10le",
      fieldOrder: "progressive",
      audioTrackCount: 3,
      audioLanguages: ["en", "de"],
      isPrimary: true,
    },
  ],
  cast: [
    { id: 1, name: "Ryan Gosling" },
    { id: 2, name: "Harrison Ford" },
    { id: 3, name: "Ana de Armas" },
    { id: 4, name: "Sylvia Hoeks" },
  ],
  castCount: 24,
};

/** The transcoder's reading of the same file. */
const VERDICT: DirectPlayInfo = {
  hls: { offered: false, reason: "segment-budget" },
  file: {
    available: true,
    sizeBytes: 66_571_993_088,
    container: "matroska",
    videoCodec: "hevc",
    videoCodecs: "hvc1.2.4.L153.B0",
    width: 3840,
    height: 2160,
    frameRate: 23.976023976,
    bitDepth: 10,
    dvProfile: 7,
    audioTracks: [
      { index: 0, codec: "truehd", channels: 8, language: "en", default: true },
      { index: 1, codec: "ac3", channels: 6, language: "de" },
      {
        index: 2,
        codec: "ac3",
        channels: 2,
        language: "en",
        title: "Director's commentary",
        descriptive: true,
      },
    ],
  },
  reasonCopy: "This file's structure exceeds streaming limits.",
};

describe("infoEpisodeLine", () => {
  it("puts the season and episode before the episode's name", () => {
    expect(
      infoEpisodeLine({
        seasonNumber: 1,
        episodeNumber: 3,
        title: "The Long Night",
      }),
    ).toBe("S1 · E3 · The Long Night");
  });

  it("writes the numbers out for an episode with no name of its own", () => {
    expect(
      infoEpisodeLine({
        seasonNumber: 2,
        episodeNumber: 4,
        title: "Episode 4",
      }),
    ).toBe("Season 2 · Episode 4");
    expect(infoEpisodeLine({ seasonNumber: 2, episodeNumber: 4 })).toBe(
      "Season 2 · Episode 4",
    );
  });

  it("calls season 0 the specials", () => {
    expect(
      infoEpisodeLine({ seasonNumber: 0, episodeNumber: 2, title: "Pilot" }),
    ).toBe("Specials · E2 · Pilot");
  });

  it("leaves a season it was not told out, and a film's line empty", () => {
    expect(infoEpisodeLine({ episodeNumber: 5, title: "Lodging" })).toBe(
      "E5 · Lodging",
    );
    expect(infoEpisodeLine({})).toBeNull();
  });
});

describe("infoFactsLine", () => {
  it("gives a film its year, rating, length and two genres", () => {
    expect(infoFactsLine(FILM, { isEpisode: false })).toBe(
      "2017 · R · 2 h 44 min · Sci-Fi · Drama",
    );
  });

  it("gives an episode the day it aired", () => {
    expect(
      infoFactsLine(
        {
          duration: 48 * 60_000,
          metadata: {
            air_date: "2024-03-12",
            rating: "TV-MA",
            genres: [{ name: "Drama" }],
          },
        },
        { isEpisode: true },
      ),
    ).toBe("Mar 12, 2024 · TV-MA · 48 min · Drama");
  });

  it("says only what the record holds", () => {
    expect(infoFactsLine({ duration: 60_000 }, { isEpisode: true })).toBe(
      "1 min",
    );
    expect(infoFactsLine({}, { isEpisode: false })).toBeNull();
    expect(infoFactsLine(null, { isEpisode: false })).toBeNull();
  });

  it("reads a date without moving it across a time zone", () => {
    expect(formatInfoDate("2024-01-01T00:30:00.000Z")).toBe("Jan 1, 2024");
    expect(formatInfoDate("yesterday")).toBeNull();
  });
});

describe("infoTimeLine", () => {
  const now = new Date(2026, 11, 27, 21, 30, 0);

  it("says how much is left and when it ends", () => {
    const line = infoTimeLine({
      positionSeconds: 17 * 60,
      durationSeconds: 48 * 60,
      playing: true,
      now,
    });
    expect(line).toMatch(/^31 min left · Ends at 10:01/);
  });

  it("names no end while paused", () => {
    expect(
      infoTimeLine({
        positionSeconds: 60 * 60,
        durationSeconds: 164 * 60,
        playing: false,
        now,
      }),
    ).toBe("1 h 44 min left");
  });

  it("says nothing before the length is known or as the title ends", () => {
    expect(
      infoTimeLine({
        positionSeconds: 0,
        durationSeconds: 0,
        playing: true,
        now,
      }),
    ).toBeNull();
    expect(
      infoTimeLine({
        positionSeconds: 2870,
        durationSeconds: 2880,
        playing: true,
        now,
      }),
    ).toBeNull();
  });
});

describe("infoCastLines", () => {
  it("names the first three and counts the rest from the server's total", () => {
    expect(infoCastLines(FILM)).toEqual([
      "Cast: Ryan Gosling, Harrison Ford, Ana de Armas +21",
    ]);
  });

  it("gives an episode's guests a line of their own", () => {
    expect(
      infoCastLines({
        cast: [{ name: "Matthew Rhys" }],
        castCount: 1,
        guestStars: [{ name: "Jane Roe" }, { name: "John Doe" }],
        guestStarsCount: 2,
      }),
    ).toEqual(["Cast: Matthew Rhys", "Guests: Jane Roe, John Doe"]);
  });

  it("is empty for a record without people", () => {
    expect(infoCastLines({ cast: [], guestStars: null })).toEqual([]);
    expect(infoCastLines(null)).toEqual([]);
  });
});

describe("the next episode", () => {
  const season = [episode(1, "Arrival"), episode(3, "Lodging"), episode(2)];

  it("is the next number up in the season, whatever the order", () => {
    expect(nextEpisodeOf(season, 1)?.episodeNumber).toBe(2);
    expect(nextEpisodeOf(season, 2)?.episodeNumber).toBe(3);
  });

  it("is none after the season's last, or without a season", () => {
    expect(nextEpisodeOf(season, 3)).toBeNull();
    expect(nextEpisodeOf(undefined, 1)).toBeNull();
    expect(nextEpisodeOf(season, undefined)).toBeNull();
  });

  it("is named as the episode overlay names it", () => {
    expect(nextEpisodeLabel(episode(3, "Lodging"))).toBe("Next: E3 · Lodging");
    expect(nextEpisodeLabel(episode(2))).toBe("Next: Episode 2");
  });
});

describe("fileFacts", () => {
  it("describes the file from the catalog and the transcoder's reading", () => {
    expect(fileFacts(FILM, VERDICT)).toEqual({
      picture: "4K · Dolby Vision · HEVC 10-bit",
      sound: "English · TrueHD 7.1 · 3 tracks",
    });
  });

  it("counts tracks and names languages when the format is not known", () => {
    expect(fileFacts(FILM, null)).toEqual({
      picture: "4K · Dolby Vision · HEVC 10-bit",
      sound: "3 tracks · English, Deutsch",
    });
  });

  it("calls a picture that is not HDR plain SDR", () => {
    expect(
      fileFacts({ hdr: "10-bit SDR (BT.709)", dimensions: "1920x1080" }, null),
    ).toEqual({ picture: "1080p · SDR", sound: null });
    expect(fileRangeName({ hdr: "HDR10" }, null)).toBe("HDR10");
  });

  it("never hears a commentary as the file's sound", () => {
    const verdict: DirectPlayInfo = {
      hls: { offered: true },
      file: {
        available: true,
        audioTracks: [
          {
            index: 0,
            codec: "ac3",
            channels: 2,
            language: "en",
            descriptive: true,
          },
          { index: 1, codec: "eac3", channels: 6, language: "en" },
        ],
      },
    };
    expect(fileFacts({}, verdict).sound).toBe(
      "English · Dolby Digital+ 5.1 · 2 tracks",
    );
  });

  it("has nothing to say about a record that holds nothing", () => {
    expect(fileFacts(null, undefined)).toEqual({ picture: null, sound: null });
  });
});

describe("playingSoundLine", () => {
  it("names the language and the Audio tab's name for the format", () => {
    expect(
      playingSoundLine(
        { language: "en-US", label: "English" },
        "Dolby Digital+ 5.1",
      ),
    ).toBe("English · Dolby Digital+ 5.1");
  });

  it("reads the format off the track when the tab lists none", () => {
    expect(
      playingSoundLine({
        language: "de",
        sampleMimeType: "audio/eac3",
        channelCount: 6,
      }),
    ).toBe("Deutsch · Dolby Digital+ 5.1");
    expect(playingSoundLine({ language: "en", label: "English" })).toBe(
      "English",
    );
  });

  it("says nothing without a track", () => {
    expect(playingSoundLine(null)).toBeNull();
  });
});

describe("playbackFactsColumns", () => {
  const file = fileFacts(FILM, VERDICT);

  it("sets what is playing beside the file", () => {
    expect(
      playbackFactsColumns(
        {
          picture: "Auto · 1080p · HDR",
          sound: "English · Dolby Digital+ 5.1",
          isOriginal: false,
        },
        file,
      ),
    ).toEqual([
      {
        heading: "Playing",
        picture: "Auto · 1080p · HDR",
        sound: "English · Dolby Digital+ 5.1",
      },
      {
        heading: "Original file",
        picture: "4K · Dolby Vision · HEVC 10-bit",
        sound: "English · TrueHD 7.1 · 3 tracks",
      },
    ]);
  });

  it("is one column while the file itself plays", () => {
    expect(
      playbackFactsColumns(
        {
          picture: "Direct Play · Dolby Vision",
          sound: "Deutsch · Dolby Digital 5.1",
          isOriginal: true,
        },
        file,
      ),
    ).toEqual([
      {
        heading: "Playing the original file",
        picture: "4K · Dolby Vision · HEVC 10-bit",
        sound: "Deutsch · Dolby Digital 5.1",
      },
    ]);
  });

  it("leaves out a side with nothing to say", () => {
    expect(
      playbackFactsColumns(
        { picture: "Auto · 1080p", sound: null, isOriginal: false },
        { picture: null, sound: null },
      ),
    ).toEqual([{ heading: "Playing", picture: "Auto · 1080p", sound: null }]);
    expect(
      playbackFactsColumns(
        { picture: null, sound: null, isOriginal: true },
        { picture: null, sound: null },
      ),
    ).toEqual([]);
  });
});

describe("fileInfoSections", () => {
  const sections = fileInfoSections(FILM, VERDICT);
  const rows = (title: string) =>
    Object.fromEntries(
      (sections.find((section) => section.title === title)?.rows ?? []).map(
        (row) => [row.label, row.value],
      ),
    );

  it("lists the stored record section by section", () => {
    expect(sections.map((section) => section.title)).toEqual([
      "File",
      "Video",
      "Audio",
      "Subtitles and chapters",
      "Delivery",
      "Other versions",
    ]);
    expect(rows("File")).toEqual({
      Name: "Blade.Runner.2049.2160p.mkv",
      Container: "MKV (matroska,webm)",
      Size: "62.0 GB",
      Length: "2:44:07",
      Added: "Mar 12, 2024",
      Modified: "May 1, 2024",
    });
    expect(rows("Video")).toEqual({
      Resolution: "3840 × 2160 (4K)",
      Codec: "HEVC (hvc1.2.4.L153.B0)",
      "Bit depth": "10-bit",
      "Pixel format": "yuv420p10le",
      "Frame rate": "23.976 fps",
      Scan: "Progressive",
      "Dynamic range": "Dolby Vision",
      "Dolby Vision": "Profile 7",
      Color: "YUV · PQ",
    });
  });

  it("lists every audio track the transcoder found", () => {
    expect(rows("Audio")).toEqual({
      Tracks: "3",
      Languages: "English, Deutsch",
      "Track 1": "English · TrueHD 7.1 · Default",
      "Track 2": "Deutsch · Dolby Digital 5.1",
      "Track 3":
        "English · Dolby Digital Stereo · “Director's commentary” · Commentary or description",
    });
  });

  it("names the subtitles, the delivery and the other versions", () => {
    expect(rows("Subtitles and chapters")).toEqual({
      Subtitles: "English, Spanish - Auto Generated (not generated yet)",
      Chapters: "Yes",
    });
    expect(rows("Delivery")).toEqual({
      "Served as": "A stream made from the file",
      "Original stream": "This file's structure exceeds streaming limits.",
      "Direct file": "Offered",
    });
    expect(rows("Other versions")).toEqual({
      "Version 2":
        "Blade.Runner.2049.1080p.mp4 · MP4 · 8.00 GB · 1920 × 800 (1080p)",
    });
  });

  it("never shows an address", () => {
    expect(JSON.stringify(sections)).not.toContain("files.example");
  });

  it("falls back to the catalog's own counts without the transcoder", () => {
    const stored = fileInfoSections(FILM, null);
    const audio = stored.find((section) => section.title === "Audio");
    expect(audio?.rows).toEqual([
      { label: "Tracks", value: "3" },
      { label: "Languages", value: "English, Deutsch" },
    ]);
    expect(stored.map((section) => section.title)).not.toContain(
      "Dolby Vision",
    );
  });

  it("is empty for a record that holds nothing", () => {
    expect(fileInfoSections({}, null)).toEqual([]);
    expect(fileInfoSections(null, undefined)).toEqual([]);
  });

  it("cuts a long section into blocks, titled once", () => {
    const blocks = fileInfoBlocks(
      [
        {
          title: "Audio",
          rows: Array.from({ length: 11 }, (_, i) => ({
            label: `Track ${i + 1}`,
            value: "English",
          })),
        },
        { title: "File", rows: [{ label: "Size", value: "1 GB" }] },
      ],
      8,
    );
    expect(blocks.map((block) => [block.title, block.rows.length])).toEqual([
      ["Audio", 8],
      [null, 3],
      ["File", 1],
    ]);
  });

  it("writes sizes and lengths as a file browser does", () => {
    expect(formatBytes(850 * 1024 * 1024)).toBe("850 MB");
    expect(formatBytes(1536)).toBe("1.50 KB");
    expect(formatBytes(0)).toBeNull();
    expect(formatExactLength(48 * 60_000 + 12_000)).toBe("48:12");
    expect(formatExactLength(null)).toBeNull();
  });
});
