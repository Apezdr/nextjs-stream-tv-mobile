// src/utils/playerPanel.ts
//
// The TV player's side panel: one panel for captions, audio, quality and
// the title's details, opened from the buttons under the seek bar. These
// are its rules that do not need a screen: which tabs it has, which one is
// beside which, and how a long synopsis is divided for reading.

export type PlayerPanelTab = "captions" | "audio" | "quality" | "info";

/** Left to right, the order of the buttons under the seek bar. */
export const PLAYER_PANEL_TAB_ORDER: readonly PlayerPanelTab[] = [
  "captions",
  "audio",
  "quality",
  "info",
];

/** Width of the panel, and its distance from the picture's edges, in dp. */
export const PLAYER_PANEL_WIDTH = 340;
export const PLAYER_PANEL_MARGIN = 32;
/**
 * The room the open panel takes at the right of the picture, with a little
 * air beside it: a caption is centred in what is left.
 */
export const PLAYER_PANEL_INSET = PLAYER_PANEL_WIDTH + PLAYER_PANEL_MARGIN + 12;

/**
 * The delivery badge as the TV player writes it: "Original · Dolby Vision",
 * like "Transcode · 4K". The labels reach the player in two shapes, some
 * from the server with the detail in brackets, and one screen shows one.
 */
export function formatDeliveryBadge(
  label: string | null | undefined,
): string | null {
  if (!label) return null;
  const bracketed = /^(.*\S)\s*\(([^()]+)\)$/.exec(label);
  return bracketed ? `${bracketed[1]} · ${bracketed[2]}` : label;
}

/** How much of a scrolling list's edge fades where the list goes on, dp. */
export const PANEL_LIST_FADE = 28;

/**
 * The fade at the two ends of the panel's list, for a list taller than the
 * panel: only at an end the list continues past, so a list that fits has
 * none and one scrolled to its last row has none under it. `room` is the
 * height the list has, `size` its own height, `offset` how far it is
 * scrolled.
 */
export function panelListFade(
  room: number,
  size: number,
  offset: number,
): { start: number; end: number } {
  if (room <= 0 || size <= room + 1) return { start: 0, end: 0 };
  return {
    start: offset > 1 ? PANEL_LIST_FADE : 0,
    end: offset + room < size - 1 ? PANEL_LIST_FADE : 0,
  };
}

export type PlayerPanelAvailability = Record<PlayerPanelTab, boolean>;

/** The tabs a title has something to show in, in order. */
export function availablePanelTabs(
  availability: PlayerPanelAvailability,
): PlayerPanelTab[] {
  return PLAYER_PANEL_TAB_ORDER.filter((tab) => availability[tab]);
}

/**
 * The tabs of a panel that is already open. A tab it has shown stays until
 * it closes: the audio and quality choices come and go for a moment while
 * the player changes source, and a tab that left and came back would move
 * the others under the viewer's focus. A tab that turns up late is added.
 */
export function latchPanelTabs(
  shown: readonly PlayerPanelTab[],
  available: readonly PlayerPanelTab[],
): PlayerPanelTab[] {
  return PLAYER_PANEL_TAB_ORDER.filter(
    (tab) => shown.includes(tab) || available.includes(tab),
  );
}

/** The tab beside `tab`, or null at either end. */
export function adjacentPanelTab(
  tabs: readonly PlayerPanelTab[],
  tab: PlayerPanelTab,
  direction: "left" | "right",
): PlayerPanelTab | null {
  const index = tabs.indexOf(tab);
  if (index < 0) return null;
  return tabs[index + (direction === "left" ? -1 : 1)] ?? null;
}

/**
 * The tab to show for a request to open `wanted`: that tab when the title
 * has it, else the first one it does have. Null when it has none.
 */
export function resolvePanelTab(
  tabs: readonly PlayerPanelTab[],
  wanted: PlayerPanelTab,
): PlayerPanelTab | null {
  if (tabs.includes(wanted)) return wanted;
  return tabs[0] ?? null;
}

/** The most characters in one passage of the Info tab's text. */
export const INFO_PASSAGE_CHARS = 320;
/** A sentence that ends this far into a passage closes it. */
const SENTENCE_BREAK_FROM = 0.66;
const SENTENCE_END = /[.!?…]["'”’)\]]*$/;

export interface InfoPassage {
  text: string;
  /** It opens a paragraph: the text had an empty line before it. */
  paragraphStart: boolean;
}

/**
 * A synopsis divided into passages short enough to be seen whole in the
 * panel. A remote cannot scroll text, only move the focus, so a synopsis
 * longer than the panel is read by moving the focus from one passage to
 * the next.
 *
 * The text is cut only at white space, and every other character is kept
 * in order: on some titles it carries the license and attribution text. A
 * line of the text starts a passage, and a line longer than `maxChars` is
 * cut after a sentence where one ends near the limit, else between words.
 */
export function splitInfoText(
  text: string,
  maxChars: number = INFO_PASSAGE_CHARS,
): InfoPassage[] {
  const passages: InfoPassage[] = [];
  let afterEmptyLine = true;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) {
      afterEmptyLine = true;
      continue;
    }
    // Where the passage being built starts in the line (-1: not started),
    // and where its last word ends.
    let start = -1;
    let end = 0;
    const close = () => {
      passages.push({
        text: line.slice(start, end),
        paragraphStart: afterEmptyLine,
      });
      afterEmptyLine = false;
      start = -1;
    };
    for (const word of line.matchAll(/\S+/g)) {
      const wordStart = word.index ?? 0;
      const wordEnd = wordStart + word[0].length;
      if (start >= 0 && wordEnd - start > maxChars) close();
      if (start < 0) start = wordStart;
      end = wordEnd;
      if (
        end - start >= maxChars * SENTENCE_BREAK_FROM &&
        SENTENCE_END.test(word[0])
      ) {
        close();
      }
    }
    if (start >= 0) close();
  }
  return passages;
}
