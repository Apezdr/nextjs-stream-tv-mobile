// src/components/Video/EpisodeOverlay/SeasonStrip.tsx
//
// The seasons of a show, as tabs on the line above the episode overlay's
// row of cards: "Season 1  Season 2  Specials".
//
// The line is about whatever has the focus. While that is a card, the line
// is about the episode and the tabs are not drawn; UP from the cards puts
// the focus on the tab of the season that is showing, and the tabs take the
// line. A season shows when its tab takes the focus, as a tab of the
// settings panel does: LEFT and RIGHT are the seasons, DOWN its episodes.
//
// The tabs are always there to take the focus, drawn or not: what fades is
// what is inside each one. Nothing is created under the focus that way,
// and a tab that cannot be seen can still be found by the platform's focus
// search (a view that is itself transparent cannot, on tvOS).
//
// Like the row of cards, the strip is one wide view moved under the focus
// from here, not a scroll view (see EpisodeOverlay).
import { Ionicons } from "@expo/vector-icons";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
} from "react-native";

import { PANEL_COLORS } from "../PlayerPanel/PanelRow";

import {
  EPISODE_META_HEIGHT,
  SEASON_TAB_GAP,
  SEASON_TAB_WIDTH,
  seasonLabel,
  seasonStripOffset,
  seasonStripWidth,
} from "@/src/utils/episodeOverlay";

/** How long the strip takes to move under the focus. */
export const SEASON_STRIP_MOVE_MS = 180;

interface SeasonStripProps {
  seasons: readonly number[];
  /** The season whose episodes the row is showing. */
  shownSeason: number;
  /** The season of the episode that is playing. */
  playingSeason: number | null;
  /** 1 while a tab has the focus and the strip is drawn, 0 otherwise. */
  shown: Animated.Value;
  /** The strip is drawn: a tab has the focus. */
  visible: boolean;
  /** A season's tab took the focus. */
  onFocusSeason: (season: number) => void;
  /** OK on a tab: go into its episodes, as DOWN does. */
  onEnter: () => void;
}

const SeasonTab = memo(
  ({
    season,
    index,
    playing,
    shown,
    onFocus,
    onPress,
    onNode,
  }: {
    season: number;
    index: number;
    playing: boolean;
    shown: Animated.Value;
    onFocus: (season: number, index: number) => void;
    onPress: () => void;
    onNode: (season: number, node: View | null) => void;
  }) => {
    const label = seasonLabel(season) ?? `Season ${season}`;
    const ref = useCallback(
      (node: View | null) => onNode(season, node),
      [onNode, season],
    );
    return (
      <Pressable
        ref={ref}
        style={({ focused }) => [styles.tab, focused && styles.tabFocused]}
        onFocus={() => onFocus(season, index)}
        onPress={onPress}
        focusable
        isTVSelectable
        accessibilityRole="tab"
        accessibilityLabel={playing ? `${label}, playing` : label}
        testID={`season-tab-${season}`}
      >
        {({ focused }) => (
          <Animated.View style={[styles.tabContent, { opacity: shown }]}>
            {playing ? (
              <Ionicons
                name="stats-chart"
                size={11}
                color={
                  focused ? PANEL_COLORS.appliedOnFocus : PANEL_COLORS.applied
                }
                testID="season-tab-playing"
              />
            ) : null}
            <Text
              style={[styles.label, focused && styles.labelFocused]}
              numberOfLines={1}
            >
              {label}
            </Text>
          </Animated.View>
        )}
      </Pressable>
    );
  },
);
SeasonTab.displayName = "SeasonTab";

const SeasonStrip = memo(
  ({
    seasons,
    shownSeason,
    playingSeason,
    shown,
    visible,
    onFocusSeason,
    onEnter,
  }: SeasonStripProps) => {
    const count = seasons.length;

    // The room the tabs have, once it is known. Until then the strip is as
    // it was laid out: nothing is moved for a width that is a guess.
    const [viewport, setViewport] = useState(0);
    const viewportRef = useRef(viewport);
    viewportRef.current = viewport;
    const handleLayout = useCallback((event: LayoutChangeEvent) => {
      setViewport(Math.round(event.nativeEvent.layout.width));
    }, []);

    // Where the strip was last sent, as the row of cards keeps it.
    const stripOffset = useRef(0);
    const stripShift = useRef(new Animated.Value(0)).current;
    const visibleRef = useRef(visible);
    visibleRef.current = visible;

    const moveTo = useCallback(
      (index: number, animated: boolean) => {
        if (viewportRef.current <= 0) return;
        const next = seasonStripOffset({
          index,
          offset: stripOffset.current,
          count,
          viewport: viewportRef.current,
        });
        if (next === stripOffset.current) return;
        stripOffset.current = next;
        if (!animated) {
          stripShift.stopAnimation();
          stripShift.setValue(-next);
          return;
        }
        Animated.timing(stripShift, {
          toValue: -next,
          duration: SEASON_STRIP_MOVE_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
      [count, stripShift],
    );

    // While the strip is not drawn it stands where the season that is
    // showing has its tab in view, so it is not seen to move as it appears.
    const shownIndex = seasons.indexOf(shownSeason);
    useEffect(() => {
      if (!visibleRef.current && shownIndex >= 0) moveTo(shownIndex, false);
    }, [shownIndex, viewport, moveTo]);

    const handleFocus = useCallback(
      (season: number, index: number) => {
        // The first tab to take the focus is the one in view already.
        moveTo(index, visibleRef.current);
        onFocusSeason(season);
      },
      [moveTo, onFocusSeason],
    );

    // Coming up from the cards, the tab of the season that is showing takes
    // the focus, whichever tab is nearest: any other would change the
    // season. Kept in state, not a ref: the guide needs the node as it is
    // drawn.
    const [nodes, setNodes] = useState<Record<number, View | null>>({});
    const setNode = useCallback((season: number, node: View | null) => {
      setNodes((current) =>
        current[season] === node ? current : { ...current, [season]: node },
      );
    }, []);
    const shownNode = nodes[shownSeason] ?? null;
    const destinations = useMemo(
      () => (shownNode ? [shownNode] : undefined),
      [shownNode],
    );

    return (
      <View style={styles.viewport} onLayout={handleLayout}>
        <TVFocusGuideView
          autoFocus
          destinations={destinations}
          style={styles.guide}
        >
          <Animated.View
            style={[
              styles.tabs,
              {
                width: seasonStripWidth(count),
                transform: [{ translateX: stripShift }],
              },
            ]}
            testID="season-strip"
          >
            {seasons.map((season, index) => (
              <SeasonTab
                key={`season-${season}`}
                season={season}
                index={index}
                playing={season === playingSeason}
                shown={shown}
                onFocus={handleFocus}
                onPress={onEnter}
                onNode={setNode}
              />
            ))}
          </Animated.View>
        </TVFocusGuideView>
      </View>
    );
  },
);
SeasonStrip.displayName = "SeasonStrip";

export default SeasonStrip;

const TEXT_SHADOW = {
  textShadowColor: "rgba(0, 0, 0, 0.8)",
  textShadowOffset: { width: 1, height: 1 },
  textShadowRadius: 3,
} as const;

const styles = StyleSheet.create({
  guide: {
    height: EPISODE_META_HEIGHT,
  },
  label: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 15,
    fontWeight: "600",
    ...TEXT_SHADOW,
  },
  labelFocused: {
    color: PANEL_COLORS.onFocus,
    textShadowColor: PANEL_COLORS.transparent,
  },
  tab: {
    borderRadius: 6,
    height: EPISODE_META_HEIGHT,
    width: SEASON_TAB_WIDTH,
  },
  tabContent: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: 5,
    justifyContent: "center",
  },
  tabFocused: {
    backgroundColor: PANEL_COLORS.focus,
  },
  tabs: {
    flexDirection: "row",
    gap: SEASON_TAB_GAP,
    height: EPISODE_META_HEIGHT,
  },
  viewport: {
    bottom: 0,
    left: 0,
    overflow: "hidden",
    position: "absolute",
    right: 0,
    top: 0,
  },
});
