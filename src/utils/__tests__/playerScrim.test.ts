// What the TV player draws over the picture, and when its controls show.
import {
  PAUSED_DIM,
  PAUSE_IDLE_DIM,
  PlayerScrimInput,
  SCRIM_GRADIENTS,
  SCRIM_STRENGTH,
  SCRIM_STRIP,
  pausedNoticeText,
  playerControlsVisible,
  playerScrimState,
  scrimStripScale,
} from "../playerScrim";

const state = (input: Partial<PlayerScrimInput>) =>
  playerScrimState({
    controlsVisible: false,
    panelOpen: false,
    episodesOpen: false,
    paused: false,
    idleStage: 0,
    ...input,
  });

describe("playerScrimState", () => {
  it("draws nothing over a video that plays by itself", () => {
    expect(state({})).toEqual({ mode: "hidden", dim: 0 });
  });

  it("puts the gradients behind the controls and barely dims the picture", () => {
    const { mode, dim } = state({ controlsVisible: true });
    expect(mode).toBe("controls");
    expect(dim).toBeGreaterThan(0);
    expect(dim).toBeLessThanOrEqual(0.05);
  });

  it("has its own gradients for the episode overlay and for the panel", () => {
    // The overlay sends the controls away, and is drawn for without them.
    expect(state({ episodesOpen: true }).mode).toBe("episodes");
    expect(state({ controlsVisible: true, episodesOpen: true }).mode).toBe(
      "episodes",
    );
    expect(state({ panelOpen: true }).mode).toBe("settings");
    expect(state({ panelOpen: true, episodesOpen: true }).mode).toBe(
      "settings",
    );
  });

  it("keeps the overlay's gradients through a pause left alone, and dims under them", () => {
    expect(state({ episodesOpen: true, paused: true, idleStage: 3 })).toEqual({
      mode: "episodes",
      dim: PAUSE_IDLE_DIM[2],
    });
  });

  it("dims a paused picture the same under the controls and under the panel", () => {
    expect(state({ controlsVisible: true, paused: true })).toEqual({
      mode: "controls",
      dim: PAUSED_DIM,
    });
    expect(state({ panelOpen: true, paused: true })).toEqual({
      mode: "settings",
      dim: PAUSED_DIM,
    });
  });

  it("dims a pause more at each stage it is left alone", () => {
    const dims = ([1, 2, 3] as const).map(
      (idleStage) =>
        state({ controlsVisible: idleStage < 3, paused: true, idleStage }).dim,
    );
    expect(dims).toEqual([...PAUSE_IDLE_DIM]);
    expect(dims[0]).toBeGreaterThan(PAUSED_DIM);
    expect(dims[1]).toBeGreaterThan(dims[0]);
    expect(dims[2]).toBeGreaterThan(dims[1]);
  });

  it("drops the gradients with the controls at the last stage", () => {
    expect(
      state({ controlsVisible: false, paused: true, idleStage: 3 }).mode,
    ).toBe("idle");
    expect(SCRIM_STRENGTH.idle).toEqual({
      top: 0,
      bottom: 0,
      episodes: 0,
      right: 0,
    });
  });

  it("keeps the top gradient behind a title that has stayed after the controls", () => {
    expect(state({ titleLingering: true })).toEqual({ mode: "title", dim: 0 });
    // As the controls have it at the top, and nothing anywhere else.
    expect(SCRIM_STRENGTH.title).toEqual({
      top: SCRIM_STRENGTH.controls.top,
      bottom: 0,
      episodes: 0,
      right: 0,
    });
    // The controls and the panel have their own, whatever the title does.
    expect(state({ titleLingering: true, controlsVisible: true }).mode).toBe(
      "controls",
    );
    expect(state({ titleLingering: true, panelOpen: true }).mode).toBe(
      "settings",
    );
  });

  it("ignores a stage left over from a pause that has ended", () => {
    expect(state({ paused: false, idleStage: 3 })).toEqual({
      mode: "hidden",
      dim: 0,
    });
  });
});

describe("playerControlsVisible", () => {
  const visible = (
    input: Partial<Parameters<typeof playerControlsVisible>[0]>,
  ) =>
    playerControlsVisible({
      panelOpen: false,
      isRemoteActive: false,
      isPlaying: true,
      idleStage: 0,
      ...input,
    });

  it("shows them while the remote is in use or the video is not playing", () => {
    expect(visible({})).toBe(false);
    expect(visible({ isRemoteActive: true })).toBe(true);
    expect(visible({ isPlaying: false })).toBe(true);
  });

  it("makes way for the settings panel", () => {
    expect(visible({ panelOpen: true, isRemoteActive: true })).toBe(false);
    expect(visible({ panelOpen: true, isPlaying: false })).toBe(false);
  });

  it("makes way for the episode overlay", () => {
    expect(visible({ episodesOpen: true, isRemoteActive: true })).toBe(false);
    expect(visible({ episodesOpen: true, isPlaying: false })).toBe(false);
  });

  it("keeps them through the first stages of a pause left alone, then puts them away", () => {
    expect(visible({ isPlaying: false, idleStage: 1 })).toBe(true);
    expect(visible({ isPlaying: false, idleStage: 2 })).toBe(true);
    expect(visible({ isPlaying: false, idleStage: 3 })).toBe(false);
  });

  it("keeps them away from a title that is still opening, until a key is pressed", () => {
    // Not playing yet, but nothing has been paused either.
    expect(visible({ isPlaying: false, opening: true })).toBe(false);
    expect(
      visible({ isPlaying: false, opening: true, isRemoteActive: true }),
    ).toBe(true);
    expect(
      visible({
        isPlaying: false,
        opening: true,
        isRemoteActive: true,
        panelOpen: true,
      }),
    ).toBe(false);
  });

  it("brings them back at a key press", () => {
    expect(
      visible({ isPlaying: false, idleStage: 3, isRemoteActive: true }),
    ).toBe(true);
  });
});

describe("pausedNoticeText", () => {
  it("names the button that starts the video on each kind of remote", () => {
    expect(pausedNoticeText(false)).toEqual({
      title: "Paused",
      subtitle: "Press OK to continue watching",
    });
    expect(pausedNoticeText(true).subtitle).toMatch(/Play\/Pause/);
  });
});

describe("the gradients", () => {
  it("each run from clear to their darkest at the edge of the picture", () => {
    for (const name of ["bottom", "episodes", "right"] as const) {
      const { stops } = SCRIM_GRADIENTS[name];
      expect(stops[0]).toEqual({ offset: 0, opacity: 0 });
      expect(stops[stops.length - 1].offset).toBe(1);
      const opacities = stops.map((stop) => stop.opacity);
      expect([...opacities].sort((a, b) => a - b)).toEqual(opacities);
    }
    const top = SCRIM_GRADIENTS.top.stops;
    expect(top[0].offset).toBe(0);
    expect(top[top.length - 1]).toEqual({ offset: 1, opacity: 0 });
  });

  it("leave the middle of the picture alone", () => {
    expect(
      SCRIM_GRADIENTS.top.extent + SCRIM_GRADIENTS.bottom.extent,
    ).toBeLessThan(1);
  });

  it("are dark enough behind the controls to be seen", () => {
    // How black a gradient is at a height of the picture (0 top, 1 bottom).
    const at = (name: "top" | "bottom", y: number) => {
      const { extent, stops } = SCRIM_GRADIENTS[name];
      const offset = name === "top" ? y / extent : 1 - (1 - y) / extent;
      if (offset < 0 || offset > 1) return 0;
      const next = stops.findIndex((stop) => stop.offset >= offset);
      const a = stops[Math.max(next - 1, 0)];
      const b = stops[next];
      if (a.offset === b.offset) return b.opacity;
      return (
        a.opacity +
        ((b.opacity - a.opacity) * (offset - a.offset)) / (b.offset - a.offset)
      );
    };
    // On the SHIELD's 540 dp picture: the title row is 57 dp down, the
    // seek bar 385 and the buttons 462.
    expect(at("top", 57 / 540)).toBeGreaterThan(0.6);
    expect(at("bottom", 385 / 540)).toBeGreaterThan(0.4);
    expect(at("bottom", 462 / 540)).toBeGreaterThan(0.75);
    // And the middle is left alone.
    expect(at("top", 0.45)).toBe(0);
    expect(at("bottom", 0.45)).toBe(0);
  });
});

describe("scrimStripScale", () => {
  it("stretches a strip to cover the edge it lies along, and a little more", () => {
    // The SHIELD's picture is 960 x 540 dp.
    expect(scrimStripScale(960) * SCRIM_STRIP).toBeGreaterThan(960);
    expect(scrimStripScale(960) * SCRIM_STRIP).toBeLessThan(960 * 1.05);
    expect(scrimStripScale(540) * SCRIM_STRIP).toBeGreaterThan(540);
  });

  it("leaves the strip alone until the picture has a size", () => {
    expect(scrimStripScale(0)).toBe(1);
  });

  it("keeps the strip thin: its size is what the drawing's bitmap costs", () => {
    expect(SCRIM_STRIP).toBeLessThanOrEqual(8);
  });
});
