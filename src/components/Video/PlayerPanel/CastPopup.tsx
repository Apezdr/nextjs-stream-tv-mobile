// src/components/Video/PlayerPanel/CastPopup.tsx
//
// The cast of what is playing, opened from the Info tab's Cast row: faces,
// names and who they play, in the website's groups (src/utils/cast.ts). An
// episode has two, as tabs: its guest stars, which it opens on, and the
// series cast. A film has one, and no tabs.
import { memo, useCallback, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { PanelPopup } from "./PanelPopup";
import { PANEL_COLORS } from "./PanelRow";

import TVCastGrid from "@/src/components/TV/Cast/TVCastGrid";
import TVCastTabStrip from "@/src/components/TV/Cast/TVCastTabStrip";
import { CastGroup, castGroupHeading } from "@/src/utils/cast";

/** Faces to a row in the popup, which is a little over half the picture wide. */
export const CAST_POPUP_COLUMNS = 5;

interface CastPopupProps {
  /** At least one group. */
  groups: readonly CastGroup[];
  /** What it is the cast of: the film, or the show and the episode. */
  subtitle?: string | null;
  onClose: () => void;
}

export const CastPopup = memo(
  ({ groups, subtitle = null, onClose }: CastPopupProps) => {
    const [activeId, setActiveId] = useState(groups[0]?.id);
    const active = groups.find((group) => group.id === activeId) ?? groups[0];
    const tabbed = groups.length > 1;

    const firstFace = useRef<View>(null);
    const enterFaces = useCallback(() => {
      firstFace.current?.requestTVFocus();
    }, []);

    if (!active) return null;
    return (
      <PanelPopup
        title="Cast"
        subtitle={subtitle}
        onClose={onClose}
        toolbar={
          tabbed ? (
            // The popup opens on a tab header, as the panel opens on one:
            // LEFT and RIGHT are then the groups, DOWN the faces.
            <TVCastTabStrip
              groups={groups}
              activeId={active.id}
              onActivate={setActiveId}
              onEnter={enterFaces}
              autoFocus
            />
          ) : null
        }
        listKey={active.id}
        testID="info-popup-cast"
      >
        {tabbed ? null : (
          <Text style={styles.heading}>{castGroupHeading(active)}</Text>
        )}
        <View style={styles.grid}>
          <TVCastGrid
            key={active.id}
            group={active}
            columns={CAST_POPUP_COLUMNS}
            autoFocusFirst={!tabbed}
            firstFaceRef={firstFace}
          />
        </View>
      </PanelPopup>
    );
  },
);
CastPopup.displayName = "CastPopup";

const styles = StyleSheet.create({
  grid: {
    paddingHorizontal: 4,
  },
  heading: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.8,
    paddingBottom: 2,
    paddingHorizontal: 12,
    paddingTop: 6,
    textTransform: "uppercase",
  },
});
