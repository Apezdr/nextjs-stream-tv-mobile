// src/components/Video/StandaloneVideoControls.tsx
import { Ionicons } from "@expo/vector-icons";
import { useEvent } from "expo";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { VideoPlayer } from "expo-video";
import * as React from "react";
import { memo, useEffect, useRef, useState, useCallback, useMemo } from "react";
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  Animated,
  Platform,
  TVFocusGuideView,
  findNodeHandle,
  type LayoutChangeEvent,
} from "react-native";

import EpisodeOverlay from "./EpisodeOverlay/EpisodeOverlay";
import { AudioTabProps } from "./PlayerPanel/AudioTab";
import { CaptionsTabProps } from "./PlayerPanel/CaptionsTab";
import { InfoTabProps } from "./PlayerPanel/InfoTab";
import PlayerButton from "./PlayerPanel/PlayerButton";
import PlayerSettingsPanel, {
  PLAYER_PANEL_TABS,
} from "./PlayerPanel/PlayerSettingsPanel";
import { QualityTabProps } from "./PlayerPanel/QualityTab";
import RestartButton from "./PlayerPanel/RestartButton";
import PlayerScrim from "./PlayerScrim";
import SeekBar, { type PlayerState, type SeekBarRef } from "./SeekBar";
import SubtitlePlayer from "./SubtitlePlayer";

import {
  NOTICE_TOP_REACH,
  ScreensaverUnavailable,
} from "@/src/components/TV/ScreensaverUnavailable";
import {
  SubtitleStyle,
  SUBTITLE_STYLES,
  SubtitleBackgroundOption,
  SUBTITLE_BACKGROUND_OPTIONS,
} from "@/src/constants/subtitleStyles";
import { useRemoteActivity } from "@/src/context/RemoteActivityContext";
import { TVDeviceEpisode } from "@/src/data/types/content.types";
import type { DirectPlayInfo } from "@/src/data/types/directPlay.types";
import {
  useAudioFormats,
  useStickyForSource,
} from "@/src/hooks/useAudioFormats";
import {
  audioTrackGroupId,
  effectiveAudioTrack,
  groupAudioTracksByLanguage,
  useAudioTracks,
} from "@/src/hooks/useAudioTracks";
import { useDimensions } from "@/src/hooks/useDimensions";
import {
  usePauseDim,
  usePauseIdleStage,
  usePauseResume,
  usePreviewHold,
} from "@/src/hooks/usePauseDim";
import { usePlayerLength } from "@/src/hooks/usePlayerLength";
import { usePlayerOpening } from "@/src/hooks/usePlayerOpening";
import { useTitleLinger } from "@/src/hooks/useTitleLinger";
import { useSubtitlePreferencesStore } from "@/src/stores/subtitlePreferencesStore";
import {
  captionButtonLabel,
  pickDefaultCaptionLabel,
} from "@/src/utils/autoCaptions";
import { tvCaptionPlacement } from "@/src/utils/captionPlacement";
import { CastRequest, castGroups } from "@/src/utils/cast";
import { hasCredits } from "@/src/utils/credits";
import {
  EPISODE_OVERLAY_HEIGHT,
  EpisodeSeasonChoice,
  nowPlayingLine,
  overlaySeasons,
} from "@/src/utils/episodeOverlay";
import {
  TitleRecord,
  fileFacts,
  fileInfoSections,
  infoEpisodeLine,
  infoFactsLine,
  infoTimeLine,
  nextEpisodeLabel,
  nextEpisodeOf,
  playbackFactsColumns,
  playingSoundLine,
} from "@/src/utils/playerInfo";
import {
  PLAYER_PANEL_INSET,
  PlayerPanelTab,
  formatDeliveryBadge,
} from "@/src/utils/playerPanel";
import {
  RESUME_CONTROLS_MS,
  SCRIM_GRADIENT_OUT_MS,
  pausedNoticeText,
  playerControlsVisible,
  playerScrimState,
} from "@/src/utils/playerScrim";
import { QualityTierId, QualityTierOption } from "@/src/utils/qualityTiers";
import { isAdaptiveStreamURL } from "@/src/utils/streamType";
import { describeStreamTier } from "@/src/utils/streamUrls";

// How long the controls take to fade in or out.
/** What a pause left alone says once the controls have gone. */
const PAUSED_NOTICE = pausedNoticeText(Platform.isTVOS);

/** A title with no season to show: one list for every such render. */
const NO_EPISODES: TVDeviceEpisode[] = [];

/** The controls come in a little slower than they go. */
const CONTROLS_FADE_IN_MS = 200;
const CONTROLS_FADE_OUT_MS = 180;

interface StandaloneVideoControlsProps {
  player: VideoPlayer; // expo-video player instance
  videoInfo?: {
    type?: "tv" | "movie" | null;
    showTitle?: string;
    title: string;
    description?: string;
    logo?: string;
    metadata?: any;
    captionURLs?: Record<
      string,
      {
        srcLang: string;
        url: string;
        lastModified: string;
        sourceServerId: string;
      }
    >;
    backdrop?: string;
    backdropBlurhash?: string;
  };
  overlayMode?: boolean;
  // Leaves the player, as the remote's Back button does: the Back button
  // at the top left.
  onExitWatchMode?: () => void;
  // Leaves the player for the title's page ("More details" in the panel).
  onInfoPress?: () => void;
  showCaptionControls?: boolean;
  // HLS/DASH gate computed by the watch page from the source URL. The other
  // half of the visibility rule (>= 2 languages or formats) is player-derived
  // and lives here.
  showAudioControls?: boolean;
  // The active source URL; fetched and parsed for audio format metadata
  // (CHANNELS/codec per rendition group) that the player API doesn't expose.
  videoURL?: string | null;
  // The season that is playing, for the episode overlay: its episodes, its
  // number, which one is playing, and what choosing another does.
  episodes?: TVDeviceEpisode[];
  seasonNumber?: number;
  currentEpisodeNumber?: number;
  // The show and its seasons with something to play: with two or more the
  // overlay offers them, and an episode chosen from another season comes
  // with that season and its episodes.
  showId?: string | null;
  seasons?: readonly number[] | null;
  onEpisodeSelect?: (
    episode: TVDeviceEpisode,
    choice?: EpisodeSeasonChoice,
  ) => void;
  // Enhanced episode switching props
  isEpisodeSwitching?: boolean;
  episodeSwitchError?: string | null;
  // Delivery-tier quality menu (from useQualityTier). The button renders only
  // with 2+ tiers and a handler; the badge lights the top-right slot.
  qualityTiers?: QualityTierOption[];
  activeQualityTier?: QualityTierId;
  onSelectQualityTier?: (tier: QualityTierId) => void;
  isQualitySwitching?: boolean;
  hasQualityDescended?: boolean;
  qualityBadge?: string | null;
  // The server's record of the playing title and the transcoder's reading
  // of its file, for the Info tab: the title's facts and cast, the file's
  // picture and sound beside what is playing, and all that is stored about
  // the file.
  titleRecord?: TitleRecord;
  directPlayInfo?: DirectPlayInfo | null;
  // What names the playing title to the server, for the Cast popup: the
  // people past the ones `titleRecord` holds are asked for with it.
  castRequest?: CastRequest | null;
}

// Self-contained video controls that get time data directly from player.
//
// Four states: watching (nothing drawn but the caption), controls (title
// row, seek bar, one row of buttons), panel (the settings panel alone, the
// controls away) and episodes (the episode overlay along the bottom, the
// title still at the top). The buttons open the panel on their tab, and
// Episodes opens the overlay; see PlayerSettingsPanel and EpisodeOverlay
// for how the remote moves through each.
const StandaloneVideoControls = memo(
  ({
    player,
    videoInfo,
    overlayMode = false,
    onExitWatchMode,
    onInfoPress,
    showCaptionControls = false,
    showAudioControls = false,
    videoURL = null,
    episodes,
    seasonNumber,
    currentEpisodeNumber,
    showId = null,
    seasons = null,
    onEpisodeSelect,
    isEpisodeSwitching = false,
    episodeSwitchError = null,
    qualityTiers,
    activeQualityTier = "auto",
    onSelectQualityTier,
    isQualitySwitching = false,
    hasQualityDescended = false,
    qualityBadge = null,
    titleRecord = null,
    directPlayInfo = null,
    castRequest = null,
  }: StandaloneVideoControlsProps) => {
    // Get dynamic dimensions
    const { window } = useDimensions();
    // Get enhanced remote activity state from context
    const {
      isRemoteActive,
      // isUserInteracting,
      resetActivityTimer,
      settleActivity,
      clearActivity,
      noteKeyPress,
      startContinuousActivity,
      stopContinuousActivity,
      registerPlayPauseHandler,
      unregisterPlayPauseHandler,
      registerSeekHandler,
      unregisterSeekHandler,
    } = useRemoteActivity();

    // Ref to the SeekBar's imperative handle. The outer TVFocusGuideView's
    // `destinations` array points at the SeekBar's underlying focusable node
    // for deterministic initial focus, and we call `seekBarRef.current.focus()`
    // imperatively after an episode select. Replaces a prior dynamic
    // `hasTVPreferredFocus={!seekBarShouldFocus}` toggle that flipped on a
    // 200ms timer and raced with user DOWN-presses, intermittently re-stealing
    // focus from the buttons.
    const seekBarRef = useRef<SeekBarRef>(null);
    const [seekBarNode, setSeekBarNode] = useState<View | null>(null);
    const seekBarRefCallback = useCallback((node: SeekBarRef | null) => {
      seekBarRef.current = node;
      setSeekBarNode(node ? node.getNode() : null);
    }, []);
    const focusDestinations = useMemo(
      () => (seekBarNode ? [seekBarNode] : undefined),
      [seekBarNode],
    );
    // UP from the seek bar goes to Back, whatever else is in the title row.
    // The platform would choose the button nearest the middle of the bar,
    // which is Restart: a viewer who leaves by UP then OK must not find
    // another button under the second press.
    const [backNode, setBackNode] = useState<View | null>(null);
    const backHandle = useMemo(
      () => (backNode ? (findNodeHandle(backNode) ?? undefined) : undefined),
      [backNode],
    );

    // Subtitle preferences (persisted)
    const subtitlesEnabled = useSubtitlePreferencesStore(
      (s) => s.subtitlesEnabled,
    );
    const preferredLanguage = useSubtitlePreferencesStore(
      (s) => s.preferredLanguage,
    );
    const setSubtitlesEnabled = useSubtitlePreferencesStore(
      (s) => s.setSubtitlesEnabled,
    );
    const setPreferredLanguage = useSubtitlePreferencesStore(
      (s) => s.setPreferredLanguage,
    );
    const subtitleOpacity = useSubtitlePreferencesStore(
      (s) => s.subtitleOpacity,
    );
    const setSubtitleOpacity = useSubtitlePreferencesStore(
      (s) => s.setSubtitleOpacity,
    );

    // Caption selection state - use undefined to distinguish from user selecting "Off" (null)
    const [selectedCaptionLanguage, setSelectedCaptionLanguageRaw] = useState<
      string | null | undefined
    >(undefined);

    // Wrap setter to persist preference changes
    const setSelectedCaptionLanguage = useCallback(
      (language: string | null | undefined) => {
        setSelectedCaptionLanguageRaw(language);
        if (language === null) {
          // User explicitly turned subtitles off
          setSubtitlesEnabled(false);
        } else if (typeof language === "string") {
          // User selected a language
          setSubtitlesEnabled(true);
          setPreferredLanguage(language);
        }
      },
      [setSubtitlesEnabled, setPreferredLanguage],
    );

    // Subtitle style state
    const [selectedSubtitleStyle, setSelectedSubtitleStyle] =
      useState<SubtitleStyle>(SUBTITLE_STYLES[1]);

    // Subtitle background state
    const [selectedSubtitleBackground, setSelectedSubtitleBackground] =
      useState<SubtitleBackgroundOption>(SUBTITLE_BACKGROUND_OPTIONS[0]);

    // Use expo-video's useEvent hook for efficient, stateful player data.
    // Initial values are read from the player so we don't start with stale zeros
    // when the controls mount after a watch-history seek has already happened.
    const { isPlaying: isPlayingEvent } = useEvent(player, "playingChange", {
      isPlaying: player?.playing || false,
    });
    const { currentTime } = useEvent(player, "timeUpdate", {
      currentTime: player?.currentTime || 0,
      currentLiveTimestamp: 0,
      currentOffsetFromLive: 0,
      bufferedPosition: 0,
    });
    const { status } = useEvent(player, "statusChange", {
      status: player?.status || "idle",
    });

    // playingChange can be missed (useEvent attaches listeners in a passive
    // effect, and episode switches via replaceAsync + play() can deliver a
    // late `false`), which would pin the overlay via `!isPlaying`. Hold the
    // value as state and reconcile against the player's actual `playing` flag
    // on every timeUpdate/statusChange tick (timeUpdate fires ~1 Hz while
    // playing, so a missed event heals within a second).
    const [isPlaying, setIsPlaying] = useState(isPlayingEvent);
    useEffect(() => {
      setIsPlaying(isPlayingEvent);
    }, [isPlayingEvent]);
    useEffect(() => {
      const actual = !!player?.playing;
      setIsPlaying((prev) => (prev === actual ? prev : actual));
    }, [player, currentTime, status]);

    // The video's length, 0 while the player has none, and whether it has
    // ever had one: what the button row is drawn for (usePlayerLength).
    const { duration, hadLength } = usePlayerLength(
      player,
      status,
      currentTime,
    );

    // Audio track state comes straight from the player, no prop plumbing.
    const {
      availableAudioTracks,
      selectedAudioTrack,
      selectAudioTrack,
      isAutomaticSelection,
      supportsAutomaticSelection,
      selectAutomatic,
    } = useAudioTracks(player);
    // Sound-format axis (Android-only in practice — needs AudioTrack.id).
    const { formatOptions, selectedFormatGroupId } = useAudioFormats(
      videoURL,
      availableAudioTracks,
      selectedAudioTrack,
    );
    // Gate on distinct LANGUAGES, not raw tracks — a single-language master
    // often exposes several codec/channel renditions as separate tracks.
    const audioLanguageCount = useMemo(
      () => groupAudioTracksByLanguage(availableAudioTracks).length,
      [availableAudioTracks],
    );
    // No duration gate here: duration is an unrelated readiness proxy that
    // only delays the button. The latch keeps it on screen across the empty
    // windows that follow a load or an episode switch.
    const audioButtonVisible = useStickyForSource(
      !!showAudioControls &&
        (audioLanguageCount >= 2 || formatOptions.length >= 2),
      videoURL,
    );
    // Diagnostic: why the audio button is or is not on screen.
    useEffect(() => {
      console.log(
        `[%s] audio button: showAudioControls=${String(showAudioControls)} rows=${audioLanguageCount} formats=${formatOptions.length} visible=${String(audioButtonVisible)} source=${describeStreamTier(videoURL)}`.replace(
          "%s",
          "StandaloneVideoControls",
        ),
      );
    }, [
      showAudioControls,
      audioLanguageCount,
      formatOptions.length,
      audioButtonVisible,
      videoURL,
    ]);

    // Same latch for the quality button: the verdict (direct.json) arrives
    // async after playback opens, and a focused button vanishing mid-wait
    // breaks TV focus. Keyed on the same source URL as the audio latch.
    const qualityButtonVisible = useStickyForSource(
      !!onSelectQualityTier && (qualityTiers?.length ?? 0) >= 2,
      videoURL,
    );

    // Player state detection for unified state management
    const [playerState, setPlayerState] = useState<PlayerState>("normal");

    // The settings panel: the tab it is open on, or null while it is closed.
    const [panelTab, setPanelTab] = useState<PlayerPanelTab | null>(null);
    const panelOpen = panelTab !== null;
    const panelOpenRef = useRef(panelOpen);
    panelOpenRef.current = panelOpen;
    const openPanel = useCallback(
      (tab: PlayerPanelTab) => {
        setPanelTab(tab);
        resetActivityTimer();
      },
      [resetActivityTimer],
    );
    // Closing brings the controls back, with the focus still on the button
    // that opened the panel: it never left it in this window.
    const closePanel = useCallback(() => {
      setPanelTab(null);
      resetActivityTimer();
    }, [resetActivityTimer]);

    // The episode overlay, opened from the Episodes button. The controls
    // make way for it as they do for the panel.
    const [episodesOpen, setEpisodesOpen] = useState(false);
    const episodesOpenRef = useRef(episodesOpen);
    episodesOpenRef.current = episodesOpen;
    const openEpisodes = useCallback(() => {
      setEpisodesOpen(true);
      resetActivityTimer();
    }, [resetActivityTimer]);
    // Closing brings the controls back, with the focus on the Episodes
    // button: that is where it was left in this window.
    const closeEpisodes = useCallback(() => {
      setEpisodesOpen(false);
      resetActivityTimer();
    }, [resetActivityTimer]);
    // BACK closed it. The remote does not report that key here, so the last
    // key it did report may be an OK from before (on a season's tab, or the
    // one that opened the overlay). When a preview had paused the episode,
    // the episode goes on now, and that OK would be taken for the press
    // that started it: the controls went after a second, or after five,
    // by what was pressed before BACK. BACK is the last key, and it did not
    // start the video: the controls keep the usual wait.
    const backFromEpisodes = useCallback(() => {
      setEpisodesOpen(false);
      noteKeyPress("back");
    }, [noteKeyPress]);

    // The panel and the overlay are windows of their own and would stay over
    // whatever screen covers the player (the screensaver), so they close
    // when one does.
    useFocusEffect(
      useCallback(() => {
        return () => {
          setPanelTab(null);
          setEpisodesOpen(false);
        };
      }, []),
    );

    // Determine current player state based on various conditions
    useEffect(() => {
      // Episode switching state
      if (isEpisodeSwitching) {
        setPlayerState("buffering");
        return;
      }

      // Player status-based states. We intentionally do NOT gate on
      // `currentTime === 0 && !isPlaying` here: that branch mis-fires after a
      // watch-history seek because expo-video's `timeUpdate` event hasn't
      // delivered the resumed position yet, locking the seek bar into a
      // permanent "buffering" shimmer until a remount.
      switch (status) {
        case "loading":
          // Only treat "loading" as buffering if we don't already have a
          // resolved duration. Once duration is known, the player has loaded
          // the source and any subsequent "loading" emit is a transient seek.
          if (duration <= 0) {
            setPlayerState("buffering");
          } else {
            setPlayerState("normal");
          }
          break;
        case "readyToPlay":
          setPlayerState("normal");
          break;
        case "error":
          setPlayerState("error");
          break;
        case "idle":
        default:
          if (duration > 0) {
            setPlayerState("normal");
          } else {
            setPlayerState("buffering");
          }
      }
    }, [status, isEpisodeSwitching, duration]);

    // The key press that opened this screen still counts as remote activity
    // for a few seconds. It was not meant for these controls, so it is
    // forgotten as they appear: they come up only for a key pressed here.
    // Until the provider has caught up, its answer is not taken.
    const [entryActivity, setEntryActivity] = useState(overlayMode);
    useEffect(() => {
      if (!overlayMode) return;
      clearActivity();
      setEntryActivity(false);
    }, [overlayMode, clearActivity]);
    const remoteActive = isRemoteActive && !entryActivity;

    // A title that has just been opened is not paused: it is loading. The
    // controls stay away and the title is the introduction (see
    // usePlayerOpening, and useTitleLinger below).
    const opening =
      usePlayerOpening({ isPlaying, status, isEpisodeSwitching }) &&
      overlayMode;

    // What counts as paused is in usePauseDim: not loading, a skip or a
    // rebuffer. A pause left alone goes through stages, and at the last the
    // controls are put away with the picture almost dark.
    const pauseDimmed = usePauseDim({ isPlaying, status, isEpisodeSwitching });
    // An episode that a preview paused in the episode overlay is not one
    // the viewer left: it is not darkened and its pause is not timed, for
    // as long as the overlay is open (usePreviewHold). It still ends as a
    // pause does when the episode goes on: `pauseDimmed` is what the resume
    // and the title's linger are told.
    const [previewHeld, setPreviewHeld] = usePreviewHold(
      episodesOpen,
      isPlaying,
    );
    const pauseShown = pauseDimmed && !previewHeld;
    const idleStage = usePauseIdleStage(pauseShown, remoteActive);
    // Pressing play is the end of what the remote was picked up for: the
    // controls go about a second later, not after the usual five. Another
    // key press in that second keeps them, as any key press does.
    usePauseResume(pauseDimmed, isPlaying, () =>
      settleActivity(RESUME_CONTROLS_MS),
    );

    // A season's episodes, once the video has had a length (the button row
    // waits for that too). The overlay itself only needs the episodes: an
    // episode switch takes the length away for a moment, and must not close
    // it. Nor may the Episodes button go for that moment: the focus is on it
    // in this window while the overlay is open.
    const hasSeason =
      videoInfo?.type === "tv" && !!episodes && episodes.length > 0;
    const hasEpisodes = hadLength && hasSeason;
    const episodesShown = episodesOpen && hasSeason;
    // The overlay offers the show's other seasons (as it works that out).
    const hasSeasonChoice = useMemo(
      () =>
        !!showId &&
        seasonNumber != null &&
        overlaySeasons(seasons, seasonNumber).length > 1,
      [showId, seasons, seasonNumber],
    );

    // The controls show while the remote is in use or the video is paused,
    // and make way for the settings panel and the episode overlay.
    const controlsVisible = playerControlsVisible({
      panelOpen,
      episodesOpen: episodesShown,
      isRemoteActive: remoteActive,
      isPlaying,
      idleStage,
      opening,
    });
    // Their opacity. It starts where they start: a title being opened must
    // not flash them before the first effect has run.
    const fadeAnimRef = useRef<Animated.Value | null>(null);
    if (fadeAnimRef.current === null) {
      fadeAnimRef.current = new Animated.Value(controlsVisible ? 1 : 0);
    }
    const fadeAnim = fadeAnimRef.current;
    // They fade out over CONTROLS_FADE_OUT_MS. Captions keep clear of them until
    // they are gone, and move back only then.
    const [controlsLingering, setControlsLingering] = useState(false);
    useEffect(() => {
      if (controlsVisible) {
        setControlsLingering(true);
        return;
      }
      const timer = setTimeout(
        () => setControlsLingering(false),
        CONTROLS_FADE_OUT_MS,
      );
      return () => clearTimeout(timer);
    }, [controlsVisible]);
    const controlsVisibleRef = useRef(controlsVisible);
    controlsVisibleRef.current = controlsVisible;

    // The title is on screen without the controls at two moments
    // (useTitleLinger). After a pause it outlasts them: once the viewer has
    // pressed play and the rest has gone, the logo and the episode's name
    // stay where they are for a few seconds, then fade. And a title that is
    // being opened shows them alone, as its introduction, until the video
    // has played for those same few seconds.
    const titleLingering = useTitleLinger({
      enabled:
        overlayMode &&
        !isEpisodeSwitching &&
        !!(videoInfo?.logo || videoInfo?.title || videoInfo?.showTitle),
      paused: pauseDimmed,
      isPlaying,
      controlsVisible,
      panelOpen,
      opening,
    });
    // And it stays for the episode overlay: what is playing, above the row
    // of what could be.
    const titleVisible = controlsVisible || titleLingering || episodesShown;
    // The title has its own fade for that. With the controls it comes and
    // goes at their pace; left by itself it goes with the gradient behind
    // it, which is slower. As an introduction it fades in.
    const titleAnimRef = useRef<Animated.Value | null>(null);
    if (titleAnimRef.current === null) {
      titleAnimRef.current = new Animated.Value(
        titleVisible && !opening ? 1 : 0,
      );
    }
    const titleAnim = titleAnimRef.current;
    const wasTitleLingering = useRef(false);
    // On screen, its fade out included: top captions keep below it.
    const [titleOnScreen, setTitleOnScreen] = useState(titleVisible);
    useEffect(() => {
      const lingered = wasTitleLingering.current;
      wasTitleLingering.current = titleLingering;
      const duration = titleVisible
        ? CONTROLS_FADE_IN_MS
        : lingered
          ? SCRIM_GRADIENT_OUT_MS
          : CONTROLS_FADE_OUT_MS;
      Animated.timing(titleAnim, {
        toValue: titleVisible ? 1 : 0,
        duration,
        useNativeDriver: true,
      }).start();
      if (titleVisible) {
        setTitleOnScreen(true);
        return;
      }
      const timer = setTimeout(() => setTitleOnScreen(false), duration);
      return () => clearTimeout(timer);
    }, [titleVisible, titleLingering, titleAnim]);

    // While the episode overlay is open the Back and Restart buttons are
    // away with the rest of the controls, and the title moves into their
    // place: it then starts where the row of cards under it does.
    const [backWidth, setBackWidth] = useState(0);
    const handleBackLayout = useCallback((event: LayoutChangeEvent) => {
      setBackWidth(Math.round(event.nativeEvent.layout.width));
    }, []);
    const titleShift = useRef(new Animated.Value(0)).current;
    useEffect(() => {
      Animated.timing(titleShift, {
        toValue: episodesShown ? 1 : 0,
        duration: episodesShown ? CONTROLS_FADE_IN_MS : CONTROLS_FADE_OUT_MS,
        useNativeDriver: true,
      }).start();
    }, [episodesShown, titleShift]);
    const titleStyle = useMemo(
      () => ({
        opacity: titleAnim,
        transform: [
          {
            translateX: titleShift.interpolate({
              inputRange: [0, 1],
              outputRange: [0, -backWidth],
            }),
          },
        ],
      }),
      [titleAnim, titleShift, backWidth],
    );

    // What is drawn over the picture for the controls to be read against,
    // and how far a paused picture is dimmed (src/utils/playerScrim.ts).
    const scrim = playerScrimState({
      controlsVisible,
      panelOpen,
      episodesOpen: episodesShown,
      paused: pauseShown,
      idleStage,
      titleLingering,
    });

    // A pause left alone until the controls went: a dim notice says how to
    // go on (see the notice below).
    const pausedNoticeShown = overlayMode && scrim.mode === "idle";

    // Where the controls are, for the captions to keep clear of them. All
    // three are in dp from the top of the picture, which the overlay fills.
    const [pictureHeight, setPictureHeight] = useState(0);
    const [topBarBottom, setTopBarBottom] = useState(0);
    const [seekBarTop, setSeekBarTop] = useState(0);
    const handlePictureLayout = useCallback((event: LayoutChangeEvent) => {
      setPictureHeight(Math.round(event.nativeEvent.layout.height));
    }, []);
    const handleTopBarLayout = useCallback((event: LayoutChangeEvent) => {
      const { y, height } = event.nativeEvent.layout;
      setTopBarBottom(Math.round(y + height));
    }, []);
    const handleSeekSectionLayout = useCallback((event: LayoutChangeEvent) => {
      setSeekBarTop(Math.round(event.nativeEvent.layout.y));
    }, []);

    // Captions are drawn above the seek bar while the controls show, above
    // the episode overlay, and beside the settings panel while it is open
    // (see captionPlacement).
    // Only as the full-screen overlay: the measurements are the picture's.
    const captionInset = useMemo(
      () =>
        overlayMode
          ? tvCaptionPlacement({
              controlsOnScreen: controlsVisible || controlsLingering,
              titleOnScreen,
              noticeBottom: pausedNoticeShown ? NOTICE_TOP_REACH : 0,
              panelInset: panelOpen ? PLAYER_PANEL_INSET : 0,
              episodesHeight: episodesShown ? EPISODE_OVERLAY_HEIGHT : 0,
              pictureHeight,
              topBarBottom,
              seekBarTop,
            })
          : null,
      [
        overlayMode,
        controlsVisible,
        controlsLingering,
        titleOnScreen,
        pausedNoticeShown,
        panelOpen,
        episodesShown,
        pictureHeight,
        topBarBottom,
        seekBarTop,
      ],
    );

    // Create animated values for loading dots
    const dotAnim1 = useRef(new Animated.Value(0.4)).current;
    const dotAnim2 = useRef(new Animated.Value(0.4)).current;
    const dotAnim3 = useRef(new Animated.Value(0.4)).current;

    // Update animation based on remote activity, and keep TV focus parked on
    // the SeekBar whenever the overlay is not visible.
    //
    // The overlay fades to opacity 0 but stays MOUNTED and FOCUSABLE — there is
    // no pointerEvents gating — so without this, focus is left wherever the
    // user last moved it (a button) sitting on an invisible control. The next
    // keypress then acts on that hidden target instead of revealing a
    // predictable overlay.
    const prevShouldShowRef = useRef(true);
    useEffect(() => {
      const shouldShow = controlsVisible;
      Animated.timing(fadeAnim, {
        toValue: shouldShow ? 1 : 0,
        duration: shouldShow ? CONTROLS_FADE_IN_MS : CONTROLS_FADE_OUT_MS,
        useNativeDriver: true,
      }).start();

      // Falling edge only: reset focus as the overlay hides.
      //
      // This is what makes "SELECT always pauses while the video is playing
      // with no UI" an invariant rather than luck. Focus can only move on a
      // remote press, and every remote press runs resetActivityTimer, which
      // re-shows the overlay — so you can never navigate off the SeekBar
      // without the UI becoming visible first. Hidden therefore implies the
      // SeekBar is focused, and its onPress is wired to handleTogglePlay.
      //
      // Not while the settings panel or the episode overlay is open: the
      // controls are hidden for it, the remote is in its own window, and the
      // button that opened it must still have the focus when it closes.
      //
      // Deferred a frame, like the other imperative focus calls here: the
      // SeekBar's ref can be momentarily null while it re-renders (playerState
      // changes during episode switching remount its subtree), and a
      // synchronous call would silently no-op and break the invariant.
      if (
        prevShouldShowRef.current &&
        !shouldShow &&
        !panelOpenRef.current &&
        !episodesOpenRef.current
      ) {
        const raf = requestAnimationFrame(() => {
          seekBarRef.current?.focus();
        });
        prevShouldShowRef.current = shouldShow;
        return () => cancelAnimationFrame(raf);
      }
      prevShouldShowRef.current = shouldShow;
    }, [controlsVisible, fadeAnim]);

    // Deterministic INITIAL focus.
    //
    // The outer TVFocusGuideView has `autoFocus` + `destinations`, but that
    // only redirects focus that ENTERS the guide view — it never grants focus
    // on mount. Nothing else claims it either, so the watch page loaded with
    // no focused element at all and the first d-pad press went nowhere useful.
    // Fire once, as soon as the SeekBar's node exists, deferred a frame so the
    // native focus engine has it registered.
    const hasSetInitialFocusRef = useRef(false);
    useEffect(() => {
      if (hasSetInitialFocusRef.current || !seekBarNode) return;
      hasSetInitialFocusRef.current = true;
      const raf = requestAnimationFrame(() => {
        seekBarRef.current?.focus();
      });
      return () => cancelAnimationFrame(raf);
    }, [seekBarNode]);

    // Animate loading dots when episode switching
    useEffect(() => {
      if (isEpisodeSwitching) {
        const createDotAnimation = (
          animValue: Animated.Value,
          delay: number,
        ) => {
          return Animated.loop(
            Animated.sequence([
              Animated.timing(animValue, {
                toValue: 1,
                duration: 600,
                delay,
                useNativeDriver: true,
              }),
              Animated.timing(animValue, {
                toValue: 0.4,
                duration: 600,
                useNativeDriver: true,
              }),
            ]),
          );
        };

        const animations = [
          createDotAnimation(dotAnim1, 0),
          createDotAnimation(dotAnim2, 200),
          createDotAnimation(dotAnim3, 400),
        ];

        Animated.parallel(animations).start();

        return () => {
          animations.forEach((anim) => anim.stop());
        };
      } else {
        // Reset dots to initial state
        dotAnim1.setValue(0.4);
        dotAnim2.setValue(0.4);
        dotAnim3.setValue(0.4);
      }
    }, [isEpisodeSwitching, dotAnim1, dotAnim2, dotAnim3]);

    // Player control functions
    const handleTogglePlay = useCallback(() => {
      if (!player) return;
      try {
        if (player.playing) {
          player.pause();
        } else {
          // Check if we're at the end of the media (within 2 seconds of duration)
          const isAtEnd = duration > 0 && currentTime >= duration - 2;

          if (isAtEnd) {
            // Restart from the beginning
            player.currentTime = 0;
          }

          player.play();
        }
      } catch (error) {
        console.warn("🎬 StandaloneVideoControls: Error toggling play:", error);
      }
    }, [player, currentTime, duration]);

    const handleSeek = useCallback(
      (time: number) => {
        if (!player) return;
        try {
          player.currentTime = time;
        } catch (error) {
          console.warn("🎬 StandaloneVideoControls: Error seeking:", error);
        }
      },
      [player],
    );

    const handleSeekBy = useCallback(
      (seconds: number) => {
        if (!player) return;
        try {
          player.seekBy(seconds);
        } catch (error) {
          console.warn("🎬 StandaloneVideoControls: Error seeking by:", error);
        }
      },
      [player],
    );

    // Register play/pause handler for TV remote
    useEffect(() => {
      registerPlayPauseHandler(handleTogglePlay);
      return () => unregisterPlayPauseHandler();
    }, [
      handleTogglePlay,
      registerPlayPauseHandler,
      unregisterPlayPauseHandler,
    ]);

    // Register seek handler for TV remote rewind/fast-forward
    useEffect(() => {
      registerSeekHandler(handleSeekBy);
      return () => unregisterSeekHandler();
    }, [handleSeekBy, registerSeekHandler, unregisterSeekHandler]);

    // Restart the current media from the beginning and resume playback. Asked
    // for twice on the Restart button before it gets here (RestartButton).
    const handleRestart = useCallback(() => {
      if (!player) return;
      try {
        player.currentTime = 0;
        player.play();
      } catch (error) {
        console.warn("🎬 StandaloneVideoControls: Error restarting:", error);
      }
      // The viewer is watching again, from the start: back to the SeekBar,
      // where SELECT pauses. Deferred a frame, like the other imperative
      // focus calls here.
      requestAnimationFrame(() => {
        seekBarRef.current?.focus();
      });
    }, [player]);

    const handleMoreDetails = useCallback(() => {
      setPanelTab(null);
      resetActivityTimer();
      onInfoPress?.();
    }, [onInfoPress, resetActivityTimer]);

    // The episode overlay is entered on the episode that is playing, every
    // time it opens.
    const playingEpisodeNumber = currentEpisodeNumber || 1;

    // OK on a card of the overlay. The episode that is playing is only
    // returned to. Another is switched to, one switch at a time: the overlay
    // closes and the focus goes back to the SeekBar, where SELECT pauses,
    // deferred past the overlay's dismissal, so the focus the platform
    // restores to this window does not undo it. A card of another season
    // comes with that season (`choice`), and is never the one playing.
    // It answers whether the episode was switched to: the overlay's preview
    // leaves the episode it paused alone only for a switch.
    const handleEpisodeChoice = useCallback(
      (episode: TVDeviceEpisode, choice?: EpisodeSeasonChoice) => {
        if (!choice && episode.episodeNumber === playingEpisodeNumber) {
          closeEpisodes();
          return false;
        }
        if (isEpisodeSwitching || !onEpisodeSelect) return false;
        closeEpisodes();
        onEpisodeSelect(episode, choice);
        requestAnimationFrame(() => {
          seekBarRef.current?.focus();
        });
        return true;
      },
      [
        playingEpisodeNumber,
        isEpisodeSwitching,
        onEpisodeSelect,
        closeEpisodes,
      ],
    );

    // DOWN from the button row opens the overlay as well. Under the row is
    // a strip that takes the focus only to hand it on: to the Episodes
    // button, so that is where the focus is when the overlay closes.
    const episodesButtonRef = useRef<View>(null);
    const handleEpisodesShortcut = useCallback(() => {
      // Reached with the controls hidden, the platform put the focus there
      // by itself: back to the SeekBar, as for anything hidden.
      if (!controlsVisibleRef.current) {
        seekBarRef.current?.focus();
        return;
      }
      episodesButtonRef.current?.requestTVFocus();
      openEpisodes();
    }, [openEpisodes]);

    // Where the player is in the playing episode, for the bar on its card.
    // In tenths of a percent: the overlay is not redrawn for less.
    const playingPercent =
      duration > 0
        ? Math.min(
            100,
            Math.max(0, Math.round((currentTime / duration) * 1000) / 10),
          )
        : null;

    // Initialize caption language from persisted preferences
    useEffect(() => {
      if (videoInfo?.captionURLs && selectedCaptionLanguage === undefined) {
        // If user previously turned subtitles off, respect that
        if (!subtitlesEnabled) {
          setSelectedCaptionLanguageRaw(null);
          return;
        }

        // The remembered track, else English, else the first track. Selecting
        // a track the server has not generated yet starts the job, so a
        // fallback never lands on one for a viewer who has not chosen that
        // language (pickDefaultCaptionLabel).
        const label = pickDefaultCaptionLabel(
          videoInfo.captionURLs,
          preferredLanguage,
        );
        if (label !== null) setSelectedCaptionLanguageRaw(label);
      }
    }, [
      videoInfo?.captionURLs,
      selectedCaptionLanguage,
      subtitlesEnabled,
      preferredLanguage,
    ]);

    // What each tab of the settings panel shows. A tab with nothing to show
    // has no button either. Built once per change, not on every tick of the
    // clock, so an open panel is not redrawn each second.
    const captionTracks = videoInfo?.captionURLs;
    const captionsPanel = useMemo<CaptionsTabProps | null>(
      () =>
        showCaptionControls &&
        captionTracks &&
        Object.keys(captionTracks).length > 0
          ? {
              captionURLs: captionTracks,
              selectedCaptionLanguage,
              onCaptionLanguageChange: setSelectedCaptionLanguage,
              selectedSubtitleStyle,
              onSubtitleStyleChange: setSelectedSubtitleStyle,
              selectedSubtitleBackground,
              onSubtitleBackgroundChange: setSelectedSubtitleBackground,
              selectedSubtitleOpacity: subtitleOpacity,
              onSubtitleOpacityChange: setSubtitleOpacity,
            }
          : null,
      [
        showCaptionControls,
        captionTracks,
        selectedCaptionLanguage,
        setSelectedCaptionLanguage,
        selectedSubtitleStyle,
        selectedSubtitleBackground,
        subtitleOpacity,
        setSubtitleOpacity,
      ],
    );
    const audioPanel = useMemo<AudioTabProps | null>(
      () =>
        audioButtonVisible
          ? {
              audioTracks: availableAudioTracks,
              selectedAudioTrack,
              onAudioTrackChange: selectAudioTrack,
              formatOptions,
              selectedFormatGroupId,
              isAutoFormat: isAutomaticSelection,
              canSelectAuto: supportsAutomaticSelection,
              onSelectAuto: selectAutomatic,
            }
          : null,
      [
        audioButtonVisible,
        availableAudioTracks,
        selectedAudioTrack,
        selectAudioTrack,
        formatOptions,
        selectedFormatGroupId,
        isAutomaticSelection,
        supportsAutomaticSelection,
        selectAutomatic,
      ],
    );
    // One way of writing the badge, on the title row and in the panel.
    const deliveryBadge = formatDeliveryBadge(qualityBadge);
    const qualityPanel = useMemo<QualityTabProps | null>(
      () =>
        qualityButtonVisible && qualityTiers && onSelectQualityTier
          ? {
              tiers: qualityTiers,
              activeTier: activeQualityTier,
              onSelectTier: onSelectQualityTier,
              isSwitching: isQualitySwitching,
              hasDescended: hasQualityDescended,
              nowPlaying: deliveryBadge,
            }
          : null,
      [
        qualityButtonVisible,
        qualityTiers,
        activeQualityTier,
        onSelectQualityTier,
        isQualitySwitching,
        hasQualityDescended,
        deliveryBadge,
      ],
    );
    const isEpisode = videoInfo?.type === "tv";
    const infoHeading = isEpisode
      ? videoInfo?.showTitle || videoInfo?.title
      : videoInfo?.title;
    const infoSubheading =
      isEpisode && videoInfo?.showTitle ? videoInfo.title : null;
    const infoDescription = videoInfo?.description;
    const hasInfo = !!videoInfo;
    // The Info tab's lines (src/utils/playerInfo.ts). Each is a string or a
    // short list rebuilt only when what it says changes: the time line once
    // a minute, the rest with the title, the file or the settings in effect.
    const infoEpisode = isEpisode
      ? infoEpisodeLine({
          seasonNumber,
          episodeNumber: currentEpisodeNumber,
          title: infoSubheading,
        })
      : null;
    const infoFacts = useMemo(
      () => infoFactsLine(titleRecord, { isEpisode }),
      [titleRecord, isEpisode],
    );
    const infoTime = infoTimeLine({
      positionSeconds: currentTime,
      durationSeconds: duration,
      playing: isPlaying,
      now: new Date(),
    });
    const infoCast = useMemo(
      () => castGroups(titleRecord, { isEpisode }),
      [titleRecord, isEpisode],
    );
    // What is playing, in the badge's words and the Audio tab's, beside
    // what the file is. A source that is not a stream is the file itself.
    const playingAudioTrack = effectiveAudioTrack(
      selectedAudioTrack,
      availableAudioTracks,
    );
    const playingSound = playingSoundLine(
      playingAudioTrack,
      formatOptions.find(
        (option) => option.groupId === audioTrackGroupId(playingAudioTrack),
      )?.label,
    );
    const playsTheFile = !!videoURL && !isAdaptiveStreamURL(videoURL);
    const infoPlayback = useMemo(
      () =>
        playbackFactsColumns(
          {
            picture: deliveryBadge,
            sound: playingSound,
            isOriginal: playsTheFile,
          },
          fileFacts(titleRecord, directPlayInfo),
        ),
      [deliveryBadge, playingSound, playsTheFile, titleRecord, directPlayInfo],
    );
    const infoFile = useMemo(
      () => fileInfoSections(titleRecord, directPlayInfo),
      [titleRecord, directPlayInfo],
    );
    const titleCredits = titleRecord?.credits;
    const infoCredits = hasCredits(titleCredits) ? titleCredits : null;
    // The season's next episode: chosen here as it is in the overlay.
    const nextEpisode = hasSeason
      ? nextEpisodeOf(episodes, currentEpisodeNumber)
      : null;
    const handleUpNext = useCallback(() => {
      if (!nextEpisode || isEpisodeSwitching || !onEpisodeSelect) return;
      setPanelTab(null);
      resetActivityTimer();
      onEpisodeSelect(nextEpisode);
      // Back to the SeekBar, as after a choice in the overlay.
      requestAnimationFrame(() => {
        seekBarRef.current?.focus();
      });
    }, [nextEpisode, isEpisodeSwitching, onEpisodeSelect, resetActivityTimer]);
    const upNextLabel =
      nextEpisode && onEpisodeSelect ? nextEpisodeLabel(nextEpisode) : null;
    const infoPanel = useMemo<InfoTabProps | null>(
      () =>
        hasInfo
          ? {
              heading: infoHeading,
              subheading: isEpisode ? infoEpisode : infoSubheading,
              facts: infoFacts,
              time: infoTime,
              description: infoDescription,
              cast: infoCast,
              castRequest,
              playback: infoPlayback,
              upNext: upNextLabel
                ? { label: upNextLabel, onPress: handleUpNext }
                : null,
              fileInfo: infoFile,
              credits: infoCredits,
              onMoreDetails: onInfoPress ? handleMoreDetails : undefined,
            }
          : null,
      [
        hasInfo,
        infoHeading,
        infoSubheading,
        isEpisode,
        infoEpisode,
        infoFacts,
        infoTime,
        infoDescription,
        infoCast,
        castRequest,
        infoPlayback,
        upNextLabel,
        handleUpNext,
        infoFile,
        infoCredits,
        onInfoPress,
        handleMoreDetails,
      ],
    );

    // The buttons name the setting in effect.
    const captionLabel = captionButtonLabel(
      selectedCaptionLanguage,
      selectedCaptionLanguage
        ? captionTracks?.[selectedCaptionLanguage]
        : undefined,
    );
    const qualityLabel =
      qualityTiers?.find((tier) => tier.id === activeQualityTier)?.label ??
      PLAYER_PANEL_TABS.quality.label;

    const controlsContainerStyle = overlayMode
      ? [styles.controls, styles.overlayControls]
      : styles.controls;

    return (
      <View style={styles.flex1} onLayout={handlePictureLayout}>
        {/* Under the captions, so that only the picture darkens. */}
        {overlayMode ? <PlayerScrim mode={scrim.mode} dim={scrim.dim} /> : null}
        <SubtitlePlayer
          player={player}
          captionURLs={videoInfo?.captionURLs}
          selectedCaptionLanguage={selectedCaptionLanguage}
          selectedSubtitleStyle={selectedSubtitleStyle}
          selectedSubtitleBackground={selectedSubtitleBackground}
          selectedSubtitleOpacity={subtitleOpacity}
          controlsInset={captionInset}
        />
        {/* A pause left alone until the controls went. The screen is almost
            dark and stays so until the screensaver takes over: a dim notice,
            the screensaver's own, says how to go on. It moves between the
            top corners, as nothing should sit still on a screen left alone,
            and the captions are at the bottom. */}
        {pausedNoticeShown ? (
          <ScreensaverUnavailable
            title={PAUSED_NOTICE.title}
            subtitle={PAUSED_NOTICE.subtitle}
            corners="top"
          />
        ) : null}
        {/* The parts fade, not the whole: the title can stay after the
            rest has gone (useTitleLinger). */}
        <View style={[controlsContainerStyle, { maxWidth: window.width }]}>
          {/* Main Focus Guide for all controls. `destinations` directs initial
              focus to the SeekBar without the dynamic `hasTVPreferredFocus`
              toggle anti-pattern. */}
          <TVFocusGuideView
            autoFocus
            destinations={focusDestinations}
            style={styles.mainControlsContainer}
          >
            {/* 1. Title row: the way out, starting over, what is playing,
                and how it is being delivered. UP from the seek bar reaches
                Back, which does what the remote's Back button does; RIGHT
                from it is Restart, which takes two presses (RestartButton).
                LEFT, RIGHT and UP stop at the ends of the pair.

                The two take the focus only while the controls show. Hidden,
                the focus is on the seek bar and a key press both shows the
                controls and moves the focus: UP would land on a Back button
                the viewer had not seen yet, one OK away from leaving.

                Restart keeps its place before the video has a length, drawn
                faint: the title beside it does not move as a title loads. */}
            <View style={styles.topBar} onLayout={handleTopBarLayout}>
              <Animated.View
                style={{ opacity: fadeAnim }}
                onLayout={handleBackLayout}
              >
                <TVFocusGuideView
                  trapFocusLeft
                  trapFocusRight
                  trapFocusUp
                  style={styles.topButtons}
                >
                  {onExitWatchMode ? (
                    <PlayerButton
                      ref={setBackNode}
                      icon="arrow-back"
                      label="Back"
                      onPress={onExitWatchMode}
                      focusable={controlsVisible}
                      accessibilityLabel="Back"
                      testID="player-button-back"
                    />
                  ) : null}
                  <RestartButton
                    onRestart={handleRestart}
                    focusable={controlsVisible}
                    ready={duration > 0 && !isEpisodeSwitching}
                  />
                </TVFocusGuideView>
              </Animated.View>
              <Animated.View
                style={[styles.titleGroup, titleStyle]}
                testID="player-title"
              >
                {overlayMode && videoInfo?.logo ? (
                  <Image
                    source={{ uri: videoInfo.logo }}
                    style={styles.logo}
                    contentFit="contain"
                    contentPosition="left"
                    priority={"high"}
                  />
                ) : infoHeading ? (
                  <Text style={styles.headingText} numberOfLines={1}>
                    {infoHeading}
                  </Text>
                ) : null}
                {infoSubheading ? (
                  <>
                    <View style={styles.titleDivider} />
                    <Text style={styles.episodeTitle} numberOfLines={1}>
                      {episodesShown
                        ? nowPlayingLine(
                            playingEpisodeNumber,
                            infoSubheading,
                            // Named with its season where the row can be
                            // showing another.
                            hasSeasonChoice ? seasonNumber : null,
                          )
                        : infoSubheading}
                    </Text>
                  </>
                ) : null}
              </Animated.View>
              {/* Delivery-tier badge from direct.json — the §5 "re-light
                  the Dolby Vision badge" surface. Facts only, not a
                  control; never derived from client probing. */}
              {deliveryBadge ? (
                <Animated.View
                  style={[styles.qualityBadge, { opacity: fadeAnim }]}
                >
                  <Text style={styles.qualityBadgeText}>{deliveryBadge}</Text>
                </Animated.View>
              ) : null}
            </View>

            {/* 2. The picture, left clear. */}
            <View style={styles.middleSection} />

            {/* Episode Switching Indicator */}
            {isEpisodeSwitching && (
              <Animated.View
                style={[
                  styles.episodeSwitchingIndicator,
                  { opacity: fadeAnim },
                ]}
              >
                <View style={styles.episodeSwitchingContent}>
                  <Text style={styles.episodeSwitchingText}>
                    Switching episode...
                  </Text>
                  <View style={styles.loadingDots}>
                    <Animated.View
                      style={[styles.dot, { opacity: dotAnim1 }]}
                    />
                    <Animated.View
                      style={[styles.dot, { opacity: dotAnim2 }]}
                    />
                    <Animated.View
                      style={[styles.dot, { opacity: dotAnim3 }]}
                    />
                  </View>
                </View>
              </Animated.View>
            )}

            {/* 3. Seek Bar Section - Always show, even during loading. Its
                top edge is what a caption is drawn above. */}
            <Animated.View
              style={[styles.seekBarSection, { opacity: fadeAnim }]}
              onLayout={handleSeekSectionLayout}
            >
              <SeekBar
                ref={seekBarRefCallback}
                currentTime={currentTime}
                duration={duration}
                onSeek={handleSeek}
                onSeekBy={handleSeekBy}
                onTogglePlay={handleTogglePlay}
                // The panel and the overlay are windows of their own: a key
                // pressed in one is not for the bar, whatever has the focus
                // in this window.
                remoteElsewhere={panelOpen || episodesOpen}
                nextFocusUp={backHandle}
                // Native initial focus, so it does not depend on the timing of
                // the imperative requestTVFocus() effect below. Safe as a
                // STATIC true: the SeekBar is rendered unconditionally and
                // never remounts, so this applies once at mount. The
                // anti-pattern the comment near seekBarRef warns about was a
                // DYNAMIC toggle that flipped on a timer and re-stole focus.
                hasTVPreferredFocus={true}
                isPlaying={isPlaying}
                onStartSeeking={startContinuousActivity}
                onStopSeeking={stopContinuousActivity}
                playerState={playerState}
                stateMessage={
                  episodeSwitchError
                    ? `Error: ${episodeSwitchError}`
                    : undefined
                }
              />

              {/* 4. One row of buttons, each opening the settings panel on
                  its tab, and Episodes opening the episode overlay. The
                  guide spans the width, so DOWN from the (full-width) seek
                  bar lands in this row of narrow centered buttons and comes
                  back to the button last used. LEFT and RIGHT stop at its
                  ends; DOWN stops here for a title with no episodes.

                  The row is drawn once the video has had a length, and then
                  keeps its place: a replaced source (a quality change made
                  in the panel) has no length while it loads, and the button
                  that opened the panel holds the focus in this window. */}
              {hadLength && (
                <TVFocusGuideView
                  autoFocus
                  trapFocusLeft
                  trapFocusRight
                  trapFocusDown={!hasEpisodes}
                  style={styles.buttonRow}
                >
                  {captionsPanel && (
                    <PlayerButton
                      icon={PLAYER_PANEL_TABS.captions.icon}
                      label={captionLabel}
                      onPress={() => openPanel("captions")}
                      accessibilityLabel={`Captions: ${captionLabel}`}
                      testID="player-button-captions"
                    />
                  )}
                  {audioPanel && (
                    <PlayerButton
                      icon={PLAYER_PANEL_TABS.audio.icon}
                      label={PLAYER_PANEL_TABS.audio.label}
                      onPress={() => openPanel("audio")}
                      accessibilityLabel="Audio"
                      testID="player-button-audio"
                    />
                  )}
                  {qualityPanel && (
                    <PlayerButton
                      icon={PLAYER_PANEL_TABS.quality.icon}
                      label={qualityLabel}
                      onPress={() => openPanel("quality")}
                      accessibilityLabel={`Quality: ${qualityLabel}`}
                      testID="player-button-quality"
                    />
                  )}
                  {hasEpisodes && (
                    <PlayerButton
                      ref={episodesButtonRef}
                      icon="albums-outline"
                      label="Episodes"
                      onPress={openEpisodes}
                      accessibilityLabel="Episodes"
                      testID="player-button-episodes"
                    />
                  )}
                  {infoPanel && (
                    <PlayerButton
                      icon={PLAYER_PANEL_TABS.info.icon}
                      onPress={() => openPanel("info")}
                      accessibilityLabel="Info"
                      testID="player-button-info"
                    />
                  )}
                </TVFocusGuideView>
              )}

              {/* 5. DOWN from the buttons opens the episode overlay as well,
                  and this marker under the row says so: without it nothing
                  on the screen told the viewer that DOWN does anything
                  here. It is also what DOWN finds: it takes the focus only
                  to hand it to the Episodes button and open the overlay
                  (handleEpisodesShortcut), so it is never seen in focus. */}
              {hasEpisodes && (
                <Pressable
                  style={styles.episodesMarker}
                  onFocus={handleEpisodesShortcut}
                  focusable
                  isTVSelectable
                  accessible={false}
                  testID="player-episodes-shortcut"
                >
                  <Ionicons
                    name="chevron-down"
                    size={EPISODES_MARKER_ICON}
                    color={EPISODES_MARKER_COLOR}
                  />
                  <Text style={styles.episodesMarkerText}>Episodes</Text>
                </Pressable>
              )}

              {/* Episode switching error display */}
              {episodeSwitchError && (
                <View style={styles.errorContainer}>
                  <Text style={styles.errorText}>
                    Episode switch failed: {episodeSwitchError}
                  </Text>
                  <Pressable
                    style={({ focused }) => [
                      styles.retryButton,
                      focused && styles.retryButtonFocused,
                    ]}
                    onPress={() => {
                      resetActivityTimer();
                      // Could implement retry logic here if needed
                    }}
                    focusable={true}
                  >
                    <Text style={styles.retryButtonText}>Dismiss</Text>
                  </Pressable>
                </View>
              )}
            </Animated.View>
          </TVFocusGuideView>
        </View>

        <PlayerSettingsPanel
          openTab={panelTab}
          onClose={closePanel}
          onActivity={resetActivityTimer}
          captions={captionsPanel}
          audio={audioPanel}
          quality={qualityPanel}
          info={infoPanel}
        />

        <EpisodeOverlay
          open={episodesShown}
          episodes={episodes ?? NO_EPISODES}
          playingEpisodeNumber={playingEpisodeNumber}
          playingPercent={playingPercent}
          seasonNumber={seasonNumber}
          showId={showId}
          seasons={seasons}
          onSelect={handleEpisodeChoice}
          onClose={backFromEpisodes}
          onActivity={resetActivityTimer}
          previewPlayer={player}
          onPreviewHold={setPreviewHeld}
        />
      </View>
    );
  },
);

// The marker under the button row of a series: a chevron and "Episodes", in
// the colour and weight of the seek bar's own hint.
const EPISODES_MARKER_COLOR = "#CCCCCC";
const EPISODES_MARKER_SHADOW = "rgba(0, 0, 0, 0.8)";
const EPISODES_MARKER_HEIGHT = 18;
const EPISODES_MARKER_ICON = 14;

const styles = StyleSheet.create({
  buttonRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    justifyContent: "center",
    marginBottom: 8,
    width: "100%",
  },

  controls: {
    alignSelf: "center",
    flexDirection: "row",
    justifyContent: "center",
    marginTop: "28%",
    width: "100%",
  },

  dot: {
    backgroundColor: "#FFFFFF",
    borderRadius: 3,
    height: 6,
    width: 6,
  },

  episodeSwitchingContent: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
  },

  episodeSwitchingIndicator: {
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.7)",
    borderRadius: 8,
    marginHorizontal: 40,
    marginVertical: 10,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },

  episodeSwitchingText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "500",
  },

  episodeTitle: {
    color: "#FFFFFF",
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "600",
    textShadowColor: "rgba(0, 0, 0, 0.8)",
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 3,
  },

  // As wide as the row above, so DOWN from any button finds it.
  episodesMarker: {
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
    height: EPISODES_MARKER_HEIGHT,
    justifyContent: "center",
    width: "100%",
  },

  episodesMarkerText: {
    color: EPISODES_MARKER_COLOR,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: EPISODES_MARKER_HEIGHT,
    textShadowColor: EPISODES_MARKER_SHADOW,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },

  errorContainer: {
    alignItems: "center",
    backgroundColor: "rgba(255, 0, 0, 0.1)",
    borderColor: "rgba(255, 0, 0, 0.3)",
    borderRadius: 8,
    borderWidth: 1,
    marginHorizontal: 40,
    marginTop: 10,
    padding: 15,
  },

  errorText: {
    color: "#FF6B6B",
    fontSize: 14,
    marginBottom: 10,
    textAlign: "center",
  },

  flex1: {
    flex: 1,
  },

  headingText: {
    color: "#FFFFFF",
    flexShrink: 1,
    fontSize: 18,
    fontWeight: "bold",
    textShadowColor: "rgba(0, 0, 0, 0.8)",
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 3,
  },

  loadingDots: {
    alignItems: "center",
    flexDirection: "row",
    gap: 4,
  },

  logo: {
    height: 48,
    width: 150,
  },

  mainControlsContainer: {
    flex: 1,
    width: "100%",
  },

  middleSection: {
    flex: 1,
  },

  overlayControls: {
    bottom: 0,
    flexDirection: "column",
    left: 0,
    marginTop: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },

  qualityBadge: {
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    borderColor: "rgba(255, 255, 255, 0.35)",
    borderRadius: 4,
    borderWidth: 1,
    marginLeft: 16,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },

  qualityBadgeText: {
    color: "rgba(255, 255, 255, 0.85)",
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.5,
  },

  retryButton: {
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    borderRadius: 6,
    paddingHorizontal: 15,
    paddingVertical: 8,
  },

  retryButtonFocused: {
    backgroundColor: "rgba(255, 255, 255, 0.2)",
  },

  retryButtonText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
  },

  seekBarSection: {
    marginBottom: 20,
    paddingHorizontal: 40,
    width: "100%",
  },

  titleDivider: {
    backgroundColor: "rgba(255, 255, 255, 0.45)",
    height: 28,
    marginHorizontal: 14,
    width: 1,
  },

  titleGroup: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
  },

  topBar: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 40,
    paddingTop: 32,
    width: "100%",
  },

  // Back and Restart, spaced like the row of buttons under the seek bar.
  topButtons: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    marginRight: 16,
  },
});

export default StandaloneVideoControls;
