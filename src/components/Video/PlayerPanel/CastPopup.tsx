// src/components/Video/PlayerPanel/CastPopup.tsx
//
// The cast of what is playing, opened from the Info tab's Cast row: faces,
// names and who they play, in the website's groups (src/utils/cast.ts). An
// episode has two, as tabs: its guest stars, which it opens on, and the
// series cast. A film has one, and no tabs.
//
// It opens on the people the title's own answer held and asks for nothing.
// A group with more than those is continued a page at a time as the focus
// goes down it (useCastGroup).
import { memo, useCallback, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { PANEL_POPUP_BODY, PANEL_POPUP_LIST, PanelPopup } from "./PanelPopup";
import { PANEL_COLORS } from "./PanelRow";

import TVCastGrid from "@/src/components/TV/Cast/TVCastGrid";
import TVCastTabStrip from "@/src/components/TV/Cast/TVCastTabStrip";
import { useCastGroup } from "@/src/data/hooks/queries/useCastQueries";
import { CastGroup, CastRequest, castGroupHeading } from "@/src/utils/cast";

/** Faces to a row in the popup, which is a little over half the picture wide. */
export const CAST_POPUP_COLUMNS = 5;

interface CastPopupProps {
  /** At least one group. */
  groups: readonly CastGroup[];
  /**
   * What names the title to the server, for the people past the ones the
   * groups hold. Without it a group stays as it is.
   */
  request?: CastRequest | null;
  /** What it is the cast of: the film, or the show and the episode. */
  subtitle?: string | null;
  onClose: () => void;
}

export const CastPopup = memo(
  ({ groups, request = null, subtitle = null, onClose }: CastPopupProps) => {
    const [activeId, setActiveId] = useState(groups[0]?.id);
    const active = groups.find((group) => group.id === activeId) ?? groups[0];
    const tabbed = groups.length > 1;
    const { group, hasMore, loadingMore, loadMore } = useCastGroup(
      active,
      request,
    );

    const firstFace = useRef<View>(null);
    const enterFaces = useCallback(() => {
      firstFace.current?.requestTVFocus();
    }, []);

    if (!active || !group) return null;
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
        selfScrolling
        testID="info-popup-cast"
      >
        <TVCastGrid
          // A group that replaces another starts from its top.
          key={active.id}
          group={group}
          columns={CAST_POPUP_COLUMNS}
          autoFocusFirst={!tabbed}
          firstFaceRef={firstFace}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
          header={
            tabbed ? null : (
              <Text style={styles.heading}>{castGroupHeading(group)}</Text>
            )
          }
          style={PANEL_POPUP_BODY}
          contentContainerStyle={styles.list}
        />
      </PanelPopup>
    );
  },
);
CastPopup.displayName = "CastPopup";

const styles = StyleSheet.create({
  heading: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.8,
    paddingBottom: 2,
    // With the list's own 4: in line with the popup's title.
    paddingHorizontal: 8,
    paddingTop: 6,
    textTransform: "uppercase",
  },
  list: {
    ...PANEL_POPUP_LIST,
    paddingHorizontal: 4,
  },
});
