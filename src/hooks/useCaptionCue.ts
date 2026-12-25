import { useEffect, useState } from "react";

import {
  CAPTION_RESYNC_MS,
  CaptionCue,
  captionCheckDelayMs,
  cueAt,
} from "@/src/utils/captionCues";

/** The one thing the caption clock needs from an expo-video player. */
export interface CaptionClockSource {
  /** Seconds. */
  readonly currentTime: number;
}

/**
 * The caption cue showing right now, on a clock of its own.
 *
 * The player's `timeUpdate` event arrives once a second on the watch
 * screens, and its other listeners (the controls, playback reports, the
 * silent-track guard, tier fallback) are tuned to that rate. Drawn from it,
 * a caption came up or went away as much as a second late and a cue that
 * began and ended between two events never showed. So this reads the
 * player's position itself: on a timer aimed at the next moment the caption
 * has to change, and at least every `CAPTION_RESYNC_MS` so a seek or a stall
 * is picked up. State changes only when the cue does, so nothing redraws in
 * between.
 *
 * Reads nothing while there are no cues (captions off or still loading).
 */
export function useCaptionCue(
  player: CaptionClockSource | null | undefined,
  cues: readonly CaptionCue[],
): CaptionCue | null {
  const [cue, setCue] = useState<CaptionCue | null>(null);

  useEffect(() => {
    if (!player || cues.length === 0) {
      setCue(null);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastTime: number | null = null;

    const check = () => {
      let time: number;
      try {
        time = player.currentTime;
      } catch {
        // A released player throws; its replacement arrives as a new prop.
        time = NaN;
      }
      if (!Number.isFinite(time)) {
        timer = setTimeout(check, CAPTION_RESYNC_MS);
        return;
      }
      const showing = cueAt(cues, time);
      setCue((previous) => (previous === showing ? previous : showing));
      const advancing = time !== lastTime;
      lastTime = time;
      timer = setTimeout(check, captionCheckDelayMs(cues, time, advancing));
    };
    check();

    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [player, cues]);

  return cue;
}
