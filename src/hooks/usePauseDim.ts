// The TV player darkens a paused picture: a still frame is what burns into
// a screen, and the viewer is using the controls, not watching.
//
// "Paused" is not `!playing`. The player also stops playing while it loads,
// seeks and rebuffers, and a picture that darkened on each of those would
// flicker. So the dim comes on only once the player has sat ready and not
// playing for a moment, and then stays until the video plays again: a skip
// made while paused does not lift it. A title that has not played yet is not
// paused either: it is opening, and its first frame can sit ready for as
// long as the resume position takes to arrive.
import type { VideoPlayerStatus } from "expo-video";
import { useEffect, useState } from "react";

/** How long the player sits paused before the picture darkens. */
export const PAUSE_DIM_DELAY_MS = 600;
/** The paused picture darkens over this long. */
export const PAUSE_DIM_IN_MS = 400;
/** It clears faster than that, so playback is not held up by it. */
export const PAUSE_DIM_OUT_MS = 200;
/**
 * How much of the paused picture's light the dim takes away. The controls
 * add their own 30% over it and the settings panel its 25%, so the picture
 * ends near 60% darker under either.
 */
export const PAUSE_DIM_OPACITY = 0.45;

export interface PauseDimInput {
  isPlaying: boolean;
  status: VideoPlayerStatus;
  /** An episode switch is under way: the picture is about to change. */
  isEpisodeSwitching?: boolean;
}

/**
 * What the player's state says about the dim: `dim` (paused: darken after
 * the delay), `clear` (lift it now) or `hold` (leave it as it is).
 * `hasPlayed` is whether the video has played since the controls appeared.
 */
export function pauseDimIntent({
  isPlaying,
  status,
  isEpisodeSwitching = false,
  hasPlayed,
}: PauseDimInput & { hasPlayed: boolean }): "dim" | "clear" | "hold" {
  if (isPlaying || isEpisodeSwitching || status === "error") return "clear";
  if (status === "readyToPlay" && hasPlayed) return "dim";
  // Loading, seeking or idle without playing: a paused picture stays dark
  // through a skip, and a picture that was never paused stays as it was.
  return "hold";
}

/** True while the paused picture should be dark. */
export function usePauseDim(input: PauseDimInput): boolean {
  const [hasPlayed, setHasPlayed] = useState(input.isPlaying);
  useEffect(() => {
    if (input.isPlaying) setHasPlayed(true);
  }, [input.isPlaying]);

  const intent = pauseDimIntent({ ...input, hasPlayed });
  const [dimmed, setDimmed] = useState(false);

  useEffect(() => {
    if (intent === "clear") {
      setDimmed(false);
      return;
    }
    if (intent !== "dim") return;
    const timer = setTimeout(() => setDimmed(true), PAUSE_DIM_DELAY_MS);
    return () => clearTimeout(timer);
  }, [intent]);

  return dimmed;
}
