// The TV player darkens a paused picture: a still frame is what burns into
// a screen, and the viewer is using the controls, not watching. How dark is
// in src/utils/playerScrim.ts; this says when a picture is paused, and for
// how long it has been left alone.
//
// "Paused" is not `!playing`. The player also stops playing while it loads,
// seeks and rebuffers, and a picture that darkened on each of those would
// flicker. So the dim comes on only once the player has sat ready and not
// playing for a moment, and then stays until the video plays again: a skip
// made while paused does not lift it. A title that has not played yet is not
// paused either: it is opening, and its first frame can sit ready for as
// long as the resume position takes to arrive.
import type { VideoPlayerStatus } from "expo-video";
import { useEffect, useRef, useState } from "react";

import { PAUSE_IDLE_STAGE_MS, PauseIdleStage } from "@/src/utils/playerScrim";

/** How long the player sits not playing before it counts as paused. */
export const PAUSE_DIM_DELAY_MS = 600;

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

  // Not paused from the render that ends the pause, before the effect above
  // has cleared it: what waits for the pause to end (the controls, the
  // title) must not see the video playing and still paused for a frame.
  return dimmed && intent !== "clear";
}

/**
 * Calls `onResume` when a pause ends with the video playing: the viewer
 * pressed play. A pause that ends any other way (an episode switch, an
 * error) is not a resume.
 */
export function usePauseResume(
  paused: boolean,
  isPlaying: boolean,
  onResume: () => void,
): void {
  const wasPaused = useRef(paused);
  const onResumeRef = useRef(onResume);
  onResumeRef.current = onResume;

  useEffect(() => {
    const resumed = wasPaused.current && !paused && isPlaying;
    wasPaused.current = paused;
    if (resumed) onResumeRef.current();
  }, [paused, isPlaying]);
}

/**
 * How long a paused picture has been left alone, as a stage: 0 while the
 * remote is in use (or nothing is paused), then 1, 2 and 3 as the pause
 * goes on untouched. Any key press takes it back to 0.
 */
export function usePauseIdleStage(
  paused: boolean,
  isRemoteActive: boolean,
): PauseIdleStage {
  const leftAlone = paused && !isRemoteActive;
  const [stage, setStage] = useState<PauseIdleStage>(0);

  useEffect(() => {
    if (!leftAlone) {
      setStage(0);
      return;
    }
    const timers = PAUSE_IDLE_STAGE_MS.map((delay, index) =>
      setTimeout(() => setStage((index + 1) as PauseIdleStage), delay),
    );
    return () => timers.forEach(clearTimeout);
  }, [leftAlone]);

  // The stage is read in the same render that ends the pause, before the
  // effect above has cleared it: the picture must not stay dark for a frame.
  return leftAlone ? stage : 0;
}

/**
 * How long after the episode picker closes a preview's pause still counts
 * as the preview's. The episode goes on in that time when the viewer
 * closed the picker to watch it.
 */
export const PREVIEW_HOLD_RELEASE_MS = 1000;

/**
 * An episode that a preview paused (EpisodePreviewStage) is not a picture
 * the viewer left alone: while the picker is open it is not darkened, and
 * the time it has been paused is not counted. The stage says when it has
 * paused the episode and when the viewer has taken it back; the second
 * value is what it calls. Whatever plays for a moment under the stage does
 * not end the hold: only the stage's word does while the picker is open.
 *
 * Once the picker has closed, the hold ends as the episode plays again, or
 * after a moment when it does not (another episode was chosen, or the
 * screensaver closed the picker). From then a pause is a pause.
 */
export function usePreviewHold(
  pickerOpen: boolean,
  isPlaying: boolean,
): [boolean, (held: boolean) => void] {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!held || pickerOpen) return;
    if (isPlaying) {
      setHeld(false);
      return;
    }
    const timer = setTimeout(() => setHeld(false), PREVIEW_HOLD_RELEASE_MS);
    return () => clearTimeout(timer);
  }, [held, pickerOpen, isPlaying]);

  return [held, setHeld];
}
