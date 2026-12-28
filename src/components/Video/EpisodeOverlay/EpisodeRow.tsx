// src/components/Video/EpisodeOverlay/EpisodeRow.tsx
//
// One season's episodes in the TV player's episode overlay: a row of cards
// that moves under the focus.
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
// Which card shows the focus is kept here, from the cards' focus events,
// and not read from each card: a card told late that it lost the focus
// cannot then draw the row with no focus, or with two.
//
// A row belongs to one season: the overlay draws another row for another
// season, which starts from its own entry card.
import {
  forwardRef,
  memo,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  TVFocusGuideView,
  View,
} from "react-native";

import EpisodeCard from "./EpisodeCard";

import type { TVDeviceEpisode } from "@/src/data/types/content.types";
import {
  EPISODE_CARD_GAP,
  EPISODE_CARD_HEIGHT,
  EPISODE_ROW_PADDING,
  EPISODE_TITLE_GAP,
  EPISODE_TITLE_HEIGHT,
  episodePictureLoaded,
  episodeRowEntryOffset,
  episodeRowOffset,
  episodeRowWidth,
} from "@/src/utils/episodeOverlay";

/** How long the row takes to move under the focus. */
export const EPISODE_ROW_MOVE_MS = 220;

export interface EpisodeRowHandle {
  /** Put the focus on the row's card: the one it was last on. */
  enter: () => void;
}

interface EpisodeRowProps {
  episodes: TVDeviceEpisode[];
  /** The card the row opens on. Read once, as the row is first drawn. */
  entryIndex: number;
  /** The episode the player is on, when it is one of this row's. */
  playingEpisodeNumber: number | null;
  /** The player's position in it, 0 to 100. */
  playingPercent: number | null;
  /** The entry card asks for the focus as it is drawn. */
  takeFocus: boolean;
  /** The focus is on one of the cards, and not on a season's tab. */
  focusOnCards: boolean;
  /** The width of the picture. */
  viewport: number;
  onFocusCard: (index: number) => void;
  onPressCard: (index: number) => void;
}

const EpisodeRow = memo(
  forwardRef<EpisodeRowHandle, EpisodeRowProps>(
    (
      {
        episodes,
        entryIndex,
        playingEpisodeNumber,
        playingPercent,
        takeFocus,
        focusOnCards,
        viewport,
        onFocusCard,
        onPressCard,
      },
      ref,
    ) => {
      const count = episodes.length;

      // The card the row opens on, and where the row stands for it. Both
      // are settled once: what plays can change while the row is drawn.
      const [entry] = useState(entryIndex);
      const [entryOffset] = useState(() =>
        episodeRowEntryOffset(entry, count, viewport),
      );

      const [focusIndex, setFocusIndex] = useState(entry);
      const focusIndexRef = useRef(focusIndex);
      focusIndexRef.current = focusIndex;

      // Where the row was last sent, not where it has got to: the next
      // move is worked out from where it is going.
      const rowOffset = useRef(entryOffset);
      const rowShift = useRef(new Animated.Value(-entryOffset)).current;

      const countRef = useRef(count);
      countRef.current = count;

      // The card the focus goes to when it comes into the row from a
      // season's tab: the one it was last on, and the entry card before
      // any. Left to itself the platform picks the card under the tab.
      const nodes = useRef(new Map<number, View>()).current;
      const [target, setTarget] = useState<View | null>(null);
      const handleNode = useCallback(
        (index: number, node: View | null) => {
          if (node) nodes.set(index, node);
          else nodes.delete(index);
          if (index === focusIndexRef.current) setTarget(node);
        },
        [nodes],
      );
      const destinations = useMemo(
        () => (target ? [target] : undefined),
        [target],
      );
      useImperativeHandle(
        ref,
        () => ({ enter: () => target?.requestTVFocus() }),
        [target],
      );

      const handleCardFocus = useCallback(
        (index: number) => {
          setFocusIndex(index);
          setTarget(nodes.get(index) ?? null);
          onFocusCard(index);

          const next = episodeRowOffset({
            index,
            offset: rowOffset.current,
            count: countRef.current,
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
        [viewport, rowShift, nodes, onFocusCard],
      );

      return (
        <TVFocusGuideView
          autoFocus
          destinations={destinations}
          style={styles.row}
        >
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
                  focused={focusOnCards && index === focusIndex}
                  playing={playing}
                  playingPercent={playing ? playingPercent : null}
                  takeFocus={takeFocus && index === entry}
                  pictureLoaded={episodePictureLoaded(index, focusIndex)}
                  onFocus={handleCardFocus}
                  onPress={onPressCard}
                  onNode={handleNode}
                />
              );
            })}
          </Animated.View>
        </TVFocusGuideView>
      );
    },
  ),
);
EpisodeRow.displayName = "EpisodeRow";

export default EpisodeRow;

/** The room a row takes, and whatever is drawn in a row's place. */
export const EPISODE_ROW_HEIGHT =
  EPISODE_CARD_HEIGHT + EPISODE_TITLE_GAP + EPISODE_TITLE_HEIGHT;

const styles = StyleSheet.create({
  cards: {
    flexDirection: "row",
    gap: EPISODE_CARD_GAP,
    paddingHorizontal: EPISODE_ROW_PADDING,
  },
  row: {
    height: EPISODE_ROW_HEIGHT,
    overflow: "hidden",
  },
});
