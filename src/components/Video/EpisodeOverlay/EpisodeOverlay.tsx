// src/components/Video/EpisodeOverlay/EpisodeOverlay.tsx
//
// The TV player's episode overlay: a band along the bottom of the picture
// with the season's episodes as a row of cards, opened from the Episodes
// button under the seek bar. The controls make way for it; the title stays
// at the top, and the picture stays clear between the two.
//
// How the remote moves through it:
//
// - It opens with the focus on the episode that is playing, or on the card
//   the focus was last on while that same episode plays.
// - LEFT and RIGHT move along the row, and the row moves under the focus
//   (episodeRowOffset). The line above the row is about the card in focus.
// - OK plays the episode in focus; on the one that is playing it only
//   closes the overlay. BACK closes it and the controls return.
//
// Like the settings panel it is a window of its own, and all of that is
// the platform's own focus search: nothing here listens for key presses.
// The entry card asks for the focus as it is created. Nothing else in the
// new window has it, so that is the only focus event (see the note at the
// top of PlayerSettingsPanel on why that matters on Android).
//
// Which card shows the focus is kept here, from the cards' focus events,
// and not read from each card: a card told late that it lost the focus
// cannot then draw the row with no focus, or with two.
//
// The row is not a scroll view. A scroll view moves by itself to show the
// card that takes the focus, and on Android, when the next card is not yet
// near, it scrolls in place of moving the focus. Moved from here as well,
// the row was pulled two ways: with the remote's key held it dropped
// presses and could stop short of the last card. So the row is one wide
// view, moved under the focus by this component alone, and the platform's
// focus search still finds the card beside the one in focus wherever the
// row stands.
//
// The gradient the band is read against is not drawn here. It is the
// player's, under the captions (PlayerScrim, mode `episodes`).
import { Ionicons } from "@expo/vector-icons";
import { memo, useCallback, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Modal,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
  useWindowDimensions,
} from "react-native";

import { PANEL_COLORS } from "../PlayerPanel/PanelRow";

import EpisodeCard from "./EpisodeCard";

import type { TVDeviceEpisode } from "@/src/data/types/content.types";
import {
  EPISODE_BAND_BOTTOM,
  EPISODE_BAND_TOP,
  EPISODE_CARD_GAP,
  EPISODE_CARD_HEIGHT,
  EPISODE_META_GAP,
  EPISODE_META_HEIGHT,
  EPISODE_OVERLAY_HEIGHT,
  EPISODE_ROW_PADDING,
  EPISODE_TITLE_GAP,
  EPISODE_TITLE_HEIGHT,
  episodeActionLabel,
  episodeEntryIndex,
  episodeHeading,
  episodePictureLoaded,
  episodeRowEntryOffset,
  episodeRowOffset,
  episodeRowWidth,
  formatEpisodeLength,
  isHdrEpisode,
  seasonLabel,
} from "@/src/utils/episodeOverlay";

/** How long the row takes to move under the focus. */
export const EPISODE_ROW_MOVE_MS = 220;

export interface EpisodeOverlayProps {
  open: boolean;
  /** The episodes of the season that is playing. */
  episodes: TVDeviceEpisode[];
  /** The episode the player is on. */
  playingEpisodeNumber: number;
  /** The player's position in it, 0 to 100. Null while not known. */
  playingPercent?: number | null;
  /** The season the episodes belong to. */
  seasonNumber?: number | null;
  /** The card the focus was on when the overlay last closed. */
  lastFocusedEpisodeNumber?: number | null;
  /** OK on a card. The player decides what choosing it does. */
  onSelect: (episode: TVDeviceEpisode) => void;
  onClose: () => void;
  /** The focus moved to a card. */
  onFocusEpisode?: (episode: TVDeviceEpisode) => void;
  /** The viewer did something in the overlay. */
  onActivity?: () => void;
}

const OpenOverlay = ({
  episodes,
  playingEpisodeNumber,
  playingPercent = null,
  seasonNumber = null,
  lastFocusedEpisodeNumber = null,
  onSelect,
  onClose,
  onFocusEpisode,
  onActivity,
}: EpisodeOverlayProps) => {
  const { width: viewport } = useWindowDimensions();
  const count = episodes.length;

  // The card the overlay opens on, and where the row stands for it. Both
  // are settled once: what plays can change while the overlay is open.
  const [entryIndex] = useState(() =>
    episodeEntryIndex(episodes, playingEpisodeNumber, lastFocusedEpisodeNumber),
  );
  const [entryOffset] = useState(() =>
    episodeRowEntryOffset(entryIndex, count, viewport),
  );

  const [focusIndex, setFocusIndex] = useState(entryIndex);
  // Until a card has the focus, the entry card asks for it as it is drawn.
  const [focusPending, setFocusPending] = useState(true);

  // Where the row was last sent, not where it has got to: the next move is
  // worked out from where it is going.
  const rowOffset = useRef(entryOffset);
  const rowShift = useRef(new Animated.Value(-entryOffset)).current;

  const episodesRef = useRef(episodes);
  episodesRef.current = episodes;

  const handleCardFocus = useCallback(
    (index: number) => {
      setFocusPending(false);
      setFocusIndex(index);
      onActivity?.();
      const episode = episodesRef.current[index];
      if (episode) onFocusEpisode?.(episode);

      const next = episodeRowOffset({
        index,
        offset: rowOffset.current,
        count: episodesRef.current.length,
        viewport,
      });
      if (next !== rowOffset.current) {
        rowOffset.current = next;
        Animated.timing(rowShift, {
          toValue: -next,
          duration: EPISODE_ROW_MOVE_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      }
    },
    [viewport, rowShift, onActivity, onFocusEpisode],
  );

  const handleCardPress = useCallback(
    (index: number) => {
      onActivity?.();
      const episode = episodesRef.current[index];
      if (episode) onSelect(episode);
    },
    [onActivity, onSelect],
  );

  const inFocus = episodes[Math.min(focusIndex, count - 1)];
  if (!inFocus) return null;

  const season = seasonLabel(seasonNumber);
  const length = formatEpisodeLength(inFocus.duration);
  const action = episodeActionLabel({
    playing: inFocus.episodeNumber === playingEpisodeNumber,
    watchHistory: inFocus.watchHistory,
    durationMs: inFocus.duration,
  });

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <TVFocusGuideView
        trapFocusUp
        trapFocusDown
        trapFocusLeft
        trapFocusRight
        style={styles.window}
      >
        <View style={styles.band} testID="episode-overlay">
          {/* About the card in focus, and what the remote does here. */}
          <View style={styles.meta}>
            {season ? (
              <>
                <Text style={styles.season} numberOfLines={1}>
                  {season}
                </Text>
                <View style={styles.divider} />
              </>
            ) : null}
            <Text
              style={styles.heading}
              numberOfLines={1}
              testID="episode-overlay-heading"
            >
              {episodeHeading(inFocus)}
            </Text>
            {length ? <Text style={styles.length}>{length}</Text> : null}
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
              <Text style={styles.hintText} testID="episode-overlay-action">
                {action}
              </Text>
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

          <View style={styles.row}>
            <Animated.View
              style={[
                styles.cards,
                {
                  width: episodeRowWidth(count),
                  transform: [{ translateX: rowShift }],
                },
              ]}
              testID="episode-overlay-row"
            >
              {episodes.map((episode, index) => {
                const playing = episode.episodeNumber === playingEpisodeNumber;
                return (
                  <EpisodeCard
                    key={`episode-${episode.episodeNumber}-${index}`}
                    episode={episode}
                    index={index}
                    focused={index === focusIndex}
                    playing={playing}
                    playingPercent={playing ? playingPercent : null}
                    takeFocus={focusPending && index === entryIndex}
                    pictureLoaded={episodePictureLoaded(index, focusIndex)}
                    onFocus={handleCardFocus}
                    onPress={handleCardPress}
                  />
                );
              })}
            </Animated.View>
          </View>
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

const TEXT_SHADOW = {
  textShadowColor: "rgba(0, 0, 0, 0.8)",
  textShadowOffset: { width: 1, height: 1 },
  textShadowRadius: 3,
} as const;

const styles = StyleSheet.create({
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
  cards: {
    flexDirection: "row",
    gap: EPISODE_CARD_GAP,
    paddingHorizontal: EPISODE_ROW_PADDING,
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
  row: {
    height: EPISODE_CARD_HEIGHT + EPISODE_TITLE_GAP + EPISODE_TITLE_HEIGHT,
    overflow: "hidden",
  },
  season: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 16,
    fontWeight: "600",
    ...TEXT_SHADOW,
  },
  spacer: {
    flex: 1,
  },
  window: {
    flex: 1,
    justifyContent: "flex-end",
  },
});

export default EpisodeOverlay;
