// A title that has just been opened is not paused. It is loading and about
// to play, and the viewer has asked for nothing but the title itself: the
// TV player keeps its controls away for that time and shows the title (the
// logo and, for an episode, its name) as an introduction.
//
// It ends when the video first plays. It also ends when the video takes too
// long to start or fails: the controls then come up as they do for a pause,
// with their loading and error states, so a title that is stuck is never
// left with nothing on screen.
import type { VideoPlayerStatus } from "expo-video";
import { useEffect, useState } from "react";

import { OPENING_CONTROLS_MS } from "@/src/utils/playerScrim";

export interface PlayerOpeningInput {
  isPlaying: boolean;
  status: VideoPlayerStatus;
  /** An episode switch is under way: the controls show its progress. */
  isEpisodeSwitching?: boolean;
}

/** True from when the controls appear until the video first plays. */
export function usePlayerOpening({
  isPlaying,
  status,
  isEpisodeSwitching = false,
}: PlayerOpeningInput): boolean {
  const [hasPlayed, setHasPlayed] = useState(isPlaying);
  const [overdue, setOverdue] = useState(false);

  useEffect(() => {
    if (isPlaying) setHasPlayed(true);
  }, [isPlaying]);

  useEffect(() => {
    if (hasPlayed) return;
    const timer = setTimeout(() => setOverdue(true), OPENING_CONTROLS_MS);
    return () => clearTimeout(timer);
  }, [hasPlayed]);

  // Still true in the render the video starts in: what follows the opening
  // (the title staying a moment, useTitleLinger) is decided in that render's
  // effects, and the title must not dip for a frame in between.
  return !hasPlayed && !overdue && status !== "error" && !isEpisodeSwitching;
}
