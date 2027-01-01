import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  ReactNode,
  useCallback,
  useMemo,
} from "react";
import { Platform, useTVEventHandler, type HWEvent } from "react-native";

interface RemoteActivityContextType {
  isRemoteActive: boolean;
  isUserInteracting: boolean; // New: tracks continuous interaction
  resetActivityTimer: () => void;
  /**
   * The remote has done what it was picked up for (the viewer pressed play):
   * count it as quiet `delayMs` from now, not after the usual wait. The next
   * key press puts the usual wait back.
   */
  settleActivity: (delayMs: number) => void;
  /**
   * Forget the activity so far: the remote counts as quiet from now. For a
   * screen that the last key press opened, and that must not take that
   * press for interest in its own controls.
   */
  clearActivity: () => void;
  /**
   * A key was pressed that the remote does not report here: BACK, which a
   * window of its own (a Modal) takes natively. It counts as activity, and
   * as the last key pressed: a settleActivity that follows must not take an
   * OK pressed before it for the key that started the video.
   */
  noteKeyPress: (key: string) => void;
  startContinuousActivity: () => void; // New: for hold/seek
  stopContinuousActivity: () => void; // New: when releasing
  registerPlayPauseHandler: (handler: () => void) => void;
  unregisterPlayPauseHandler: () => void;
  registerSeekHandler: (handler: (seconds: number) => void) => void;
  unregisterSeekHandler: () => void;
}

const RemoteActivityContext = createContext<RemoteActivityContextType | null>(
  null,
);

// Timeout for hiding controls after no activity
const REMOTE_ACTIVITY_TIMEOUT = 5000; // 5 seconds

// The keys a viewer starts the video with: settleActivity is honoured only
// when one of them was the last key pressed.
const PLAY_KEYS: ReadonlySet<string> = new Set(["playPause", "play", "select"]);
// Of those, the ones Android acts on natively as they go down, reporting
// only their release here (see handleTVEvent).
const NATIVE_PLAY_KEYS: ReadonlySet<string> = new Set(["playPause", "play"]);
// How long after settleActivity such a release is still taken for the end
// of the press that started the video.
const SETTLE_RELEASE_GRACE_MS = 600;

// Per-key logging is off by default: the handler runs on key-down, key-up and
// every auto-repeat, and console calls are expensive in a Metro-attached build.
const DEBUG_REMOTE_ACTIVITY = false;

interface RemoteActivityProviderProps {
  children: ReactNode;
  customTimeout?: number;
}

export const RemoteActivityProvider: React.FC<RemoteActivityProviderProps> = ({
  children,
  customTimeout,
}) => {
  const [isRemoteActive, setIsRemoteActive] = useState(true);
  const [isUserInteracting, setIsUserInteracting] = useState(false);
  // Ref mirror of isUserInteracting. This is the fix for the original
  // stuck-overlay bug: every guard that decides whether to (re)schedule the
  // hide MUST read the ref, because useTVEventHandler's callback can hold a
  // closure from before the interaction state changed.
  const isUserInteractingRef = useRef(false);
  const playPauseHandlerRef = useRef<(() => void) | null>(null);
  const seekHandlerRef = useRef<((seconds: number) => void) | null>(null);
  const timeout = customTimeout || REMOTE_ACTIVITY_TIMEOUT;
  const timeoutRef = useRef(timeout);
  timeoutRef.current = timeout;

  // The pending hide lives in a ref, NOT in state. This provider wraps the
  // whole TV app and its callbacks run on every remote key event including
  // auto-repeat, so any state write here would re-render the app root (and,
  // because useTVEventHandler keys its effect on the handler identity, tear
  // down and re-add the native key listener) many times a second while
  // navigating. Writing `setIsRemoteActive(true)` when it is already true hits
  // React's eager bailout and costs nothing.
  const activityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // When settleActivity last ran, or 0 once anything has counted as activity
  // since.
  const settledAtRef = useRef(0);
  // The last key the remote reported.
  const lastKeyRef = useRef<string | null>(null);
  // A settleActivity that was held back because the last key reported was
  // not one that starts the video: when it was asked for, and the wait it
  // asked for (see settleActivity).
  const heldSettleRef = useRef<{ at: number; delayMs: number } | null>(null);

  const scheduleHide = useCallback(() => {
    if (activityTimerRef.current) {
      clearTimeout(activityTimerRef.current);
      activityTimerRef.current = null;
    }
    // Read the REF, never the state — a stale `false` here is what previously
    // left the overlay pinned for the rest of the session.
    if (isUserInteractingRef.current) return;
    activityTimerRef.current = setTimeout(() => {
      activityTimerRef.current = null;
      setIsRemoteActive(false);
    }, timeoutRef.current);
  }, []);

  // Reset the activity timer (for single presses)
  const resetActivityTimer = useCallback(() => {
    settledAtRef.current = 0;
    heldSettleRef.current = null;
    setIsRemoteActive(true);
    scheduleHide();
  }, [scheduleHide]);

  // Count the remote as quiet `delayMs` from now, in place of any wait that
  // is running.
  const quietAfter = useCallback((delayMs: number) => {
    if (activityTimerRef.current) clearTimeout(activityTimerRef.current);
    activityTimerRef.current = setTimeout(() => {
      activityTimerRef.current = null;
      setIsRemoteActive(false);
    }, delayMs);
  }, []);

  const settleActivity = useCallback(
    (delayMs: number) => {
      // A hold is still under way: its release schedules the hide.
      if (isUserInteractingRef.current) return;
      const lastKey = lastKeyRef.current;
      if (lastKey !== null && !PLAY_KEYS.has(lastKey)) {
        // The last key reported did not start the video. Either the viewer
        // pressed it while the video was starting, which is new activity
        // and keeps the usual wait, or Android has not reported the key
        // that did start it yet: the viewer moved to a button, then pressed
        // play/pause. That key's release, if it comes, says which (see
        // handleTVEvent).
        heldSettleRef.current = { at: Date.now(), delayMs };
        return;
      }
      heldSettleRef.current = null;
      settledAtRef.current = Date.now();
      quietAfter(delayMs);
    },
    [quietAfter],
  );

  const noteKeyPress = useCallback(
    (key: string) => {
      lastKeyRef.current = key;
      resetActivityTimer();
    },
    [resetActivityTimer],
  );

  const clearActivity = useCallback(() => {
    if (isUserInteractingRef.current) return;
    if (activityTimerRef.current) {
      clearTimeout(activityTimerRef.current);
      activityTimerRef.current = null;
    }
    settledAtRef.current = 0;
    heldSettleRef.current = null;
    setIsRemoteActive(false);
  }, []);

  // Start continuous activity (for holds/seeks)
  const startContinuousActivity = useCallback(() => {
    heldSettleRef.current = null;
    isUserInteractingRef.current = true;
    setIsUserInteracting(true);
    setIsRemoteActive(true);
    if (activityTimerRef.current) {
      clearTimeout(activityTimerRef.current);
      activityTimerRef.current = null;
    }
  }, []);

  // Stop continuous activity
  const stopContinuousActivity = useCallback(() => {
    isUserInteractingRef.current = false;
    setIsUserInteracting(false);
    setIsRemoteActive(true);
    scheduleHide();
  }, [scheduleHide]);

  // Arm the initial hide, and guarantee the pending timer dies with the
  // provider.
  useEffect(() => {
    scheduleHide();
    return () => {
      if (activityTimerRef.current) {
        clearTimeout(activityTimerRef.current);
        activityTimerRef.current = null;
      }
    };
  }, [scheduleHide]);

  // Play/pause handler registration
  const registerPlayPauseHandler = useCallback((handler: () => void) => {
    playPauseHandlerRef.current = handler;
  }, []);

  const unregisterPlayPauseHandler = useCallback(() => {
    playPauseHandlerRef.current = null;
  }, []);

  // Seek (rewind/fast-forward) handler registration
  const registerSeekHandler = useCallback(
    (handler: (seconds: number) => void) => {
      seekHandlerRef.current = handler;
    },
    [],
  );

  const unregisterSeekHandler = useCallback(() => {
    seekHandlerRef.current = null;
  }, []);

  // Listen for TV remote control events using React Native's useTVEventHandler.
  // The callback is memoized with stable deps on purpose: useTVEventHandler
  // keys its effect on the handler identity, so an inline arrow would remove
  // and re-add the native key subscription on every provider render.
  const handleTVEvent = useCallback(
    (event: HWEvent) => {
      if (!event) return;

      const { eventType, eventKeyAction } = event;

      // Gated: this fires on key-down, key-up AND every OS auto-repeat while a
      // direction is held. In a dev build each console call is formatted and
      // pushed over the Metro websocket synchronously on the JS thread.
      if (DEBUG_REMOTE_ACTIVITY) {
        console.log(
          "[RemoteActivity] PROCESSING event:",
          eventType,
          eventKeyAction,
        );
      }
      lastKeyRef.current = eventType;
      // Every event counts as activity, with one exception. On Android the
      // play/pause key is acted on natively as it goes down, and only its
      // release is reported here. When that release arrives just after
      // settleActivity, it is the end of the press that started the video,
      // not a new one: counting it would put the usual wait back, and would
      // bring back controls that have already gone.
      const now = Date.now();
      const nativeRelease =
        NATIVE_PLAY_KEYS.has(eventType) && eventKeyAction === 1;
      const held = heldSettleRef.current;
      heldSettleRef.current = null;
      if (
        nativeRelease &&
        now - settledAtRef.current < SETTLE_RELEASE_GRACE_MS
      ) {
        // One release only.
        settledAtRef.current = 0;
      } else if (
        nativeRelease &&
        held !== null &&
        now - held.at < SETTLE_RELEASE_GRACE_MS &&
        !isUserInteractingRef.current
      ) {
        // The same release, for a settleActivity that was held back: this
        // is the key that started the video, so the short wait is kept
        // after all, counted from when it was asked for.
        settledAtRef.current = 0;
        quietAfter(Math.max(0, held.delayMs - (now - held.at)));
      } else {
        resetActivityTimer();
      }

      // Handle play/pause event (fires on key up = 1).
      //
      // Android only: expo-video 57 builds a media3 MediaSession for every
      // player unconditionally (VideoPlayer.kt — expo-video 3.x, on SDK 54,
      // created none), and that session already claims
      // KEYCODE_MEDIA_PLAY_PAUSE and toggles ExoPlayer natively. Handling it
      // here as well toggled twice, so the remote's play/pause button paused
      // and instantly resumed. Apple has no equivalent session for the Siri
      // Remote's button, so tvOS still needs the JS path.
      if (
        eventType === "playPause" &&
        eventKeyAction === 1 &&
        Platform.OS !== "android"
      ) {
        if (playPauseHandlerRef.current) {
          playPauseHandlerRef.current();
        }
      }

      // Handle rewind/fast-forward events (skip 10s on key up)
      if (eventType === "rewind" && eventKeyAction === 1) {
        if (seekHandlerRef.current) {
          seekHandlerRef.current(-10);
        }
      }
      if (eventType === "fastForward" && eventKeyAction === 1) {
        if (seekHandlerRef.current) {
          seekHandlerRef.current(10);
        }
      }

      // Handle long press events (seeking)
      if (eventType === "longLeft" || eventType === "longRight") {
        if (eventKeyAction === 0) {
          // Long press started
          if (!isUserInteractingRef.current) {
            startContinuousActivity();
          }
        } else {
          // Long press ended
          if (isUserInteractingRef.current) {
            stopContinuousActivity();
          }
        }
      }
    },
    [
      resetActivityTimer,
      quietAfter,
      startContinuousActivity,
      stopContinuousActivity,
    ],
  );

  useTVEventHandler(handleTVEvent);

  // Memoized so a provider re-render (only when the flags actually change now)
  // doesn't cascade into every useRemoteActivity consumer.
  const value = useMemo(
    () => ({
      isRemoteActive,
      isUserInteracting,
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
    }),
    [
      isRemoteActive,
      isUserInteracting,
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
    ],
  );

  return (
    <RemoteActivityContext.Provider value={value}>
      {children}
    </RemoteActivityContext.Provider>
  );
};

export const useRemoteActivity = () => {
  const context = useContext(RemoteActivityContext);
  if (!context) {
    throw new Error(
      "useRemoteActivity must be used within RemoteActivityProvider",
    );
  }
  return context;
};
