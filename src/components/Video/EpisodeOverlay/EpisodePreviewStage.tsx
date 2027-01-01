// src/components/Video/EpisodeOverlay/EpisodePreviewStage.tsx
//
// The episode picker's preview. When the focus has rested on the card of
// another episode, a clip of that episode is asked for. The episode that is
// playing keeps its picture and sound until the clip's first picture is
// ready. Then it pauses, and a stage fills the screen behind the cards: the
// clip, about 15 s of the episode, once, with sound that fades in, and the
// episode's name and facts. When the clip ends a still of the episode stays.
//
// - A clip that is late, refused or broken off ends in the still and the
//   facts, and the episode pauses then. So does an episode that has no clip
//   to ask for. Every card the viewer rests on ends the same way; only the
//   moving picture is missing.
// - While the stage is up, moving to another card changes the still and the
//   words at once, and its clip is asked for after the same rest. Moving on
//   stops a clip and closes its request, which stops the server's work on
//   it. Passing over cards asks for nothing, and nothing is asked for ahead.
// - On the card of the episode that is playing the stage goes, and the
//   paused picture shows. That card has no clip.
// - BACK closes the picker and the episode the stage paused goes on. OK
//   plays the card: the episode stays paused for the switch. A picker that
//   something else closes (the screensaver) leaves the episode paused.
//
// Which seconds are asked for, the address, and what a server's refusal
// means for the next ask are in src/utils/episodePreview.ts.
//
// The stage is inside the overlay's window, under its band of cards, and
// takes no focus. While it is up it covers the player's own window: the
// title, the captions of the paused episode and the player's scrim are
// under it, so it says what is paused and draws gradients of its own.
//
// The clip's player is made with no media session (`hasMediaSession:
// false`, the expo-video patch). Leaving a clip empties its player, and on
// Android 10 and 11 the Bluetooth service dies when a player that has a
// session is emptied while it plays: the remote is dead for 6 to 7 s
// (see CLAUDE.md, "Episode previews"). `acceptsMediaCommands: false` keeps
// the session and does not help. With no session of its own, the remote's
// play/pause key goes to the paused episode's session during a clip: an
// episode that starts under the stage is paused again. It makes no sound
// in the moment that takes: while the stage is up the episode's volume is
// held at nothing, and put back when the stage goes.
//
// The stage says when it has paused the episode, and when the viewer has
// taken it back (`onHold`): a picture a preview paused is not one the
// viewer left, and the player does not darken it (usePreviewHold).
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import {
  memo,
  type MutableRefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { PANEL_COLORS } from "../PlayerPanel/PanelRow";

import OptimizedImage from "@/src/components/common/OptimizedImage";
import type { TVDeviceEpisode } from "@/src/data/types/content.types";
import {
  EPISODE_OVERLAY_HEIGHT,
  EPISODE_ROW_PADDING,
} from "@/src/utils/episodeOverlay";
import {
  PREVIEW_PATIENCE_MS,
  PREVIEW_REST_MS,
  PREVIEW_STALL_MS,
  type PreviewClip,
  clipBusyWaitMs,
  clipErrorStatus,
  clipPlayLimitSeconds,
  clipVerdict,
  planPreviewClip,
  previewFacts,
  previewMemory,
  previewName,
  previewNote,
} from "@/src/utils/episodePreview";
import { SCRIM_STRIP, scrimStripScale } from "@/src/utils/playerScrim";

/**
 * How the picker is being closed, set by the overlay as the viewer does it:
 * `back` (BACK, or OK on the episode that is playing: the episode goes on),
 * `chosen` (OK on another episode: the one under the stage is being
 * replaced). Null when the viewer did neither, and something else closed
 * the picker.
 */
export type PreviewLeaving = "back" | "chosen" | null;

export interface EpisodePreviewStageProps {
  /** The card in focus; null while the focus is on the seasons. */
  episode: TVDeviceEpisode | null;
  /** The season that card is in. */
  seasonNumber: number | null;
  /** The card in focus is the episode that is playing. */
  onPlayingCard: boolean;
  /** The watch page's own player: the episode under the picker. */
  episodePlayer: VideoPlayer;
  /** What is paused under the stage: "Paused · E7 · Name". */
  pausedLine: string | null;
  leaving: MutableRefObject<PreviewLeaving>;
  /**
   * The stage has paused the episode (true), or the viewer has started it
   * again on its own card (false). Not called as the picker closes.
   */
  onHold?: (held: boolean) => void;
}

// See the note at the top of this file. Never give this player a session,
// and never use these options for a player that is alone on screen.
//
// A clip is asked for once (`retriesFailedLoads: false`, the same patch).
// Left to itself the player asks a refused request again three times before
// it says anything, and goes on from a broken connection with a `Range`
// request. The servers count each request against the viewer, a clip that
// is being made has no ranges, and what a refusal means for the next ask
// (previewMemory) should be known at once. The player's error then carries
// the server's status and its `Retry-After`.
const PREVIEW_PLAYER_OPTIONS = {
  hasMediaSession: false,
  retriesFailedLoads: false,
};

// One line for each thing a clip does, a few for each card rested on: what
// a device run is read from (`adb logcat -s ReactNativeJS`). No address is
// written, only the episode's number and the window.
const log = (...parts: unknown[]) => console.log("[EpisodePreview]", ...parts);

/** The still, asked for at one of the image optimizer's own widths. */
const STILL_REQUEST_WIDTH = 1200;

/** The stage comes and goes over this, and the episode's sound goes with it. */
export const STAGE_FADE_MS = 220;
const CLIP_IN_MS = 300;
const CLIP_OUT_MS = 400;
const CLIP_LEAVE_MS = 120;
const SOUND_IN_MS = 700;
const SOUND_OUT_MS = 500;
/**
 * How long before its end a clip's sound starts to go. The player says where
 * the clip is four times a second, so the sound has between this and a
 * quarter second less to go in: longer than SOUND_OUT_MS either way.
 */
const CLIP_END_LEAD_S = 0.8;
/** How often a fading sound is moved. */
const SOUND_STEP_MS = 40;
/** A length the player may report for a clip; anything else is not known. */
const CLIP_LENGTH_MAX_S = 600;
/**
 * Nothing more of a clip has arrived for this long: what the player holds is
 * taken to be all of it.
 */
const CLIP_ARRIVED_REST_MS = 1500;
/** Less than this more of a clip is not counted as more. */
const CLIP_ARRIVED_STEP_S = 0.05;

interface GradientProps {
  id: string;
  span: number;
  stops: readonly { offset: number; opacity: number }[];
}

/**
 * A strip of the gradient, stretched across the picture: the drawing
 * library keeps a bitmap the size of each drawing (see PlayerScrim).
 */
const Gradient = memo(({ id, span, stops }: GradientProps) => (
  <View
    style={[
      styles.strip,
      {
        left: (span - SCRIM_STRIP) / 2,
        transform: [{ scaleX: scrimStripScale(span) }],
      },
    ]}
  >
    <Svg width="100%" height="100%" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          {stops.map((stop) => (
            <Stop
              key={stop.offset}
              offset={stop.offset}
              stopColor="#000000"
              stopOpacity={stop.opacity}
            />
          ))}
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  </View>
));
Gradient.displayName = "PreviewStageGradient";

const BOTTOM_STOPS = [
  { offset: 0, opacity: 0 },
  { offset: 0.3, opacity: 0.38 },
  { offset: 0.58, opacity: 0.76 },
  { offset: 1, opacity: 0.94 },
] as const;
const TOP_STOPS = [
  { offset: 0, opacity: 0.62 },
  { offset: 1, opacity: 0 },
] as const;

type Timer = ReturnType<typeof setTimeout>;
type Ticker = ReturnType<typeof setInterval>;

/** Why a clip is done with. */
type ClipEnd = "left" | "ended" | "slow" | "failed";

const EpisodePreviewStage = memo(
  ({
    episode,
    seasonNumber,
    onPlayingCard,
    episodePlayer,
    pausedLine,
    leaving,
    onHold,
  }: EpisodePreviewStageProps) => {
    const { width, height } = useWindowDimensions();
    const player = useVideoPlayer(
      null,
      (created) => {
        created.volume = 0;
        created.loop = false;
        created.timeUpdateEventInterval = 0.25;
      },
      PREVIEW_PLAYER_OPTIONS,
    );

    // What the stage is about, and whether it is up.
    const [staged, setStaged] = useState<{
      episode: TVDeviceEpisode;
      seasonNumber: number | null;
    } | null>(null);
    const [stageUp, setStageUp] = useState(false);
    const stageUpRef = useRef(false);
    /** Which part of the episode the clip on stage is; null without one. */
    const [clipNote, setClipNote] = useState<string | null>(null);

    const stageShown = useRef(new Animated.Value(0)).current;
    const clipShown = useRef(new Animated.Value(0)).current;

    // The run in hand: each clip asked for is one, and what a stale one
    // reports is dropped.
    const run = useRef(0);
    const clip = useRef<PreviewClip | null>(null);
    /** The player holds the clip, or is being given it. */
    const loaded = useRef(false);
    /** Its first picture has shown. */
    const shown = useRef(false);
    /** Its sound has started to go, ahead of its end. */
    const ending = useRef(false);
    /** Where the clip's clock stood when it began. */
    const clockBase = useRef<number | null>(null);
    /** How far the clip has arrived, on its own clock, and since when. */
    const arrived = useRef({ upTo: 0, at: 0 });
    const patience = useRef<Timer | null>(null);
    const stall = useRef<Timer | null>(null);
    const fade = useRef<Ticker | null>(null);
    /** When the clip in hand was asked for, for the log. */
    const askedAt = useRef(0);

    const episodeRef = useRef(episodePlayer);
    episodeRef.current = episodePlayer;
    /** The stage paused the episode: it goes on when the viewer closes the picker. */
    const pausedEpisode = useRef(false);
    const onHoldRef = useRef(onHold);
    onHoldRef.current = onHold;
    /**
     * The episode's sound while the stage is up: the volume it had, which
     * it gets back when the stage goes, and the fade that takes it out
     * ahead of the pause (null once that is done, or when there was none).
     */
    const episodeSound = useRef<{
      from: VideoPlayer;
      volume: number;
      ticker: Ticker | null;
    } | null>(null);

    /** Where the clip in hand ends on its own clock, when that can be told. */
    const clipEnd = (now: number): number | null => {
      if (clockBase.current === 0) {
        let length = 0;
        try {
          length = player.duration;
        } catch {
          // released
        }
        if (length > 0 && length < CLIP_LENGTH_MAX_S) return length;
      }
      const { upTo, at } = arrived.current;
      return upTo > 0 && now - at >= CLIP_ARRIVED_REST_MS ? upTo : null;
    };

    const fadeSound = (target: number, ms: number) => {
      if (fade.current) clearInterval(fade.current);
      fade.current = null;
      let from = 0;
      try {
        from = player.volume;
      } catch {
        return; // released
      }
      const steps = Math.max(1, Math.round(ms / SOUND_STEP_MS));
      let step = 0;
      fade.current = setInterval(() => {
        step += 1;
        try {
          player.volume = Math.min(
            1,
            Math.max(0, from + ((target - from) * step) / steps),
          );
        } catch {
          step = steps; // released
        }
        if (step >= steps && fade.current) {
          clearInterval(fade.current);
          fade.current = null;
        }
      }, SOUND_STEP_MS);
    };

    const showClip = (visible: boolean, ms: number) => {
      Animated.timing(clipShown, {
        toValue: visible ? 1 : 0,
        duration: ms,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }).start();
    };

    /** The stage paused the episode, or the viewer has it back. */
    const holdEpisode = (held: boolean) => {
      if (pausedEpisode.current === held) return;
      pausedEpisode.current = held;
      onHoldRef.current?.(held);
    };

    /**
     * The stage is done with the episode's sound: its volume goes back
     * where it was. A fade that was still under way ends here, with the
     * pause it was on its way to when `pause` says so.
     */
    const releaseEpisodeSound = (pause: boolean) => {
      const sound = episodeSound.current;
      if (!sound) return;
      episodeSound.current = null;
      if (sound.ticker) clearInterval(sound.ticker);
      try {
        if (pause && sound.ticker) sound.from.pause();
        sound.from.volume = sound.volume;
      } catch {
        // released
      }
    };

    /**
     * The episode under the stage pauses as the stage covers it. Its sound
     * goes over the same time, so the two cross where the app mixes the
     * sound; where it goes to a receiver untouched, this is a cut at the
     * pause. An episode the viewer had paused is left as it is.
     *
     * Either way its volume then stays at nothing for as long as the stage
     * is up. The remote's play/pause key can start it under the stage (see
     * the note at the top); it is paused again within the moment, and that
     * moment must not be heard over the clip.
     */
    const quietEpisode = () => {
      if (episodeSound.current) return;
      const from = episodeRef.current;
      let playing = false;
      let volume = 1;
      try {
        playing = from.playing;
        volume = from.volume;
        if (!playing) from.volume = 0;
      } catch {
        return; // released
      }
      if (!playing) {
        if (!pausedEpisode.current)
          log("stage up: the episode was not playing");
        episodeSound.current = { from, volume, ticker: null };
        return;
      }
      log("stage up: the episode pauses");
      holdEpisode(true);
      // Done by the time the stage covers it.
      const steps = Math.max(1, Math.floor(STAGE_FADE_MS / SOUND_STEP_MS));
      let step = 0;
      const ticker = setInterval(() => {
        step += 1;
        const sound = episodeSound.current;
        if (!sound || sound.from !== from) {
          clearInterval(ticker);
          return;
        }
        const done = step >= steps;
        try {
          from.volume = done ? 0 : volume * (1 - step / steps);
          if (done) from.pause();
        } catch {
          // released: nothing left to fade
          clearInterval(ticker);
          sound.ticker = null;
          return;
        }
        if (done) {
          clearInterval(ticker);
          sound.ticker = null;
        }
      }, SOUND_STEP_MS);
      episodeSound.current = { from, volume, ticker };
    };

    const raiseStage = () => {
      if (stageUpRef.current) return;
      stageUpRef.current = true;
      setStageUp(true);
      quietEpisode();
    };

    const lowerStage = () => {
      if (!stageUpRef.current) return;
      log("stage down: on the episode that is playing");
      stageUpRef.current = false;
      setStageUp(false);
      // The paused episode is the viewer's again, with its sound.
      releaseEpisodeSound(true);
    };

    /**
     * The clip is done with: by leaving its card, its end, or giving up.
     * Emptying the player closes the request, which stops the server's work
     * on a clip nobody else is watching, and frees the decoder. A clip that
     * did not show, or did not last, ends in the still and the facts.
     */
    const dropClip = (why: ClipEnd) => {
      if (patience.current) clearTimeout(patience.current);
      patience.current = null;
      if (stall.current) clearTimeout(stall.current);
      stall.current = null;
      if (fade.current) clearInterval(fade.current);
      fade.current = null;
      const wasLoaded = loaded.current;
      loaded.current = false;
      shown.current = false;
      ending.current = false;
      arrived.current = { upTo: 0, at: 0 };
      clip.current = null;
      run.current += 1; // nothing the old run reports counts now
      setClipNote(null);
      showClip(false, why === "ended" ? CLIP_OUT_MS : CLIP_LEAVE_MS);
      try {
        player.volume = 0;
        player.pause();
        if (wasLoaded) void player.replaceAsync(null).catch(() => {});
      } catch {
        // released
      }
      if (wasLoaded) log(`clip dropped (${why})`);
      if (why !== "left") raiseStage();
    };

    const startClip = (planned: PreviewClip, episodeNumber: number) => {
      run.current += 1;
      const mine = run.current;
      const { start, end, kind } = planned.window;
      log(`E${episodeNumber} asked: ${start}-${end} s (${kind})`);
      askedAt.current = Date.now();
      clip.current = planned;
      loaded.current = true;
      shown.current = false;
      ending.current = false;
      clockBase.current = null;
      arrived.current = { upTo: 0, at: 0 };
      // A clip that shows no picture in time is given up.
      patience.current = setTimeout(() => {
        if (run.current !== mine || shown.current) return;
        log(`no picture after ${PREVIEW_PATIENCE_MS} ms: given up`);
        dropClip("slow");
      }, PREVIEW_PATIENCE_MS);
      player
        .replaceAsync({ uri: planned.uri })
        .then(() => {
          if (run.current !== mine) return;
          player.volume = 0;
          player.play();
        })
        .catch(() => {
          if (run.current !== mine) return;
          dropClip("failed");
        });
    };

    // The player's own reports.
    useEffect(() => {
      const statusListener = player.addListener(
        "statusChange",
        ({ status, error }) => {
          if (!loaded.current) return;
          if (error) {
            // What the server said decides what is asked next: a busy
            // server is left alone for a while, a refused episode for good.
            const planned = clip.current;
            const answer = clipErrorStatus(error.message, error.httpStatus);
            const verdict = clipVerdict(answer);
            if (verdict === "busy") {
              const now = Date.now();
              const waitMs = clipBusyWaitMs(error.retryAfter, now);
              log(
                `clip failed: ${answer} (busy: left alone ${Math.round(waitMs / 1000)} s)`,
              );
              if (planned) previewMemory.busy(planned.clipBaseURL, now, waitMs);
            } else {
              log(`clip failed: ${answer ?? "no status"} (${verdict})`);
              if (planned && verdict === "refused") {
                previewMemory.refuse(planned.clipBaseURL);
              }
            }
            dropClip("failed");
            return;
          }
          if (!shown.current) return;
          // A clip on screen that stands still is ended: a server that
          // stopped sending. (A connection that broke off is the error
          // above, once what arrived has played. The player reports
          // `readyToPlay` again each time it goes on.)
          if (status === "loading") {
            if (stall.current) return;
            const mine = run.current;
            stall.current = setTimeout(() => {
              stall.current = null;
              if (run.current !== mine) return;
              log(`clip stood still for ${PREVIEW_STALL_MS} ms`);
              dropClip("failed");
            }, PREVIEW_STALL_MS);
          } else if (stall.current) {
            clearTimeout(stall.current);
            stall.current = null;
          }
        },
      );
      const timeListener = player.addListener(
        "timeUpdate",
        ({ currentTime, bufferedPosition }) => {
          if (!loaded.current) return;
          if (clockBase.current === null) {
            clockBase.current = currentTime < 2 ? 0 : currentTime;
          }
          const planned = clip.current;
          if (!planned) return;
          // The clip plays to its own end, and its sound goes a little
          // before that. Few clips say how long they are: one sent while it
          // is made cannot, and the player reads a length only as a clip
          // becomes ready. So the end is where what has arrived stops, once
          // nothing more has arrived for a moment.
          const now = Date.now();
          if (bufferedPosition > arrived.current.upTo + CLIP_ARRIVED_STEP_S) {
            arrived.current = { upTo: bufferedPosition, at: now };
            if (ending.current) {
              // More of it came after all: its sound comes back.
              ending.current = false;
              fadeSound(1, SOUND_IN_MS);
            }
          }
          if (!ending.current) {
            const end = clipEnd(now);
            if (end !== null && currentTime >= end - CLIP_END_LEAD_S) {
              ending.current = true;
              log(`sound fades out: the clip ends at ${end.toFixed(1)} s`);
              fadeSound(0, SOUND_OUT_MS);
            }
          }
          // Longer than any clip of this window can be: not a clip.
          const played = currentTime - clockBase.current;
          if (played >= clipPlayLimitSeconds(planned.window)) {
            dropClip("ended");
          }
        },
      );
      const endListener = player.addListener("playToEnd", () => {
        if (!loaded.current) return;
        dropClip("ended");
      });
      return () => {
        statusListener.remove();
        timeListener.remove();
        endListener.remove();
      };
      // The handlers read refs only.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [player]);

    // The episode under the stage stays paused. The clip's player has no
    // media session, so the remote's play/pause key goes to the episode's
    // during a clip and would start it under the stage. It is paused again
    // here, unheard: its volume is at nothing while the stage is up. With
    // the stage down (on its own card) the episode is the viewer's to start
    // and stop, and what they leave it doing is how it stays.
    useEffect(() => {
      const listener = episodePlayer.addListener(
        "playingChange",
        ({ isPlaying }) => {
          if (!isPlaying) return;
          if (!stageUpRef.current) {
            holdEpisode(false);
            return;
          }
          log("the episode started under the stage: paused again");
          try {
            episodePlayer.pause();
          } catch {
            // released
          }
        },
      );
      return () => listener.remove();
    }, [episodePlayer]);

    // The focus moved.
    const focusKey = episode
      ? `${seasonNumber}:${episode.episodeNumber}:${onPlayingCard ? "playing" : "other"}`
      : null;
    const focused = useRef(episode);
    focused.current = episode;
    useEffect(() => {
      dropClip("left");
      const target = focused.current;
      // On the seasons: the stage keeps what it had.
      if (!target) return;
      if (onPlayingCard) {
        lowerStage();
        return;
      }
      // Up already: the still and the words follow the focus at once.
      if (stageUpRef.current) setStaged({ episode: target, seasonNumber });
      const timer = setTimeout(() => {
        // The still is fetched now, so that it is there when the stage
        // comes, with the clip or without.
        setStaged({ episode: target, seasonNumber });
        const plan = planPreviewClip(target, previewMemory, Date.now());
        if (plan.clip) {
          startClip(plan.clip, target.episodeNumber);
        } else {
          // Nothing to ask for: the still and the facts.
          log(`E${target.episodeNumber} not asked for (${plan.why})`);
          raiseStage();
        }
      }, PREVIEW_REST_MS);
      return () => clearTimeout(timer);
      // Runs for a change of card only; the rest is read from refs.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusKey]);

    useEffect(() => {
      Animated.timing(stageShown, {
        toValue: stageUp ? 1 : 0,
        duration: STAGE_FADE_MS,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }).start();
    }, [stageUp, stageShown]);

    // The picker closed. The clip's player goes with this component. The
    // episode goes on only when the viewer closed the picker to go on
    // watching it: one that was chosen away from is being replaced, and
    // under the screensaver nothing may start to play.
    useEffect(
      () => () => {
        if (patience.current) clearTimeout(patience.current);
        if (stall.current) clearTimeout(stall.current);
        if (fade.current) clearInterval(fade.current);
        stageUpRef.current = false;
        const back = leaving.current === "back";
        // The volume goes back however the picker closes: the same player
        // plays what comes next.
        releaseEpisodeSound(!back);
        if (!pausedEpisode.current) return;
        if (!back) {
          log(
            leaving.current === "chosen"
              ? "closed on a chosen card: the episode stays paused"
              : "closed, not by the viewer: the episode stays paused",
          );
          return;
        }
        log("closed: the episode goes on");
        try {
          episodeRef.current.play();
        } catch {
          // released
        }
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [],
    );

    const about = staged?.episode ?? null;
    const facts = useMemo(
      () =>
        about
          ? previewFacts({
              seasonNumber: staged?.seasonNumber,
              episodeNumber: about.episodeNumber,
              durationMs: about.duration,
              watchHistory: about.watchHistory,
            })
          : "",
      [about, staged?.seasonNumber],
    );

    return (
      <View style={styles.fill} pointerEvents="none" testID="preview-stage">
        <Animated.View
          style={[styles.fill, styles.stage, { opacity: stageShown }]}
          testID={stageUp ? "preview-stage-up" : "preview-stage-down"}
        >
          {about?.thumbnail ? (
            <OptimizedImage
              key={`${staged?.seasonNumber}:${about.episodeNumber}`}
              source={about.thumbnail}
              placeholder={
                about.thumbnailBlurhash
                  ? { uri: `data:image/png;base64,${about.thumbnailBlurhash}` }
                  : undefined
              }
              style={styles.fill}
              contentFit="cover"
              placeholderContentFit="cover"
              width={STILL_REQUEST_WIDTH}
              transition={150}
            />
          ) : null}
          <View style={[styles.fill, styles.stillDim]} />

          {/* Mounted for as long as the overlay is: an expo-video view that
              is unmounted stays registered with its player (see the note in
              TVBanner.tsx). */}
          <Animated.View style={[styles.fill, { opacity: clipShown }]}>
            <VideoView
              style={styles.fill}
              player={player}
              surfaceType="textureView"
              contentFit="cover"
              nativeControls={false}
              allowsPictureInPicture={false}
              fullscreenOptions={{ enable: false }}
              onFirstFrameRender={() => {
                if (!loaded.current || shown.current) return;
                shown.current = true;
                log(`first picture ${Date.now() - askedAt.current} ms`);
                if (patience.current) clearTimeout(patience.current);
                patience.current = null;
                // The episode kept its picture and sound until now.
                raiseStage();
                showClip(true, CLIP_IN_MS);
                fadeSound(1, SOUND_IN_MS);
                if (clip.current) {
                  setClipNote(previewNote(clip.current.window.kind));
                }
              }}
            />
          </Animated.View>

          <View style={styles.top}>
            <Gradient id="previewStageTop" span={width} stops={TOP_STOPS} />
          </View>
          <View style={[styles.bottom, { height: height * 0.72 }]}>
            <Gradient
              id="previewStageBottom"
              span={width}
              stops={BOTTOM_STOPS}
            />
          </View>

          {pausedLine ? (
            <Text
              style={styles.paused}
              numberOfLines={1}
              testID="preview-stage-paused"
            >
              {pausedLine}
            </Text>
          ) : null}

          {about ? (
            <View style={styles.about} testID="preview-stage-about">
              <Text style={styles.note} testID="preview-stage-note">
                {clipNote ?? " "}
              </Text>
              <Text
                style={styles.name}
                numberOfLines={1}
                testID="preview-stage-name"
              >
                {previewName(about)}
              </Text>
              <Text
                style={styles.facts}
                numberOfLines={1}
                testID="preview-stage-facts"
              >
                {facts}
              </Text>
              {about.description ? (
                <Text style={styles.synopsis} numberOfLines={3}>
                  {about.description}
                </Text>
              ) : null}
            </View>
          ) : null}
        </Animated.View>
      </View>
    );
  },
);
EpisodePreviewStage.displayName = "EpisodePreviewStage";

export default EpisodePreviewStage;

const STAGE_COLORS = {
  base: "#000000",
  stillDim: "rgba(0, 0, 0, 0.28)",
} as const;

const TEXT_SHADOW = {
  textShadowColor: "rgba(0, 0, 0, 0.8)",
  textShadowOffset: { width: 1, height: 1 },
  textShadowRadius: 3,
} as const;

const styles = StyleSheet.create({
  // The words about the episode on stage, above the cards' band.
  about: {
    bottom: EPISODE_OVERLAY_HEIGHT + 14,
    left: EPISODE_ROW_PADDING,
    position: "absolute",
    width: 520,
  },
  bottom: {
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
  },
  facts: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 16,
    marginTop: 4,
    ...TEXT_SHADOW,
  },
  fill: {
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  name: {
    color: PANEL_COLORS.text,
    fontSize: 28,
    fontWeight: "700",
    ...TEXT_SHADOW,
  },
  note: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.4,
    marginBottom: 4,
    ...TEXT_SHADOW,
  },
  paused: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    left: EPISODE_ROW_PADDING,
    position: "absolute",
    top: 28,
    width: 420,
    ...TEXT_SHADOW,
  },
  stage: {
    backgroundColor: STAGE_COLORS.base,
  },
  stillDim: {
    backgroundColor: STAGE_COLORS.stillDim,
  },
  strip: {
    bottom: 0,
    position: "absolute",
    top: 0,
    width: SCRIM_STRIP,
  },
  synopsis: {
    color: PANEL_COLORS.text,
    fontSize: 16,
    lineHeight: 22,
    marginTop: 8,
    ...TEXT_SHADOW,
  },
  top: {
    height: 96,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
});
