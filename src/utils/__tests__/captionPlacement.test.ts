import {
  TV_CAPTION_BAND_HEIGHT,
  TV_INFO_GAP,
  tvCaptionPlacement,
} from "@/src/utils/captionPlacement";

// The SHIELD's picture is 960 x 540 dp. With the episode list closed the
// seek bar begins 393 dp down and the Back row ends at 92.
const MEASURED = {
  pictureHeight: 540,
  topBarBottom: 92,
  infoBlockBottom: 393,
};

const place = (
  overrides: Partial<Parameters<typeof tvCaptionPlacement>[0]> = {},
) =>
  tvCaptionPlacement({
    captionsOn: true,
    controlsOnScreen: true,
    episodesExpanded: false,
    ...MEASURED,
    ...overrides,
  });

describe("tvCaptionPlacement", () => {
  it("leaves a caption where it is while the controls are hidden", () => {
    const placement = place({ controlsOnScreen: false });
    expect(placement.inset).toBeNull();
    expect(placement.hidden).toBe(false);
  });

  it("keeps a caption above the seek bar and below the Back row while the controls show", () => {
    expect(place().inset).toEqual({ top: 92, bottom: 147 });
    expect(place().hidden).toBe(false);
  });

  it("follows the seek bar when the controls are laid out differently", () => {
    // A film has no episode strip under the seek bar, so the bar sits lower.
    expect(place({ infoBlockBottom: 423 }).inset).toEqual({
      top: 92,
      bottom: 117,
    });
  });

  it("does not move a caption before the controls have been measured", () => {
    expect(place({ pictureHeight: 0 }).inset).toBeNull();
    expect(place({ infoBlockBottom: 0 }).inset).toBeNull();
  });

  it("makes room above the seek bar for a viewer with captions on", () => {
    const placement = place();
    expect(placement.infoGap).toBe(TV_CAPTION_BAND_HEIGHT);
    expect(placement.logoLift).toBe(TV_CAPTION_BAND_HEIGHT - TV_INFO_GAP);
  });

  it("keeps that room while the controls are hidden, so nothing shifts as they appear", () => {
    expect(place({ controlsOnScreen: false }).infoGap).toBe(
      TV_CAPTION_BAND_HEIGHT,
    );
  });

  it("changes nothing for a viewer without captions", () => {
    const placement = place({ captionsOn: false });
    expect(placement.infoGap).toBe(TV_INFO_GAP);
    expect(placement.logoLift).toBe(0);
  });

  describe("with the episode list open", () => {
    it("draws no caption while the controls show", () => {
      const placement = place({ episodesExpanded: true });
      expect(placement.hidden).toBe(true);
      expect(placement.inset).toBeNull();
    });

    it("gives the title no extra room: there is none under the Back row", () => {
      expect(place({ episodesExpanded: true }).infoGap).toBe(TV_INFO_GAP);
    });

    it("draws the caption in its usual place once the controls are gone", () => {
      const placement = place({
        episodesExpanded: true,
        controlsOnScreen: false,
      });
      expect(placement.hidden).toBe(false);
      expect(placement.inset).toBeNull();
    });
  });
});
