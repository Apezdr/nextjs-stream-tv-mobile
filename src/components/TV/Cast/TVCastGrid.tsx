// src/components/TV/Cast/TVCastGrid.tsx
//
// One group of a title's cast for the ten-foot screen: round portraits in
// rows, each with the person's name and who they play, as the website's
// cast grid draws them. Who is in a group, and what stands in for a missing
// photo, is decided in src/utils/cast.ts.
//
// Every face takes the focus: a remote cannot scroll, and the list follows
// the focus down. Pressing one does nothing.
//
// The grid is its own list, and a long cast is never all there. Only the
// rows near the focus are drawn (a series can list hundreds of people, each
// with a picture), and the people past the first 24 are asked for a page at
// a time as the focus nears the end of those held (`onLoadMore`): there is
// nothing to press to see everyone.
//
// Sizes follow the TV Settings screen (13 dp secondary text on a 960×540 dp
// canvas).
import {
  memo,
  ReactElement,
  Ref,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  FlatList,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";

import OptimizedImage from "@/src/components/common/OptimizedImage";
import {
  CastGroup,
  CastPerson,
  CastRow,
  castInitials,
  castRemainderLine,
  castRows,
  castWantsMore,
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

/** What the list says under the faces while a page is on its way. */
export const CAST_LOADING_MORE = "Loading more…";

// The line under the faces, in dp: its text and the space above and below.
const LINE_TEXT = 18;
const LINE_ABOVE = 10;
const LINE_BELOW = 8;

// Rows drawn as the list opens: the first screen and the two rows below it.
const ROWS_AT_FIRST = 6;
// Rows added in one pass as the focus moves on.
const ROWS_PER_PASS = 4;
// How much of the list stays drawn, in screens: three above and below the
// one in view. A held key covers a screen in well under a second, and a row
// that is not drawn cannot take the focus.
const SCREENS_KEPT = 7;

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
  /** The group has people past the ones held, and they can be asked for. */
  hasMore?: boolean;
  /** A page of them is on its way. */
  loadingMore?: boolean;
  /** Asked for as the focus nears the end of the people held. */
  onLoadMore?: () => void;
  /** Drawn above the faces, and scrolls away with them. */
  header?: ReactElement | null;
  /**
   * Room kept, in dp, between the face in focus and the list's edge as the
   * list moves for the focus; what is past the bottom edge fades over it.
   * For a list that reaches the edge of the screen: left to itself Android
   * stops with the row in focus flush against that edge. Android only.
   */
  focusMargin?: number;
  /**
   * The box the list is in: what bounds it, so that it scrolls. The list is
   * as tall as its faces, up to this box.
   */
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
}

const Face = memo(
  ({
    person,
    index,
    width,
    size,
    preferred,
    faceRef,
    onFocus,
  }: {
    person: CastPerson;
    /** Where the person is in the group's people. */
    index: number;
    width: `${number}%`;
    size: number;
    preferred: boolean;
    faceRef?: Ref<View>;
    onFocus: (index: number) => void;
  }) => (
    <Pressable
      ref={faceRef}
      style={({ focused }) => [
        styles.face,
        { width },
        focused && styles.faceFocused,
      ]}
      onFocus={() => onFocus(index)}
      focusable
      isTVSelectable
      hasTVPreferredFocus={preferred}
      accessibilityLabel={
        person.character ? `${person.name}, ${person.character}` : person.name
      }
      testID={`cast-face-${index}`}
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

const FaceRow = memo(
  ({
    row,
    width,
    size,
    preferFirst,
    firstFaceRef,
    onFaceFocus,
  }: {
    row: CastRow;
    width: `${number}%`;
    size: number;
    preferFirst: boolean;
    firstFaceRef?: Ref<View>;
    onFaceFocus: (index: number) => void;
  }) => (
    <View style={styles.row}>
      {row.people.map((person, column) => {
        const index = row.first + column;
        return (
          <Face
            key={person.key}
            person={person}
            index={index}
            width={width}
            size={size}
            preferred={preferFirst && index === 0}
            faceRef={index === 0 ? firstFaceRef : undefined}
            onFocus={onFaceFocus}
          />
        );
      })}
    </View>
  ),
);
FaceRow.displayName = "FaceRow";

const rowKey = (row: CastRow) => row.key;

const TVCastGrid = memo(
  ({
    group,
    columns,
    faceSize = CAST_FACE_SIZE,
    autoFocusFirst = false,
    firstFaceRef,
    hasMore = false,
    loadingMore = false,
    onLoadMore,
    header = null,
    focusMargin = 0,
    style,
    contentContainerStyle,
  }: TVCastGridProps) => {
    const width = `${100 / columns}%` as const;

    // The rows of the last drawing, for castRows to hand back the ones that
    // have not changed. Only read to save work: a row is reused when it
    // holds the very same people, whichever drawing it came from.
    const drawnRows = useRef<CastRow[]>([]);
    const rows = useMemo(() => {
      drawnRows.current = castRows(group.people, columns, drawnRows.current);
      return drawnRows.current;
    }, [group.people, columns]);

    // Read by the focus handler through a ref, so that a page arriving does
    // not hand every face a new handler and redraw the faces in view.
    const paging = useRef({ hasMore, loadingMore, onLoadMore, count: 0 });
    paging.current = {
      hasMore,
      loadingMore,
      onLoadMore,
      count: group.people.length,
    };
    const handleFaceFocus = useCallback(
      (index: number) => {
        const held = paging.current;
        if (
          held.hasMore &&
          !held.loadingMore &&
          held.onLoadMore &&
          castWantsMore(index, held.count, columns)
        ) {
          held.onLoadMore();
        }
      },
      [columns],
    );

    const renderRow = useCallback(
      ({ item }: { item: CastRow }) => (
        <FaceRow
          row={item}
          width={width}
          size={faceSize}
          preferFirst={autoFocusFirst}
          firstFaceRef={firstFaceRef}
          onFaceFocus={handleFaceFocus}
        />
      ),
      [width, faceSize, autoFocusFirst, firstFaceRef, handleFaceFocus],
    );

    // While the rest can still be had the list says nothing: the heading
    // has the count, and the faces keep coming. The line's place is kept
    // all the same, in a list that has more to bring or has grown since it
    // was drawn. A list draws a new page's rows a frame after the page
    // lands: with the line gone in that frame the list was shorter than
    // its scroll position, and Android moved it (21 dp, with the focus on
    // the last row and "Loading more…" showing).
    const [countAtFirst] = useState(group.people.length);
    const keepsLine = hasMore || group.people.length > countAtFirst;
    const remainder = hasMore ? null : castRemainderLine(group);
    const footer = loadingMore ? (
      <Text style={styles.line} testID="cast-loading">
        {CAST_LOADING_MORE}
      </Text>
    ) : remainder ? (
      <Text style={styles.line} testID="cast-remainder">
        {remainder}
      </Text>
    ) : keepsLine ? (
      <View style={styles.linePlace} testID="cast-line-place" />
    ) : null;

    // Android moves a list for the focus until the view in focus clears
    // the list's fading edges, so an edge that fades is also a margin. Only
    // the bottom one is drawn: the top keeps its room without a fade.
    const fadingEdge = useMemo(
      () => (focusMargin > 0 ? { start: 0, end: focusMargin } : undefined),
      [focusMargin],
    );

    return (
      // The box is a view of the grid's own. On TV a list is drawn inside a
      // focus guide that takes no style, so a `style` on the list reaches
      // only the scroller within it: `flex: 1` there left the list 1 dp
      // tall. Left without a style, the scroller shrinks to this box.
      <View style={style}>
        <FlatList
          data={rows}
          keyExtractor={rowKey}
          renderItem={renderRow}
          ListHeaderComponent={header}
          ListFooterComponent={footer}
          contentContainerStyle={contentContainerStyle}
          showsVerticalScrollIndicator={false}
          fadingEdgeLength={fadingEdge}
          initialNumToRender={ROWS_AT_FIRST}
          maxToRenderPerBatch={ROWS_PER_PASS}
          windowSize={SCREENS_KEPT}
          // On by default on Android, where it takes the rows out of view
          // out of the native tree: the focus then finds nothing to move to
          // on the way back up (react-native-tvos #666).
          removeClippedSubviews={false}
        />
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
  initials: {
    color: CAST_COLORS.initials,
    fontSize: 18,
    fontWeight: "600",
  },
  line: {
    color: CAST_COLORS.textSecondary,
    fontSize: 13,
    lineHeight: LINE_TEXT,
    paddingBottom: LINE_BELOW,
    paddingTop: LINE_ABOVE,
    textAlign: "center",
  },
  linePlace: {
    height: LINE_ABOVE + LINE_TEXT + LINE_BELOW,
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
  row: {
    flexDirection: "row",
  },
});
