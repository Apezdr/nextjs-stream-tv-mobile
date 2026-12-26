/**
 * Where the TV player's captions go while its controls are on screen.
 *
 * With the controls hidden a caption sits near the bottom of the picture.
 * That is where the controls draw their seek bar and their buttons, so a
 * caption left there is drawn through them.
 *
 * While the controls show, a caption anchored to the bottom is drawn
 * directly above the seek bar, and one anchored to the top directly below
 * the title row. The controls keep the middle of the picture free, so
 * there is always room: the seek bar moves up when the episode list opens,
 * and the caption moves with it.
 *
 * While the settings panel is open the controls are away and the panel
 * covers the right of the picture. A caption is then centred in what is
 * left of the picture, at its usual height, so a change made in the panel
 * can be seen on it.
 */

/** The room the controls take at the edges of the picture, in dp. */
export interface CaptionControlsInset {
  /** From the top edge down to the bottom of the title row. */
  top: number;
  /** From the bottom edge up to the top of the seek bar. */
  bottom: number;
  /** From the right edge in to the left of the settings panel. */
  right?: number;
}

/** Padding above and below a caption that is drawn beside the controls. */
export const CAPTION_CLEAR_PADDING = 8;

export interface TvCaptionPlacementInput {
  /** The controls are showing, or still fading out. */
  controlsOnScreen: boolean;
  /**
   * The room the settings panel takes at the right of the picture, its
   * margin included. 0 while it is closed.
   */
  panelInset: number;
  /** Height of the picture. 0 until it has been measured. */
  pictureHeight: number;
  /** Bottom of the title row, from the top of the picture. */
  topBarBottom: number;
  /** Top of the seek bar, from the top of the picture. 0 until measured. */
  seekBarTop: number;
}

/**
 * The room a caption keeps clear of, or null to leave it where it is.
 */
export function tvCaptionPlacement({
  controlsOnScreen,
  panelInset,
  pictureHeight,
  topBarBottom,
  seekBarTop,
}: TvCaptionPlacementInput): CaptionControlsInset | null {
  const measured = pictureHeight > 0 && seekBarTop > 0;
  // The controls take a moment to fade as the panel opens: until they are
  // gone the caption stays above them, already moved to the left.
  const beside = controlsOnScreen && measured;
  const top = beside ? topBarBottom : 0;
  const bottom = beside ? pictureHeight - seekBarTop : 0;

  if (panelInset > 0) return { top, bottom, right: panelInset };
  return beside ? { top, bottom } : null;
}
