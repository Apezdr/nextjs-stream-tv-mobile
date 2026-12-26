// src/components/Video/PlayerPanel/AudioTab.tsx
//
// The Audio tab of the TV player's settings panel: the stream's audio
// languages, and the sound formats of the one that is playing.
import type { AudioTrack } from "expo-video";
import { memo, useCallback, useMemo } from "react";

import { PanelRow, PanelSectionTitle } from "./PanelRow";

import { AudioFormatOption } from "@/src/hooks/useAudioFormats";
import {
  AudioLanguageOption,
  audioTracksEqual,
  effectiveAudioLanguage,
  effectiveAudioTrack,
  groupAudioTracksByLanguage,
  isDescriptiveAudioTrack,
} from "@/src/hooks/useAudioTracks";

export interface AudioTabProps {
  audioTracks: AudioTrack[];
  selectedAudioTrack: AudioTrack | null;
  onAudioTrackChange: (track: AudioTrack) => void;
  // Sound-format renditions of the active language (Android-only in
  // practice; empty elsewhere).
  formatOptions?: AudioFormatOption[];
  selectedFormatGroupId?: string | null;
  // True while the player is choosing the track itself.
  isAutoFormat?: boolean;
  // Whether this runtime can return to automatic selection.
  canSelectAuto?: boolean;
  onSelectAuto?: () => void;
}

export const AudioList = memo(
  ({
    audioTracks,
    selectedAudioTrack,
    onAudioTrackChange,
    formatOptions = [],
    selectedFormatGroupId = null,
    isAutoFormat = false,
    canSelectAuto = false,
    onSelectAuto,
  }: AudioTabProps) => {
    // One row per distinct language — codec/channel renditions of the same
    // language collapse into a single option.
    const languageOptions = useMemo(
      () => groupAudioTracksByLanguage(audioTracks),
      [audioTracks],
    );

    // Must go through effectiveAudioLanguage: player.audioTrack is null while
    // the player is on automatic selection, so reading its language directly
    // marks every row unselected — which both hides the checkmark and defeats
    // the no-op guard below, letting a press on the already-playing language
    // reassign the representative track and silently drop 5.1 to stereo.
    const selectedLanguage = effectiveAudioLanguage(
      selectedAudioTrack,
      audioTracks,
    );

    // Whether what is playing is a commentary / audio-description track, so
    // the language row and its commentary row never tick together.
    const selectedIsDescriptive = isDescriptiveAudioTrack(
      effectiveAudioTrack(selectedAudioTrack, audioTracks),
    );

    const isOptionSelected = useCallback(
      (option: AudioLanguageOption) => {
        if (!option.language) {
          return audioTracksEqual(option.track, selectedAudioTrack);
        }
        if (option.language !== selectedLanguage) return false;
        return option.descriptive === selectedIsDescriptive;
      },
      [selectedLanguage, selectedAudioTrack, selectedIsDescriptive],
    );

    const languageSectionVisible = languageOptions.length >= 2;
    const formatSectionVisible = formatOptions.length >= 2;
    // A list of languages says what it is. A list of formats does not (its
    // first row is "Auto"), so it is always titled, and the languages are
    // titled only to tell the two lists apart.
    const showLanguageHeader = languageSectionVisible && formatSectionVisible;
    // Automatic selection lands on the best format the device can actually
    // decode, so it stays offered as a real choice — but only where the
    // runtime can return to it. On runtimes without that support the row is
    // shown only while it is already active, since the only other lever (a
    // null track) mutes the player.
    const autoRowVisible = canSelectAuto || isAutoFormat;

    // Focus enters on what is playing: its language, or with no language
    // list, its format.
    const languageEntry = languageSectionVisible
      ? languageOptions.find(isOptionSelected)?.key
      : undefined;
    const autoIsEntry =
      languageEntry === undefined && autoRowVisible && isAutoFormat;
    const formatEntry =
      languageEntry !== undefined || autoIsEntry
        ? undefined
        : formatOptions.find(
            (option) =>
              option.groupId === selectedFormatGroupId && option.isSupported,
          )?.groupId;

    // On Auto, the format the player landed on is named under "Auto", not
    // ticked: two ticks in one list read as two choices.
    const resolvedFormat = isAutoFormat
      ? formatOptions.find((option) => option.groupId === selectedFormatGroupId)
      : undefined;

    return (
      <>
        {languageSectionVisible && (
          <>
            {showLanguageHeader && (
              <PanelSectionTitle>Language</PanelSectionTitle>
            )}
            {languageOptions.map((option) => {
              const applied = isOptionSelected(option);
              return (
                <PanelRow
                  key={option.key}
                  label={option.label}
                  applied={applied}
                  entry={option.key === languageEntry}
                  // Re-selecting the active language is a no-op: assigning
                  // the representative track would force a specific
                  // rendition of a language that's already playing.
                  onPress={() => {
                    if (!applied) onAudioTrackChange(option.track);
                  }}
                  accessibilityLabel={`Audio ${option.label}`}
                />
              );
            })}
          </>
        )}
        {formatSectionVisible && (
          <>
            <PanelSectionTitle>Sound format</PanelSectionTitle>
            {autoRowVisible && (
              <PanelRow
                label="Auto"
                detail={
                  resolvedFormat ? `Playing: ${resolvedFormat.label}` : null
                }
                applied={isAutoFormat}
                entry={autoIsEntry}
                onPress={() => {
                  if (!isAutoFormat) onSelectAuto?.();
                }}
                accessibilityLabel="Sound format Auto"
              />
            )}
            {formatOptions.map((option) => (
              <PanelRow
                key={`format:${option.groupId}`}
                label={option.label}
                detail={
                  option.isSupported ? null : "Not supported on this device"
                }
                applied={
                  !isAutoFormat && option.groupId === selectedFormatGroupId
                }
                disabled={!option.isSupported}
                entry={option.groupId === formatEntry}
                onPress={() => {
                  if (option.groupId !== selectedFormatGroupId) {
                    onAudioTrackChange(option.track);
                  }
                }}
                accessibilityLabel={`Sound format ${option.label}`}
              />
            ))}
          </>
        )}
      </>
    );
  },
);
AudioList.displayName = "AudioList";
