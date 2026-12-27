// The TV player's title (the logo and, for an episode, its name) is on
// screen without the controls at two moments.
//
// After a pause it outlasts them: when the viewer presses play, the controls
// go and the title stays where it is a few seconds more, then fades by
// itself.
//
// When a title is opened it is the introduction: it shows by itself while
// the video loads (usePlayerOpening keeps the controls away) and stays those
// same few seconds once the video plays.
//
// Nothing else does it. The player also stops and starts "playing" around a
// skip and a rebuffer, and the controls come and go at every key press:
// after those the title leaves with the controls. `paused` is usePauseDim's
// answer, which already tells a pause from the rest.
import { useEffect, useRef, useState } from "react";

/**
 * How long the title stays after the controls have gone, or after a title
 * that was opened has started to play.
 */
export const TITLE_LINGER_MS = 2950;

export interface TitleLingerInput {
  /** There is a title, and the player is in a state to keep showing it. */
  enabled: boolean;
  /** The video is paused (usePauseDim). */
  paused: boolean;
  isPlaying: boolean;
  controlsVisible: boolean;
  /** The settings panel is open: the controls are away, and so is the title. */
  panelOpen: boolean;
  /** The title has not played yet (usePlayerOpening). */
  opening?: boolean;
}

/**
 * `waiting`: the video has started (the viewer pressed play, or a title
 * that was opened plays for the first time) and the controls are still up.
 * `lingering`: the controls have gone, or never showed, and the title has
 * stayed.
 */
type Phase = "off" | "waiting" | "lingering";

/** True while the title is to stay on screen without the controls. */
export function useTitleLinger({
  enabled,
  paused,
  isPlaying,
  controlsVisible,
  panelOpen,
  opening = false,
}: TitleLingerInput): boolean {
  const [phase, setPhase] = useState<Phase>("off");
  const wasPaused = useRef(paused);
  const hasPlayed = useRef(isPlaying);

  useEffect(() => {
    const resumed = wasPaused.current && !paused && isPlaying;
    // Counted only once there is a title to show: an episode switch can
    // start the video before it is over.
    const firstPlay = !hasPlayed.current && isPlaying && enabled;
    wasPaused.current = paused;
    if (firstPlay) hasPlayed.current = true;
    if (paused || panelOpen || !enabled) {
      setPhase("off");
    } else if (resumed || firstPlay) {
      setPhase("waiting");
    }
  }, [paused, isPlaying, panelOpen, enabled]);

  // A key press while the controls are still up only postpones it. One made
  // while the title lingers ends it: the controls that key brought up carry
  // the title, and it leaves with them.
  useEffect(() => {
    if (phase === "waiting" && !controlsVisible) setPhase("lingering");
    else if (phase === "lingering" && controlsVisible) setPhase("off");
  }, [phase, controlsVisible]);

  useEffect(() => {
    if (phase !== "lingering") return;
    const timer = setTimeout(() => setPhase("off"), TITLE_LINGER_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  // The render a pause ends in comes before the first effect above has
  // seen it. A pause that was left alone has nothing but itself keeping the
  // controls up, so they go in that same render: the title must not go with
  // them and come back once the phase has caught up.
  const resuming = wasPaused.current && !paused && isPlaying;

  // Read in the render the controls go in, while the phase is still
  // `waiting`: the title must not dip for a frame on its way to lingering.
  return (
    (opening || resuming || phase !== "off") &&
    enabled &&
    !paused &&
    !panelOpen &&
    !controlsVisible
  );
}
