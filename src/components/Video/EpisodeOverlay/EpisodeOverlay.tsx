// src/components/Video/EpisodeOverlay/EpisodeOverlay.tsx
//
// The TV player's episode overlay: a band along the bottom of the picture
// with a season's episodes as a row of cards, opened from the Episodes
// button under the seek bar. The controls make way for it; the title stays
// at the top, and the picture stays clear between the two.
//
// How the remote moves through it:
//
// - It opens with the focus on the episode that is playing, in the middle
//   of the row where the row allows. Every opening is the same: the card
//   the focus was on when it last closed is not kept.
// - LEFT and RIGHT move along the row, and the row moves under the focus
//   (EpisodeRow). The line above the row is about the card in focus.
// - OK plays the episode in focus; on the one that is playing it only
//   closes the overlay. BACK closes it and the controls return.
// - A show with more than one season: UP from the cards goes to the
//   seasons, which take the line above the row (SeasonStrip). A season's
//   episodes show when its tab takes the focus; DOWN, or OK, goes into
//   them. The line says so while the focus is on a card: an up chevron
//   before the season's name.
//
// Like the settings panel it is a window of its own, and all of that is
// the platform's own focus search: nothing here listens for key presses.
// The entry card asks for the focus as it is created. Nothing else in the
// new window has it, so that is the only focus event (see the note at the
// top of PlayerSettingsPanel on why that matters on Android). A row that
// replaces another, for another season, is drawn while the focus is on a
// tab, and none of its cards asks for it.
//
// The player holds the episodes of the season that is playing. Another
// season's are asked for once the focus has rested on its tab
// (useSeasonEpisodes), and choosing one of them hands the player that
// season's list with the episode.
//
// The gradient the band is read against is not drawn here. It is the
// player's, under the captions (PlayerScrim, mode `episodes`).
//
// Given the watch page's player, and with previews switched on in Settings,
// the overlay previews the episode in focus: a stage behind the band
// (EpisodePreviewStage), which pauses the episode that is playing while it
// is up. The overlay tells it how the viewer leaves (`leaving`), which
// decides whether that episode goes on.
import { Ionicons } from "@expo/vector-icons";
import type { VideoPlayer } from "expo-video";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Modal,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
  useWindowDimensions,
} from "react-native";

import { PANEL_COLORS } from "../PlayerPanel/PanelRow";

import EpisodePreviewStage, {
  type PreviewLeaving,
} from "./EpisodePreviewStage";
import EpisodeRow, {
  EPISODE_ROW_HEIGHT,
  EPISODE_ROW_MOVE_MS,
  EpisodeRowHandle,
} from "./EpisodeRow";
import SeasonStrip from "./SeasonStrip";

import { useSeasonEpisodes } from "@/src/data/hooks/queries/useSeasonEpisodes";
import type { TVDeviceEpisode } from "@/src/data/types/content.types";
import { useEpisodePreviewsEnabled } from "@/src/stores/previewPreferencesStore";
import {
  EPISODE_BAND_BOTTOM,
  EPISODE_BAND_TOP,
  EPISODE_CARD_GAP,
  EPISODE_CARD_HEIGHT,
  EPISODE_CARD_WIDTH,
  EPISODE_META_GAP,
  EPISODE_META_HEIGHT,
  EPISODE_OVERLAY_HEIGHT,
  EPISODE_ROW_PADDING,
  EpisodeSeasonChoice,
  SEASON_LOAD_WAIT_MS,
  episodeActionLabel,
  episodeEntryIndex,
  episodeHeading,
  formatEpisodeLength,
  isHdrEpisode,
  overlaySeasons,
  seasonLabel,
  seasonUnavailableLine,
} from "@/src/utils/episodeOverlay";
import { pausedLine } from "@/src/utils/episodePreview";

export { EPISODE_ROW_MOVE_MS };

/** How long the line above the row takes to change what it holds. */
export const SEASON_LINE_FADE_MS = 120;

export interface EpisodeOverlayProps {
  open: boolean;
  /** The episodes of the season that is playing. */
  episodes: TVDeviceEpisode[];
  /** The episode the player is on. */
  playingEpisodeNumber: number;
  /** The player's position in it, 0 to 100. Null while not known. */
  playingPercent?: number | null;
  /** The season that is playing. */
  seasonNumber?: number | null;
  /** The show, for asking for a season that is not the one playing. */
  showId?: string | null;
  /**
   * The show's seasons with something to play. With two or more, and the
   * show named, the overlay offers them.
   */
  seasons?: readonly number[] | null;
  /**
   * OK on a card. The player decides what choosing it does. An episode of
   * a season that is not the one playing comes with that season. `false`
   * says the choice was not taken (a switch is already under way), and the
   * overlay stays as it is.
   */
  onSelect: (
    episode: TVDeviceEpisode,
    choice?: EpisodeSeasonChoice,
  ) => boolean | void;
  /** BACK was pressed: the overlay is to close. Called for that key only. */
  onClose: () => void;
  /** The viewer did something in the overlay. */
  onActivity?: () => void;
  /**
   * The watch page's player. With it, the episode in focus is previewed
   * (EpisodePreviewStage), unless previews are switched off in Settings.
   */
  previewPlayer?: VideoPlayer | null;
  /**
   * The preview has paused the episode (true), or the viewer has started
   * it again on its own card (false). See usePreviewHold.
   */
  onPreviewHold?: (held: boolean) => void;
}

/** Cards without a picture or a name, in the row's place while it loads. */
const LOADING_CARDS = [0, 1, 2, 3, 4];

const OpenOverlay = ({
  episodes,
  playingEpisodeNumber,
  playingPercent = null,
  seasonNumber = null,
  showId = null,
  seasons = null,
  onSelect,
  onClose,
  onActivity,
  previewPlayer = null,
  onPreviewHold,
}: EpisodeOverlayProps) => {
  const { width: viewport } = useWindowDimensions();
  const previewsOn = useEpisodePreviewsEnabled();

  const tabs = useMemo(
    () => (showId ? overlaySeasons(seasons, seasonNumber) : []),
    [showId, seasons, seasonNumber],
  );
  const hasSeasons = seasonNumber != null && tabs.length > 1;

  // The season whose episodes the row shows: the one whose tab last took
  // the focus, and the one that is playing as the overlay opens. Another
  // season's episodes are asked for once the focus has rested on its tab.
  const [shownSeason, setShownSeason] = useState(seasonNumber);
  const [restedSeason, setRestedSeason] = useState(seasonNumber);
  useEffect(() => {
    if (shownSeason === restedSeason) return;
    const timer = setTimeout(
      () => setRestedSeason(shownSeason),
      SEASON_LOAD_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [shownSeason, restedSeason]);

  const showsPlayingSeason = shownSeason === seasonNumber;
  const other = useSeasonEpisodes(
    showId,
    showsPlayingSeason ? null : shownSeason,
    shownSeason === restedSeason,
  );
  const shown = showsPlayingSeason ? episodes : other.episodes;
  const count = shown?.length ?? 0;

  // Where a season's row opens.
  const entryIndexOf = (list: TVDeviceEpisode[]) =>
    episodeEntryIndex(list, showsPlayingSeason ? playingEpisodeNumber : null);

  // The card in focus, and the season it is in: the line above the row is
  // about it. Before any card of the season showing has had the focus, it
  // is the one its row opens on.
  const [focus, setFocus] = useState<{
    season: number | null;
    index: number;
  } | null>(null);
  const focusIndex =
    focus && focus.season === shownSeason
      ? focus.index
      : shown
        ? entryIndexOf(shown)
        : 0;

  // Until something has the focus, the entry card asks for it as it is
  // drawn.
  const [focusPending, setFocusPending] = useState(true);
  // The focus is on a season's tab: the line holds the seasons.
  const [onSeasons, setOnSeasons] = useState(false);
  const seasonsShown = useRef(new Animated.Value(0)).current;
  const lineHoldsSeasons = useRef(false);
  useEffect(() => {
    if (lineHoldsSeasons.current === onSeasons) return;
    lineHoldsSeasons.current = onSeasons;
    Animated.timing(seasonsShown, {
      toValue: onSeasons ? 1 : 0,
      duration: SEASON_LINE_FADE_MS,
      useNativeDriver: true,
    }).start();
  }, [onSeasons, seasonsShown]);
  const aboutOpacity = useMemo(
    () => seasonsShown.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    [seasonsShown],
  );

  const shownRef = useRef(shown);
  shownRef.current = shown;
  const shownSeasonRef = useRef(shownSeason);
  shownSeasonRef.current = shownSeason;

  const handleCardFocus = useCallback(
    (index: number) => {
      setFocusPending(false);
      setOnSeasons(false);
      setFocus({ season: shownSeasonRef.current, index });
      onActivity?.();
    },
    [onActivity],
  );

  // How the viewer leaves, for the preview: it decides whether the episode
  // the preview paused goes on (see EpisodePreviewStage). Left null when
  // something else closes the overlay.
  const leaving = useRef<PreviewLeaving>(null);

  const handleCardPress = useCallback(
    (index: number) => {
      onActivity?.();
      const list = shownRef.current;
      const episode = list?.[index];
      if (!list || !episode) return;
      const season = shownSeasonRef.current;
      const ofPlayingSeason = season == null || season === seasonNumber;
      if (ofPlayingSeason && episode.episodeNumber === playingEpisodeNumber) {
        // The episode that is playing is only returned to.
        leaving.current = "back";
        onSelect(episode);
        return;
      }
      leaving.current = "chosen";
      const taken = ofPlayingSeason
        ? onSelect(episode)
        : onSelect(episode, { seasonNumber: season, episodes: list });
      if (taken === false) leaving.current = null;
    },
    [onActivity, onSelect, seasonNumber, playingEpisodeNumber],
  );

  const handleBack = useCallback(() => {
    leaving.current = "back";
    onClose();
  }, [onClose]);

  const handleSeasonFocus = useCallback(
    (season: number) => {
      setFocusPending(false);
      setOnSeasons(true);
      setShownSeason(season);
      onActivity?.();
    },
    [onActivity],
  );

  const row = useRef<EpisodeRowHandle>(null);
  const enterRow = useCallback(() => {
    onActivity?.();
    row.current?.enter();
  }, [onActivity]);

  const inFocus = shown?.[Math.min(focusIndex, count - 1)];
  // What is paused under a preview, with its season where the row may be
  // showing another.
  const pausedUnderPreview = useMemo(() => {
    const playing = episodes.find(
      (episode) => episode.episodeNumber === playingEpisodeNumber,
    );
    return playing
      ? pausedLine(playing, hasSeasons ? seasonNumber : null)
      : null;
  }, [episodes, playingEpisodeNumber, hasSeasons, seasonNumber]);
  const season = seasonLabel(shownSeason);
  const length = inFocus ? formatEpisodeLength(inFocus.duration) : null;
  const action = inFocus
    ? episodeActionLabel({
        playing:
          showsPlayingSeason && inFocus.episodeNumber === playingEpisodeNumber,
        watchHistory: inFocus.watchHistory,
        durationMs: inFocus.duration,
      })
    : null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={handleBack}>
      <TVFocusGuideView
        trapFocusUp
        trapFocusDown
        trapFocusLeft
        trapFocusRight
        style={styles.window}
      >
        {/* The preview's stage, behind the band. It takes no focus. */}
        {previewPlayer && previewsOn ? (
          <EpisodePreviewStage
            episode={!onSeasons && inFocus ? inFocus : null}
            seasonNumber={shownSeason}
            onPlayingCard={
              showsPlayingSeason &&
              inFocus?.episodeNumber === playingEpisodeNumber
            }
            episodePlayer={previewPlayer}
            pausedLine={pausedUnderPreview}
            leaving={leaving}
            onHold={onPreviewHold}
          />
        ) : null}
        <View style={styles.band} testID="episode-overlay">
          <View style={styles.meta}>
            <View style={styles.line}>
              {/* About the card in focus, and what the remote does here. */}
              <Animated.View
                style={[styles.about, { opacity: aboutOpacity }]}
                testID="episode-overlay-about"
              >
                {season ? (
                  <>
                    {hasSeasons ? (
                      <Ionicons
                        name="chevron-up"
                        size={15}
                        color={PANEL_COLORS.textSecondary}
                        style={styles.seasonsMark}
                        testID="episode-overlay-seasons-mark"
                      />
                    ) : null}
                    <Text
                      style={styles.season}
                      numberOfLines={1}
                      testID="episode-overlay-season"
                    >
                      {season}
                    </Text>
                    <View style={styles.divider} />
                  </>
                ) : null}
                {inFocus ? (
                  <>
                    <Text
                      style={styles.heading}
                      numberOfLines={1}
                      testID="episode-overlay-heading"
                    >
                      {episodeHeading(inFocus)}
                    </Text>
                    {length ? (
                      <Text style={styles.length}>{length}</Text>
                    ) : null}
                    {isHdrEpisode(inFocus.hdr) ? (
                      <View style={styles.badge}>
                        <Text style={styles.badgeText}>HDR</Text>
                      </View>
                    ) : null}
                    <View style={styles.spacer} />
                    <View style={styles.hint}>
                      <View style={styles.okKey}>
                        <Text style={styles.okKeyText}>OK</Text>
                      </View>
                      <Text
                        style={styles.hintText}
                        testID="episode-overlay-action"
                      >
                        {action}
                      </Text>
                    </View>
                  </>
                ) : null}
              </Animated.View>

              {hasSeasons && shownSeason != null ? (
                <SeasonStrip
                  seasons={tabs}
                  shownSeason={shownSeason}
                  playingSeason={seasonNumber}
                  shown={seasonsShown}
                  visible={onSeasons}
                  onFocusSeason={handleSeasonFocus}
                  onEnter={enterRow}
                />
              ) : null}
            </View>
            <View style={styles.hint}>
              <Ionicons
                name="arrow-undo"
                size={16}
                color={PANEL_COLORS.textSecondary}
              />
              <Text style={styles.hintText}>Back</Text>
            </View>
          </View>

          {shown && count > 0 ? (
            <EpisodeRow
              // A season that replaces another starts from its own card.
              key={`season-${shownSeason}`}
              ref={row}
              episodes={shown}
              entryIndex={focusIndex}
              playingEpisodeNumber={
                showsPlayingSeason ? playingEpisodeNumber : null
              }
              playingPercent={showsPlayingSeason ? playingPercent : null}
              takeFocus={focusPending}
              focusOnCards={!onSeasons}
              viewport={viewport}
              onFocusCard={handleCardFocus}
              onPressCard={handleCardPress}
            />
          ) : (
            <View style={styles.rowPlace} testID="episode-overlay-no-row">
              {shownSeason != null && (other.failed || shown) ? (
                <Text
                  style={styles.unavailable}
                  testID="episode-overlay-unavailable"
                >
                  {seasonUnavailableLine(
                    shownSeason,
                    other.failed ? "failed" : "empty",
                  )}
                </Text>
              ) : (
                <View style={styles.loading} testID="episode-overlay-loading">
                  {LOADING_CARDS.map((card) => (
                    <View key={card} style={styles.loadingCard} />
                  ))}
                </View>
              )}
            </View>
          )}
        </View>
      </TVFocusGuideView>
    </Modal>
  );
};

/**
 * Mounted only while open, so every opening starts from the card it was
 * asked for with nothing left over from the last.
 */
const EpisodeOverlay = memo((props: EpisodeOverlayProps) => {
  if (!props.open || props.episodes.length === 0) return null;
  return <OpenOverlay {...props} />;
});
EpisodeOverlay.displayName = "EpisodeOverlay";

const DIVIDER_COLOR = "rgba(255, 255, 255, 0.45)";
const LOADING_CARD_COLOR = "rgba(28, 30, 34, 0.7)";

const TEXT_SHADOW = {
  textShadowColor: "rgba(0, 0, 0, 0.8)",
  textShadowOffset: { width: 1, height: 1 },
  textShadowRadius: 3,
} as const;

const styles = StyleSheet.create({
  about: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
  },
  badge: {
    borderColor: PANEL_COLORS.badgeBorder,
    borderRadius: 4,
    borderWidth: 1,
    marginLeft: 10,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  badgeText: {
    color: PANEL_COLORS.text,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  band: {
    height: EPISODE_OVERLAY_HEIGHT,
    paddingBottom: EPISODE_BAND_BOTTOM,
    paddingTop: EPISODE_BAND_TOP,
  },
  divider: {
    backgroundColor: DIVIDER_COLOR,
    height: 18,
    marginHorizontal: 12,
    width: 1,
  },
  heading: {
    color: PANEL_COLORS.text,
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "700",
    ...TEXT_SHADOW,
  },
  hint: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    marginLeft: 18,
  },
  hintText: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    ...TEXT_SHADOW,
  },
  length: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    marginLeft: 12,
    ...TEXT_SHADOW,
  },
  // The line above the row, less the Back hint: what is about the card in
  // focus, with the seasons over it.
  line: {
    flex: 1,
    height: EPISODE_META_HEIGHT,
  },
  loading: {
    flexDirection: "row",
    gap: EPISODE_CARD_GAP,
  },
  loadingCard: {
    backgroundColor: LOADING_CARD_COLOR,
    borderRadius: 8,
    height: EPISODE_CARD_HEIGHT,
    width: EPISODE_CARD_WIDTH,
  },
  meta: {
    alignItems: "center",
    flexDirection: "row",
    height: EPISODE_META_HEIGHT,
    marginBottom: EPISODE_META_GAP,
    paddingHorizontal: EPISODE_ROW_PADDING,
  },
  okKey: {
    borderColor: PANEL_COLORS.textSecondary,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  okKeyText: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 10,
    fontWeight: "700",
  },
  rowPlace: {
    height: EPISODE_ROW_HEIGHT,
    overflow: "hidden",
    paddingHorizontal: EPISODE_ROW_PADDING,
  },
  season: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 16,
    fontWeight: "600",
    ...TEXT_SHADOW,
  },
  seasonsMark: {
    marginRight: 4,
  },
  spacer: {
    flex: 1,
  },
  unavailable: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 16,
    lineHeight: EPISODE_CARD_HEIGHT,
    ...TEXT_SHADOW,
  },
  window: {
    flex: 1,
    justifyContent: "flex-end",
  },
});

export default EpisodeOverlay;
