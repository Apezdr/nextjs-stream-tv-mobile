// src/components/TV/Cast/TVCastTabStrip.tsx
//
// "Guest stars · 21 | Series cast · 183": the groups of an episode's cast
// as tabs over one grid, as the website's episode page has them.
//
// The focus is the platform's own, as in the player's settings panel: a
// group shows when its header takes the focus, so LEFT and RIGHT switch
// groups and DOWN goes into the faces. Coming back up from the faces, the
// header of the open group takes the focus, whichever header is nearest:
// any other would change the group.
import { memo, useCallback, useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
} from "react-native";

import { CAST_COLORS } from "./TVCastGrid";

import { CastGroup, CastGroupId } from "@/src/utils/cast";

interface TVCastTabStripProps {
  groups: readonly CastGroup[];
  activeId: CastGroupId;
  onActivate: (id: CastGroupId) => void;
  /** OK on a header: go into its faces, as DOWN does. */
  onEnter?: () => void;
  /** The open group's header takes the focus as the strip is drawn. */
  autoFocus?: boolean;
}

type TabNodes = Partial<Record<CastGroupId, View | null>>;

const Tab = memo(
  ({
    group,
    active,
    preferred,
    onActivate,
    onEnter,
    onNode,
  }: {
    group: CastGroup;
    active: boolean;
    preferred: boolean;
    onActivate: (id: CastGroupId) => void;
    onEnter?: () => void;
    onNode: (id: CastGroupId, node: View | null) => void;
  }) => {
    const { id } = group;
    const ref = useCallback(
      (node: View | null) => onNode(id, node),
      [onNode, id],
    );
    return (
      <Pressable
        ref={ref}
        style={({ focused }) => [styles.tab, focused && styles.tabFocused]}
        onFocus={() => onActivate(id)}
        onPress={onEnter}
        focusable
        isTVSelectable
        hasTVPreferredFocus={preferred}
        accessibilityRole="tab"
        accessibilityLabel={`${group.label}, ${group.total}`}
        accessibilityState={{ selected: active }}
        testID={`cast-tab-${id}`}
      >
        {({ focused }) => (
          <>
            <View style={styles.words}>
              <Text
                style={[
                  styles.label,
                  active && styles.labelActive,
                  focused && styles.onFocus,
                ]}
              >
                {group.label}
              </Text>
              <Text style={[styles.count, focused && styles.onFocus]}>
                {` · ${group.total}`}
              </Text>
            </View>
            {active && !focused ? <View style={styles.underline} /> : null}
          </>
        )}
      </Pressable>
    );
  },
);
Tab.displayName = "Tab";

const TVCastTabStrip = memo(
  ({
    groups,
    activeId,
    onActivate,
    onEnter,
    autoFocus = false,
  }: TVCastTabStripProps) => {
    // Kept in state, not refs: the guide needs the open header's node as it
    // is drawn, to send the focus to it.
    const [nodes, setNodes] = useState<TabNodes>({});
    const setNode = useCallback((id: CastGroupId, node: View | null) => {
      setNodes((current) =>
        current[id] === node ? current : { ...current, [id]: node },
      );
    }, []);
    const activeNode = nodes[activeId] ?? null;
    const destinations = useMemo(
      () => (activeNode ? [activeNode] : undefined),
      [activeNode],
    );

    return (
      <TVFocusGuideView
        autoFocus
        destinations={destinations}
        style={styles.strip}
      >
        {groups.map((group) => (
          <Tab
            key={group.id}
            group={group}
            active={group.id === activeId}
            preferred={autoFocus && group.id === activeId}
            onActivate={onActivate}
            onEnter={onEnter}
            onNode={setNode}
          />
        ))}
      </TVFocusGuideView>
    );
  },
);
TVCastTabStrip.displayName = "TVCastTabStrip";

export default TVCastTabStrip;

const styles = StyleSheet.create({
  count: {
    color: CAST_COLORS.textSecondary,
    fontSize: 13,
    fontWeight: "400",
  },
  label: {
    color: CAST_COLORS.textSecondary,
    fontSize: 14,
    fontWeight: "600",
  },
  labelActive: {
    color: CAST_COLORS.text,
  },
  onFocus: {
    color: CAST_COLORS.onFocus,
  },
  strip: {
    flexDirection: "row",
    gap: 4,
  },
  tab: {
    borderRadius: 8,
    height: 34,
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  tabFocused: {
    backgroundColor: CAST_COLORS.focus,
  },
  underline: {
    backgroundColor: CAST_COLORS.active,
    borderRadius: 1,
    bottom: 0,
    height: 2,
    left: 12,
    position: "absolute",
    right: 12,
  },
  words: {
    alignItems: "baseline",
    flexDirection: "row",
  },
});
