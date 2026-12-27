// src/components/Video/PlayerPanel/InfoTab.tsx
//
// The Info tab of the TV player's settings panel: what is playing (its
// name and numbers, a line of facts, how much is left), the synopsis in
// the server's own words, who is in it, the picture and sound that are
// playing beside the file's, and what can be done from here. What each
// line says is decided in src/utils/playerInfo.ts.
import { Ionicons } from "@expo/vector-icons";
import {
  memo,
  ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { CastPopup } from "./CastPopup";
import { FileInfoList } from "./FileInfoList";
import { PanelPopup } from "./PanelPopup";
import {
  PANEL_COLORS,
  PanelDivider,
  PanelFocusContext,
  PanelRow,
  usePanelRowFocus,
} from "./PanelRow";

import TVCreditsList from "@/src/components/TV/Credits/TVCreditsList";
import type { Credits } from "@/src/data/types/content.types";
import { CastGroup, castSummaryLine } from "@/src/utils/cast";
import { hasCredits } from "@/src/utils/credits";
import type {
  FileInfoSection,
  PlaybackFactsColumn,
} from "@/src/utils/playerInfo";
import { splitInfoText } from "@/src/utils/playerPanel";

export interface InfoTabProps {
  /** The film's title, or the show's. */
  heading?: string | null;
  /** Under the show's title: the episode, with its numbers. */
  subheading?: string | null;
  /** When it came out, its rating, its length and its genres. */
  facts?: string | null;
  /** How much is left, and when it ends. */
  time?: string | null;
  /**
   * The synopsis, drawn word for word: on some titles it carries the
   * license and attribution text.
   */
  description?: string | null;
  /**
   * Who is in it, in the cast's groups: a line each here, and the Cast row
   * opens their faces.
   */
  cast?: readonly CastGroup[] | null;
  /** The picture and sound that are playing, beside the file's. */
  playback?: readonly PlaybackFactsColumn[] | null;
  /** The season's next episode, and what plays it. */
  upNext?: { label: string; onPress: () => void } | null;
  /** All the server holds about the file. The row shows when there is any. */
  fileInfo?: readonly FileInfoSection[] | null;
  /** The title's credits and licenses. The row shows when it has them. */
  credits?: Credits | null;
  /** Leave the player for the title's page. */
  onMoreDetails?: () => void;
  onRestart: () => void;
}

/**
 * A block of the tab's text. A remote cannot scroll text, only move the
 * focus: when the tab is taller than the panel its text takes the focus a
 * block at a time, and the list follows. Text that fits is left alone.
 */
const ReadBlock = memo(
  ({
    readByFocus,
    entry = false,
    spaced = false,
    testID,
    children,
  }: {
    readByFocus: boolean;
    entry?: boolean;
    spaced?: boolean;
    testID: string;
    children: (focused: boolean) => ReactNode;
  }) => {
    const focus = usePanelRowFocus(entry);
    const { showsFocus } = focus;
    return (
      <Pressable
        ref={focus.ref}
        style={({ focused }) => [
          styles.block,
          spaced && styles.paragraphStart,
          showsFocus(focused) && styles.blockFocused,
        ]}
        focusable={readByFocus}
        isTVSelectable={readByFocus}
        onFocus={focus.onFocus}
        nextFocusLeft={focus.nextFocusLeft}
        nextFocusRight={focus.nextFocusRight}
        testID={testID}
      >
        {({ focused }) => children(showsFocus(focused))}
      </Pressable>
    );
  },
);
ReadBlock.displayName = "ReadBlock";

/** The picture and the sound, a line each, under each side's heading. */
const PlaybackFacts = memo(
  ({ columns }: { columns: readonly PlaybackFactsColumn[] }) => {
    const lines: {
      key: "picture" | "sound";
      icon: keyof typeof Ionicons.glyphMap;
    }[] = [
      { key: "picture", icon: "tv-outline" },
      { key: "sound", icon: "volume-medium-outline" },
    ];
    return (
      <View style={styles.playback} testID="info-playback">
        <View style={styles.playbackLine}>
          <View style={styles.playbackIcon} />
          {columns.map((column) => (
            <Text key={column.heading} style={styles.playbackHeading}>
              {column.heading}
            </Text>
          ))}
        </View>
        {lines
          .filter(({ key }) => columns.some((column) => column[key]))
          .map(({ key, icon }) => (
            <View key={key} style={styles.playbackLine}>
              <View style={styles.playbackIcon}>
                <Ionicons
                  name={icon}
                  size={14}
                  color={PANEL_COLORS.textSecondary}
                />
              </View>
              {columns.map((column) => (
                <Text key={column.heading} style={styles.playbackValue}>
                  {column[key] ?? "–"}
                </Text>
              ))}
            </View>
          ))}
      </View>
    );
  },
);
PlaybackFacts.displayName = "PlaybackFacts";

type InfoPopup = "cast" | "file" | "credits";

export const InfoList = memo(
  ({
    heading,
    subheading,
    facts,
    time,
    description,
    cast,
    playback,
    upNext,
    fileInfo,
    credits,
    onMoreDetails,
    onRestart,
  }: InfoTabProps) => {
    // Restarting loses the viewer's place, so it takes two presses. Moving
    // away from the row forgets the first.
    const [restartArmed, setRestartArmed] = useState(false);
    // Something to read, opened from a row: it closes back onto that row.
    const [popup, setPopup] = useState<InfoPopup | null>(null);
    const closePopup = useCallback(() => setPopup(null), []);

    const focus = useContext(PanelFocusContext);
    const passages = useMemo(
      () => (description ? splitInfoText(description) : []),
      [description],
    );
    // A tab that does not fit in the panel is read by moving the focus down
    // it, a block at a time; one that fits is left alone, so that DOWN from
    // the tab goes straight to the rows.
    const readByFocus = focus.listOverflows;

    const castGroups = cast ?? [];
    const castLines = useMemo(
      // Not `map(castSummaryLine)`: map's index would be taken for a length.
      () => (cast ?? []).map((group) => castSummaryLine(group)),
      [cast],
    );
    const hasCast = castGroups.length > 0;
    const playbackColumns = playback ?? [];
    const hasDetails = castLines.length > 0 || playbackColumns.length > 0;
    const hasFileInfo = !!fileInfo && fileInfo.length > 0;
    const creditsToShow = hasCredits(credits) ? credits : null;

    // Focus enters the rows on the first of them.
    const firstRow = upNext
      ? "next"
      : hasCast
        ? "cast"
        : hasFileInfo
          ? "file"
          : creditsToShow
            ? "credits"
            : onMoreDetails
              ? "details"
              : "restart";
    const rowEntry = (row: typeof firstRow) => !readByFocus && firstRow === row;

    const popupSubtitle = [heading, subheading]
      .filter((part): part is string => !!part)
      .join(" · ");

    return (
      <>
        {/* The names and the first of the synopsis are one block: the focus
            that brings the text back up brings the names with it. */}
        <ReadBlock
          readByFocus={readByFocus}
          entry={readByFocus}
          testID="info-head"
        >
          {(focused) => (
            <>
              {heading ? <Text style={styles.heading}>{heading}</Text> : null}
              {subheading ? (
                <Text style={styles.subheading}>{subheading}</Text>
              ) : null}
              {facts ? <Text style={styles.fact}>{facts}</Text> : null}
              {time ? <Text style={styles.fact}>{time}</Text> : null}
              {passages.length > 0 ? (
                <Text
                  style={[
                    styles.description,
                    styles.afterTitles,
                    focused && styles.descriptionFocused,
                  ]}
                >
                  {passages[0].text}
                </Text>
              ) : null}
            </>
          )}
        </ReadBlock>
        {passages.slice(1).map((passage, index) => (
          <ReadBlock
            // The text does not change while the panel is open.
            key={index}
            readByFocus={readByFocus}
            spaced={passage.paragraphStart}
            testID={`info-passage-${index + 1}`}
          >
            {(focused) => (
              <Text
                style={[
                  styles.description,
                  focused && styles.descriptionFocused,
                ]}
              >
                {passage.text}
              </Text>
            )}
          </ReadBlock>
        ))}
        {hasDetails ? (
          <ReadBlock readByFocus={readByFocus} spaced testID="info-details">
            {(focused) => (
              <>
                {castLines.map((line) => (
                  <Text
                    key={line}
                    style={[
                      styles.description,
                      focused && styles.descriptionFocused,
                    ]}
                  >
                    {line}
                  </Text>
                ))}
                {playbackColumns.length > 0 ? (
                  <PlaybackFacts columns={playbackColumns} />
                ) : null}
              </>
            )}
          </ReadBlock>
        ) : null}
        <PanelDivider />
        {upNext ? (
          <PanelRow
            label={upNext.label}
            icon="play-skip-forward"
            entry={rowEntry("next")}
            onPress={upNext.onPress}
          />
        ) : null}
        {hasCast ? (
          <PanelRow
            label="Cast"
            icon="people-outline"
            chevron
            entry={rowEntry("cast")}
            onPress={() => setPopup("cast")}
          />
        ) : null}
        {hasFileInfo ? (
          <PanelRow
            label="File information"
            icon="document-text-outline"
            chevron
            entry={rowEntry("file")}
            onPress={() => setPopup("file")}
          />
        ) : null}
        {creditsToShow ? (
          <PanelRow
            label="Credits & licenses"
            icon="ribbon-outline"
            chevron
            entry={rowEntry("credits")}
            onPress={() => setPopup("credits")}
          />
        ) : null}
        {onMoreDetails ? (
          <PanelRow
            label="More details"
            detail="Opens this title's page"
            icon="open-outline"
            chevron
            entry={rowEntry("details")}
            onPress={onMoreDetails}
          />
        ) : null}
        <PanelRow
          label={
            restartArmed ? "Press again to restart" : "Restart from beginning"
          }
          detail={restartArmed ? "Playback starts over from 0:00" : null}
          icon="play-skip-back"
          entry={rowEntry("restart")}
          onPress={() => {
            if (restartArmed) {
              setRestartArmed(false);
              onRestart();
            } else {
              setRestartArmed(true);
            }
          }}
          onBlur={() => setRestartArmed(false)}
        />
        {popup === "cast" && hasCast ? (
          <CastPopup
            groups={castGroups}
            subtitle={popupSubtitle}
            onClose={closePopup}
          />
        ) : null}
        {popup === "file" && fileInfo ? (
          <PanelPopup
            title="File information"
            subtitle={popupSubtitle}
            onClose={closePopup}
            testID="info-popup-file"
          >
            <FileInfoList sections={fileInfo} />
          </PanelPopup>
        ) : null}
        {popup === "credits" && creditsToShow ? (
          <PanelPopup
            title="Credits & licenses"
            subtitle={popupSubtitle}
            onClose={closePopup}
            testID="info-popup-credits"
          >
            <View style={styles.credits}>
              <TVCreditsList credits={creditsToShow} autoFocusFirst />
            </View>
          </PanelPopup>
        ) : null}
      </>
    );
  },
);
InfoList.displayName = "InfoList";

const styles = StyleSheet.create({
  afterTitles: {
    marginTop: 6,
  },
  block: {
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 2,
  },
  blockFocused: {
    backgroundColor: PANEL_COLORS.focusReading,
  },
  credits: {
    paddingHorizontal: 12,
  },
  description: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  descriptionFocused: {
    color: PANEL_COLORS.text,
  },
  fact: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  heading: {
    color: PANEL_COLORS.text,
    fontSize: 16,
    fontWeight: "700",
    marginTop: 2,
  },
  paragraphStart: {
    marginTop: 8,
  },
  playback: {
    gap: 2,
    marginTop: 6,
  },
  playbackHeading: {
    color: PANEL_COLORS.textSecondary,
    flex: 1,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  playbackIcon: {
    paddingTop: 2,
    width: 20,
  },
  playbackLine: {
    flexDirection: "row",
    gap: 8,
  },
  playbackValue: {
    color: PANEL_COLORS.text,
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  subheading: {
    color: PANEL_COLORS.text,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 18,
    marginTop: 2,
  },
});
