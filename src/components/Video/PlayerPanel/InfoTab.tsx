// src/components/Video/PlayerPanel/InfoTab.tsx
//
// The Info tab of the TV player's settings panel: what is playing, in the
// server's own words, and the two things to do about it.
import { memo, useContext, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import {
  PANEL_COLORS,
  PanelDivider,
  PanelFocusContext,
  PanelRow,
  usePanelRowFocus,
} from "./PanelRow";

import { splitInfoText } from "@/src/utils/playerPanel";

export interface InfoTabProps {
  /** The film's title, or the show's. */
  heading?: string | null;
  /** The episode's title, under the show's. */
  subheading?: string | null;
  /**
   * The synopsis, drawn word for word: on some titles it carries the
   * license and attribution text.
   */
  description?: string | null;
  /** Leave the player for the title's page. */
  onMoreDetails?: () => void;
  onRestart: () => void;
}

/** A passage of the synopsis: focusable while the text is read by focus. */
const Passage = memo(
  ({
    text,
    spaced,
    readByFocus,
    entry,
    testID,
  }: {
    text: string;
    spaced: boolean;
    readByFocus: boolean;
    entry: boolean;
    testID: string;
  }) => {
    const focus = usePanelRowFocus(entry);
    const { showsFocus } = focus;
    return (
      <Pressable
        ref={focus.ref}
        style={({ focused }) => [
          styles.passage,
          spaced && styles.paragraphStart,
          showsFocus(focused) && styles.passageFocused,
        ]}
        focusable={readByFocus}
        isTVSelectable={readByFocus}
        onFocus={focus.onFocus}
        nextFocusLeft={focus.nextFocusLeft}
        nextFocusRight={focus.nextFocusRight}
        testID={testID}
      >
        {({ focused }) => (
          <Text
            style={[
              styles.description,
              showsFocus(focused) && styles.descriptionFocused,
            ]}
          >
            {text}
          </Text>
        )}
      </Pressable>
    );
  },
);
Passage.displayName = "Passage";

export const InfoList = memo(
  ({
    heading,
    subheading,
    description,
    onMoreDetails,
    onRestart,
  }: InfoTabProps) => {
    // Restarting loses the viewer's place, so it takes two presses. Moving
    // away from the row forgets the first.
    const [restartArmed, setRestartArmed] = useState(false);

    const focus = useContext(PanelFocusContext);
    const passages = useMemo(
      () => (description ? splitInfoText(description) : []),
      [description],
    );
    // A remote cannot scroll text, only move the focus. A synopsis that
    // does not fit in the panel is read by moving the focus down it, one
    // passage at a time; one that fits is left alone, so that DOWN from
    // the tab goes straight to the rows.
    const readByFocus = focus.listOverflows && passages.length > 0;

    return (
      <>
        <View style={styles.titles}>
          {heading ? <Text style={styles.heading}>{heading}</Text> : null}
          {subheading ? (
            <Text style={styles.subheading}>{subheading}</Text>
          ) : null}
        </View>
        {passages.map((passage, index) => (
          <Passage
            // The text does not change while the panel is open.
            key={index}
            text={passage.text}
            spaced={passage.paragraphStart && index > 0}
            readByFocus={readByFocus}
            entry={readByFocus && index === 0}
            testID={`info-passage-${index}`}
          />
        ))}
        <PanelDivider />
        {onMoreDetails ? (
          <PanelRow
            label="More details"
            detail="Opens this title's page"
            icon="open-outline"
            chevron
            entry={!readByFocus}
            onPress={onMoreDetails}
          />
        ) : null}
        <PanelRow
          label={
            restartArmed ? "Press again to restart" : "Restart from beginning"
          }
          detail={restartArmed ? "Playback starts over from 0:00" : null}
          icon="play-skip-back"
          entry={!readByFocus && !onMoreDetails}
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
      </>
    );
  },
);
InfoList.displayName = "InfoList";

const styles = StyleSheet.create({
  description: {
    color: PANEL_COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  descriptionFocused: {
    color: PANEL_COLORS.text,
  },
  heading: {
    color: PANEL_COLORS.text,
    fontSize: 16,
    fontWeight: "700",
  },
  paragraphStart: {
    marginTop: 8,
  },
  passage: {
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 2,
  },
  passageFocused: {
    backgroundColor: PANEL_COLORS.focusReading,
  },
  subheading: {
    color: PANEL_COLORS.text,
    fontSize: 13,
    fontWeight: "600",
    marginTop: 2,
  },
  titles: {
    paddingBottom: 4,
    paddingHorizontal: 12,
    paddingTop: 4,
  },
});
