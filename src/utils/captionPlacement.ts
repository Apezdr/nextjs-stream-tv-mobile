/**
 * Where the TV player's captions go while its controls are on screen.
 *
 * With the controls hidden a caption sits near the bottom of the picture.
 * That is where the controls draw their seek bar and their caption, audio
 * and quality buttons, so a caption left there is drawn through them.
 *
 * While the controls show, a caption anchored to the bottom is drawn in a
 * band directly above the seek bar, and one anchored to the top directly
 * below the Back row. The band needs more room than the controls leave
 * between the synopsis and the seek bar, so for a viewer with captions on
 * the title, the synopsis and the title logo sit higher by the difference.
 * A viewer without captions sees the controls exactly as before.
 *
 * With the episode list open there is no free place left: the list pushes
 * the seek bar and the title up until the title is under the Back row. A
 * caption is not drawn then. (It used to stay at the bottom, behind the
 * episode pictures, showing through the gaps between them.)
 */

/** The room the controls take at two edges of the picture, in dp. */
export interface CaptionControlsInset {
  /** From the top edge down to the bottom of the Back row. */
  top: number;
  /** From the bottom edge up to the top of the seek bar. */
  bottom: number;
}

/** Space the controls leave under the synopsis, above the seek bar. */
export const TV_INFO_GAP = 40;

/** Padding above and below a caption that is drawn beside the controls. */
export const CAPTION_CLEAR_PADDING = 8;

/**
 * Height of the band a caption is drawn in above the seek bar: two lines
 * of the largest caption style (27 pt, about 34 dp a line on Android TV)
 * and CAPTION_CLEAR_PADDING above and below.
 */
export const TV_CAPTION_BAND_HEIGHT = 84;

export interface TvCaptionPlacementInput {
  /** A caption track is selected. */
  captionsOn: boolean;
  /** The controls are showing, or still fading out. */
  controlsOnScreen: boolean;
  /** The episode list is open. */
  episodesExpanded: boolean;
  /** Height of the picture. 0 until it has been measured. */
  pictureHeight: number;
  /** Bottom of the Back row, from the top of the picture. */
  topBarBottom: number;
  /**
   * Bottom of the title and synopsis block, its gap included, from the top
   * of the picture: where the seek bar begins. 0 until measured.
   */
  infoBlockBottom: number;
}

export interface TvCaptionPlacement {
  /** Space under the synopsis, above the seek bar. */
  infoGap: number;
  /** How far up the title logo moves, to stay clear of the title. */
  logoLift: number;
  /** The room the controls take, for the caption to keep clear of. */
  inset: CaptionControlsInset | null;
  /** There is no free place for a caption: draw none. */
  hidden: boolean;
}

export function tvCaptionPlacement({
  captionsOn,
  controlsOnScreen,
  episodesExpanded,
  pictureHeight,
  topBarBottom,
  infoBlockBottom,
}: TvCaptionPlacementInput): TvCaptionPlacement {
  const hidden = controlsOnScreen && episodesExpanded;
  const measured = pictureHeight > 0 && infoBlockBottom > 0;

  return {
    // The open episode list leaves no room to give.
    infoGap:
      captionsOn && !episodesExpanded ? TV_CAPTION_BAND_HEIGHT : TV_INFO_GAP,
    // Not tied to the episode list: the logo slides to the top centre when
    // the list opens, wherever it started.
    logoLift: captionsOn ? TV_CAPTION_BAND_HEIGHT - TV_INFO_GAP : 0,
    inset:
      controlsOnScreen && !hidden && measured
        ? { top: topBarBottom, bottom: pictureHeight - infoBlockBottom }
        : null,
    hidden,
  };
}
