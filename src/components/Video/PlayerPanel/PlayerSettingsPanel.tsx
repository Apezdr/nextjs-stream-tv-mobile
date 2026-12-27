// src/components/Video/PlayerPanel/PlayerSettingsPanel.tsx
//
// The TV player's settings panel: one panel at the right of the picture
// for captions, audio, quality and the title's details, with a tab for
// each. It replaces four separate flyouts.
//
// How the remote moves through it:
//
// - It opens on the tab of the button that was pressed, with the focus on
//   the choice in effect (on the tab's header for Info, so that a second
//   press of the button does nothing).
// - A tab is shown the moment its header takes the focus. LEFT and RIGHT
//   on a row go to the header of the tab beside (Android), and UP from the
//   first row goes to the open tab's header on every platform.
// - DOWN from a header enters the list on the choice in effect.
// - Choosing a row applies it and the panel stays, so the change can be
//   seen and another made. BACK closes the panel, or returns from the
//   caption style list to the captions.
//
// All of it is the platform's own focus search. Nothing here listens for
// key presses: a panel that needed them to be reachable would be a trap
// on the day they are not delivered.
//
// Where the focus is put by the panel, there are two ways, and which one
// is used matters on Android:
//
// - When the panel opens, the entry row asks for the focus as it is
//   created (`hasTVPreferredFocus`). Nothing else in the new window has
//   it, so that is the only focus event.
// - When one list replaces another under the focus (into the caption
//   style list and back), the row that had the focus is removed, and the
//   platform moves the focus by itself to whatever comes first. A row
//   that asked for the focus as it was created would be competing with
//   that, and its focus events from before it is mounted are delivered
//   late: its "blur" arrives after its "focus", and the row that has the
//   focus is drawn without it. So here nothing asks at creation. The
//   panel waits for the platform to put the focus in the new list, then
//   moves it to the entry row ("steering"), and no other row shows the
//   focus on the way.
import { Ionicons } from "@expo/vector-icons";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
  findNodeHandle,
} from "react-native";

import { AudioList, AudioTabProps } from "./AudioTab";
import {
  CaptionStyleList,
  CaptionStyleSample,
  CaptionsList,
  CaptionsTabProps,
} from "./CaptionsTab";
import { InfoList, InfoTabProps } from "./InfoTab";
import {
  PANEL_COLORS,
  PanelFocus,
  PanelFocusContext,
  PanelNote,
} from "./PanelRow";
import { QualityList, QualityTabProps } from "./QualityTab";

import {
  PLAYER_PANEL_MARGIN,
  PLAYER_PANEL_TAB_ORDER,
  PLAYER_PANEL_WIDTH,
  PlayerPanelTab,
  adjacentPanelTab,
  availablePanelTabs,
  latchPanelTabs,
  panelListFade,
  resolvePanelTab,
} from "@/src/utils/playerPanel";

/** Each tab's name and icon: the same on its header and on its button. */
export const PLAYER_PANEL_TABS: Record<
  PlayerPanelTab,
  { label: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  captions: { label: "Captions", icon: "logo-closed-captioning" },
  audio: { label: "Audio", icon: "volume-high" },
  quality: { label: "Quality", icon: "options" },
  info: { label: "Info", icon: "information-circle-outline" },
};

export interface PlayerSettingsPanelProps {
  /** The tab to open on. Null while the panel is closed. */
  openTab: PlayerPanelTab | null;
  onClose: () => void;
  /** The viewer did something in the panel. */
  onActivity?: () => void;
  /** What each tab shows. A tab with nothing to show is left out. */
  captions?: CaptionsTabProps | null;
  audio?: AudioTabProps | null;
  quality?: QualityTabProps | null;
  info?: InfoTabProps | null;
}

type OpenPanelProps = PlayerSettingsPanelProps & { openTab: PlayerPanelTab };

/**
 * How long the focus is waited for after one list replaces another. The
 * platform moves it within a frame or two; past this, the entry row is
 * asked directly.
 */
export const STEERING_TIMEOUT_MS = 250;

const OpenPanel = ({
  openTab,
  onClose,
  onActivity,
  captions = null,
  audio = null,
  quality = null,
  info = null,
}: OpenPanelProps) => {
  const available = useMemo(
    () =>
      availablePanelTabs({
        captions: !!captions,
        audio: !!audio,
        quality: !!quality,
        info: !!info,
      }),
    [captions, audio, quality, info],
  );
  // A tab that was shown stays until the panel closes (see latchPanelTabs).
  const [tabs, setTabs] = useState(available);
  const latched = latchPanelTabs(tabs, available);
  if (latched.length !== tabs.length) setTabs(latched);

  const [activeTab, setActiveTab] = useState<PlayerPanelTab>(
    () => resolvePanelTab(available, openTab) ?? openTab,
  );
  // The caption style list, in place of the tabs.
  const [styleOpen, setStyleOpen] = useState(false);
  // Back from it: the focus returns to the row that opened it.
  const [enterOnStyle, setEnterOnStyle] = useState(false);

  // The panel has just opened: the entry row (or the tab header) takes
  // the focus as it is drawn. Over as soon as anything in the panel has
  // the focus, so a row that becomes the entry later never pulls the focus
  // to itself.
  const [focusPending, setFocusPending] = useState(true);
  // One list has just replaced another under the focus: the focus is
  // brought to the new list's entry row (see the note at the top).
  const [steering, setSteering] = useState(false);
  // Info opens with the focus on its header: the text is read from the
  // top, and a second press of the Info button changes nothing.
  const [focusTarget] = useState<"entry" | "tab">(() =>
    activeTab === "info" ? "tab" : "entry",
  );

  // Whether the open list is taller than the room it has: the Info tab
  // then lets its text take the focus, which is how a remote scrolls it.
  const listKey = styleOpen ? "style" : activeTab;
  const [listRoom, setListRoom] = useState(0);
  const [listSize, setListSize] = useState<{
    key: string;
    height: number;
  } | null>(null);
  const listOverflows =
    listRoom > 0 && listSize?.key === listKey && listSize.height > listRoom + 1;

  // How far the open list is scrolled, for the fade at its ends.
  const [listOffset, setListOffset] = useState<{
    key: string;
    offset: number;
  } | null>(null);
  const handleListScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offset = Math.round(event.nativeEvent.contentOffset.y);
      setListOffset((last) =>
        last?.key === listKey && last.offset === offset
          ? last
          : { key: listKey, offset },
      );
    },
    [listKey],
  );
  const listFade = useMemo(
    () =>
      panelListFade(
        listRoom,
        listSize?.key === listKey ? listSize.height : 0,
        listOffset?.key === listKey ? listOffset.offset : 0,
      ),
    [listRoom, listSize, listOffset, listKey],
  );

  const [entryNode, setEntryNode] = useState<View | null>(null);
  const [tabNodes, setTabNodes] = useState<
    Partial<Record<PlayerPanelTab, View | null>>
  >({});
  const tabRefs = useMemo(() => {
    const refs = {} as Record<PlayerPanelTab, (node: View | null) => void>;
    PLAYER_PANEL_TAB_ORDER.forEach((tab) => {
      refs[tab] = (node) =>
        setTabNodes((nodes) =>
          nodes[tab] === node ? nodes : { ...nodes, [tab]: node },
        );
    });
    return refs;
  }, []);

  const handleActivity = useCallback(() => {
    setFocusPending(false);
    onActivity?.();
  }, [onActivity]);

  const handleRowFocus = useCallback(
    (entry: boolean) => {
      if (steering && !entry && entryNode) {
        // The platform put the focus on another row of the new list.
        entryNode.requestTVFocus();
        return;
      }
      setSteering(false);
      handleActivity();
    },
    [steering, entryNode, handleActivity],
  );

  // Steering ends by itself: if the platform put the focus nowhere, the
  // entry row is asked to take it, and whichever row has the focus by
  // then shows it. Counted from when the new list's entry row is known.
  useEffect(() => {
    if (!steering) return;
    const timer = setTimeout(() => {
      entryNode?.requestTVFocus();
      setSteering(false);
    }, STEERING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [steering, entryNode]);

  const showTab = useCallback(
    (tab: PlayerPanelTab) => {
      setActiveTab(tab);
      setEnterOnStyle(false);
      handleActivity();
    },
    [handleActivity],
  );

  const openStyle = useCallback(() => {
    setStyleOpen(true);
    setSteering(true);
  }, []);

  // BACK goes one step: out of the style list, then out of the panel.
  const handleBack = useCallback(() => {
    if (styleOpen) {
      setStyleOpen(false);
      setEnterOnStyle(true);
      setSteering(true);
      onActivity?.();
      return;
    }
    onClose();
  }, [styleOpen, onClose, onActivity]);

  const activeTabNode = tabNodes[activeTab] ?? null;
  const tabDestinations = useMemo(
    () => (activeTabNode ? [activeTabNode] : undefined),
    [activeTabNode],
  );
  const entryDestinations = useMemo(
    () => (entryNode ? [entryNode] : undefined),
    [entryNode],
  );

  const leftTab = adjacentPanelTab(tabs, activeTab, "left");
  const rightTab = adjacentPanelTab(tabs, activeTab, "right");
  const leftNode = leftTab ? tabNodes[leftTab] : null;
  const rightNode = rightTab ? tabNodes[rightTab] : null;
  const focus = useMemo<PanelFocus>(
    () => ({
      setEntryNode,
      focusEntry: focusPending && focusTarget === "entry",
      steering,
      // The style list has a row of choices side by side, and no tabs.
      nextFocusLeft:
        !styleOpen && leftNode
          ? (findNodeHandle(leftNode) ?? undefined)
          : undefined,
      nextFocusRight:
        !styleOpen && rightNode
          ? (findNodeHandle(rightNode) ?? undefined)
          : undefined,
      onRowFocus: handleRowFocus,
      onActivity: handleActivity,
      listOverflows,
    }),
    [
      focusPending,
      focusTarget,
      steering,
      styleOpen,
      leftNode,
      rightNode,
      handleRowFocus,
      handleActivity,
      listOverflows,
    ],
  );

  // A tab whose choices went away while the panel was open.
  const gone = <PanelNote>Nothing to choose here right now.</PanelNote>;
  let list = gone;
  if (styleOpen && captions) {
    list = <CaptionStyleList {...captions} />;
  } else if (activeTab === "captions" && captions) {
    list = (
      <CaptionsList
        {...captions}
        onOpenStyle={openStyle}
        enterOnStyle={enterOnStyle}
      />
    );
  } else if (activeTab === "audio" && audio) {
    list = <AudioList {...audio} />;
  } else if (activeTab === "quality" && quality) {
    list = <QualityList {...quality} />;
  } else if (activeTab === "info" && info) {
    list = <InfoList {...info} />;
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={handleBack}>
      <TVFocusGuideView
        trapFocusUp
        trapFocusDown
        trapFocusLeft
        trapFocusRight
        style={styles.backdrop}
      >
        {/* Drawn from the bottom up, so that the list comes before the
            tabs in the view order. When the platform has to pick a view to
            focus by itself (the panel opening, a focused row going away),
            it takes the first one in that order: a row of the list, not a
            tab header, whose focus would change the tab. */}
        <View style={styles.card}>
          <View style={styles.hints}>
            {!styleOpen && tabs.length > 1 && Platform.OS === "android" ? (
              <View style={styles.hint}>
                <Ionicons
                  name="swap-horizontal"
                  size={16}
                  color={PANEL_COLORS.textSecondary}
                />
                <Text style={styles.hintText}>Switch</Text>
              </View>
            ) : null}
            <View style={styles.hint}>
              <View style={styles.okKey}>
                <Text style={styles.okKeyText}>OK</Text>
              </View>
              <Text style={styles.hintText}>Select</Text>
            </View>
            <View style={styles.hint}>
              <Ionicons
                name="arrow-undo"
                size={16}
                color={PANEL_COLORS.textSecondary}
              />
              <Text style={styles.hintText}>
                {styleOpen ? "Back" : "Close"}
              </Text>
            </View>
          </View>

          <PanelFocusContext.Provider value={focus}>
            <TVFocusGuideView
              autoFocus
              destinations={entryDestinations}
              style={styles.body}
            >
              <ScrollView
                key={listKey}
                showsVerticalScrollIndicator={false}
                // A list taller than the panel fades out at an end it
                // continues past, and a row brought into view by the focus
                // stops clear of the fade (Android).
                fadingEdgeLength={listFade}
                onScroll={handleListScroll}
                scrollEventThrottle={32}
                contentContainerStyle={styles.list}
                onLayout={(event) =>
                  setListRoom(event.nativeEvent.layout.height)
                }
                onContentSizeChange={(_, height) =>
                  setListSize({ key: listKey, height })
                }
              >
                {list}
              </ScrollView>
            </TVFocusGuideView>
          </PanelFocusContext.Provider>

          {styleOpen && captions ? <CaptionStyleSample {...captions} /> : null}

          {styleOpen ? (
            <View style={styles.header}>
              <View style={styles.styleHeader}>
                <Ionicons
                  name="chevron-back"
                  size={18}
                  color={PANEL_COLORS.textSecondary}
                />
                <Text style={styles.styleHeaderText}>Caption style</Text>
              </View>
            </View>
          ) : (
            // Entered from the list, the header of the open tab takes the
            // focus, whichever is nearest: any other would change the tab.
            <TVFocusGuideView
              autoFocus
              destinations={tabDestinations}
              style={styles.header}
            >
              {tabs.map((tab) => {
                const active = tab === activeTab;
                const { label, icon } = PLAYER_PANEL_TABS[tab];
                return (
                  <Pressable
                    key={tab}
                    ref={tabRefs[tab]}
                    style={({ focused, pressed }) => [
                      styles.tab,
                      focused && styles.tabFocused,
                      pressed && styles.tabPressed,
                    ]}
                    onFocus={() => showTab(tab)}
                    // OK on a header goes into its list, as DOWN does.
                    onPress={() => {
                      handleActivity();
                      entryNode?.requestTVFocus();
                    }}
                    focusable
                    isTVSelectable
                    hasTVPreferredFocus={
                      focusPending && focusTarget === "tab" && active
                    }
                    accessibilityRole="tab"
                    accessibilityLabel={label}
                    accessibilityState={{ selected: active }}
                  >
                    {({ focused }) => (
                      <>
                        <Ionicons
                          name={icon}
                          size={20}
                          color={
                            focused
                              ? PANEL_COLORS.onFocus
                              : active
                                ? PANEL_COLORS.text
                                : PANEL_COLORS.textSecondary
                          }
                        />
                        {active ? (
                          <Text
                            style={[
                              styles.tabLabel,
                              focused && styles.tabLabelFocused,
                            ]}
                            numberOfLines={1}
                          >
                            {label}
                          </Text>
                        ) : null}
                        {active && !focused ? (
                          <View style={styles.tabUnderline} />
                        ) : null}
                      </>
                    )}
                  </Pressable>
                );
              })}
            </TVFocusGuideView>
          )}
        </View>
      </TVFocusGuideView>
    </Modal>
  );
};

/**
 * Mounted only while open, so every opening starts from the tab it was
 * asked for with nothing left over from the last.
 */
const PlayerSettingsPanel = memo((props: PlayerSettingsPanelProps) => {
  if (props.openTab === null) return null;
  return <OpenPanel {...props} openTab={props.openTab} />;
});
PlayerSettingsPanel.displayName = "PlayerSettingsPanel";

const styles = StyleSheet.create({
  // The card sits at the top right and is as tall as what it holds, up to
  // the height of the picture less the margins; past that its list scrolls.
  // The header keeps its place as the tabs change; the bottom edge moves.
  // Nothing is drawn around it: the player darkens the picture under the
  // captions (pictureDimOpacity), which a backdrop here would grey out.
  backdrop: {
    alignItems: "flex-end",
    flex: 1,
    padding: PLAYER_PANEL_MARGIN,
  },
  body: {
    flexShrink: 1,
  },
  card: {
    backgroundColor: PANEL_COLORS.card,
    borderColor: PANEL_COLORS.cardBorder,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "column-reverse",
    maxHeight: "100%",
    overflow: "hidden",
    paddingHorizontal: 6,
    width: PLAYER_PANEL_WIDTH,
  },
  header: {
    alignItems: "center",
    borderBottomColor: PANEL_COLORS.divider,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    flexDirection: "row",
    gap: 4,
    height: 46,
    paddingHorizontal: 4,
  },
  hint: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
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
    height: 32,
    justifyContent: "space-between",
    paddingHorizontal: 12,
  },
  list: {
    paddingVertical: 4,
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
  styleHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 8,
  },
  styleHeaderText: {
    color: PANEL_COLORS.text,
    fontSize: 16,
    fontWeight: "700",
  },
  tab: {
    alignItems: "center",
    backgroundColor: PANEL_COLORS.transparent,
    borderRadius: 8,
    flexDirection: "row",
    gap: 8,
    height: 34,
    paddingHorizontal: 10,
  },
  tabFocused: {
    backgroundColor: PANEL_COLORS.focus,
  },
  tabLabel: {
    color: PANEL_COLORS.text,
    fontSize: 16,
    fontWeight: "700",
  },
  tabLabelFocused: {
    color: PANEL_COLORS.onFocus,
  },
  tabPressed: {
    backgroundColor: PANEL_COLORS.pressed,
  },
  tabUnderline: {
    backgroundColor: PANEL_COLORS.applied,
    borderRadius: 2,
    bottom: -6,
    height: 3,
    left: 6,
    position: "absolute",
    right: 6,
  },
});

export default PlayerSettingsPanel;
