import { Ionicons } from "@expo/vector-icons";
import { useEvent } from "expo";
import { Image } from "expo-image";
import { VideoPlayer } from "expo-video";
import {
  memo,
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  useImperativeHandle,
  type Ref,
} from "react";
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Animated,
  Pressable,
  Modal,
  ScrollView,
  NativeSyntheticEvent,
  TextLayoutEventData,
} from "react-native";
import { GestureDetector, Gesture } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import SubtitlePlayer from "../../Video/SubtitlePlayer";

import MobileAudioControls from "./MobileAudioControls";
import MobileCaptionControls, {
  DEFAULT_SUBTITLE_STYLE,
  DEFAULT_SUBTITLE_BACKGROUND,
  SubtitleStyle,
  SubtitleBackgroundOption,
} from "./MobileCaptionControls";
import MobileQualityControls from "./MobileQualityControls";

import {
  useAudioFormats,
  useStickyForSource,
} from "@/src/hooks/useAudioFormats";
import {
  groupAudioTracksByLanguage,
  useAudioTracks,
} from "@/src/hooks/useAudioTracks";
import { useDimensions } from "@/src/hooks/useDimensions";
import { useSubtitlePreferencesStore } from "@/src/stores/subtitlePreferencesStore";
import { getMobileControlsLayout } from "@/src/utils/mobileControlsLayout";
import { QualityTierId, QualityTierOption } from "@/src/utils/qualityTiers";
import { describeStreamTier } from "@/src/utils/streamUrls";

interface MobileVideoControlsProps {
  player: VideoPlayer;
  videoInfo?: {
    type?: "tv" | "movie" | null;
    showTitle?: string;
    title: string;
    description?: string;
    logo?: string;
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
  };
  onExitWatchMode?: () => void;
  onInfoPress?: () => void;
  showCaptionControls?: boolean; // New prop to control caption visibility
  // HLS/DASH gate computed by the watch page from the source URL. The other
  // half of the visibility rule (>= 2 languages or formats) is player-derived
  // and lives here.
  showAudioControls?: boolean;
  // The active source URL; fetched and parsed for audio format metadata
  // (CHANNELS/codec per rendition group) that the player API doesn't expose.
  videoURL?: string | null;
  // Delivery-tier quality menu (from useQualityTier). The button renders only
  // with 2+ tiers and a handler; the badge sits beside the title.
  qualityTiers?: QualityTierOption[];
  activeQualityTier?: QualityTierId;
  onSelectQualityTier?: (tier: QualityTierId) => void;
  isQualitySwitching?: boolean;
  hasQualityDescended?: boolean;
  qualityBadge?: string | null;
  // "immersive" is the full chrome over a video that has the whole screen
  // (landscape, portrait fullscreen). "docked" is the compact chrome over the
  // 16:9 strip of the portrait watch page: no title block and no option
  // pills, since the details panel beneath carries those — the pickers stay
  // mounted (and openable through the handle) but draw nothing.
  variant?: "immersive" | "docked";
  // Keep the component mounted, with its caption and style selections, but
  // draw nothing and take no touches: the in-app mini player.
  hidden?: boolean;
  isFullscreen?: boolean;
  // Renders the fullscreen toggle at the end of the time row when set.
  onToggleFullscreen?: () => void;
  // Which option sheets have anything to offer, so chrome elsewhere (the
  // details panel) can show matching actions.
  onOptionAvailabilityChange?: (availability: OptionAvailability) => void;
  ref?: Ref<MobileVideoControlsHandle>;
}

export interface OptionAvailability {
  captions: boolean;
  audio: boolean;
  quality: boolean;
}

/** Opens the option sheets from outside the chrome (the details panel). */
export interface MobileVideoControlsHandle {
  openCaptionPicker: () => void;
  openAudioPicker: () => void;
  openQualityPicker: () => void;
}

const formatTime = (seconds: number): string => {
  if (isNaN(seconds)) return "00:00";

  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hrs > 0) {
    return `${hrs.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }

  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
};

const MobileVideoControls = memo(
  ({
    player,
    videoInfo,
    onExitWatchMode,
    onInfoPress,
    showCaptionControls = false,
    showAudioControls = false,
    videoURL = null,
    qualityTiers,
    activeQualityTier = "auto",
    onSelectQualityTier,
    isQualitySwitching = false,
    hasQualityDescended = false,
    qualityBadge = null,
    variant = "immersive",
    hidden = false,
    isFullscreen = false,
    onToggleFullscreen,
    onOptionAvailabilityChange,
    ref,
  }: MobileVideoControlsProps) => {
    // Get dynamic window dimensions that will update with orientation changes
    const { window } = useDimensions();
    const windowWidth = window.width;
    const insets = useSafeAreaInsets();
    // Landscape gets a tighter chrome: see getMobileControlsLayout for why
    // the portrait paddings left the play glyph with no height to draw in.
    const isLandscape = window.width > window.height;
    const isDocked = variant === "docked";
    const layout = useMemo(
      () => getMobileControlsLayout(isLandscape, insets, isDocked),
      [isLandscape, insets, isDocked],
    );

    // Use expo-video's useEvent hook for player state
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
    // effect while play() is called during render), leaving the event value
    // false while the video plays — which stops the auto-hide timer from ever
    // being scheduled. Hold the value as state and reconcile against the
    // player's actual `playing` flag on every timeUpdate/statusChange tick.
    const [isPlaying, setIsPlaying] = useState(isPlayingEvent);
    useEffect(() => {
      setIsPlaying(isPlayingEvent);
    }, [isPlayingEvent]);
    useEffect(() => {
      const actual = !!player?.playing;
      setIsPlaying((prev) => (prev === actual ? prev : actual));
    }, [player, currentTime, status]);

    // Local state
    const [duration, setDuration] = useState(0);
    const [isControlsVisible, setIsControlsVisible] = useState(true);
    // Bumped on every user interaction so the auto-hide effect restarts its
    // 5s window even when the controls are already visible.
    const [interactionTick, setInteractionTick] = useState(0);
    const [isSeeking, setIsSeeking] = useState(false);
    const [seekTime, setSeekTime] = useState(currentTime);
    const [isDoubleTapSeeking, setIsDoubleTapSeeking] = useState(false);
    const [skipFeedback, setSkipFeedback] = useState<{
      seconds: number;
      visible: boolean;
    }>({ seconds: 0, visible: false });
    const [totalSkipAmount, setTotalSkipAmount] = useState(0);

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
          "MobileVideoControls",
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
    // async after playback opens; the latch keeps the button stable across
    // the loading windows that follow a source swap.
    const qualityButtonVisible = useStickyForSource(
      !!onSelectQualityTier && (qualityTiers?.length ?? 0) >= 2,
      videoURL,
    );
    // The quality chip beside the title opens the same tier sheet as the
    // options button, so the sheet's visibility is owned here. The chip is
    // only pressable while that sheet exists (2+ tiers and a handler).
    const [qualityPickerOpen, setQualityPickerOpen] = useState(false);
    const canOpenQualityPicker =
      qualityButtonVisible && !!qualityTiers && !!onSelectQualityTier;
    useEffect(() => {
      if (!canOpenQualityPicker) setQualityPickerOpen(false);
    }, [canOpenQualityPicker]);
    // The caption and audio sheets are controlled here for the same reason:
    // the details panel opens them through the handle below.
    const [captionPickerOpen, setCaptionPickerOpen] = useState(false);
    const [audioPickerOpen, setAudioPickerOpen] = useState(false);
    const hasCaptions =
      !!showCaptionControls &&
      !!videoInfo?.captionURLs &&
      Object.keys(videoInfo.captionURLs).length > 0;
    useEffect(() => {
      onOptionAvailabilityChange?.({
        captions: hasCaptions,
        audio: audioButtonVisible,
        quality: canOpenQualityPicker,
      });
    }, [
      onOptionAvailabilityChange,
      hasCaptions,
      audioButtonVisible,
      canOpenQualityPicker,
    ]);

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

    // Title logo, as the TV chrome draws it: the response's `logo` image
    // replaces the text title for a movie, and names the show above the
    // episode title for a series. Text is the fallback when the response has
    // no logo or the image fails to load (keyed by URL so a later title with
    // a working logo is not written off by an earlier failure).
    const [failedLogoURL, setFailedLogoURL] = useState<string | null>(null);
    const logoURL = videoInfo?.logo || undefined;
    const showLogo = !!logoURL && failedLogoURL !== logoURL;
    const showTextTitle = !showLogo || videoInfo?.type === "tv";
    const showTitleFallback =
      !showLogo && videoInfo?.type === "tv" && !!videoInfo?.showTitle;
    const onLogoError = useCallback(() => {
      if (logoURL) setFailedLogoURL(logoURL);
    }, [logoURL]);

    // Description clamp. The visible text is cut to a few lines; it turns
    // pressable (opening the full text in a modal) only when the clamp has
    // actually cut something. That is measured with an invisible, unclamped
    // twin of the text at the same width: onTextLayout on a clamped Text
    // reports only the lines that survived the clamp on both platforms, so
    // it cannot tell "fits" from "cut" on its own.
    const description = videoInfo?.description;
    const [descriptionLineCount, setDescriptionLineCount] = useState(0);
    const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
    const isDescriptionTruncated =
      descriptionLineCount > layout.descriptionLines;
    const handleDescriptionTextLayout = useCallback(
      (event: NativeSyntheticEvent<TextLayoutEventData>) => {
        setDescriptionLineCount(event.nativeEvent.lines.length);
      },
      [],
    );
    useEffect(() => {
      // A new title's text is unmeasured until its twin reports in.
      setDescriptionLineCount(0);
      setIsDescriptionExpanded(false);
    }, [description]);

    // Subtitle style state
    const [selectedSubtitleStyle, setSelectedSubtitleStyle] =
      useState<SubtitleStyle>(DEFAULT_SUBTITLE_STYLE);

    // Subtitle background state
    const [selectedSubtitleBackground, setSelectedSubtitleBackground] =
      useState<SubtitleBackgroundOption>(DEFAULT_SUBTITLE_BACKGROUND);

    // Animation refs
    const fadeAnim = useRef(new Animated.Value(1)).current;
    const topControlsOpacity = useRef(new Animated.Value(1)).current;
    const centerControlsOpacity = useRef(new Animated.Value(1)).current;
    const titleOpacity = useRef(new Animated.Value(1)).current;
    const skipFeedbackOpacity = useRef(new Animated.Value(0)).current;
    const hideSeekOverlayTimeoutRef = useRef<ReturnType<
      typeof setTimeout
    > | null>(null);
    const skipFeedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );

    // Seek bar layout measurement - including Y position for tap protection
    const seekBarLayoutRef = useRef<{
      x: number;
      y: number;
      width: number;
      height: number;
    }>({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });

    // Handle seek bar layout measurement
    const handleSeekBarLayout = useCallback(
      (event: {
        nativeEvent: {
          layout: { x: number; y: number; width: number; height: number };
        };
      }) => {
        const { x, y, width, height } = event.nativeEvent.layout;
        seekBarLayoutRef.current = { x, y, width, height };
      },
      [],
    );

    // Check if tap is in seek bar area
    const isInSeekBar = useCallback((e: { absoluteY: number }) => {
      const { y, height } = seekBarLayoutRef.current;
      return e.absoluteY >= y && e.absoluteY <= y + height + 20; // Add padding for touch area
    }, []);

    // Update duration when player status changes
    useEffect(() => {
      if (player) {
        try {
          const playerDuration = player.duration;
          if (playerDuration && playerDuration > 0) {
            setDuration(playerDuration);
            cachedDurationRef.current = playerDuration;
          }
        } catch {
          // Silently handle duration access errors
        }
      }

      // Duration is available directly from player, not from status event.
      // `status` is a dependency because timeUpdate doesn't tick while
      // paused: without it a paused resume, a blocked autoplay or a PiP
      // restore leaves duration at 0, which also gates captions, the audio
      // button and the seek bar.
    }, [player, currentTime, status]);

    // Update seek time when currentTime changes (but not when actively seeking)
    useEffect(() => {
      if (!isSeeking) {
        setSeekTime(currentTime);
      }
    }, [currentTime, isSeeking]);

    // Show controls and reset the auto-hide window
    const showControls = useCallback(() => {
      setIsControlsVisible(true);
      setInteractionTick((t) => t + 1);

      // Hide double-tap seek when showing full controls
      if (isDoubleTapSeeking) {
        if (hideSeekOverlayTimeoutRef.current) {
          clearTimeout(hideSeekOverlayTimeoutRef.current);
        }
        if (skipFeedbackTimeoutRef.current) {
          clearTimeout(skipFeedbackTimeoutRef.current);
        }
        setIsDoubleTapSeeking(false);
        setSkipFeedback({ seconds: 0, visible: false });
        setTotalSkipAmount(0);
      }
    }, [isDoubleTapSeeking]);

    // Declared after showControls (a const: referencing it earlier would hit
    // the temporal dead zone on first render).
    const openQualityPicker = useCallback(() => {
      setQualityPickerOpen(true);
      showControls();
    }, [showControls]);
    const openDescription = useCallback(() => {
      setIsDescriptionExpanded(true);
      showControls();
    }, [showControls]);
    const closeDescription = useCallback(() => {
      setIsDescriptionExpanded(false);
      // Restart the auto-hide window so the controls are still there when
      // the modal goes away, instead of vanishing under the user's finger.
      showControls();
    }, [showControls]);
    const openCaptionPicker = useCallback(() => {
      if (!hasCaptions) return;
      setCaptionPickerOpen(true);
      showControls();
    }, [hasCaptions, showControls]);
    const openAudioPicker = useCallback(() => {
      if (!audioButtonVisible) return;
      setAudioPickerOpen(true);
      showControls();
    }, [audioButtonVisible, showControls]);
    useImperativeHandle(
      ref,
      () => ({ openCaptionPicker, openAudioPicker, openQualityPicker }),
      [openCaptionPicker, openAudioPicker, openQualityPicker],
    );

    // Watchdog: while the controls are visible, the video is playing, and the
    // user isn't dragging the seek bar, a hide is always pending. Replaces an
    // imperatively-scheduled timer that could read a stale isControlsVisible
    // in the same tick and never get scheduled at all. Paused while the
    // description modal is up: hiding underneath it would strand the user.
    useEffect(() => {
      if (
        !isControlsVisible ||
        !isPlaying ||
        isSeeking ||
        isDescriptionExpanded
      ) {
        return;
      }
      const id = setTimeout(() => setIsControlsVisible(false), 5000);
      return () => clearTimeout(id);
    }, [
      isControlsVisible,
      isPlaying,
      isSeeking,
      isDescriptionExpanded,
      interactionTick,
    ]);

    // Controls visibility animation
    useEffect(() => {
      Animated.timing(fadeAnim, {
        toValue: isControlsVisible || isDoubleTapSeeking ? 1 : 0,
        duration: 300,
        useNativeDriver: true,
      }).start();

      // Animate individual control sections
      const shouldShowNonSeekControls =
        isControlsVisible && !isDoubleTapSeeking;

      Animated.parallel([
        Animated.timing(topControlsOpacity, {
          toValue: shouldShowNonSeekControls ? 1 : 0,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(centerControlsOpacity, {
          toValue: shouldShowNonSeekControls ? 1 : 0,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(titleOpacity, {
          toValue: shouldShowNonSeekControls ? 1 : 0,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    }, [
      isControlsVisible,
      isDoubleTapSeeking,
      fadeAnim,
      topControlsOpacity,
      centerControlsOpacity,
      titleOpacity,
    ]);

    // Show controls when initially paused (only on first load)
    useEffect(() => {
      if (!isPlaying && duration === 0) {
        setIsControlsVisible(true);
      }
    }, [isPlaying, duration]);

    // Cleanup timeouts on unmount
    useEffect(() => {
      return () => {
        if (hideSeekOverlayTimeoutRef.current) {
          clearTimeout(hideSeekOverlayTimeoutRef.current);
        }
        if (skipFeedbackTimeoutRef.current) {
          clearTimeout(skipFeedbackTimeoutRef.current);
        }
      };
    }, []);

    // Initialize caption language from persisted preferences
    useEffect(() => {
      if (videoInfo?.captionURLs && selectedCaptionLanguage === undefined) {
        // If user previously turned subtitles off, respect that
        if (!subtitlesEnabled) {
          setSelectedCaptionLanguageRaw(null);
          return;
        }

        const availableLanguages = Object.keys(videoInfo.captionURLs);

        // Try the user's preferred language first
        if (
          preferredLanguage &&
          availableLanguages.includes(preferredLanguage)
        ) {
          setSelectedCaptionLanguageRaw(preferredLanguage);
        } else {
          // Fallback: try to find English by name
          if (availableLanguages.includes("English")) {
            setSelectedCaptionLanguageRaw("English");
          } else {
            // Then try to find English by srcLang code
            const englishLang = availableLanguages.find(
              (lang) =>
                videoInfo.captionURLs &&
                (videoInfo.captionURLs[lang].srcLang === "eng" ||
                  videoInfo.captionURLs[lang].srcLang === "en"),
            );

            if (englishLang) {
              setSelectedCaptionLanguageRaw(englishLang);
            } else if (availableLanguages.length > 0) {
              // Fallback to first available language
              setSelectedCaptionLanguageRaw(availableLanguages[0]);
            }
          }
        }
      }
    }, [
      videoInfo?.captionURLs,
      selectedCaptionLanguage,
      subtitlesEnabled,
      preferredLanguage,
    ]);

    // Player control functions
    const handleTogglePlay = useCallback(() => {
      if (!player) return;
      try {
        if (player.playing) {
          player.pause();
        } else {
          // Check if we're at the end of the media
          const isAtEnd = duration > 0 && currentTime >= duration - 2;
          if (isAtEnd) {
            player.currentTime = 0;
          }
          player.play();
        }
        showControls(); // Show controls when user interacts
      } catch (error) {
        console.warn("MobileVideoControls: Error toggling play:", error);
      }
    }, [player, currentTime, duration, showControls]);

    const handleSeekBy = useCallback(
      (seconds: number, shouldShowControls: boolean = true) => {
        if (!player) return;
        try {
          if (!shouldShowControls) {
            // Calculate cumulative skip amount
            const newTotalSkip = isDoubleTapSeeking
              ? totalSkipAmount + seconds
              : seconds;
            setTotalSkipAmount(newTotalSkip);

            // Double tap seek - show only seek bar and skip feedback
            setIsDoubleTapSeeking(true);
            setSkipFeedback({ seconds: newTotalSkip, visible: true });

            // Clear existing timeouts
            if (skipFeedbackTimeoutRef.current) {
              clearTimeout(skipFeedbackTimeoutRef.current);
            }
            if (hideSeekOverlayTimeoutRef.current) {
              clearTimeout(hideSeekOverlayTimeoutRef.current);
            }

            // Show skip feedback animation
            skipFeedbackOpacity.setValue(1);

            // Reset the skip session after 2 seconds of inactivity
            hideSeekOverlayTimeoutRef.current = setTimeout(() => {
              // Hide skip feedback
              Animated.timing(skipFeedbackOpacity, {
                toValue: 0,
                duration: 200,
                useNativeDriver: true,
              }).start();

              // Use setTimeout to safely update state after animation
              skipFeedbackTimeoutRef.current = setTimeout(() => {
                setIsDoubleTapSeeking(false);
                setSkipFeedback({ seconds: 0, visible: false });
                setTotalSkipAmount(0);
                // Let existing auto-hide logic handle control visibility
              }, 200);
            }, 2000);
          }

          player.seekBy(seconds);
          if (shouldShowControls) {
            showControls();
          }
        } catch (error) {
          console.warn("MobileVideoControls: Error seeking by:", error);
        }
      },
      [
        player,
        showControls,
        isDoubleTapSeeking,
        totalSkipAmount,
        skipFeedbackOpacity,
      ],
    );

    // Handle single tap - toggle controls visibility
    const handleSingleTap = useCallback(() => {
      if (isDoubleTapSeeking) return; // ignore while skip overlay session is active
      if (!isControlsVisible) {
        showControls();
      } else {
        setIsControlsVisible(false);
      }
    }, [isControlsVisible, showControls, isDoubleTapSeeking]);

    // Handle double tap skip
    const handleDoubleTapSkip = useCallback(
      (direction: "left" | "right") => {
        const seconds = direction === "left" ? -10 : 10;
        handleSeekBy(seconds, false);
      },
      [handleSeekBy],
    );

    // Helpers to keep tap recognition crisp
    const DOUBLE_MAX_DELAY = 300; // 250–350ms feels snappy
    const TAP_MAX_DISTANCE = 40; // avoid firing tap if finger drifts

    // Region-aware gesture handling
    const regionTap = Gesture.Exclusive(
      // double-tap first (priority)
      Gesture.Tap()
        .numberOfTaps(2)
        .maxDelay(DOUBLE_MAX_DELAY)
        .maxDistance(TAP_MAX_DISTANCE)
        .runOnJS(true)
        .onEnd((e) => {
          if (isInSeekBar(e)) return; // ignore taps on seek bar
          const third = windowWidth / 3;
          if (e.absoluteX < third) return handleDoubleTapSkip("left");
          if (e.absoluteX > 2 * third) return handleDoubleTapSkip("right");
          // center double-tap: no action (could add center skip if desired)
        }),
      // then single
      Gesture.Tap()
        .maxDistance(TAP_MAX_DISTANCE)
        .runOnJS(true)
        .onEnd((e) => {
          if (isInSeekBar(e)) return; // ignore taps on seek bar
          // Guard against accidental taps during skip overlay
          if (isDoubleTapSeeking) return;
          handleSingleTap();
        }),
    );

    // Track initial touch position for pan gesture
    const initialTouchX = useRef(0);
    const initialSeekTime = useRef(0);
    const cachedDurationRef = useRef(0);
    const latestSeekTimeRef = useRef(0);

    // Create pan gesture for seek bar - handles both tapping and dragging
    const seekGesture = useMemo(
      () =>
        Gesture.Pan()
          .runOnJS(true)
          .shouldCancelWhenOutside(false)
          .minDistance(0) // Allow immediate response to touch
          .onBegin((event) => {
            // Store initial touch position and current seek time
            initialTouchX.current = event.x;
            initialSeekTime.current = currentTime;
            setIsSeeking(true);
            showControls();

            // Calculate initial seek position
            const { width } = seekBarLayoutRef.current;
            if (width === 0) {
              return;
            }

            // Get current duration, fallback to player if needed
            let currentDuration = duration;
            if (currentDuration === 0 && player) {
              try {
                currentDuration = player.duration || 0;
                if (currentDuration > 0) {
                  setDuration(currentDuration);
                  cachedDurationRef.current = currentDuration;
                }
              } catch {
                // Silently handle duration access errors
              }
            }

            const progress = Math.max(0, Math.min(1, event.x / width));
            const newSeekTime = progress * currentDuration;
            setSeekTime(newSeekTime);
            latestSeekTimeRef.current = newSeekTime;
          })
          .onUpdate((event) => {
            const { width } = seekBarLayoutRef.current;
            if (width === 0) return;

            // Get duration with multiple fallbacks
            let currentDuration =
              cachedDurationRef.current || player.duration || duration || 0;

            // Calculate position from initial touch + translation
            const currentX = initialTouchX.current + event.translationX;
            const progress = Math.max(0, Math.min(1, currentX / width));
            const newSeekTime = progress * currentDuration;
            setSeekTime(newSeekTime);
            latestSeekTimeRef.current = newSeekTime;
          })
          .onEnd(() => {
            if (latestSeekTimeRef.current >= 0) {
              player.currentTime = latestSeekTimeRef.current;
            }
            setIsSeeking(false);
          }),
      [player, duration, currentTime, showControls, setIsSeeking, setSeekTime],
    );

    const progressPercentage =
      duration > 0 ? (currentTime / duration) * 100 : 0;
    const seekProgressPercentage =
      duration > 0 ? (seekTime / duration) * 100 : 0;

    return (
      <View
        style={[styles.container, hidden && styles.hidden]}
        pointerEvents={hidden ? "none" : "auto"}
      >
        {/* Subtitle Player - positioned above controls */}
        {showCaptionControls && (
          <SubtitlePlayer
            // Nothing here is visible behind the mini player, so the
            // caption clock rests until the watch page is back.
            player={hidden ? null : player}
            captionURLs={videoInfo?.captionURLs}
            selectedCaptionLanguage={selectedCaptionLanguage}
            selectedSubtitleStyle={selectedSubtitleStyle}
            selectedSubtitleBackground={selectedSubtitleBackground}
            selectedSubtitleOpacity={subtitleOpacity}
            // The docked strip is roughly a third of the screen's height.
            scale={isDocked ? 0.55 : 1}
          />
        )}

        {/* Single region-aware gesture detector wraps entire container */}
        <GestureDetector gesture={regionTap}>
          <View style={styles.tapOverlay}></View>
        </GestureDetector>

        {/* Controls overlay */}
        <Animated.View
          style={[
            styles.controlsOverlay,
            {
              opacity: fadeAnim,
              // The scrim stays full-bleed; the chrome inside keeps clear of
              // the punch-hole cutout, which lands on a side edge in landscape.
              paddingLeft: insets.left,
              paddingRight: insets.right,
            },
          ]}
          pointerEvents={
            isControlsVisible || isDoubleTapSeeking ? "box-none" : "none"
          }
        >
          {/* Top controls */}
          <Animated.View
            style={[
              styles.topControls,
              { opacity: topControlsOpacity, paddingTop: layout.topPadding },
            ]}
            pointerEvents="box-none"
          >
            {/* Collapse. What that means for the presentation (bring the
                details back, or minimize) is the session's call. */}
            <TouchableOpacity
              style={styles.topButton}
              onPress={() => {
                showControls();
                onExitWatchMode?.();
              }}
              accessibilityRole="button"
              accessibilityLabel={
                isFullscreen ? "Exit fullscreen" : "Minimize player"
              }
            >
              <Ionicons name="chevron-down" size={26} color="#FFFFFF" />
            </TouchableOpacity>

            {!isDocked && onInfoPress ? (
              <TouchableOpacity
                style={styles.topButton}
                onPress={() => {
                  showControls();
                  onInfoPress();
                }}
                accessibilityRole="button"
                accessibilityLabel="Title details"
              >
                <Ionicons
                  name="information-circle-outline"
                  size={24}
                  color="#FFFFFF"
                />
              </TouchableOpacity>
            ) : null}
          </Animated.View>

          {/* Center controls with skip buttons */}
          <Animated.View
            style={[
              styles.centerControls,
              {
                opacity: centerControlsOpacity,
                // Never let the column squeeze this row below its buttons:
                // a squeezed row measures its icon-font Texts at the
                // leftover height, and RN Android draws nothing for a glyph
                // clamped to ~0 pt.
                minHeight: layout.centerMinHeight,
              },
            ]}
            pointerEvents="box-none"
          >
            {/* Skip back button */}
            <TouchableOpacity
              style={styles.centerSkipButton}
              onPress={() => handleSeekBy(-10)}
            >
              <Ionicons
                name="play-back"
                size={layout.skipIconSize}
                color="#FFFFFF"
              />
              <Text style={styles.centerSkipText}>10s</Text>
            </TouchableOpacity>

            {/* Play/pause button */}
            <TouchableOpacity
              style={[
                styles.playPauseButton,
                { padding: layout.playButtonPadding },
              ]}
              onPress={handleTogglePlay}
            >
              <Ionicons
                name={isPlaying ? "pause" : "play"}
                size={layout.playIconSize}
                color="#FFFFFF"
              />
            </TouchableOpacity>

            {/* Skip forward button */}
            <TouchableOpacity
              style={styles.centerSkipButton}
              onPress={() => handleSeekBy(10)}
            >
              <Ionicons
                name="play-forward"
                size={layout.skipIconSize}
                color="#FFFFFF"
              />
              <Text style={styles.centerSkipText}>10s</Text>
            </TouchableOpacity>
          </Animated.View>

          {/* Bottom controls */}
          <View
            style={[
              styles.bottomControls,
              { paddingBottom: layout.bottomPadding },
            ]}
            pointerEvents="box-none"
          >
            {/* Video title. The docked strip has no room for it; the
                details panel names the title instead. */}
            <Animated.View
              style={[
                styles.titleSection,
                { opacity: titleOpacity, marginBottom: layout.sectionGap },
                isDocked && styles.collapsed,
              ]}
              pointerEvents={isDocked ? "none" : "box-none"}
            >
              {!isDocked && showLogo && (
                <Image
                  source={{ uri: logoURL }}
                  style={[
                    styles.logo,
                    {
                      height: layout.logoHeight,
                      // Logos are wide; cap by height and by half the window
                      // so a long one never crowds the badge and description.
                      width: Math.min(windowWidth * 0.5, layout.logoHeight * 5),
                    },
                  ]}
                  contentFit="contain"
                  contentPosition="left"
                  transition={200}
                  onError={onLogoError}
                  accessibilityLabel={videoInfo?.showTitle || videoInfo?.title}
                />
              )}
              {!isDocked && showTitleFallback && (
                <Text style={styles.showTitle} numberOfLines={1}>
                  {videoInfo?.showTitle}
                </Text>
              )}
              {!isDocked && showTextTitle && (
                <Text
                  style={styles.videoTitle}
                  numberOfLines={layout.titleLines}
                >
                  {videoInfo?.title || ""}
                </Text>
              )}
              {/* Delivery-tier badge from direct.json — facts only, never
                  derived from client probing. */}
              {!isDocked && qualityBadge && (
                <Pressable
                  onPress={openQualityPicker}
                  disabled={!canOpenQualityPicker}
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.qualityBadge,
                    pressed && styles.qualityBadgePressed,
                  ]}
                  accessibilityRole={canOpenQualityPicker ? "button" : "text"}
                  accessibilityLabel={`Quality: ${qualityBadge}`}
                  accessibilityHint={
                    canOpenQualityPicker
                      ? "Opens the quality picker"
                      : undefined
                  }
                >
                  <Text style={styles.qualityBadgeText}>{qualityBadge}</Text>
                </Pressable>
              )}
              {!isDocked && description ? (
                <View style={styles.descriptionBlock}>
                  {/* Invisible, unclamped twin: reports how many lines the
                      full text needs at this width (see isDescriptionTruncated). */}
                  <Text
                    style={[styles.videoDescription, styles.descriptionMeasure]}
                    onTextLayout={handleDescriptionTextLayout}
                    pointerEvents="none"
                    importantForAccessibility="no-hide-descendants"
                    accessibilityElementsHidden
                  >
                    {description}
                  </Text>
                  <Pressable
                    onPress={openDescription}
                    disabled={!isDescriptionTruncated}
                    hitSlop={4}
                    style={({ pressed }) =>
                      pressed ? styles.descriptionPressed : undefined
                    }
                    accessibilityRole={
                      isDescriptionTruncated ? "button" : "text"
                    }
                    accessibilityHint={
                      isDescriptionTruncated
                        ? "Shows the full description"
                        : undefined
                    }
                  >
                    <Text
                      style={styles.videoDescription}
                      numberOfLines={layout.descriptionLines}
                    >
                      {description}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </Animated.View>

            {/* Seek bar with touch support - always visible */}
            <View style={{ marginBottom: layout.sectionGap }}>
              <View style={styles.timeRow}>
                <Text style={styles.timeText}>
                  {formatTime(isSeeking ? seekTime : currentTime)}
                  <Text style={styles.timeTextMuted}>
                    {" / "}
                    {formatTime(duration)}
                  </Text>
                </Text>
                {onToggleFullscreen ? (
                  <TouchableOpacity
                    style={styles.fullscreenButton}
                    onPress={() => {
                      showControls();
                      onToggleFullscreen();
                    }}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={
                      isFullscreen ? "Exit fullscreen" : "Enter fullscreen"
                    }
                  >
                    <Ionicons
                      name={isFullscreen ? "contract" : "expand"}
                      size={22}
                      color="#FFFFFF"
                    />
                  </TouchableOpacity>
                ) : null}
              </View>

              <GestureDetector gesture={seekGesture}>
                <View style={styles.seekBarTouchArea}>
                  <View
                    style={styles.seekBarContainer}
                    onLayout={handleSeekBarLayout}
                  >
                    {/* Background */}
                    <View style={styles.seekBarBackground} />

                    {/* Progress */}
                    <View
                      style={[
                        styles.seekBarProgress,
                        { width: `${progressPercentage}%` },
                      ]}
                    />

                    {/* Seek preview when dragging */}
                    {isSeeking && (
                      <View
                        style={[
                          styles.seekBarPreview,
                          { width: `${seekProgressPercentage}%` },
                        ]}
                      />
                    )}

                    {/* Playback dot */}
                    <View
                      style={[
                        styles.playbackDot,
                        { left: `${progressPercentage}%` },
                      ]}
                    />

                    {/* Seek dot when dragging */}
                    {isSeeking && (
                      <View
                        style={[
                          styles.seekDot,
                          { left: `${seekProgressPercentage}%` },
                        ]}
                      />
                    )}
                  </View>
                </View>
              </GestureDetector>
            </View>
            {/* The option pills. Docked, the row is collapsed to nothing but
                stays mounted: the pickers' sheets open from the details
                panel through the handle, and their state lives here. */}
            <View
              style={[styles.bottomButtonRow, isDocked && styles.collapsed]}
              pointerEvents={isDocked ? "none" : "auto"}
            >
              {/* Caption Controls - positioned below seek bar */}
              {showCaptionControls && (
                <MobileCaptionControls
                  captionURLs={videoInfo?.captionURLs}
                  selectedCaptionLanguage={selectedCaptionLanguage}
                  onCaptionLanguageChange={setSelectedCaptionLanguage}
                  selectedSubtitleStyle={selectedSubtitleStyle}
                  onSubtitleStyleChange={setSelectedSubtitleStyle}
                  selectedSubtitleBackground={selectedSubtitleBackground}
                  onSubtitleBackgroundChange={setSelectedSubtitleBackground}
                  selectedSubtitleOpacity={subtitleOpacity}
                  onSubtitleOpacityChange={setSubtitleOpacity}
                  onShowControls={showControls}
                  open={captionPickerOpen}
                  onOpenChange={setCaptionPickerOpen}
                />
              )}
              {/* Audio selector - HLS/DASH sources with a language or format
                  choice */}
              {audioButtonVisible && (
                <MobileAudioControls
                  audioTracks={availableAudioTracks}
                  selectedAudioTrack={selectedAudioTrack}
                  onAudioTrackChange={selectAudioTrack}
                  formatOptions={formatOptions}
                  selectedFormatGroupId={selectedFormatGroupId}
                  isAutoFormat={isAutomaticSelection}
                  canSelectAuto={supportsAutomaticSelection}
                  onSelectAuto={selectAutomatic}
                  onShowControls={showControls}
                  open={audioPickerOpen}
                  onOpenChange={setAudioPickerOpen}
                />
              )}
              {/* Quality tier selector - delivery-tiers contract */}
              {qualityButtonVisible && qualityTiers && onSelectQualityTier && (
                <MobileQualityControls
                  tiers={qualityTiers}
                  activeTier={activeQualityTier}
                  onSelectTier={onSelectQualityTier}
                  isSwitching={isQualitySwitching}
                  hasDescended={hasQualityDescended}
                  onShowControls={showControls}
                  open={qualityPickerOpen}
                  onOpenChange={setQualityPickerOpen}
                />
              )}
            </View>
          </View>
        </Animated.View>

        {/* Skip feedback overlay */}
        {skipFeedback.visible && (
          <Animated.View
            style={[
              styles.skipFeedbackOverlay,
              { opacity: skipFeedbackOpacity },
            ]}
            pointerEvents="none"
          >
            <View style={styles.skipFeedbackContainer}>
              <Ionicons
                name={skipFeedback.seconds > 0 ? "play-forward" : "play-back"}
                size={48}
                color="#FFFFFF"
              />
              <Text style={styles.skipFeedbackText}>
                {skipFeedback.seconds > 0
                  ? `+${skipFeedback.seconds}s`
                  : `${skipFeedback.seconds}s`}
              </Text>
            </View>
          </Animated.View>
        )}

        {/* Full description. A tap off the card or the hardware back button
            (onRequestClose) closes it; the card itself claims its touches so
            a tap on the text does not fall through to the backdrop. */}
        <Modal
          visible={isDescriptionExpanded}
          transparent
          animationType="fade"
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={closeDescription}
        >
          <Pressable
            style={styles.descriptionModalBackdrop}
            onPress={closeDescription}
            accessibilityRole="button"
            accessibilityLabel="Close description"
          >
            <View
              style={[
                styles.descriptionModalCard,
                {
                  maxHeight: window.height * 0.8,
                  width: Math.min(window.width - 48, 560),
                },
              ]}
              onStartShouldSetResponder={() => true}
            >
              {videoInfo?.title ? (
                <Text style={styles.descriptionModalTitle} numberOfLines={2}>
                  {videoInfo.title}
                </Text>
              ) : null}
              <ScrollView
                style={styles.descriptionModalScroll}
                contentContainerStyle={styles.descriptionModalScrollContent}
              >
                <Text style={styles.descriptionModalText}>{description}</Text>
              </ScrollView>
            </View>
          </Pressable>
        </Modal>
      </View>
    );
  },
);

MobileVideoControls.displayName = "MobileVideoControls";

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: "relative",
  },
  // Mounted but out of the layout: see the docked variant.
  collapsed: {
    height: 0,
    marginBottom: 0,
    opacity: 0,
    overflow: "hidden",
  },
  hidden: {
    opacity: 0,
  },
  tapOverlay: {
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: 1,
  },
  debugRegion: {
    bottom: 0,
    position: "absolute",
    top: 0,
    zIndex: 1,
  },
  controlsOverlay: {
    backgroundColor: "rgba(0, 0, 0, 0.3)",
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: 2,
  },

  // Top controls
  topControls: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 20,
  },
  topButton: {
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderRadius: 8,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    zIndex: 4,
  },
  // Center controls
  centerControls: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: 40,
    justifyContent: "center",
  },
  playPauseButton: {
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderRadius: 50,
    justifyContent: "center",
    zIndex: 4,
  },
  centerSkipButton: {
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderRadius: 8,
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
    zIndex: 4,
  },
  centerSkipText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
  },

  // Bottom controls
  bottomButtonRow: {
    alignItems: "center",
    flexDirection: "row",
    // Keeps the audio button at the right edge even when captions are absent
    // (with captions present, their flex: 1 container fills the row anyway).
    justifyContent: "flex-end",
  },
  // The bottom block, then the title block, then the description are the
  // only things allowed to give way when the column is still too tall for
  // the screen (a short landscape phone with a logo): the pills and the seek
  // bar must never be pushed off the bottom edge.
  bottomControls: {
    flexShrink: 1,
    paddingHorizontal: 20,
  },
  titleSection: {
    flexShrink: 1,
  },
  logo: {
    alignSelf: "flex-start",
    marginBottom: 6,
  },
  showTitle: {
    color: "#CCCCCC",
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.5,
    marginBottom: 2,
    textShadowColor: "rgba(0, 0, 0, 0.8)",
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 3,
    textTransform: "uppercase",
  },
  videoTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "bold",
    marginBottom: 4,
    textShadowColor: "rgba(0, 0, 0, 0.8)",
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 3,
  },
  videoDescription: {
    color: "#CCCCCC",
    flexShrink: 1,
    fontSize: 14,
    textShadowColor: "rgba(0, 0, 0, 0.8)",
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 3,
  },
  descriptionBlock: {
    flexShrink: 1,
  },
  // Same font and width as the visible text, out of the flow and unseen.
  descriptionMeasure: {
    left: 0,
    opacity: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  descriptionPressed: {
    opacity: 0.6,
  },
  descriptionModalBackdrop: {
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.8)",
    flex: 1,
    justifyContent: "center",
    padding: 24,
  },
  descriptionModalCard: {
    backgroundColor: "rgba(30, 30, 30, 0.98)",
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 18,
  },
  descriptionModalTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 10,
  },
  descriptionModalScroll: {
    flexGrow: 0,
  },
  descriptionModalScrollContent: {
    paddingBottom: 4,
  },
  descriptionModalText: {
    color: "#E6E6E6",
    fontSize: 15,
    lineHeight: 22,
  },

  // Seek controls
  timeRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
    minHeight: 24,
  },
  timeText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "500",
  },
  timeTextMuted: {
    color: "rgba(255, 255, 255, 0.7)",
    fontWeight: "400",
  },
  fullscreenButton: {
    padding: 2,
    zIndex: 4,
  },
  qualityBadge: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    borderColor: "rgba(255, 255, 255, 0.35)",
    borderRadius: 4,
    borderWidth: 1,
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  qualityBadgePressed: {
    backgroundColor: "rgba(255, 255, 255, 0.25)",
  },
  qualityBadgeText: {
    color: "rgba(255, 255, 255, 0.85)",
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.5,
  },
  seekBarTouchArea: {
    paddingVertical: 10, // Larger touch area
    zIndex: 4, // Higher than tap areas to ensure seek works
  },
  seekBarContainer: {
    backgroundColor: "rgba(255, 255, 255, 0.3)",
    borderRadius: 2,
    height: 4,
    position: "relative",
  },
  seekBarBackground: {
    backgroundColor: "rgba(255, 255, 255, 0.3)",
    borderRadius: 2,
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  seekBarProgress: {
    backgroundColor: "#FFFFFF",
    borderRadius: 2,
    bottom: 0,
    left: 0,
    position: "absolute",
    top: 0,
  },
  seekBarPreview: {
    position: "absolute",
    top: 0,
    left: 0,
    bottom: 0,
    backgroundColor: "#FFD700", // Gold for preview
    borderRadius: 2,
    opacity: 0.8,
  },
  playbackDot: {
    backgroundColor: "#FFFFFF",
    borderRadius: 6,
    height: 12,
    marginLeft: -6,
    position: "absolute",
    top: -4,
    width: 12,
    zIndex: 2,
  },
  seekDot: {
    backgroundColor: "#FFD700",
    borderColor: "#FFFFFF",
    borderRadius: 8,
    borderWidth: 2,
    height: 16,
    marginLeft: -8,
    position: "absolute",
    top: -6,
    width: 16,
    zIndex: 3,
  },

  // Skip feedback overlay
  skipFeedbackOverlay: {
    alignItems: "center",
    bottom: 0,
    justifyContent: "center",
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: 6,
  },
  skipFeedbackContainer: {
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.8)",
    borderRadius: 12,
    gap: 8,
    paddingHorizontal: 24,
    paddingVertical: 16,
  },
  skipFeedbackText: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "bold",
  },

  // Status indicators
});

export default MobileVideoControls;
