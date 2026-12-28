// src/components/Video/EpisodeOverlay/EpisodeCard.tsx
//
// One episode of the TV player's episode overlay: its picture, with what is
// known about it drawn on the picture (it is playing, how far the viewer
// got, or that it was finished), and its number and name underneath.
//
// The card in focus is ringed in white and nothing changes size: the row
// keeps still while the focus moves along it.
import { Ionicons } from "@expo/vector-icons";
import { memo, useCallback } from "react";
import { PixelRatio, Pressable, StyleSheet, Text, View } from "react-native";

import { PANEL_COLORS } from "../PlayerPanel/PanelRow";

import OptimizedImage from "@/src/components/common/OptimizedImage";
import type { TVDeviceEpisode } from "@/src/data/types/content.types";
import {
  EPISODE_CARD_HEIGHT,
  EPISODE_CARD_WIDTH,
  EPISODE_TITLE_GAP,
  EPISODE_TITLE_HEIGHT,
  episodeCardName,
  episodeCardProgress,
} from "@/src/utils/episodeOverlay";
import { isWatchCompleted } from "@/src/utils/watchProgress";

// Width asked of the image optimizer: the card's physical pixels, which the
// optimizer rounds up to its next step (640 on a 1080p TV). That is the copy
// the details page's episode list asks for, so it is usually on disk
// already, and decoded down to the card it stays sharp.
const PICTURE_REQUEST_WIDTH =
  PixelRatio.getPixelSizeForLayoutSize(EPISODE_CARD_WIDTH);

// The marks are drawn on any picture at all, so none of them leans on the
// picture for its contrast: each sits on the same dark plate. The progress
// bar most of all. A blue bar on a see-through track was lost on water and
// sky, and its unwatched part on snow, where it read as a short dash with
// nothing to measure it against. Now the watched part is white and the rest
// a dim grey, both on the plate.
const CARD_COLORS = {
  blank: "#1c1e22",
  mark: "rgba(16, 17, 20, 0.82)",
  progress: "#FFFFFF",
  progressPlate: "rgba(16, 17, 20, 0.88)",
  progressRest: "rgba(255, 255, 255, 0.3)",
} as const;

// The bar itself, and the plate's edge around it.
const PROGRESS_HEIGHT = 4;
const PROGRESS_PLATE = 2;

export interface EpisodeCardProps {
  episode: TVDeviceEpisode;
  index: number;
  /** The remote's focus is on this card. */
  focused: boolean;
  /** This is the episode the player is on. */
  playing: boolean;
  /** The player's position in the playing episode, 0 to 100. */
  playingPercent?: number | null;
  /** Take the focus as the card is drawn: the overlay has just opened. */
  takeFocus: boolean;
  /** Near enough to the focus to have its picture loaded. */
  pictureLoaded: boolean;
  onFocus: (index: number) => void;
  onPress: (index: number) => void;
  /** The card's view, for the row to send the focus to. */
  onNode?: (index: number, node: View | null) => void;
}

const EpisodeCard = memo(
  ({
    episode,
    index,
    focused,
    playing,
    playingPercent = null,
    takeFocus,
    pictureLoaded,
    onFocus,
    onPress,
    onNode,
  }: EpisodeCardProps) => {
    const ref = useCallback(
      (node: View | null) => onNode?.(index, node),
      [onNode, index],
    );
    const name = episodeCardName(episode);
    const finished =
      !playing && isWatchCompleted(episode.watchHistory, episode.duration);
    const progress = episodeCardProgress({
      watchHistory: episode.watchHistory,
      durationMs: episode.duration,
      playing,
      playingPercent,
    });

    return (
      <Pressable
        ref={ref}
        style={styles.card}
        onFocus={() => onFocus(index)}
        onPress={() => onPress(index)}
        focusable
        isTVSelectable
        hasTVPreferredFocus={takeFocus}
        accessibilityRole="button"
        accessibilityLabel={`${name}${playing ? ", playing" : finished ? ", watched" : ""}`}
        accessibilityState={{ selected: playing }}
        testID={`episode-card-${episode.episodeNumber}`}
      >
        <View style={styles.picture}>
          {pictureLoaded && episode.thumbnail ? (
            <OptimizedImage
              source={episode.thumbnail}
              placeholder={
                episode.thumbnailBlurhash
                  ? {
                      uri: `data:image/png;base64,${episode.thumbnailBlurhash}`,
                    }
                  : undefined
              }
              style={styles.fill}
              contentFit="cover"
              placeholderContentFit="cover"
              width={PICTURE_REQUEST_WIDTH}
            />
          ) : (
            <View style={[styles.fill, styles.blank]}>
              <Text style={styles.blankNumber}>{episode.episodeNumber}</Text>
            </View>
          )}

          {playing ? (
            <View style={styles.playing} testID="episode-card-playing">
              <Ionicons
                name="stats-chart"
                size={11}
                color={PANEL_COLORS.applied}
              />
              <Text style={styles.playingText}>Playing</Text>
            </View>
          ) : null}

          {finished ? (
            <View style={styles.finished} testID="episode-card-watched">
              <Ionicons name="checkmark" size={14} color={PANEL_COLORS.text} />
            </View>
          ) : null}

          {progress !== null ? (
            <View style={styles.progress} testID="episode-card-progress">
              <View style={styles.progressRest}>
                <View
                  style={[styles.progressDone, { width: `${progress}%` }]}
                  testID="episode-card-progress-done"
                />
              </View>
            </View>
          ) : null}

          {/* Over the picture, not around it: the card does not grow. */}
          <View
            style={[styles.fill, styles.ring, focused && styles.ringFocused]}
            testID={focused ? "episode-card-focus" : undefined}
          />
        </View>
        <Text
          style={[styles.name, focused && styles.nameFocused]}
          numberOfLines={1}
        >
          {name}
        </Text>
      </Pressable>
    );
  },
);
EpisodeCard.displayName = "EpisodeCard";

const styles = StyleSheet.create({
  blank: {
    alignItems: "center",
    backgroundColor: CARD_COLORS.blank,
    justifyContent: "center",
  },
  blankNumber: {
    color: PANEL_COLORS.textDisabled,
    fontSize: 28,
    fontWeight: "700",
  },
  card: {
    width: EPISODE_CARD_WIDTH,
  },
  fill: {
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  finished: {
    alignItems: "center",
    backgroundColor: CARD_COLORS.mark,
    borderRadius: 11,
    height: 22,
    justifyContent: "center",
    position: "absolute",
    right: 8,
    top: 8,
    width: 22,
  },
  name: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 14,
    height: EPISODE_TITLE_HEIGHT,
    lineHeight: EPISODE_TITLE_HEIGHT,
    marginTop: EPISODE_TITLE_GAP,
  },
  nameFocused: {
    color: PANEL_COLORS.text,
    fontWeight: "700",
  },
  picture: {
    backgroundColor: CARD_COLORS.blank,
    borderRadius: 8,
    height: EPISODE_CARD_HEIGHT,
    overflow: "hidden",
    width: EPISODE_CARD_WIDTH,
  },
  playing: {
    alignItems: "center",
    backgroundColor: CARD_COLORS.mark,
    borderRadius: 6,
    flexDirection: "row",
    gap: 5,
    left: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    position: "absolute",
    top: 8,
  },
  playingText: {
    color: PANEL_COLORS.text,
    fontSize: 11,
    fontWeight: "700",
  },
  // Set in from the edges, as the marks above are: the ring of the card in
  // focus is drawn over the picture's edge and would cover a bar on it.
  progress: {
    backgroundColor: CARD_COLORS.progressPlate,
    borderRadius: PROGRESS_PLATE + PROGRESS_HEIGHT / 2,
    bottom: 8,
    left: 8,
    padding: PROGRESS_PLATE,
    position: "absolute",
    right: 8,
  },
  progressDone: {
    backgroundColor: CARD_COLORS.progress,
    borderRadius: PROGRESS_HEIGHT / 2,
    height: PROGRESS_HEIGHT,
  },
  progressRest: {
    backgroundColor: CARD_COLORS.progressRest,
    borderRadius: PROGRESS_HEIGHT / 2,
    height: PROGRESS_HEIGHT,
    overflow: "hidden",
  },
  ring: {
    borderColor: PANEL_COLORS.transparent,
    borderRadius: 8,
    borderWidth: 3,
  },
  ringFocused: {
    borderColor: PANEL_COLORS.focus,
  },
});

export default EpisodeCard;
