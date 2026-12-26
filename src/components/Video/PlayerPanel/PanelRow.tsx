// src/components/Video/PlayerPanel/PanelRow.tsx
//
// The pieces every tab of the TV player's settings panel is built from: a
// focusable row, a section title, a line of plain text and a divider.
import { Ionicons } from "@expo/vector-icons";
import { createContext, memo, useCallback, useContext } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

/** The panel's colours. A focused row is white with dark text. */
export const PANEL_COLORS = {
  applied: "#4a9eff",
  appliedOnFocus: "#0b63ce",
  backdrop: "rgba(0, 0, 0, 0.25)",
  badgeBorder: "rgba(255, 255, 255, 0.6)",
  card: "rgba(22, 24, 28, 0.94)",
  cardBorder: "rgba(255, 255, 255, 0.14)",
  divider: "rgba(255, 255, 255, 0.14)",
  focus: "#FFFFFF",
  // Text that has the focus so that it can be read, not chosen.
  focusReading: "rgba(255, 255, 255, 0.12)",
  onFocus: "#101114",
  onFocusSecondary: "rgba(16, 17, 20, 0.7)",
  pressed: "rgba(255, 255, 255, 0.75)",
  text: "#FFFFFF",
  textDisabled: "rgba(255, 255, 255, 0.4)",
  textSecondary: "rgba(255, 255, 255, 0.66)",
  transparent: "transparent",
} as const;

/**
 * How the remote's focus moves through the panel. The panel provides it;
 * rows read it, so a tab only says which of its rows focus enters on.
 */
export interface PanelFocus {
  /** Receives the row that focus enters the list on. */
  setEntryNode: (node: View | null) => void;
  /** Give that row the focus as it is drawn: the panel has just opened. */
  focusEntry: boolean;
  /**
   * The list has just replaced another under the focus, and the focus is
   * on its way to the entry row. Until it gets there no other row shows
   * it, so it is not seen passing through the first row.
   */
  steering: boolean;
  /**
   * The tab headers beside the open tab, as native view ids, so LEFT and
   * RIGHT on a row go to them. Android only; elsewhere UP reaches the tabs.
   */
  nextFocusLeft?: number;
  nextFocusRight?: number;
  /** A row took the focus. `entry`: it is the list's entry row. */
  onRowFocus: (entry: boolean) => void;
  /** A row was pressed. */
  onActivity: () => void;
  /** The open list is taller than the panel, so part of it is out of view. */
  listOverflows: boolean;
}

export const PanelFocusContext = createContext<PanelFocus>({
  setEntryNode: () => {},
  focusEntry: false,
  steering: false,
  onRowFocus: () => {},
  onActivity: () => {},
  listOverflows: false,
});

/**
 * What a focusable row of the panel hands to its Pressable so that the
 * panel can bring the focus to the list's entry row. `showsFocus` is what
 * the row draws from, in place of the Pressable's own `focused`.
 */
export const usePanelRowFocus = (entry: boolean) => {
  const focus = useContext(PanelFocusContext);
  const { steering, onRowFocus } = focus;
  return {
    ref: entry ? focus.setEntryNode : undefined,
    hasTVPreferredFocus: entry && focus.focusEntry,
    onFocus: useCallback(() => onRowFocus(entry), [onRowFocus, entry]),
    showsFocus: useCallback(
      (focused: boolean) => focused && (entry || !steering),
      [entry, steering],
    ),
    nextFocusLeft: focus.nextFocusLeft,
    nextFocusRight: focus.nextFocusRight,
    onActivity: focus.onActivity,
  };
};

interface PanelRowProps {
  label: string;
  /** A second, smaller line: what the choice does, or what it is doing. */
  detail?: string | null;
  /** A short mark beside the label, such as "SDH". */
  badge?: string | null;
  /** A glyph drawn before the label, such as "Aa". */
  leading?: string;
  /** An icon drawn before the label. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** This is the choice in effect: ticked. */
  applied?: boolean;
  /**
   * Ticked only because automatic selection landed on it, not because the
   * viewer chose it: the tick is dimmed.
   */
  implied?: boolean;
  /** The row opens another list. */
  chevron?: boolean;
  /** Shown, but it cannot take the focus or be chosen. */
  disabled?: boolean;
  /** Focus enters the list on this row. One row of a list at most. */
  entry?: boolean;
  onPress: () => void;
  onBlur?: () => void;
  accessibilityLabel?: string;
  testID?: string;
}

export const PanelRow = memo(
  ({
    label,
    detail = null,
    badge = null,
    leading,
    icon,
    applied = false,
    implied = false,
    chevron = false,
    disabled = false,
    entry = false,
    onPress,
    onBlur,
    accessibilityLabel,
    testID,
  }: PanelRowProps) => {
    const focus = usePanelRowFocus(entry);
    const { showsFocus } = focus;
    return (
      <Pressable
        ref={focus.ref}
        style={({ focused, pressed }) => [
          styles.row,
          showsFocus(focused) && styles.rowFocused,
          pressed && styles.rowPressed,
        ]}
        onPress={() => {
          focus.onActivity();
          onPress();
        }}
        onFocus={focus.onFocus}
        onBlur={onBlur}
        focusable={!disabled}
        isTVSelectable={!disabled}
        disabled={disabled}
        hasTVPreferredFocus={focus.hasTVPreferredFocus}
        nextFocusLeft={focus.nextFocusLeft}
        nextFocusRight={focus.nextFocusRight}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected: applied, disabled }}
        testID={testID}
      >
        {({ focused: hasFocus }) => {
          const focused = showsFocus(hasFocus);
          return (
            <>
              {leading || icon ? (
                <View style={styles.leading}>
                  {icon ? (
                    <Ionicons
                      name={icon}
                      size={20}
                      color={
                        focused
                          ? PANEL_COLORS.onFocus
                          : PANEL_COLORS.textSecondary
                      }
                    />
                  ) : (
                    <Text
                      style={[
                        styles.leadingText,
                        focused && styles.labelFocused,
                      ]}
                    >
                      {leading}
                    </Text>
                  )}
                </View>
              ) : null}
              <View style={styles.rowText}>
                <View style={styles.labelLine}>
                  <Text
                    style={[
                      styles.label,
                      focused && styles.labelFocused,
                      disabled && styles.labelDisabled,
                    ]}
                    numberOfLines={1}
                  >
                    {label}
                  </Text>
                  {badge ? (
                    <View
                      style={[styles.badge, focused && styles.badgeFocused]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          focused && styles.badgeTextFocused,
                        ]}
                      >
                        {badge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                {detail ? (
                  <Text
                    style={[
                      styles.detail,
                      focused && styles.detailFocused,
                      disabled && styles.labelDisabled,
                    ]}
                  >
                    {detail}
                  </Text>
                ) : null}
              </View>
              {/* Always there, so a row's text does not re-wrap when the tick
                moves onto it. */}
              <View style={styles.trailing}>
                {applied ? (
                  <Ionicons
                    name="checkmark"
                    size={20}
                    color={
                      focused
                        ? PANEL_COLORS.appliedOnFocus
                        : PANEL_COLORS.applied
                    }
                    style={implied ? styles.impliedTick : undefined}
                  />
                ) : chevron ? (
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={focused ? PANEL_COLORS.onFocus : PANEL_COLORS.text}
                  />
                ) : null}
              </View>
            </>
          );
        }}
      </Pressable>
    );
  },
);
PanelRow.displayName = "PanelRow";

/** A small heading over a group of rows. */
export const PanelSectionTitle = memo(({ children }: { children: string }) => (
  <Text style={styles.sectionTitle}>{children}</Text>
));
PanelSectionTitle.displayName = "PanelSectionTitle";

/** A line of plain text among the rows: a fact, not a choice. */
export const PanelNote = memo(({ children }: { children: string }) => (
  <Text style={styles.note}>{children}</Text>
));
PanelNote.displayName = "PanelNote";

export const PanelDivider = memo(() => <View style={styles.divider} />);
PanelDivider.displayName = "PanelDivider";

const styles = StyleSheet.create({
  badge: {
    borderColor: PANEL_COLORS.badgeBorder,
    borderRadius: 4,
    borderWidth: 1,
    marginLeft: 8,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  badgeFocused: {
    borderColor: PANEL_COLORS.onFocusSecondary,
  },
  badgeText: {
    color: PANEL_COLORS.text,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  badgeTextFocused: {
    color: PANEL_COLORS.onFocus,
  },
  detail: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    marginTop: 1,
  },
  detailFocused: {
    color: PANEL_COLORS.onFocusSecondary,
  },
  divider: {
    backgroundColor: PANEL_COLORS.divider,
    height: StyleSheet.hairlineWidth * 2,
    marginHorizontal: 12,
    marginVertical: 6,
  },
  impliedTick: {
    opacity: 0.45,
  },
  label: {
    color: PANEL_COLORS.text,
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "600",
  },
  labelDisabled: {
    color: PANEL_COLORS.textDisabled,
  },
  labelFocused: {
    color: PANEL_COLORS.onFocus,
  },
  labelLine: {
    alignItems: "center",
    flexDirection: "row",
  },
  leading: {
    alignItems: "center",
    marginRight: 10,
    width: 24,
  },
  leadingText: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 16,
    fontWeight: "700",
  },
  note: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  row: {
    alignItems: "center",
    backgroundColor: PANEL_COLORS.transparent,
    borderRadius: 8,
    flexDirection: "row",
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  rowFocused: {
    backgroundColor: PANEL_COLORS.focus,
  },
  rowPressed: {
    backgroundColor: PANEL_COLORS.pressed,
  },
  rowText: {
    flex: 1,
  },
  sectionTitle: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.8,
    paddingBottom: 2,
    paddingHorizontal: 12,
    paddingTop: 10,
    textTransform: "uppercase",
  },
  trailing: {
    alignItems: "flex-end",
    marginLeft: 8,
    width: 22,
  },
});
