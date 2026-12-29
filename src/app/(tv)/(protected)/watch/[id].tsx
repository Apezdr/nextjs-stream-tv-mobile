// src/app/(tv)/(protected)/watch/[id].tsx
import { Image } from "expo-image";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import {
  Href,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import { BufferOptions, VideoPlayer, VideoView } from "expo-video";
import {
  useEffect,
  useState,
  useMemo,
  useCallback,
  useRef,
  useTransition,
} from "react";
import { View, StyleSheet, Text, BackHandler, Pressable } from "react-native";

import { FullScreenNotice } from "@/src/components/TV/FullScreenNotice";
import StandaloneVideoControls from "@/src/components/Video/StandaloneVideoControls";
import { Colors } from "@/src/constants/Colors";
import { useRemoteActivity } from "@/src/context/RemoteActivityContext";
import { useScreensaver } from "@/src/context/ScreensaverContext";
import { useTVAppState } from "@/src/context/TVAppStateContext";
import {
  directPlayInfoWithin,
  useDirectPlayInfo,
} from "@/src/data/hooks/queries/useDirectPlayInfo";
import { useAudioFallback } from "@/src/data/hooks/useAudioFallback";
import { useSilentTrackGuard } from "@/src/data/hooks/useSilentTrackGuard";
import { useVideoErrorHandling } from "@/src/data/hooks/useVideoErrorHandling";
import { useVideoTierFallback } from "@/src/data/hooks/useVideoTierFallback";
import {
  queryClient,
  setWatchMode,
  tvQueryHelpers,
} from "@/src/data/query/queryClient";
import { contentService } from "@/src/data/services/contentService";
import {
  MediaDetailsResponse,
  TVDeviceEpisode,
} from "@/src/data/types/content.types";
import { useActiveVideoTrack } from "@/src/hooks/useActiveVideoTrack";
import { setVerdictAudioTracks } from "@/src/hooks/useAudioTracks";
import { useBackdropManager } from "@/src/hooks/useBackdrop";
import { useOptimizedVideoPlayer } from "@/src/hooks/useOptimizedVideoPlayer";
import { usePlaybackPresenceTracking } from "@/src/hooks/usePlaybackPresenceTracking";
import {
  DOLBY_VISION_VERDICT_WAIT_MS,
  useQualityTier,
} from "@/src/hooks/useQualityTier";
import { useVideoRange, videoRangeFor } from "@/src/hooks/useVideoRange";
import { useWatchContentLoader } from "@/src/hooks/useWatchContentLoader";
import { useWatchHistoryApplication } from "@/src/hooks/useWatchHistoryApplication";
import {
  qualityPrefMediaKey,
  useQualityPreferencesStore,
} from "@/src/stores/qualityPreferencesStore";
import { getPlatformClass } from "@/src/utils/deviceInfo";
import type { EpisodeSeasonChoice } from "@/src/utils/episodeOverlay";
import { describeActiveQuality } from "@/src/utils/qualityTiers";
import { applyResumePosition } from "@/src/utils/resumeGuard";
import { isAdaptiveStreamURL } from "@/src/utils/streamType";
import {
  canonicalVideoId,
  isFileTierURL,
  requestsOriginalRung,
} from "@/src/utils/streamUrls";
import { isDolbyVisionSource, videoSourceFor } from "@/src/utils/videoRange";
import { patchWatchHistoryPosition } from "@/src/utils/watchProgress";

export default function WatchPage() {
  const params = useLocalSearchParams<{
    id: string;
    type: "tv" | "movie";
    season?: string;
    episode?: string;
    backdrop?: string; // Backdrop URL passed from navigation
    backdropBlurhash?: string; // Backdrop blurhash passed from navigation
  }>();
  const router = useRouter();

  // App contexts
  const { setMode } = useTVAppState();
  const { resetActivityTimer } = useRemoteActivity();
  const { setVideoPlayingState } = useScreensaver();
  const [isEpisodeSwitching, setIsEpisodeSwitching] = useState(false);
  const isEpisodeSwitchingRef = useRef(false);

  // Use the new Zustand-based backdrop manager
  const {
    show: showBackdrop,
    hide: hideBackdrop,
    setMessage: setBackdropMessage,
  } = useBackdropManager();

  // Video player loading states
  const [isVideoLoading, setIsVideoLoading] = useState(true);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);

  // Content loading (abstracted) - skip loading during episode switching
  // Use ref to ensure we block loading even during React state update timing issues
  const { videoURL, videoData, loading, contentError, retryContent } =
    useWatchContentLoader(
      params,
      isEpisodeSwitching || isEpisodeSwitchingRef.current,
    );

  // Enhanced episode switching state
  const [currentEpisodeData, setCurrentEpisodeData] =
    useState<MediaDetailsResponse | null>(null);
  const [episodeSwitchError, setEpisodeSwitchError] = useState<string | null>(
    null,
  );

  // The playing season's episodes, for the player's episode overlay, and
  // the show's seasons with something to play, which it offers when there
  // are two or more
  const [episodes, setEpisodes] = useState<TVDeviceEpisode[]>([]);
  const [seasons, setSeasons] = useState<number[]>([]);
  const [hasLoadedEpisodesOnce, setHasLoadedEpisodesOnce] = useState(false);
  const [isPending, startTransition] = useTransition();
  const episodeRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // Current episode and season from params
  const currentEpisodeNumber = params.episode
    ? parseInt(params.episode, 10)
    : undefined;
  const currentSeasonNumber = params.season ? parseInt(params.season, 10) : 1;
  // The season the episode list is wanted for. An episode chosen from
  // another season moves it before the route's params follow: the list is
  // by then that season's already (see handleEpisodeSelect).
  const episodesSeasonRef = useRef(currentSeasonNumber);

  // Hybrid data resolution - use episode switching data when available
  const effectiveVideoData = currentEpisodeData || videoData;
  const effectiveVideoURL = currentEpisodeData?.videoURL || videoURL;
  const effectiveEpisodeNumber =
    currentEpisodeData?.episodeNumber || currentEpisodeNumber;

  // Watch-history/presence identity is the canonical master URL no matter
  // which tier is playing, so stored videoId strings stay stable. (The
  // server folds tier variants itself; this keeps the wire tidy.)
  const presenceVideoId = useMemo(
    () => (effectiveVideoURL ? canonicalVideoId(effectiveVideoURL) : null),
    [effectiveVideoURL],
  );

  // Per-item delivery-tier verdict, fetched at playback-open only (§3 — the
  // first call for a title triggers the server's one-time keyframe
  // derivation, so browse surfaces must never request it).
  const directPlayInfoParams = useMemo(() => {
    if (!params.id || !params.type) return null;
    if (params.type === "tv") {
      const season = effectiveVideoData?.seasonNumber ?? currentSeasonNumber;
      const episode =
        effectiveVideoData?.episodeNumber ?? effectiveEpisodeNumber;
      if (season == null || episode == null) return null;
      return { mediaType: params.type, mediaId: params.id, season, episode };
    }
    return { mediaType: params.type, mediaId: params.id };
  }, [
    params.id,
    params.type,
    effectiveVideoData,
    currentSeasonNumber,
    effectiveEpisodeNumber,
  ]);
  const { data: directPlayInfo, isError: verdictUnavailable } =
    useDirectPlayInfo(directPlayInfoParams);

  // Delivery-tier source policy + in-place tier switching (§4-§6). The hook
  // decides the source URL the player mounts with — Apple defaults to the
  // `?direct=1` master, Android "Original" is the raw file — applies the
  // remembered-per-title preference, and performs position-preserving swaps.
  // The player itself is wired in via refs right after it is created below.
  const playerRef = useRef<VideoPlayer | null>(null);
  const notifySourceReplacedRef = useRef<((url: string | null) => void) | null>(
    null,
  );
  // Publish the server's per-track audio verdict for the audio choosers
  // (commentary demotion on a direct-played container). Cleared on unmount.
  useEffect(() => {
    setVerdictAudioTracks(directPlayInfo?.file?.audioTracks);
    return () => setVerdictAudioTracks(null);
  }, [directPlayInfo]);

  // The dynamic range the ABR masters ask for (`?range=pq|sdr`), from the
  // payload's streamFeatures/transfer/dimensions, the display and the
  // "HDR and 4K Auto" preference; null keeps today's unfiltered master.
  const videoRange = useVideoRange(effectiveVideoData);

  const quality = useQualityTier({
    videoURL: effectiveVideoURL,
    directPlayInfo,
    verdictUnavailable,
    mediaKey:
      params.id && params.type
        ? qualityPrefMediaKey(params.type, params.id)
        : null,
    isCellular: false, // TVs are never on metered cellular
    playerRef,
    notifySourceReplacedRef,
    playbackSource: effectiveVideoData?.playbackSource ?? null,
    videoRange,
    sourceIsDolbyVision: isDolbyVisionSource(effectiveVideoData),
  });

  const playbackSourceURL = quality.activeSourceURL;

  // Backdrop URL resolution - prioritize route param, then current data, then loaded data
  const effectiveBackdropURL =
    params.backdrop || // From route navigation
    currentEpisodeData?.backdrop || // From episode switching
    videoData?.backdrop; // From initial data load

  // Backdrop blurhash resolution - prioritize route param, then current data, then loaded data
  const effectiveBackdropBlurhash =
    params.backdropBlurhash || // From route navigation
    currentEpisodeData?.backdropBlurhash || // From episode switching
    videoData?.backdropBlurhash; // From initial data load

  // Buffer Options. NOTE: with prioritizeTimeOverSizeThreshold true, media3
  // keeps loading until the TIME target regardless of maxBufferBytes — the
  // byte value below is advisory, not a hard limit, for HLS sources.
  const bufferOptions = useMemo<BufferOptions>(
    () => ({
      // Conservative forward buffer - balance smoothness vs memory
      preferredForwardBufferDuration: 15, // 15 seconds = ~116 MB (vs 60s = 463 MB)

      // iOS: Let system manage stalling intelligently
      waitsToMinimizeStalling: true,

      // Android: Memory-conscious settings
      minBufferForPlayback: 3, // Just 3 seconds minimum = ~23 MB
      maxBufferBytes: 134217728, // 128 MB (advisory under the flag below)
      prioritizeTimeOverSizeThreshold: true, // Prioritize time over aggressive buffering
    }),
    [],
  );

  // Direct-play (/file) sources need the OPPOSITE trade-off: Mp4Extractor
  // materializes the container's full sample index on the same 512MB Java
  // heap before playback (hundreds of MB for a TrueHD-in-MP4 remux), so the
  // media buffer must be small and the byte cap must actually bind. At remux
  // bitrates a 15s time target alone is ~140MB — which is how a SHIELD OOMed
  // playing a 4K remux (see PlaybackErrorDetails.tierDescent telemetry).
  const fileTierBufferOptions = useMemo<BufferOptions>(
    () => ({
      preferredForwardBufferDuration: 8,
      waitsToMinimizeStalling: true,
      minBufferForPlayback: 2,
      maxBufferBytes: 67108864, // 64 MB
      prioritizeTimeOverSizeThreshold: false, // byte cap is authoritative
    }),
    [],
  );
  const activeBufferOptions = isFileTierURL(playbackSourceURL)
    ? fileTierBufferOptions
    : bufferOptions;
  // Ref so the one-shot setup callback reads the value for the source it is
  // actually setting up, without widening its effect deps.
  const activeBufferOptionsRef = useRef(activeBufferOptions);
  activeBufferOptionsRef.current = activeBufferOptions;

  // The player has no source until content is loaded AND the quality
  // preference has resolved (a remembered Direct Play or Original waits for
  // the verdict, Auto on a Dolby Vision title likewise). Until then `player`
  // is expo-video's source-less placeholder, and the real player is built
  // the moment this clears — so everything that acts on "the player that
  // plays this title" (the resume seek above all) keys on the same value.
  const awaitingSource = loading || !quality.sourceReady;

  // Step 1: Create optimized player with deferred setup (no automatic watch history application)
  const { player, setupPlayer, notifySourceReplaced } = useOptimizedVideoPlayer(
    // The hook pins its first URL for the life of the mount.
    awaitingSource ? null : playbackSourceURL,
    undefined, // No setup callback - we'll use setupPlayer manually
    true, // deferSetup = true
  );
  playerRef.current = player;

  // The chrome badge reflects what is playing NOW (tier plus the rendered
  // track), never what the verdict merely offers.
  const activeVideoTrack = useActiveVideoTrack(player);
  const qualityBadge = useMemo(
    () =>
      describeActiveQuality({
        tier: quality.activeTier,
        info: directPlayInfo,
        platformClass: getPlatformClass(),
        videoTrack: activeVideoTrack,
        isSwitching: quality.isSwitching,
        originalInSource: requestsOriginalRung(quality.activeSourceURL),
      }),
    [
      quality.activeTier,
      quality.isSwitching,
      quality.activeSourceURL,
      directPlayInfo,
      activeVideoTrack,
    ],
  );
  notifySourceReplacedRef.current = notifySourceReplaced;

  // Free the browse screens' decoded images for the length of the session:
  // Glide keeps every backdrop and poster the user scrolled past in memory
  // although nothing draws them here. On a memory-tight TV (a 3 GB SHIELD in
  // a 4K Dolby Vision session) that headroom is the difference between steady
  // playback and lmkd process churn that starves the audio track.
  useEffect(() => {
    Image.clearMemoryCache().catch(() => {});
  }, []);

  // Step 2: Use watch history application hook to manage the stepped process
  const {
    status: watchHistoryStatus,
    isControlsReady,
    markApplied: markWatchHistoryApplied,
  } = useWatchHistoryApplication({
    player,
    videoData: effectiveVideoData,
    // Not `loading` alone: the media payload usually lands before the
    // verdict, and a resume applied in that gap went to the placeholder
    // player. The real one then started at 0:00 and the heartbeat wrote that
    // over the saved position.
    contentLoading: awaitingSource,
  });

  // Step 3: Setup player once watch history application is complete
  useEffect(() => {
    if (player && watchHistoryStatus === "success" && effectiveVideoData) {
      setupPlayer((p) => {
        p.timeUpdateEventInterval = 1;
        p.loop = false;
        p.bufferOptions = activeBufferOptionsRef.current;
        p.play();
      });
    }
  }, [player, watchHistoryStatus, effectiveVideoData, setupPlayer]);

  // Keep buffer options matched to the active tier: a switch onto or off the
  // raw /file source must swap between the HLS profile and the hard-capped
  // direct-play profile.
  useEffect(() => {
    if (!player) return;
    player.bufferOptions = activeBufferOptions;
  }, [player, activeBufferOptions]);

  // Video player loading state tracking
  useEffect(() => {
    if (!player) return;

    // Reset loading state when player changes
    setIsVideoLoading(true);
    setIsVideoPlaying(false);

    const listeners: { remove: () => void }[] = [];

    try {
      // Listen for status changes to detect when video is ready
      const statusListener = player.addListener("statusChange", (status) => {
        console.log("[WatchPage] Video status changed:", status);

        // Video is ready when it has loaded enough to start playing
        if (status.status === "readyToPlay" && !status.error) {
          setIsVideoLoading(false);
        }
      });

      // Listen for playing state changes
      const playingListener = player.addListener(
        "playingChange",
        ({ isPlaying }) => {
          console.log("[WatchPage] Video playing state changed:", isPlaying);
          setIsVideoPlaying(isPlaying);

          // If video starts playing, it's definitely not loading anymore
          if (isPlaying) {
            setIsVideoLoading(false);
          }
        },
      );

      // Listen for source changes (during episode switching)
      const sourceListener = player.addListener("sourceChange", () => {
        console.log(
          "[WatchPage] Video source changed - resetting loading state",
        );
        setIsVideoLoading(true);
        setIsVideoPlaying(false);
      });

      listeners.push(statusListener, playingListener, sourceListener);
    } catch (error) {
      console.error(
        "[WatchPage] Error setting up video loading listeners:",
        error,
      );
    }

    return () => {
      listeners.forEach((listener) => {
        try {
          listener.remove();
        } catch (error) {
          console.error(
            "[WatchPage] Error removing video loading listener:",
            error,
          );
        }
      });
    };
  }, [player]);

  // Handle audio‐codec errors and fallback using what is actually playing
  const audioError = useAudioFallback({
    videoURL: playbackSourceURL,
    player,
    preferredLanguages: ["en"],
    fallbackTimeoutMs: 5000,
    positionHintRef: quality.positionHintRef,
  });

  // Enable playback + presence tracking, keyed by the canonical identity URL
  const {
    flushCurrentProgress,
    endSession,
    suspendTracking,
    resumeTracking,
    getSessionId,
  } = usePlaybackPresenceTracking(
    player,
    effectiveVideoData,
    presenceVideoId,
    params,
  );

  // §8 decode-error descent: retry once, then drop a tier at position.
  // Declared BEFORE useVideoErrorHandling so its statusChange listener
  // registers first and claims errors the descent can recover from.
  const tierFallback = useVideoTierFallback({
    player,
    quality,
    videoURL: playbackSourceURL,
    getPlaybackSessionId: getSessionId,
    mediaId: params.id ?? null,
    mediaType: params.type ?? null,
  });

  // Handle video codec errors and provide user-friendly messages
  const videoError = useVideoErrorHandling({
    player,
    videoURL: playbackSourceURL,
    getPlaybackSessionId: getSessionId,
    mediaId: params.id ?? null,
    mediaType: params.type ?? null,
    suppressWhile: tierFallback.isHandling,
  });

  // The failures no error announces: ready, clock running, but no video
  // track selected / no frame drawn / no audio track selected (media3 drops
  // a track it has no decoder for silently). Only armed while the
  // VideoView below is mounted, which is the same condition as the full
  // loading screen not showing.
  const silentGuard = useSilentTrackGuard({
    player,
    quality,
    videoURL: playbackSourceURL,
    enabled: !(awaitingSource && !currentEpisodeData) && !!player,
    isHandlingError: tierFallback.isHandling,
    preferredLanguages: ["en"],
    getPlaybackSessionId: getSessionId,
    mediaId: params.id ?? null,
    mediaType: params.type ?? null,
  });

  // Refs let the fetch callback read the latest "first load" state without
  // listing them as deps. Including them in the deps array would re-create
  // `fetchEpisodeData` after the first fetch, which in turn re-fires the
  // mount-time effect that calls it — producing the two back-to-back
  // "Lazily fetching episode data" logs on a single navigation.
  const hasLoadedEpisodesOnceRef = useRef(hasLoadedEpisodesOnce);
  hasLoadedEpisodesOnceRef.current = hasLoadedEpisodesOnce;
  const episodesLengthRef = useRef(episodes.length);
  episodesLengthRef.current = episodes.length;
  const isEpisodeSwitchingStateRef = useRef(isEpisodeSwitching);
  isEpisodeSwitchingStateRef.current = isEpisodeSwitching;

  // Function to fetch episode data using the preferred API pattern
  const fetchEpisodeData = useCallback(async () => {
    if (params.type !== "tv" || !params.id) return;

    // Don't fetch episode data during episode switching to prevent skeleton flash
    if (isEpisodeSwitchingStateRef.current || isEpisodeSwitchingRef.current) {
      console.log(
        "[WatchPage] Skipping episode data fetch during episode switching",
      );
      return;
    }

    // The first load and a background refresh fetch the same thing: the
    // Episodes button appears once there are episodes to show.
    const isFirstLoad =
      !hasLoadedEpisodesOnceRef.current && episodesLengthRef.current === 0;

    try {
      console.log(
        isFirstLoad
          ? "[WatchPage] First load - fetching episode data"
          : "[WatchPage] Background refresh - updating episodes silently",
      );

      const season = currentSeasonNumber;
      console.log("[WatchPage] Fetching episode data for season", season);
      const result = await contentService.getTVMediaDetails({
        mediaType: params.type,
        mediaId: params.id,
        season,
        includeWatchHistory: true,
      });

      // An answer for a season the player has since left is not its list.
      if (episodesSeasonRef.current !== season) {
        console.log("[WatchPage] Dropping episode data for season", season);
        return;
      }

      if (result && result.episodes) {
        console.log("[WatchPage] Loaded", result.episodes.length, "episodes");
        setEpisodes(result.episodes);
        setHasLoadedEpisodesOnce(true);
      }
      if (result && Array.isArray(result.availableSeasons)) {
        setSeasons(result.availableSeasons);
      }
    } catch (error) {
      console.error("[WatchPage] Error fetching episode data:", error);
    }
  }, [params.type, params.id, currentSeasonNumber]);

  // Reset episode loading state when season changes. Not when an episode
  // chosen from another season brought that season's list with it.
  useEffect(() => {
    if (params.type !== "tv") return;
    if (episodesSeasonRef.current === currentSeasonNumber) return;
    episodesSeasonRef.current = currentSeasonNumber;
    setHasLoadedEpisodesOnce(false);
    setEpisodes([]);
  }, [currentSeasonNumber, params.type]);

  // Lazily fetch episode data after the video starts playing
  useEffect(() => {
    if (videoURL && player && params.type === "tv") {
      // Start a transition to avoid blocking the main thread
      startTransition(() => {
        console.log("[WatchPage] Lazily fetching episode data");
        fetchEpisodeData();
      });
    }
  }, [videoURL, player, params.type, fetchEpisodeData]);

  // Periodically refresh episode data while playing (every 5 minutes)
  useEffect(() => {
    if (params.type !== "tv" || !videoURL || !player) return;

    // Set up a refresh interval
    episodeRefreshTimerRef.current = setInterval(
      () => {
        // Use transition to avoid interfering with playback
        startTransition(() => {
          console.log("[WatchPage] Refreshing episode data");
          fetchEpisodeData();
        });
      },
      5 * 60 * 1000,
    ); // Every 5 minutes

    return () => {
      if (episodeRefreshTimerRef.current) {
        clearInterval(episodeRefreshTimerRef.current);
        episodeRefreshTimerRef.current = null;
      }
    };
  }, [params.type, videoURL, player, fetchEpisodeData]);

  // Enhanced episode selection with seamless switching. An episode of
  // another season comes with that season and its episodes (`choice`), as
  // the episode overlay showed them: they become this page's list, so the
  // overlay has the new season at once and nothing is asked for again.
  const handleEpisodeSelect = useCallback(
    async (episode: TVDeviceEpisode, choice?: EpisodeSeasonChoice) => {
      if (!params.id || !params.type || params.type !== "tv") return;

      const targetSeason = choice?.seasonNumber ?? currentSeasonNumber;
      const adoptSeason = () => {
        if (!choice) return;
        episodesSeasonRef.current = choice.seasonNumber;
        setEpisodes(choice.episodes);
        setHasLoadedEpisodesOnce(true);
      };

      try {
        setIsEpisodeSwitching(true);
        isEpisodeSwitchingRef.current = true;
        setEpisodeSwitchError(null);

        console.log(
          "[WatchPage] Seamlessly switching to episode",
          episode.episodeNumber,
          "of season",
          targetSeason,
        );

        // Phase 1: Send final playback update for current episode, and end
        // its presence session. sessionId is deliberately omitted from this
        // update — it's paired with endSession() below for the same session,
        // and the two must never share a sessionId on the wire (see the
        // resurrection footgun note on PlaybackUpdateRequest).
        //
        // Tracking is suspended FIRST: the tracker's listeners stay bound to
        // the outgoing identity until the new episode data commits, and a
        // timeUpdate or 30s tick in between would report the new episode's
        // position under the old videoId. The tracker re-attaches itself
        // when the identity changes in Phase 4.
        if (player && effectiveVideoData && effectiveVideoURL) {
          const currentTime = player.currentTime;
          const outgoingSessionId = getSessionId();
          const outgoingEpisodeNumber =
            effectiveVideoData.episodeNumber ?? effectiveEpisodeNumber;
          console.log(
            "[WatchPage] Ending presence session for outgoing episode",
            outgoingSessionId,
          );
          suspendTracking();
          endSession();

          if (currentTime > 0) {
            console.log(
              "[WatchPage] Sending final playback update for current episode",
            );
            await contentService.updatePlaybackProgress({
              videoId: canonicalVideoId(effectiveVideoURL),
              playbackTime: currentTime,
              kind: "final",
              isPaused: !player.playing,
              mediaMetadata: {
                mediaType: effectiveVideoData.type || params.type,
                mediaId: effectiveVideoData.id || params.id,
                showId: params.id,
                seasonNumber:
                  effectiveVideoData.seasonNumber ?? currentSeasonNumber,
                episodeNumber: outgoingEpisodeNumber,
              },
            });

            // The carousel would otherwise show the outgoing episode's bar
            // as it was when the list loaded (up to 5 minutes stale).
            if (outgoingEpisodeNumber !== undefined) {
              setEpisodes((prevEpisodes) =>
                prevEpisodes.map((ep) =>
                  ep.episodeNumber === outgoingEpisodeNumber
                    ? {
                        ...ep,
                        watchHistory: patchWatchHistoryPosition(
                          ep.watchHistory,
                          currentTime,
                        ),
                      }
                    : ep,
                ),
              );
            }
          }
        }

        // Phase 2: Fetch new episode data with watch history
        console.log("[WatchPage] Fetching new episode data");
        const newEpisodeData = await contentService.getMediaDetails({
          mediaType: params.type,
          mediaId: params.id,
          season: targetSeason,
          episode: episode.episodeNumber,
          includeWatchHistory: true,
        });

        if (!newEpisodeData?.videoURL) {
          throw new Error("No video URL available for selected episode");
        }

        // Phase 3: Replace video source seamlessly. applyEpisodeSource pins
        // the engine's source for the new item (Android "original" demotes to
        // auto — the old file's verdict cannot authorize the new file).
        if (player) {
          const nextRange = videoRangeFor(
            newEpisodeData,
            useQualityPreferencesStore.getState().enhancedAutoPlayback,
          );
          const nextIsDolbyVision = isDolbyVisionSource(newEpisodeData);
          // A Dolby Vision episode on a Dolby Vision display: wait briefly
          // for its own verdict, without which Auto opens it on the HDR10
          // ladder. The outgoing episode stays on screen meanwhile.
          let nextInfo: Awaited<ReturnType<typeof directPlayInfoWithin>>;
          if (quality.episodeAwaitsVerdict(nextRange, nextIsDolbyVision)) {
            const waitStart = Date.now();
            nextInfo = await directPlayInfoWithin(
              queryClient,
              {
                mediaType: params.type,
                mediaId: params.id,
                season: newEpisodeData.seasonNumber ?? targetSeason,
                episode: newEpisodeData.episodeNumber ?? episode.episodeNumber,
              },
              DOLBY_VISION_VERDICT_WAIT_MS,
            );
            console.log(
              `[WatchPage] Waited ${Date.now() - waitStart} ms for the next episode's Dolby Vision verdict (${nextInfo ? "answered" : "none"})`,
            );
          }
          console.log("[WatchPage] Replacing video source");
          const nextSourceURL = quality.applyEpisodeSource(
            newEpisodeData.videoURL,
            nextRange,
            nextIsDolbyVision,
            nextInfo,
          );
          await player.replaceAsync(videoSourceFor(nextSourceURL));
          // Tell the hook we swapped the source ourselves, so its drift effect
          // does not issue a second redundant replaceAsync when
          // effectiveVideoURL catches up — that reload would discard both the
          // resume seek below and the selected audio track.
          notifySourceReplaced(nextSourceURL);

          // Apply resume position from watch history
          const watchHistory = newEpisodeData.watchHistory;
          const resumeTime =
            watchHistory && watchHistory.playbackTime > 0
              ? Math.max(0, watchHistory.playbackTime - 2)
              : 0;
          // The best-known position is this episode's now. The outgoing one
          // can still report a position while the replace is in flight, and
          // a tier switch or recovery before the new episode's first report
          // would seek it there.
          quality.positionHintRef.current = resumeTime;
          if (resumeTime > 0) {
            console.log(`[WatchPage] Resuming new episode from ${resumeTime}s`);
            // Survives the async source commit (see resumeGuard).
            applyResumePosition(player, resumeTime, "WatchPage");
          }
          // The seek above IS the resume application for this episode; the
          // hook must not seek again when the loader refetches it in 150 ms.
          markWatchHistoryApplied(newEpisodeData);

          player.play();
        }

        // Phase 4: Update state and URL parameters
        adoptSeason();
        setCurrentEpisodeData(newEpisodeData);

        // Update URL parameters without navigation using setParams
        router.setParams({
          season: targetSeason.toString(),
          episode: episode.episodeNumber.toString(),
        });

        // Phase 5: Update episode list to reflect any watch history changes
        // This ensures the episode carousel shows updated progress/watched status
        if (newEpisodeData.episodeNumber) {
          setEpisodes((prevEpisodes) =>
            prevEpisodes.map((ep) =>
              ep.episodeNumber === newEpisodeData.episodeNumber
                ? {
                    ...ep,
                    watchHistory: newEpisodeData.watchHistory,
                  }
                : ep,
            ),
          );
        }

        console.log("[WatchPage] Episode switch completed successfully");
      } catch (error) {
        console.error("[WatchPage] Episode switch failed:", error);
        setEpisodeSwitchError(
          error instanceof Error ? error.message : "Failed to switch episode",
        );
        // Still on the outgoing episode: re-attach the tracker for it.
        resumeTracking();

        // Fallback: try updating params for critical failures
        if (error instanceof Error && error.message.includes("No video URL")) {
          console.log("[WatchPage] Falling back to param update");
          adoptSeason();
          router.setParams({
            season: targetSeason.toString(),
            episode: episode.episodeNumber.toString(),
          });
        }
      } finally {
        // Add a small delay before clearing the switching flags to ensure
        // the URL parameter change doesn't trigger the content loader
        setTimeout(() => {
          setIsEpisodeSwitching(false);
          isEpisodeSwitchingRef.current = false;
        }, 150);
      }
    },
    [
      params,
      player,
      effectiveVideoData,
      effectiveVideoURL,
      effectiveEpisodeNumber,
      currentSeasonNumber,
      router,
      endSession,
      getSessionId,
      suspendTracking,
      resumeTracking,
      markWatchHistoryApplied,
      quality.applyEpisodeSource,
      quality.episodeAwaitsVerdict,
      quality.positionHintRef,
    ],
  );

  // Combine content, audio, video, and episode switch errors
  const finalError =
    contentError ||
    audioError ||
    videoError ||
    silentGuard.error ||
    episodeSwitchError;

  // Separate initial loading from episode switching
  // Only show full loading screen for initial page load, not during episode
  // switching. Quality-source resolution (preference hydration + bounded
  // verdict wait) is part of initial loading.
  const showFullLoading = awaitingSource && !currentEpisodeData;

  // Tell the app we're in "watch" mode and optimize queries for video playback
  useEffect(() => {
    console.log(
      "[WatchPage] Entering watch mode - suspending background queries",
    );

    // Set TV app state to watch mode
    setMode("watch");

    // Enable React Query watch mode optimizations
    setWatchMode(true);

    // Suspend background queries and clear browse cache to free memory
    tvQueryHelpers.suspendBackgroundQueries();
    tvQueryHelpers.clearBrowseCache();

    return () => {
      console.log(
        "[WatchPage] Exiting watch mode - resuming background queries",
      );

      // Restore React Query browse-mode optimizations. We intentionally do not
      // call `setMode("browse")` here — BrowseLayout's effect re-establishes
      // browse mode when the user lands back on a browse route, and doing it
      // from this cleanup bounces the mode briefly before the route swap,
      // triggering an extra TVAppStateProvider render and TVBanner cleanup
      // cascade.
      setWatchMode(false);

      // Resume background queries
      tvQueryHelpers.resumeBackgroundQueries();
    };
  }, [setMode]);

  // Screensaver sync and keep awake management. Reading
  // `setVideoPlayingState` through a ref keeps this effect's deps stable
  // (`player` is the only true dep) so we don't tear down and re-attach the
  // playingChange listener — and re-log "Component unmounting - deactivated
  // keep awake" — on every parent render.
  const setVideoPlayingStateRef = useRef(setVideoPlayingState);
  setVideoPlayingStateRef.current = setVideoPlayingState;
  useEffect(() => {
    const sub = player.addListener("playingChange", ({ isPlaying }) => {
      setVideoPlayingStateRef.current(isPlaying);

      // Keep screen awake during video playback to prevent Android screensaver
      if (isPlaying) {
        activateKeepAwakeAsync();
        console.log("[WatchPage] Activated keep awake for video playback");
      } else {
        deactivateKeepAwake();
        console.log(
          "[WatchPage] Deactivated keep awake - video paused/stopped",
        );
      }
    });

    return () => {
      sub.remove();
      // Ensure keep awake is deactivated when component unmounts
      deactivateKeepAwake();
      console.log("[WatchPage] Component unmounting - deactivated keep awake");
    };
  }, [player]);

  const handleExit = useCallback(async () => {
    try {
      // Flush current progress before navigation. sessionId is omitted here
      // since we're ending the presence session right below — the two must
      // never share a sessionId on the wire (see PlaybackUpdateRequest).
      await flushCurrentProgress({ includeSessionId: false });
      await endSession();
    } catch (error) {
      console.error("[WatchPage] Error flushing progress on exit:", error);
    }
    // Detach the tracker before navigating: the screen blurs while still
    // mounted and the player hook's blur cleanup pauses the player — that
    // pause event must not turn into a write for the session just ended.
    suspendTracking();

    setVideoPlayingState(false);
    resetActivityTimer();
    setMode("browse");
    if (router.canGoBack()) {
      router.back();
    } else {
      // Opened by a link from outside the app while the app was not running:
      // nothing is under this page, and Back left the viewer in a player that
      // no longer saved its position.
      router.replace("/(tv)/(protected)/(browse)/" as Href);
    }
  }, [
    flushCurrentProgress,
    endSession,
    suspendTracking,
    setVideoPlayingState,
    resetActivityTimer,
    setMode,
    router,
  ]);

  const handleInfoPress = useCallback(async () => {
    try {
      // Flush current progress before navigation (sessionId omitted — see handleExit).
      await flushCurrentProgress({ includeSessionId: false });
      await endSession();
    } catch (error) {
      console.error(
        "[WatchPage] Error flushing progress on info navigation:",
        error,
      );
    }
    suspendTracking(); // see handleExit

    setVideoPlayingState(false);
    resetActivityTimer();

    // Use dismissTo to navigate back to the media-info page if it exists in the stack,
    // or create a new one if it doesn't
    router.dismissTo({
      pathname: "/media-info/[id]",
      params: {
        id: params.id,
        type: params.type,
        ...(params.season && { season: params.season }),
      },
    });
  }, [
    flushCurrentProgress,
    endSession,
    suspendTracking,
    resetActivityTimer,
    router,
    params.id,
    params.type,
    params.season,
    setVideoPlayingState,
  ]);

  // Back handler, only while this screen is on top. The screen stays mounted
  // under the screensaver route, and a listener that lived for the whole
  // mount answered Back there too: handleExit flushed the position, ended
  // the presence session and suspended tracking (nothing re-arms it), then
  // router.back() popped only the screensaver — playback resumed from the
  // restored position with no progress written for the rest of the session.
  // Navigation's own listener pops the screensaver now.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        handleExit();
        return true;
      });
      return () => sub.remove();
    }, [handleExit]),
  );

  const videoInfo = useMemo(
    () =>
      effectiveVideoData
        ? {
            type: effectiveVideoData.type,
            title: effectiveVideoData.title || "",
            description: effectiveVideoData.metadata?.overview,
            logo: effectiveVideoData.logo,
            captionURLs: effectiveVideoData.captionURLs as
              | Record<
                  string,
                  {
                    srcLang: string;
                    url: string;
                    lastModified: string;
                    sourceServerId: string;
                  }
                >
              | undefined,
            backdrop: effectiveVideoData.backdrop,
            showTitle: effectiveVideoData.showTitle as string | undefined,
          }
        : undefined,
    [effectiveVideoData],
  );

  // Optimized backdrop management - only show when actually visible to user.
  // Split into two effects: a re-run-safe show/hide effect with NO cleanup
  // (previously the cleanup hid the backdrop on every dep change, producing the
  // 4× "Component unmounting - hiding backdrop" flicker during initial load),
  // and a separate mount-only effect that hides on actual unmount.
  useEffect(() => {
    const shouldShowBackdrop =
      showFullLoading || isEpisodeSwitching || !isControlsReady;

    if (shouldShowBackdrop && effectiveBackdropURL) {
      console.log(
        "[WatchPage] Showing backdrop for loading state:",
        effectiveBackdropURL,
      );

      let message: string | undefined;
      if (showFullLoading) {
        message = "Loading video...";
      } else if (isEpisodeSwitching) {
        message = "Switching episode...";
      } else if (watchHistoryStatus === "applying") {
        message = "Restoring your playback position...";
      } else if (
        watchHistoryStatus === "loading" ||
        watchHistoryStatus === "ready"
      ) {
        message = "Loading playback position...";
      }

      showBackdrop(effectiveBackdropURL, {
        fade: true,
        duration: 300,
        blurhash: effectiveBackdropBlurhash as string | undefined,
        message,
      });
    } else if (!shouldShowBackdrop && isControlsReady) {
      console.log("[WatchPage] Hiding backdrop - controls are ready");
      hideBackdrop({ fade: true, duration: 500 });
    }
  }, [
    effectiveBackdropURL,
    effectiveBackdropBlurhash,
    showFullLoading,
    isEpisodeSwitching,
    isControlsReady,
    watchHistoryStatus,
    showBackdrop,
    hideBackdrop,
  ]);

  // Hide backdrop only on true unmount, not on every dep change above.
  const hideBackdropRef = useRef(hideBackdrop);
  hideBackdropRef.current = hideBackdrop;
  useEffect(() => {
    return () => {
      console.log("[WatchPage] Component unmounting - hiding backdrop");
      hideBackdropRef.current({ fade: true, duration: 300 });
    };
  }, []);

  // Render
  if (showFullLoading) {
    return <View style={styles.container} />;
  }
  if (finalError) {
    return (
      <View style={styles.container}>
        <FullScreenNotice
          title={contentError ? "Couldn't load this title" : "Playback stopped"}
          message={finalError}
          actions={[
            // A failed content load can be retried here, and retries itself
            // once the server is back; a silent failure (no frame drawn, no
            // track selected) retries in place; other player errors have
            // their own paths.
            ...(contentError
              ? [{ label: "Try again", onPress: retryContent, preferred: true }]
              : silentGuard.error
                ? [
                    {
                      label: "Try again",
                      onPress: silentGuard.retry,
                      preferred: true,
                    },
                  ]
                : []),
            { label: "Go back to browse", onPress: handleExit },
          ]}
        />
      </View>
    );
  }
  if (!effectiveVideoURL || !player) {
    return (
      <View style={styles.container}>
        <View style={styles.messageContainer}>
          <Text style={styles.errorText}>No video content loaded.</Text>
          <Pressable
            focusable
            hasTVPreferredFocus
            style={({ focused }) => [
              styles.clickableText,
              focused && styles.clickableTextFocused,
            ]}
            onPress={handleExit}
          >
            <Text style={styles.messageText}>Go back to browse</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <VideoView
        style={styles.video}
        player={player}
        fullscreenOptions={{ enable: false }}
        allowsPictureInPicture={false}
        nativeControls={false}
        onFirstFrameRender={silentGuard.onFirstFrameRender}
      />

      {isControlsReady ? (
        <StandaloneVideoControls
          player={player}
          videoInfo={videoInfo}
          overlayMode
          onExitWatchMode={handleExit}
          onInfoPress={handleInfoPress}
          showCaptionControls={!!videoInfo?.captionURLs}
          showAudioControls={
            isAdaptiveStreamURL(playbackSourceURL) ||
            isFileTierURL(playbackSourceURL)
          }
          videoURL={playbackSourceURL}
          qualityTiers={quality.tiers}
          activeQualityTier={quality.activeTier}
          onSelectQualityTier={quality.selectTier}
          isQualitySwitching={quality.isSwitching}
          hasQualityDescended={quality.hasDescended}
          qualityBadge={qualityBadge}
          titleRecord={effectiveVideoData}
          directPlayInfo={directPlayInfo}
          // The title as /media was asked for it: the Cast popup asks the
          // same title for the people past its first 24.
          castRequest={directPlayInfoParams}
          episodes={params.type === "tv" ? episodes : undefined}
          seasonNumber={params.type === "tv" ? currentSeasonNumber : undefined}
          showId={params.type === "tv" ? params.id : null}
          seasons={params.type === "tv" ? seasons : null}
          currentEpisodeNumber={effectiveEpisodeNumber}
          onEpisodeSelect={handleEpisodeSelect}
          isEpisodeSwitching={isEpisodeSwitching}
          episodeSwitchError={episodeSwitchError}
        />
      ) : /* Keep backdrop visible with loading message - controls will appear after watch history is applied */
      null}
    </View>
  );
}

// (You’d define CenteredMessage and CenteredError as tiny helpers)

const styles = StyleSheet.create({
  clickableText: {
    backgroundColor: Colors.dark.inputBackground,
    borderRadius: 8,
    marginTop: 10,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  clickableTextFocused: {
    backgroundColor: Colors.dark.tint,
    borderColor: "#FFFFFF",
    borderWidth: 2,
  },
  container: {
    backgroundColor: "#000000",
    flex: 1,
  },
  errorText: {
    color: "#FF6B6B",
    fontSize: 18,
    marginBottom: 20,
    textAlign: "center",
  },
  messageContainer: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
    padding: 20,
  },
  messageText: {
    color: "#FFFFFF",
    fontSize: 18,
    marginBottom: 10,
    textAlign: "center",
  },
  video: {
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: 0, // Behind controls
  },
});
