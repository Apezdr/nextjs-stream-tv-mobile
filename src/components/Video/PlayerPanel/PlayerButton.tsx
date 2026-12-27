// src/components/Video/PlayerPanel/PlayerButton.tsx
//
// A button of the row under the TV player's seek bar: an icon and, for the
// ones that show a setting, its current value. White with dark text while
// it has the focus, like a row of the settings panel it opens.
import { Ionicons } from "@expo/vector-icons";
import { memo, type Ref } from "react";
import { Pressable, StyleSheet, Text, type View } from "react-native";

import { PANEL_COLORS } from "./PanelRow";

const BUTTON_COLORS = {
  background: "rgba(20, 22, 26, 0.72)",
  border: "rgba(255, 255, 255, 0.16)",
} as const;

interface PlayerButtonProps {
  icon: keyof typeof Ionicons.glyphMap;
  /** The setting's current value. Left out for a button that is its icon. */
  label?: string | null;
  onPress: () => void;
  /** What the button is, for a screen reader: the label is only a value. */
  accessibilityLabel: string;
  /** False to keep the remote's focus off it. On by default. */
  focusable?: boolean;
  /** The button's view, for a caller that sends the focus back to it. */
  ref?: Ref<View>;
  testID?: string;
}

const PlayerButton = memo(
  ({
    icon,
    label,
    onPress,
    accessibilityLabel,
    focusable = true,
    ref,
    testID,
  }: PlayerButtonProps) => (
    <Pressable
      ref={ref}
      style={({ focused, pressed }) => [
        styles.button,
        focused && styles.buttonFocused,
        pressed && styles.buttonPressed,
      ]}
      onPress={onPress}
      focusable={focusable}
      isTVSelectable={focusable}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      {({ focused }) => (
        <>
          <Ionicons
            name={icon}
            size={20}
            color={focused ? PANEL_COLORS.onFocus : PANEL_COLORS.text}
          />
          {label ? (
            <Text
              style={[styles.label, focused && styles.labelFocused]}
              numberOfLines={1}
            >
              {label}
            </Text>
          ) : null}
        </>
      )}
    </Pressable>
  ),
);
PlayerButton.displayName = "PlayerButton";

const styles = StyleSheet.create({
  button: {
    alignItems: "center",
    backgroundColor: BUTTON_COLORS.background,
    borderColor: BUTTON_COLORS.border,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    height: 40,
    justifyContent: "center",
    maxWidth: 260,
    minWidth: 48,
    paddingHorizontal: 14,
  },
  buttonFocused: {
    backgroundColor: PANEL_COLORS.focus,
    borderColor: PANEL_COLORS.focus,
  },
  buttonPressed: {
    backgroundColor: PANEL_COLORS.pressed,
  },
  label: {
    color: PANEL_COLORS.text,
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "600",
  },
  labelFocused: {
    color: PANEL_COLORS.onFocus,
  },
});

export default PlayerButton;
