// src/components/Video/SubtitlePlayer.tsx
import { memo, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { SubtitleStyle, SubtitleBackgroundOption } from "./CaptionControls";

import { loadCaptionCues } from "@/src/data/services/captionService";
import { CaptionClockSource, useCaptionCue } from "@/src/hooks/useCaptionCue";
import { resolveSubtitleOpacity } from "@/src/stores/subtitlePreferencesStore";
import { CaptionCue } from "@/src/utils/captionCues";

interface CaptionTrack {
  srcLang: string;
  url: string;
  lastModified: string;
  sourceServerId: string;
}

interface SubtitlePlayerProps {
  /**
   * The player whose position picks the cue. Read directly (see
   * useCaptionCue), not through the once-a-second `timeUpdate` event the
   * controls draw from.
   */
  player: CaptionClockSource | null | undefined;
  captionURLs?: Record<string, CaptionTrack>;
  selectedCaptionLanguage?: string | null;
  selectedSubtitleStyle?: SubtitleStyle;
  selectedSubtitleBackground?: SubtitleBackgroundOption;
  /**
   * How opaque the caption is drawn, 0-1 (default 1). Applies to the whole
   * caption: its text, shadow and border, and the background behind it.
   */
  selectedSubtitleOpacity?: number;
  /**
   * Multiplier on the caption's size, padding and bottom offset. The
   * caption styles were sized for a video that has the whole screen; over
   * the portrait watch page's 16:9 strip they cover half the picture.
   */
  scale?: number;
}

/**
 * Draws the caption cue for the player's current time over the video.
 * Loads the selected language's file once through the authenticated client
 * (see captionService); the cues are kept, so a re-render never refetches.
 * The cue comes from useCaptionCue, which redraws this only when it changes.
 */
const SubtitlePlayer = memo(
  ({
    player,
    captionURLs,
    selectedCaptionLanguage,
    selectedSubtitleStyle,
    selectedSubtitleBackground,
    selectedSubtitleOpacity,
    scale = 1,
  }: SubtitlePlayerProps) => {
    const subtitleUrl =
      selectedCaptionLanguage && captionURLs?.[selectedCaptionLanguage]?.url
        ? captionURLs[selectedCaptionLanguage].url
        : null;

    const [cues, setCues] = useState<CaptionCue[]>([]);
    useEffect(() => {
      setCues([]);
      if (!subtitleUrl) return;
      let cancelled = false;
      loadCaptionCues(subtitleUrl).then((loaded) => {
        if (!cancelled && loaded) setCues(loaded);
      });
      return () => {
        cancelled = true;
      };
    }, [subtitleUrl]);

    const cue = useCaptionCue(subtitleUrl ? player : null, cues);

    // Use selected style and apply the selected background to textStyle.backgroundColor
    const textStyle = useMemo(() => {
      const chosen = selectedSubtitleStyle?.textStyle;
      const baseSize =
        typeof chosen?.fontSize === "number"
          ? chosen.fontSize
          : styles.subtitleText.fontSize;
      return [
        styles.subtitleText,
        chosen ?? null,
        {
          fontSize: Math.round(baseSize * scale),
          lineHeight: undefined,
          padding: Math.round(styles.subtitleText.padding * scale),
          backgroundColor:
            selectedSubtitleBackground?.backgroundColor || "transparent",
          opacity: resolveSubtitleOpacity(selectedSubtitleOpacity),
        },
      ];
    }, [
      selectedSubtitleStyle,
      selectedSubtitleBackground,
      selectedSubtitleOpacity,
      scale,
    ]);
    const edge = Math.round(styles.subtitleContainer.bottom * scale);
    // Honour the cue's position (ASS {\an8} / VTT line:): top-anchored cues
    // sit at the top edge, middle ones centre on the picture.
    const containerStyle = useMemo(() => {
      if (cue?.position === "top") {
        return [styles.subtitleContainer, { top: edge, bottom: undefined }];
      }
      if (cue?.position === "middle") {
        return [
          styles.subtitleContainer,
          { top: 0, bottom: 0, justifyContent: "center" as const },
        ];
      }
      return [styles.subtitleContainer, { bottom: edge }];
    }, [cue?.position, edge]);

    if (!subtitleUrl || !cue) return null;

    // Styled runs nest inside the cue's Text so the caption style sheet's
    // size, weight, colour and background apply to the whole cue, and each
    // run only adds its italic / bold / underline / colour.
    return (
      <View style={containerStyle} pointerEvents="none">
        <Text style={textStyle} testID="subtitle-text">
          {cue.runs.map((run, index) => (
            <Text
              key={`${index}-${run.text.length}`}
              style={[
                run.italic && styles.italic,
                run.bold && styles.bold,
                run.underline && styles.underline,
                run.color ? { color: run.color } : null,
              ]}
            >
              {run.text}
            </Text>
          ))}
        </Text>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  bold: {
    fontWeight: "bold",
  },
  italic: {
    fontStyle: "italic",
  },
  subtitleContainer: {
    alignItems: "center",
    backgroundColor: "transparent",
    bottom: 50,
    left: 0,
    position: "absolute",
    right: 0,
  },
  // The base the library used to draw with; the caption style sheet's own
  // size and weight (CaptionControls) layer on top.
  subtitleText: {
    alignSelf: "center",
    backgroundColor: "transparent",
    color: "#FFFFFF",
    fontSize: 25,
    fontWeight: "bold",
    padding: 25,
    textAlign: "center",
    textShadowColor: "#000",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 6,
  },
  underline: {
    textDecorationLine: "underline",
  },
});

SubtitlePlayer.displayName = "SubtitlePlayer";

export default SubtitlePlayer;
