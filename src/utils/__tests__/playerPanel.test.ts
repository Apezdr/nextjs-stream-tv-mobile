import {
  INFO_PASSAGE_CHARS,
  PLAYER_PANEL_INSET,
  PLAYER_PANEL_MARGIN,
  PLAYER_PANEL_WIDTH,
  adjacentPanelTab,
  availablePanelTabs,
  latchPanelTabs,
  resolvePanelTab,
  splitInfoText,
  PANEL_LIST_FADE,
  formatDeliveryBadge,
  panelListFade,
} from "@/src/utils/playerPanel";

const ALL = { captions: true, audio: true, quality: true, info: true };

describe("the tabs of the player's settings panel", () => {
  it("are in the order of the buttons under the seek bar", () => {
    expect(availablePanelTabs(ALL)).toEqual([
      "captions",
      "audio",
      "quality",
      "info",
    ]);
  });

  it("leave out what a title has nothing to show for", () => {
    expect(availablePanelTabs({ ...ALL, captions: false })).toEqual([
      "audio",
      "quality",
      "info",
    ]);
    expect(
      availablePanelTabs({
        captions: false,
        audio: false,
        quality: false,
        info: false,
      }),
    ).toEqual([]);
  });

  it("keep a tab the open panel has shown, and add one that turns up late", () => {
    // The audio choices went away: the tab stays where it was.
    expect(
      latchPanelTabs(["captions", "audio", "info"], ["captions", "info"]),
    ).toEqual(["captions", "audio", "info"]);
    // Quality turned up: it takes its own place, not the end.
    expect(
      latchPanelTabs(["captions", "info"], ["captions", "quality", "info"]),
    ).toEqual(["captions", "quality", "info"]);
  });

  it("know which tab is beside which", () => {
    const tabs = availablePanelTabs({ ...ALL, audio: false });
    expect(adjacentPanelTab(tabs, "quality", "left")).toBe("captions");
    expect(adjacentPanelTab(tabs, "quality", "right")).toBe("info");
    expect(adjacentPanelTab(tabs, "captions", "left")).toBeNull();
    expect(adjacentPanelTab(tabs, "info", "right")).toBeNull();
    // A tab the title does not have is beside nothing.
    expect(adjacentPanelTab(tabs, "audio", "right")).toBeNull();
  });

  it("open on the tab asked for, else on the first there is", () => {
    expect(resolvePanelTab(["audio", "info"], "info")).toBe("info");
    expect(resolvePanelTab(["audio", "info"], "captions")).toBe("audio");
    expect(resolvePanelTab([], "captions")).toBeNull();
  });

  it("leave the picture room beside the panel", () => {
    expect(PLAYER_PANEL_INSET).toBeGreaterThan(
      PLAYER_PANEL_WIDTH + PLAYER_PANEL_MARGIN,
    );
  });
});

describe("splitInfoText", () => {
  const texts = (text: string, maxChars?: number) =>
    splitInfoText(text, maxChars).map((passage) => passage.text);
  // Every character but white space, in order.
  const inked = (text: string) => text.replace(/\s+/g, "");

  it("keeps a short synopsis whole", () => {
    expect(splitInfoText("A newcomer arrives in town.")).toEqual([
      { text: "A newcomer arrives in town.", paragraphStart: true },
    ]);
  });

  it("gives nothing for an empty synopsis", () => {
    expect(splitInfoText("")).toEqual([]);
    expect(splitInfoText(" \n\n  ")).toEqual([]);
  });

  it("starts a passage at every line, and marks the ones after an empty line", () => {
    expect(
      splitInfoText(
        "Synopsis.\n\nLicense: CC BY 3.0\n(c) The Studio\r\n\r\nEnd.",
      ),
    ).toEqual([
      { text: "Synopsis.", paragraphStart: true },
      { text: "License: CC BY 3.0", paragraphStart: true },
      { text: "(c) The Studio", paragraphStart: false },
      { text: "End.", paragraphStart: true },
    ]);
  });

  it("cuts a long line after a sentence that ends near the limit", () => {
    const first = "The first sentence is about this long.";
    const second = "And the second one follows it closely.";
    const third = "Third.";
    expect(texts(`${first} ${second} ${third}`, 50)).toEqual([
      first,
      second,
      third,
    ]);
  });

  it("cuts between words when no sentence ends in time", () => {
    const passages = texts("one two three four five six seven eight nine", 12);
    expect(passages).toEqual([
      "one two",
      "three four",
      "five six",
      "seven eight",
      "nine",
    ]);
    passages.forEach((passage) =>
      expect(passage.length).toBeLessThanOrEqual(12),
    );
  });

  it("only a paragraph's first passage opens it", () => {
    const passages = splitInfoText("aaa bbb ccc ddd\n\neee fff ggg", 8);
    expect(passages.map((passage) => passage.paragraphStart)).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  it("keeps a word longer than the limit in one piece", () => {
    const url = "https://example.test/a/very/long/address/that/does/not/break";
    expect(texts(`See ${url} now`, 20)).toEqual(["See", url, "now"]);
  });

  it("keeps the white space inside a passage as it was written", () => {
    expect(texts("Title   -   Studio")).toEqual(["Title   -   Studio"]);
  });

  it("loses no character and changes no order, however long the text", () => {
    // Some parts share a line, some have their own, some follow an empty
    // line.
    const separators = [" ", "\n", "\n\n"];
    const notice = Array.from(
      { length: 40 },
      (_, index) =>
        `Part ${index + 1}: “quoted text,” a (parenthesis) and a URL https://example.test/${index}! Then more?${separators[index % 3]}`,
    ).join("");
    const passages = splitInfoText(notice);
    expect(inked(passages.map((passage) => passage.text).join(" "))).toBe(
      inked(notice),
    );
    passages.forEach((passage) =>
      expect(passage.text.length).toBeLessThanOrEqual(INFO_PASSAGE_CHARS),
    );
    expect(passages.length).toBeGreaterThan(1);
  });
});

describe("formatDeliveryBadge", () => {
  it("writes a bracketed detail the way the other badges are written", () => {
    expect(formatDeliveryBadge("Original (Dolby Vision)")).toBe(
      "Original · Dolby Vision",
    );
    expect(formatDeliveryBadge("Direct Play (HDR10)")).toBe(
      "Direct Play · HDR10",
    );
  });

  it("leaves a label without brackets as it is", () => {
    expect(formatDeliveryBadge("Transcode · 4K")).toBe("Transcode · 4K");
    expect(formatDeliveryBadge("Original")).toBe("Original");
  });

  it("has nothing to show for no label", () => {
    expect(formatDeliveryBadge(null)).toBeNull();
    expect(formatDeliveryBadge(undefined)).toBeNull();
    expect(formatDeliveryBadge("")).toBeNull();
  });
});

describe("panelListFade", () => {
  it("has no fade on a list that fits", () => {
    expect(panelListFade(300, 200, 0)).toEqual({ start: 0, end: 0 });
    expect(panelListFade(300, 300, 0)).toEqual({ start: 0, end: 0 });
  });

  it("fades the end a longer list continues past", () => {
    expect(panelListFade(300, 500, 0)).toEqual({
      start: 0,
      end: PANEL_LIST_FADE,
    });
    expect(panelListFade(300, 500, 80)).toEqual({
      start: PANEL_LIST_FADE,
      end: PANEL_LIST_FADE,
    });
    expect(panelListFade(300, 500, 200)).toEqual({
      start: PANEL_LIST_FADE,
      end: 0,
    });
  });

  it("has none before the list has been measured", () => {
    expect(panelListFade(0, 500, 0)).toEqual({ start: 0, end: 0 });
  });
});
