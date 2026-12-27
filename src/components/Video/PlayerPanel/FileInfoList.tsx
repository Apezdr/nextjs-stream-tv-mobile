// src/components/Video/PlayerPanel/FileInfoList.tsx
//
// Everything the server holds about the playing file, as the Info tab's
// "File information" popup lists it: sections of labelled values, read a
// block at a time by moving the focus. What is listed, and in what words,
// is decided in src/utils/playerInfo.ts.
import { memo, useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { PANEL_COLORS } from "./PanelRow";

import { FileInfoSection, fileInfoBlocks } from "@/src/utils/playerInfo";

interface FileInfoListProps {
  sections: readonly FileInfoSection[];
}

export const FileInfoList = memo(({ sections }: FileInfoListProps) => {
  const blocks = useMemo(() => fileInfoBlocks(sections), [sections]);
  return (
    <>
      {blocks.map((block, index) => (
        <Pressable
          // The file does not change while the popup is open.
          key={index}
          style={({ focused }) => [
            styles.block,
            focused && styles.blockFocused,
          ]}
          focusable
          isTVSelectable
          // The popup opens with the focus on its first block.
          hasTVPreferredFocus={index === 0}
          testID={`file-info-block-${index}`}
        >
          {block.title ? (
            <Text style={styles.sectionTitle}>{block.title}</Text>
          ) : null}
          {block.rows.map((row) => (
            <View key={row.label} style={styles.row}>
              <Text style={styles.label}>{row.label}</Text>
              <Text style={styles.value}>{row.value}</Text>
            </View>
          ))}
        </Pressable>
      ))}
    </>
  );
});
FileInfoList.displayName = "FileInfoList";

const styles = StyleSheet.create({
  block: {
    borderRadius: 8,
    paddingBottom: 6,
    paddingHorizontal: 12,
    paddingTop: 4,
  },
  blockFocused: {
    backgroundColor: PANEL_COLORS.focusReading,
  },
  label: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    width: 120,
  },
  row: {
    flexDirection: "row",
    paddingVertical: 1,
  },
  sectionTitle: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.8,
    paddingBottom: 3,
    paddingTop: 2,
    textTransform: "uppercase",
  },
  value: {
    color: PANEL_COLORS.text,
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
});
