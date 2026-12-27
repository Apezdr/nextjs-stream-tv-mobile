// src/utils/playerScrim.ts
//
// What the TV player draws over the picture so that its controls can be
// read: gradients at the edges the controls sit on, which leave the middle
// of the picture as it was, and one even dim over all of it for a paused
// picture. These are the rules; PlayerScrim draws them.
//
// The two do different jobs and are kept apart. The gradients give the
// controls their contrast and come and go with them. The even dim is for a
// picture that has stopped: a little while it is paused, and more the
// longer nobody touches the remote, until the controls leave too and almost
// nothing is lit. A still frame is what burns into a screen.

/** What is showing over the picture. */
export type PlayerScrimMode =
  /** Nothing: the video plays by itself. */
  | "hidden"
  /** The controls: title row at the top, seek bar and buttons below. */
  | "controls"
  /** The episode overlay: its row of cards below, the title above. */
  | "episodes"
  /** The settings panel, at the right. */
  | "settings"
  /** The title alone, staying a moment after the controls (useTitleLinger). */
  | "title"
  /** A pause left alone until the controls went away. */
  | "idle";

/**
 * How long a paused player is left alone before each deeper dim, counted
 * from when the remote stops counting as in use (5 s after the last key):
 * about 6 s, 15 s and 30 s after the last press.
 */
export const PAUSE_IDLE_STAGE_MS = [1_000, 10_000, 25_000] as const;
/** How much of the picture's light each of those stages takes away. */
export const PAUSE_IDLE_DIM = [0.4, 0.65, 0.85] as const;
/** 0 is a pause that is being used, or no pause at all. */
export type PauseIdleStage = 0 | 1 | 2 | 3;
/** From this stage on the controls are put away as well. */
export const PAUSE_IDLE_HIDES_CONTROLS: PauseIdleStage = 3;

/** The even dim under each thing that can show, while the video plays. */
const MODE_DIM: Record<PlayerScrimMode, number> = {
  hidden: 0,
  controls: 0.05,
  episodes: 0.1,
  settings: 0.1,
  title: 0,
  idle: 0,
};
/** And once it is paused, whatever shows. */
export const PAUSED_DIM = 0.15;

export interface PlayerScrimInput {
  controlsVisible: boolean;
  panelOpen: boolean;
  /** The episode overlay is open. */
  episodesOpen: boolean;
  /** The video is paused (usePauseDim: not loading, seeking or rebuffering). */
  paused: boolean;
  idleStage: PauseIdleStage;
  /** The title has stayed after the controls went (useTitleLinger). */
  titleLingering?: boolean;
}

export interface PlayerScrimState {
  mode: PlayerScrimMode;
  /** The even dim over the whole picture, 0 to 1. */
  dim: number;
}

export function playerScrimState({
  controlsVisible,
  panelOpen,
  episodesOpen,
  paused,
  idleStage,
  titleLingering = false,
}: PlayerScrimInput): PlayerScrimState {
  const mode: PlayerScrimMode = panelOpen
    ? "settings"
    : episodesOpen
      ? "episodes"
      : controlsVisible
        ? "controls"
        : titleLingering
          ? "title"
          : paused && idleStage >= PAUSE_IDLE_HIDES_CONTROLS
            ? "idle"
            : "hidden";
  if (!paused) return { mode, dim: MODE_DIM[mode] };
  return {
    mode,
    dim: idleStage > 0 ? PAUSE_IDLE_DIM[idleStage - 1] : PAUSED_DIM,
  };
}

/**
 * What a pause says once it has been left alone until the controls went:
 * the screen is almost dark by then, and this is all that is on it. The
 * button named is the one that starts the video from there.
 */
export function pausedNoticeText(isTVOS: boolean): {
  title: string;
  subtitle: string;
} {
  return {
    title: "Paused",
    subtitle: isTVOS
      ? "Press Play/Pause to continue watching"
      : "Press OK to continue watching",
  };
}

/**
 * After a resume the controls go this soon, not after the remote's usual
 * wait: the viewer pressed play to watch. Another key press keeps them.
 */
export const RESUME_CONTROLS_MS = 1000;

/**
 * A title being opened keeps its controls away for this long at most. One
 * that has not started by then shows them, with their loading state.
 */
export const OPENING_CONTROLS_MS = 4000;

/**
 * Whether the controls show. They make way for the settings panel and for
 * the episode overlay. A pause left alone long enough hides them, and a
 * title that is still opening has not been paused: only a key press shows
 * them then.
 */
export function playerControlsVisible({
  panelOpen,
  episodesOpen = false,
  isRemoteActive,
  isPlaying,
  idleStage,
  opening = false,
}: {
  panelOpen: boolean;
  /** The episode overlay is open. */
  episodesOpen?: boolean;
  isRemoteActive: boolean;
  isPlaying: boolean;
  idleStage: PauseIdleStage;
  /** The title has not played yet (usePlayerOpening). */
  opening?: boolean;
}): boolean {
  if (panelOpen || episodesOpen) return false;
  if (isRemoteActive) return true;
  if (opening) return false;
  return !isPlaying && idleStage < PAUSE_IDLE_HIDES_CONTROLS;
}

/** One stop of a gradient: where along it (0 to 1) and how black. */
/**
 * A gradient is the same all the way along its edge of the picture, so it is
 * drawn as a strip this thick, in dp, and stretched over the rest. The
 * drawing library keeps a bitmap the size of each drawing: at full size the
 * four held about 17 MB on a 1080p screen, as strips a few kilobytes.
 */
export const SCRIM_STRIP = 4;

/** A strip is stretched a little past both ends, so no seam shows there. */
const SCRIM_STRIP_OVERSCAN = 1.02;

/** How many times its thickness a strip is stretched to cover `span` dp. */
export function scrimStripScale(span: number): number {
  return span > 0 ? (span / SCRIM_STRIP) * SCRIM_STRIP_OVERSCAN : 1;
}

export interface ScrimStop {
  offset: number;
  opacity: number;
}

/**
 * The gradients, each over the part of the picture it covers. Offsets run
 * from the edge of that part nearest the middle of the picture (0) to the
 * edge of the picture (1), except `top`, which runs down from the top edge.
 */
export const SCRIM_GRADIENTS = {
  /**
   * The top 36% of the picture: behind the title row, where it takes about
   * two thirds of the picture's light.
   */
  top: {
    extent: 0.36,
    stops: [
      { offset: 0, opacity: 0.92 },
      { offset: 0.22, opacity: 0.76 },
      { offset: 0.5, opacity: 0.45 },
      { offset: 0.78, opacity: 0.15 },
      { offset: 1, opacity: 0 },
    ],
  },
  /**
   * The bottom half: behind the captions (barely), the seek bar (about
   * half the light) and the buttons (most of it), black at the edge.
   */
  bottom: {
    extent: 0.5,
    stops: [
      { offset: 0, opacity: 0 },
      { offset: 0.2, opacity: 0.14 },
      { offset: 0.42, opacity: 0.45 },
      { offset: 0.64, opacity: 0.75 },
      { offset: 0.84, opacity: 0.92 },
      { offset: 1, opacity: 1 },
    ],
  },
  /**
   * The bottom 65%: behind the episode overlay, whose row of cards stands
   * higher than the controls do. The overlay takes the bottom 39% of the
   * picture: about two thirds of the light is gone where its top line of
   * text is, on the brightest picture, and nearly all of it under the
   * cards' names.
   */
  episodes: {
    extent: 0.65,
    stops: [
      { offset: 0, opacity: 0 },
      { offset: 0.18, opacity: 0.2 },
      { offset: 0.4, opacity: 0.62 },
      { offset: 0.62, opacity: 0.86 },
      { offset: 1, opacity: 0.98 },
    ],
  },
  /** The right 55%: behind the settings panel, clear of the left. */
  right: {
    extent: 0.55,
    stops: [
      { offset: 0, opacity: 0 },
      { offset: 0.35, opacity: 0.25 },
      { offset: 1, opacity: 0.65 },
    ],
  },
} as const satisfies Record<
  string,
  { extent: number; stops: readonly ScrimStop[] }
>;

export type ScrimGradient = keyof typeof SCRIM_GRADIENTS;

/**
 * How long a gradient takes to go. The title that stayed after the controls
 * fades over the same time, so the two leave together.
 */
export const SCRIM_GRADIENT_OUT_MS = 350;

/** How strongly each gradient is drawn in each mode: 0 is not at all. */
export const SCRIM_STRENGTH: Record<
  PlayerScrimMode,
  Record<ScrimGradient, number>
> = {
  hidden: { top: 0, bottom: 0, episodes: 0, right: 0 },
  controls: { top: 1, bottom: 1, episodes: 0, right: 0 },
  // A lighter top, about half its black at the edge: the title is still
  // there, and the tall gradient below already darkens most of the picture.
  episodes: { top: 0.57, bottom: 0, episodes: 1, right: 0 },
  // A fifth of the bottom gradient: the captions are still down there.
  settings: { top: 0, bottom: 0.21, episodes: 0, right: 1 },
  // The top gradient as the controls have it: the title is read against it,
  // and it does not move as the rest goes.
  title: { top: 1, bottom: 0, episodes: 0, right: 0 },
  idle: { top: 0, bottom: 0, episodes: 0, right: 0 },
};
