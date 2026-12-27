import { tvCaptionPlacement } from "@/src/utils/captionPlacement";

// The SHIELD's picture is 960 x 540 dp. With the episode list closed the
// seek bar begins 372 dp down and the title row ends at 60.
const MEASURED = {
  pictureHeight: 540,
  topBarBottom: 60,
  seekBarTop: 372,
};

const place = (
  overrides: Partial<Parameters<typeof tvCaptionPlacement>[0]> = {},
) =>
  tvCaptionPlacement({
    controlsOnScreen: true,
    panelInset: 0,
    ...MEASURED,
    ...overrides,
  });

describe("tvCaptionPlacement", () => {
  it("leaves a caption where it is while the controls are hidden", () => {
    expect(place({ controlsOnScreen: false })).toBeNull();
  });

  it("keeps a caption above the seek bar and below the title row while the controls show", () => {
    expect(place()).toEqual({ top: 60, bottom: 168 });
  });

  it("follows the seek bar when the controls are laid out differently", () => {
    // The open episode list pushes the seek bar up the picture.
    expect(place({ seekBarTop: 180 })).toEqual({ top: 60, bottom: 360 });
    // A film has no episode strip under its buttons, so the bar sits lower.
    expect(place({ seekBarTop: 400 })).toEqual({ top: 60, bottom: 140 });
  });

  it("does not move a caption before the controls have been measured", () => {
    expect(place({ pictureHeight: 0 })).toBeNull();
    expect(place({ seekBarTop: 0 })).toBeNull();
  });

  describe("while the title stays after the controls", () => {
    it("keeps a top caption below the title row and lets a bottom one back down", () => {
      expect(place({ controlsOnScreen: false, titleOnScreen: true })).toEqual({
        top: 60,
        bottom: 0,
      });
    });

    it("leaves a caption where it is once the title has gone too", () => {
      expect(
        place({ controlsOnScreen: false, titleOnScreen: false }),
      ).toBeNull();
    });

    it("does not move a caption before the controls have been measured", () => {
      expect(
        place({
          controlsOnScreen: false,
          titleOnScreen: true,
          pictureHeight: 0,
        }),
      ).toBeNull();
    });
  });

  describe("with the paused notice in a top corner", () => {
    it("keeps a top caption below the notice and leaves a bottom one alone", () => {
      expect(place({ controlsOnScreen: false, noticeBottom: 160 })).toEqual({
        top: 160,
        bottom: 0,
      });
    });

    it("needs no measurement of the controls, which are away", () => {
      expect(
        place({ controlsOnScreen: false, noticeBottom: 160, seekBarTop: 0 }),
      ).toEqual({ top: 160, bottom: 0 });
    });

    it("leaves a caption where it is without a notice", () => {
      expect(place({ controlsOnScreen: false, noticeBottom: 0 })).toBeNull();
    });
  });

  describe("with the settings panel open", () => {
    it("centres a caption in the picture left of the panel, at its usual height", () => {
      // The controls are off the screen while the panel is open.
      expect(place({ controlsOnScreen: false, panelInset: 384 })).toEqual({
        top: 0,
        bottom: 0,
        right: 384,
      });
    });

    it("stays clear of the controls too while they fade out", () => {
      expect(place({ panelInset: 384 })).toEqual({
        top: 60,
        bottom: 168,
        right: 384,
      });
    });

    it("moves the caption aside even before the controls have been measured", () => {
      expect(place({ panelInset: 384, pictureHeight: 0 })).toEqual({
        top: 0,
        bottom: 0,
        right: 384,
      });
    });
  });
});
