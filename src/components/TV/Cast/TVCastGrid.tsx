// src/components/TV/Cast/TVCastGrid.tsx
//
// One group of a title's cast for the ten-foot screen: round portraits in
// rows, each with the person's name and who they play, as the website's
// cast grid draws them. Who is in a group, and what stands in for a missing
// photo, is decided in src/utils/cast.ts.
//
// Every face takes the focus: a remote cannot scroll, and the list the grid
// sits in follows the focus down it. Pressing one does nothing.
//
// Sizes follow the TV Settings screen (13 dp secondary text on a 960×540 dp
// canvas).
import { memo, Ref } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import OptimizedImage from "@/src/components/common/OptimizedImage";
import {
  CastGroup,
  CastPerson,
  castInitials,
  castRemainderLine,
} from "@/src/utils/cast";

export const CAST_COLORS = {
  active: "#4a9eff",
  faceBorder: "rgba(255, 255, 255, 0.14)",
  faceEmpty: "rgba(255, 255, 255, 0.1)",
  focus: "#FFFFFF",
  focusPlate: "rgba(255, 255, 255, 0.12)",
  initials: "rgba(255, 255, 255, 0.45)",
  onFocus: "#101114",
  text: "#FFFFFF",
  textSecondary: "rgba(255, 255, 255, 0.66)",
} as const;

/** A portrait's width and height, in dp. */
export const CAST_FACE_SIZE = 64;

interface TVCastGridProps {
  group: CastGroup;
  /** Faces to a row. */
  columns: number;
  faceSize?: number;
  /**
   * The first face takes the focus as the grid is drawn. One thing on a
   * screen should ask.
   */
  autoFocusFirst?: boolean;
  /** The first face's node, so that the focus can be sent into the grid. */
  firstFaceRef?: Ref<View>;
}

const Face = memo(
  ({
    person,
    width,
    size,
    preferred,
    faceRef,
    testID,
  }: {
    person: CastPerson;
    width: `${number}%`;
    size: number;
    preferred: boolean;
    faceRef?: Ref<View>;
    testID: string;
  }) => (
    <Pressable
      ref={faceRef}
      style={({ focused }) => [
        styles.face,
        { width },
        focused && styles.faceFocused,
      ]}
      focusable
      isTVSelectable
      hasTVPreferredFocus={preferred}
      accessibilityLabel={
        person.character ? `${person.name}, ${person.character}` : person.name
      }
      testID={testID}
    >
      {({ focused }) => (
        <>
          <View
            style={[
              styles.portrait,
              { width: size, height: size, borderRadius: size / 2 },
              focused && styles.portraitFocused,
            ]}
          >
            {/* Under the photo: what shows without one, or until it loads. */}
            <Text style={styles.initials}>{castInitials(person.name)}</Text>
            {person.photo ? (
              <OptimizedImage
                source={person.photo}
                // The TV draws two pixels to a dp.
                width={size * 2}
                quality={90}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
              />
            ) : null}
          </View>
          <Text style={styles.name} numberOfLines={2}>
            {person.name}
          </Text>
          {person.character ? (
            <Text
              style={[styles.character, focused && styles.characterFocused]}
              numberOfLines={2}
            >
              {person.character}
            </Text>
          ) : null}
        </>
      )}
    </Pressable>
  ),
);
Face.displayName = "Face";

const TVCastGrid = memo(
  ({
    group,
    columns,
    faceSize = CAST_FACE_SIZE,
    autoFocusFirst = false,
    firstFaceRef,
  }: TVCastGridProps) => {
    const width = `${100 / columns}%` as const;
    const remainder = castRemainderLine(group);
    return (
      <View>
        <View style={styles.grid}>
          {group.people.map((person, index) => (
            <Face
              key={person.key}
              person={person}
              width={width}
              size={faceSize}
              preferred={autoFocusFirst && index === 0}
              faceRef={index === 0 ? firstFaceRef : undefined}
              testID={`cast-face-${index}`}
            />
          ))}
        </View>
        {remainder ? (
          <Text style={styles.remainder} testID="cast-remainder">
            {remainder}
          </Text>
        ) : null}
      </View>
    );
  },
);
TVCastGrid.displayName = "TVCastGrid";

export default TVCastGrid;

const styles = StyleSheet.create({
  character: {
    color: CAST_COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 15,
    marginTop: 1,
    textAlign: "center",
  },
  characterFocused: {
    color: CAST_COLORS.text,
  },
  face: {
    alignItems: "center",
    borderRadius: 10,
    paddingBottom: 8,
    paddingHorizontal: 4,
    paddingTop: 8,
  },
  faceFocused: {
    backgroundColor: CAST_COLORS.focusPlate,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  initials: {
    color: CAST_COLORS.initials,
    fontSize: 18,
    fontWeight: "600",
  },
  name: {
    color: CAST_COLORS.text,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 16,
    marginTop: 6,
    textAlign: "center",
  },
  portrait: {
    alignItems: "center",
    backgroundColor: CAST_COLORS.faceEmpty,
    borderColor: CAST_COLORS.faceBorder,
    borderWidth: 2,
    justifyContent: "center",
    overflow: "hidden",
  },
  portraitFocused: {
    borderColor: CAST_COLORS.focus,
  },
  remainder: {
    color: CAST_COLORS.textSecondary,
    fontSize: 13,
    paddingBottom: 8,
    paddingTop: 10,
    textAlign: "center",
  },
});
