// src/components/Video/SeekBar.tsx
import { Ionicons } from "@expo/vector-icons";
import React, { useState, useRef, useEffect, useImperativeHandle } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  useTVEventHandler,
  type LayoutChangeEvent,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withRepeat,
  withSequence,
  cancelAnimation,
} from "react-native-reanimated";

import { useRemoteActivity } from "@/src/context/RemoteActivityContext";

export type PlayerState =
  | "normal" // Normal playback
  | "buffering" // Video buffering/loading
  | "watch-history-loading" // Loading watch history from server
  | "watch-history-applying" // Applying watch history to player
  | "seeking" // User actively seeking (handled internally)
  | "stalled" // Network/playback stalled
  | "error" // Error state
  | "codec-loading"; // Audio/video codec switching

interface SeekBarProps {
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
  onSeekBy: (seconds: number) => void;
  onSeekStart?: () => void;
  onSeekEnd?: () => void;
  onTogglePlay?: () => void;
  isPlaying?: boolean;
  onStartSeeking?: () => void;
  onStopSeeking?: () => void;
  hasTVPreferredFocus?: boolean;
  /**
   * The remote is being used in another window (the settings panel, the
   * episode overlay): its keys are not for the bar. The bar hears every key
   * the app is sent, and being the view in focus in its own window says
   * nothing about which window has the remote.
   */
  remoteElsewhere?: boolean;
  /**
   * The view UP goes to, as a node handle, when more than one is above the
   * bar. The platform's own search is used while that view cannot take the
   * focus.
   */
  nextFocusUp?: number;
  playerState?: PlayerState;
  stateMessage?: string;
  stateProgress?: number; // 0-1 for states that have progress
}

export interface SeekBarRef {
  focus: () => void;
  // Returns the underlying focusable View so callers can pass it to a
  // TVFocusGuideView `destinations` array for deterministic initial focus.
  getNode: () => View | null;
}

// Skip amount in seconds for quick navigation
const SKIP_SECONDS = 10;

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

const SeekBar = React.forwardRef<SeekBarRef, SeekBarProps>(
  (
    {
      currentTime,
      duration,
      onSeek,
      onSeekBy,
      onSeekStart,
      onSeekEnd,
      onTogglePlay,
      isPlaying,
      onStartSeeking,
      onStopSeeking,
      hasTVPreferredFocus = false,
      remoteElsewhere = false,
      nextFocusUp,
      playerState = "normal",
      stateMessage,
      stateProgress: _stateProgress,
    },
    ref: React.ForwardedRef<SeekBarRef>,
  ) => {
    const { startContinuousActivity, stopContinuousActivity } =
      useRemoteActivity();
    const [isFocused, setIsFocused] = useState(false);
    const pressableRef = useRef<View>(null);

    // Expose focus method and underlying node to parent components
    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          const node = pressableRef.current;
          if (!node) return;
          // react-native-tvos moves TV focus with the `requestTVFocus` native
          // view command (ReactViewManager maps it to requestFocusFromJS()),
          // which View attaches to its instance in setLocalRef.
          //
          // There is NO focus() on a host View — that method exists only on
          // TextInput and DrawerLayoutAndroid — so the previous
          // `pressableRef.current.focus()` threw "focus is not a function".
          // Every imperative focus call in the player silently did nothing,
          // including the post-restart and post-episode-select restores.
          node.requestTVFocus();
        },
        getNode: () => pressableRef.current,
      }),
      [],
    );
    const [isSeeking, setIsSeeking] = useState(false);
    // Ref mirror of isSeeking: stopScrub can run from a useTVEventHandler
    // closure that captured a stale isSeeking, which would skip the cleanup
    // below and leave the parent's interaction state stuck.
    const isSeekingRef = useRef(false);
    const [seekTime, setSeekTime] = useState(currentTime);
    const holdTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const scrubIntervalRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [isHolding, setIsHolding] = useState(false);
    const seekTimeRef = useRef(currentTime);

    const [scrubRate, setScrubRate] = useState(1);
    const [scrubDirection, setScrubDirection] = useState<
      "left" | "right" | null
    >(null);
    const [skipDirection, setSkipDirection] = useState<"left" | "right" | null>(
      null,
    );
    // track when scrub began
    const scrubStartTimeRef = useRef<number | null>(null);
    const skipTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // acceleration settings:
    const INTERVAL_MS = 100; // tick every 100ms
    const BASE_RATE = 2; // start at 2× real-time (sec/sec)
    const ACCELERATION_RATE = 38; // +38 sec/sec²
    const MAX_RATE = 620; // cap at 620× real-time

    // Measured seek-bar width drives the shimmer in pixel space so the sweep
    // is consistent regardless of container width changes during load.
    const [barWidth, setBarWidth] = useState(0);
    const shimmerTranslateX = useSharedValue(0);

    const handleSeekBarLayout = (event: LayoutChangeEvent) => {
      const width = event.nativeEvent.layout.width;
      if (width !== barWidth) {
        setBarWidth(width);
      }
    };

    // Setup animations based on player state
    useEffect(() => {
      const isLoadingState =
        playerState === "buffering" ||
        playerState === "watch-history-loading" ||
        playerState === "watch-history-applying" ||
        playerState === "stalled" ||
        playerState === "codec-loading";

      if (isLoadingState && barWidth > 0) {
        // Sweep the shimmer in pixels: start fully off the left edge, end fully
        // off the right edge. SHIMMER_WIDTH_RATIO matches the highlight's CSS
        // width of 30% so the math lines up.
        const SHIMMER_WIDTH_RATIO = 0.3;
        const shimmerWidth = barWidth * SHIMMER_WIDTH_RATIO;
        shimmerTranslateX.value = withRepeat(
          withSequence(
            withTiming(-shimmerWidth, { duration: 0 }),
            withTiming(barWidth, { duration: 1500 }),
          ),
          -1,
          false,
        );
      } else {
        cancelAnimation(shimmerTranslateX);
        shimmerTranslateX.value = -(barWidth * 0.3);
      }
    }, [playerState, barWidth, shimmerTranslateX]);

    // Update seek time when currentTime changes (but not when actively seeking)
    useEffect(() => {
      if (!isSeeking) {
        setSeekTime(currentTime);
        seekTimeRef.current = currentTime;
      }
    }, [currentTime, isSeeking]);

    // Start scrub mode
    const startScrub = (direction: "left" | "right") => {
      if (isPlaying) onTogglePlay?.();
      scrubStartTimeRef.current = Date.now();
      setIsHolding(true);
      isSeekingRef.current = true;
      setIsSeeking(true);
      setScrubDirection(direction);
      onSeekStart?.();
      onStartSeeking?.();
      startContinuousActivity();

      // Start continuous seeking using ref values
      scrubIntervalRef.current = setInterval(() => {
        if (scrubStartTimeRef.current == null) return;
        const elapsedSec = (Date.now() - scrubStartTimeRef.current) / 1000;
        const rate = Math.min(
          BASE_RATE + ACCELERATION_RATE * elapsedSec,
          MAX_RATE,
        );

        setScrubRate(rate);

        const jump = rate * (INTERVAL_MS / 1000);
        seekTimeRef.current =
          direction === "left"
            ? Math.max(0, seekTimeRef.current - jump)
            : Math.min(duration, seekTimeRef.current + jump);
        setSeekTime(seekTimeRef.current);
      }, INTERVAL_MS);
    };

    // Stop scrub mode
    const stopScrub = () => {
      scrubStartTimeRef.current = null;
      setIsHolding(false);
      setScrubRate(1);
      setScrubDirection(null);

      if (scrubIntervalRef.current) {
        clearInterval(scrubIntervalRef.current);
        scrubIntervalRef.current = null;
      }

      if (holdTimeoutRef.current) {
        clearTimeout(holdTimeoutRef.current);
        holdTimeoutRef.current = null;
      }

      if (isSeekingRef.current) {
        isSeekingRef.current = false;
        // Apply the final seek position
        onSeek(seekTimeRef.current);
        setIsSeeking(false);
        onSeekEnd?.();
      }

      // Always run these, even when the guard above was already consumed:
      // both are idempotent, and a start/stop pairing dropped here is what
      // pinned the overlay visible for the rest of the session.
      onStopSeeking?.();
      stopContinuousActivity();
    };

    // Handle quick skip using dedicated seekBy function
    const performSkip = (direction: "left" | "right") => {
      const skipAmount = direction === "left" ? -SKIP_SECONDS : SKIP_SECONDS;

      // Show skip direction briefly
      setSkipDirection(direction);

      // Clear skip direction after a short delay
      if (skipTimeoutRef.current) {
        clearTimeout(skipTimeoutRef.current);
      }
      skipTimeoutRef.current = setTimeout(() => {
        setSkipDirection(null);
      }, 500); // Show for 500ms

      onSeekBy(skipAmount);
    };

    // Handle TV remote events when focused, and only while the remote is
    // in this window: a Modal's keys reach this listener too.
    useTVEventHandler((evt) => {
      if (!isFocused || remoteElsewhere) return;
      // The remote's activity is counted by RemoteActivityProvider, which
      // hears every key: counting it here as well would undo the short wait
      // it keeps after a resume (settleActivity).

      const { eventType, eventKeyAction } = evt;

      // ---- SCRUB on long-press ----
      if (eventType === "longLeft" || eventType === "longRight") {
        const dir = eventType === "longLeft" ? "left" : "right";

        if (eventKeyAction === 0) {
          // hold start
          startScrub(dir);
        } else {
          // hold end
          stopScrub();
        }
        return;
      }

      // ---- QUICK skip on tap ----
      if (
        (eventType === "left" || eventType === "right") &&
        eventKeyAction === 1
      ) {
        performSkip(eventType);
      }
    });

    // Clean up timers on unmount
    useEffect(() => {
      return () => {
        if (holdTimeoutRef.current) {
          clearTimeout(holdTimeoutRef.current);
        }
        if (scrubIntervalRef.current) {
          clearInterval(scrubIntervalRef.current);
        }
        if (skipTimeoutRef.current) {
          clearTimeout(skipTimeoutRef.current);
        }
      };
    }, []);

    const progressPercentage =
      duration > 0 ? (currentTime / duration) * 100 : 0;
    const seekProgressPercentage =
      duration > 0 ? (seekTime / duration) * 100 : 0;

    // Shimmer highlight style - translate in pixels driven by measured bar width
    const animatedShimmerStyle = useAnimatedStyle(() => {
      return {
        transform: [{ translateX: shimmerTranslateX.value }],
      };
    }, [shimmerTranslateX]);

    // Get state-specific icon and message
    const getStateIcon = () => {
      if (isSeeking) {
        return (
          <Ionicons
            name={scrubDirection === "left" ? "play-back" : "play-forward"}
            size={20}
            color={"#FFFFFF"}
          />
        );
      }

      if (skipDirection) {
        return (
          <Ionicons
            name="reload-outline"
            size={20}
            color={"#FFFFFF"}
            style={
              skipDirection === "left"
                ? { transform: [{ scaleX: -1 }] }
                : undefined
            }
          />
        );
      }

      switch (playerState) {
        case "buffering":
        case "stalled":
          return (
            <Ionicons name="hourglass-outline" size={20} color={"#FFFFFF"} />
          );
        case "watch-history-loading":
          return (
            <Ionicons name="download-outline" size={20} color={"#FFFFFF"} />
          );
        case "watch-history-applying":
          return (
            <Ionicons name="refresh-outline" size={20} color={"#FFFFFF"} />
          );
        case "codec-loading":
          return (
            <Ionicons name="settings-outline" size={20} color={"#FFFFFF"} />
          );
        case "error":
          return (
            <Ionicons name="warning-outline" size={20} color={"#FF6B6B"} />
          );
        default:
          return (
            <Ionicons
              name={isPlaying ? "pause" : "play"}
              size={20}
              color={"#FFFFFF"}
            />
          );
      }
    };

    const getDisplayMessage = () => {
      if (stateMessage) return stateMessage;

      switch (playerState) {
        case "buffering":
          return "Buffering...";
        case "watch-history-loading":
          return "Loading playback position...";
        case "watch-history-applying":
          return "Restoring your position...";
        case "stalled":
          return "Connection stalled...";
        case "codec-loading":
          return "Loading codec...";
        case "error":
          return "Playback error";
        default:
          return null;
      }
    };

    const isLoadingState =
      playerState === "buffering" ||
      playerState === "watch-history-loading" ||
      playerState === "watch-history-applying" ||
      playerState === "stalled" ||
      playerState === "codec-loading";

    // The track is thin until the bar has the focus. It grows inside a box
    // of one height, so nothing around it moves.
    const trackInset = isFocused ? styles.trackFocused : styles.trackResting;
    const hint = isFocused
      ? `${
          isHolding
            ? "Scrubbing..."
            : `← → Skip ${SKIP_SECONDS}s • Hold to scrub`
        }${scrubRate !== 1 ? ` ${Math.round(scrubRate)}x` : ""}`
      : isLoadingState
        ? getDisplayMessage()
        : null;

    return (
      <Pressable
        ref={pressableRef}
        style={styles.container}
        onFocus={() => setIsFocused(true)}
        onBlur={() => {
          setIsFocused(false);
          stopScrub(); // Stop any ongoing scrub when losing focus
        }}
        onPress={() => {
          if (onTogglePlay) {
            onTogglePlay();
          }
        }}
        isTVSelectable={true}
        hasTVPreferredFocus={hasTVPreferredFocus}
        nextFocusUp={nextFocusUp}
      >
        {/* Main content container with icon and seek bar */}
        <View style={styles.mainContentContainer}>
          {/* State Icon - now uses dynamic state management */}
          <View style={styles.stateIconContainer} focusable={false}>
            {getStateIcon()}
            {/* Rate/skip text overlay */}
            {isSeeking && scrubRate !== 1 && (
              <Text
                style={[
                  styles.scrubRateText,
                  isFocused && styles.scrubRateTextFocused,
                ]}
              >
                {Math.round(scrubRate)}x
              </Text>
            )}
            {skipDirection && (
              <Text
                style={[
                  styles.scrubRateText,
                  isFocused && styles.scrubRateTextFocused,
                ]}
              >
                {SKIP_SECONDS}s
              </Text>
            )}
          </View>

          {/* Seek bar background */}
          <View style={styles.seekBarContainer} onLayout={handleSeekBarLayout}>
            <View style={[styles.seekBarBackground, trackInset]} />

            {/* Current progress */}
            <View
              style={[
                styles.seekBarProgress,
                trackInset,
                { width: `${progressPercentage}%` },
              ]}
            />

            {/* Seek preview (when seeking) */}
            {isSeeking && (
              <View
                style={[
                  styles.seekBarPreview,
                  trackInset,
                  { width: `${seekProgressPercentage}%` },
                ]}
              />
            )}

            {/* Loading overlay for loading states */}
            {isLoadingState && (
              <View style={[styles.loadingOverlay, trackInset]}>
                {/* Shimmer highlight that sweeps across */}
                <Animated.View
                  style={[styles.shimmerHighlight, animatedShimmerStyle]}
                />
              </View>
            )}

            {/* Playback position dot - only show when not loading and has valid duration */}
            {!isLoadingState && duration > 0 && (
              <View
                style={[
                  styles.playbackDot,
                  { left: `${progressPercentage}%` },
                  isFocused && styles.playbackDotFocused,
                ]}
              />
            )}

            {/* Seek position dot (when seeking) - only show when not loading */}
            {!isLoadingState && isSeeking && duration > 0 && (
              <View
                style={[styles.seekDot, { left: `${seekProgressPercentage}%` }]}
              />
            )}
          </View>
        </View>

        {/* Time display - always reserve space, show placeholders only during initial loading */}
        <View style={styles.timeContainer}>
          <Text style={[styles.timeText, isFocused && styles.timeTextFocused]}>
            {duration <= 0 && !isSeeking
              ? "--:--"
              : formatTime(isSeeking ? seekTime : currentTime)}
          </Text>
          {/* Between the two times, on their line: what the keys do while
              the bar has the focus, or what the player is waiting for. */}
          <Text style={styles.hintText} numberOfLines={1}>
            {hint}
          </Text>
          <Text style={[styles.timeText, isFocused && styles.timeTextFocused]}>
            {duration <= 0 ? "--:--" : formatTime(duration)}
          </Text>
        </View>
      </Pressable>
    );
  },
);

SeekBar.displayName = "SeekBar";

const styles = StyleSheet.create({
  container: {
    borderColor: "transparent",
    borderRadius: 8,
    borderWidth: 2,
    marginBottom: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },

  hintText: {
    color: "#CCCCCC",
    flex: 1,
    fontSize: 12,
    fontWeight: "500",
    marginHorizontal: 12,
    textAlign: "center",
  },

  loadingOverlay: {
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    borderRadius: 3,
    left: 0,
    overflow: "hidden",
    position: "absolute",
    right: 0,
  },

  mainContentContainer: {
    alignItems: "center",
    flexDirection: "row",
    marginBottom: 7,
  },

  playbackDot: {
    position: "absolute",
    top: -1,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#FFFFFF",
    marginLeft: -4, // Center the dot
    zIndex: 2,
  },

  playbackDotFocused: {
    backgroundColor: "#FFFFFF",
    borderColor: "#007AFF",
    borderRadius: 7,
    borderWidth: 2,
    height: 14,
    marginLeft: -7,
    top: -4,
    width: 14, // Blue focus color
  },

  scrubRateText: {
    color: "#CCCCCC",
    fontSize: 8,
    fontWeight: "600",
    marginTop: 2,
    position: "absolute",
    top: 16,
  },

  scrubRateTextFocused: {
    color: "#FFFFFF",
  },

  seekBarBackground: {
    backgroundColor: "rgba(255, 255, 255, 0.45)",
    borderRadius: 8,
    left: 0,
    position: "absolute",
    right: 0,
  },

  // The box the track is drawn in: the height of the track at its thickest
  // and a little over, so the track can change without moving anything.
  seekBarContainer: {
    flex: 1,
    height: 6,
    position: "relative",
  },

  seekBarPreview: {
    backgroundColor: "#FFD700", // Gold color for seek preview
    borderRadius: 8,
    position: "absolute",
    left: 0,
    opacity: 0.8,
  },

  seekBarProgress: {
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    left: 0,
    position: "absolute",
  },

  seekDot: {
    position: "absolute",
    top: -4,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#FFD700", // Gold color for seek dot
    marginLeft: -7, // Center the dot
    zIndex: 3,
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },

  shimmerHighlight: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: "30%", // Width of the shimmer highlight
    backgroundColor: "rgba(255, 255, 255, 0.4)",
    borderRadius: 3,
  },

  stateIconContainer: {
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
    width: 32,
  },

  timeContainer: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
  },

  timeText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "500",
  },

  timeTextFocused: {
    color: "#FFFFFF",
    fontWeight: "600",
  },

  // 5 dp of the 6 with the focus, 3 dp without.
  trackFocused: {
    bottom: 0.5,
    top: 0.5,
  },

  trackResting: {
    bottom: 1.5,
    top: 1.5,
  },
});

export default SeekBar;
