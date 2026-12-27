// src/components/Video/PlayerPanel/PanelPopup.tsx
//
// A window of the TV player for something to read: the file's details, a
// title's credits. It opens from a row of the settings panel and fills the
// picture beside it, so the panel stays where it was, and BACK returns to
// the row it was opened from.
//
// What it holds takes the focus a block at a time: a remote cannot scroll,
// and the list follows the focus. One of the blocks must ask for the focus
// as it is drawn (`hasTVPreferredFocus`), or the window opens with none.
import { Ionicons } from "@expo/vector-icons";
import { memo, ReactNode } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
} from "react-native";

import { PANEL_COLORS } from "./PanelRow";

import {
  PLAYER_PANEL_MARGIN,
  PLAYER_PANEL_WIDTH,
} from "@/src/utils/playerPanel";

/** The space between the popup and the settings panel beside it. */
export const PANEL_POPUP_GAP = 12;

interface PanelPopupProps {
  title: string;
  /** What it is about: the film, or the show and the episode. */
  subtitle?: string | null;
  onClose: () => void;
  /**
   * Something that stays put above the list, such as a strip of tabs. It is
   * outside the list, so the focus reaches it by UP from the list's top.
   */
  toolbar?: ReactNode;
  /**
   * Names what the list holds. When it changes the list starts again from
   * its top: one list has replaced another.
   */
  listKey?: string;
  children: ReactNode;
  testID?: string;
}

export const PanelPopup = memo(
  ({
    title,
    subtitle = null,
    onClose,
    toolbar = null,
    listKey,
    children,
    testID,
  }: PanelPopupProps) => (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <TVFocusGuideView
        trapFocusUp
        trapFocusDown
        trapFocusLeft
        trapFocusRight
        style={styles.backdrop}
      >
        <View style={styles.card} testID={testID}>
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {toolbar ? <View style={styles.toolbar}>{toolbar}</View> : null}
          <ScrollView
            key={listKey}
            style={styles.body}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
          <View style={styles.hints}>
            <Ionicons
              name="arrow-undo"
              size={16}
              color={PANEL_COLORS.textSecondary}
            />
            <Text style={styles.hintText}>Back</Text>
          </View>
        </View>
      </TVFocusGuideView>
    </Modal>
  ),
);
PanelPopup.displayName = "PanelPopup";

const styles = StyleSheet.create({
  // Beside the settings panel, which keeps the right of the picture. Nothing
  // is drawn around the card: the player has already darkened the picture
  // for the panel.
  backdrop: {
    alignItems: "flex-start",
    flex: 1,
    flexDirection: "row",
    paddingBottom: PLAYER_PANEL_MARGIN,
    paddingLeft: PLAYER_PANEL_MARGIN,
    paddingRight: PLAYER_PANEL_MARGIN + PLAYER_PANEL_WIDTH + PANEL_POPUP_GAP,
    paddingTop: PLAYER_PANEL_MARGIN,
  },
  body: {
    flexShrink: 1,
  },
  // Solid, unlike the panel: the captions are drawn beside the panel, which
  // is under this window, and one showing through it could not be read.
  card: {
    backgroundColor: PANEL_COLORS.cardSolid,
    borderColor: PANEL_COLORS.cardBorder,
    borderRadius: 14,
    borderWidth: 1,
    flex: 1,
    maxHeight: "100%",
    overflow: "hidden",
    paddingHorizontal: 6,
  },
  header: {
    borderBottomColor: PANEL_COLORS.divider,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  hintText: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 12,
  },
  hints: {
    alignItems: "center",
    borderTopColor: PANEL_COLORS.divider,
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    flexDirection: "row",
    gap: 6,
    height: 32,
    justifyContent: "flex-end",
    paddingHorizontal: 12,
  },
  list: {
    paddingVertical: 4,
  },
  subtitle: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    marginTop: 1,
  },
  title: {
    color: PANEL_COLORS.text,
    fontSize: 16,
    fontWeight: "700",
  },
  toolbar: {
    borderBottomColor: PANEL_COLORS.divider,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
});
