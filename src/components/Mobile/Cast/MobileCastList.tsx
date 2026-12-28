// src/components/Mobile/Cast/MobileCastList.tsx
//
// Everyone in one group of a title's cast, on the phone: a photo, a name
// and who they play to a row, in the server's order.
//
// The list draws only the rows near what is on screen, and asks for the
// people past the ones it holds as it is scrolled toward its end
// (useCastGroup): there is nothing to press. While a page is on its way it
// says so under the last row; when the rest cannot be had it says how many
// it is showing ("The first 72 of 183").
import { memo, useCallback } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";

import OptimizedImage from "@/src/components/common/OptimizedImage";
import { Colors } from "@/src/constants/Colors";
import {
  CastGroup,
  CastPerson,
  castInitials,
  castRemainderLine,
} from "@/src/utils/cast";

/** What the list says under its rows while a page is on its way. */
export const MOBILE_CAST_LOADING = "Loading more…";

/** A row's height and its photo's size, in dp. */
export const MOBILE_CAST_ROW_HEIGHT = 72;
const PHOTO_SIZE = 52;

// The next page is asked for once less than this many screens of rows is
// left below what is on screen, so that it is there before the viewer
// reaches it. The 24 people a title's page hands over are about two screens
// on a phone: at one screen the list opens without a request and asks as
// it is scrolled. (At a screen and a half it asked as it opened.)
const LOAD_AHEAD_SCREENS = 1;

interface MobileCastListProps {
  group: CastGroup;
  /** The group has people past the ones held, and they can be asked for. */
  hasMore: boolean;
  /** A page of them is on its way. */
  loadingMore: boolean;
  /** Asked for as the list nears the end of the people held. */
  onLoadMore: () => void;
  contentContainerStyle?: StyleProp<ViewStyle>;
}

const Row = memo(({ person }: { person: CastPerson }) => (
  <View
    style={styles.row}
    accessible
    accessibilityLabel={
      person.character ? `${person.name}, ${person.character}` : person.name
    }
  >
    <View style={styles.photo}>
      {/* Under the photo: what shows without one, or until it loads. */}
      <Text style={styles.initials}>{castInitials(person.name)}</Text>
      {person.photo ? (
        <OptimizedImage
          source={person.photo}
          width={PHOTO_SIZE * 3}
          quality={80}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
        />
      ) : null}
    </View>
    <View style={styles.words}>
      <Text style={styles.name} numberOfLines={1}>
        {person.name}
      </Text>
      {person.character ? (
        <Text style={styles.character} numberOfLines={2}>
          {person.character}
        </Text>
      ) : null}
    </View>
  </View>
));
Row.displayName = "Row";

const personKey = (person: CastPerson) => person.key;
const renderRow = ({ item }: { item: CastPerson }) => <Row person={item} />;
const rowLayout = (_data: unknown, index: number) => ({
  length: MOBILE_CAST_ROW_HEIGHT,
  offset: MOBILE_CAST_ROW_HEIGHT * index,
  index,
});

const MobileCastList = memo(
  ({
    group,
    hasMore,
    loadingMore,
    onLoadMore,
    contentContainerStyle,
  }: MobileCastListProps) => {
    const handleEndReached = useCallback(() => {
      if (hasMore && !loadingMore) onLoadMore();
    }, [hasMore, loadingMore, onLoadMore]);

    const remainder = hasMore ? null : castRemainderLine(group);
    const footer = loadingMore ? (
      <View style={styles.footer} testID="mobile-cast-loading">
        <ActivityIndicator size="small" color={Colors.dark.whiteText} />
        <Text style={styles.footerText}>{MOBILE_CAST_LOADING}</Text>
      </View>
    ) : remainder ? (
      <View style={styles.footer}>
        <Text style={styles.footerText} testID="mobile-cast-remainder">
          {remainder}
        </Text>
      </View>
    ) : null;

    return (
      <FlatList
        data={group.people}
        keyExtractor={personKey}
        renderItem={renderRow}
        getItemLayout={rowLayout}
        ListFooterComponent={footer}
        contentContainerStyle={contentContainerStyle}
        onEndReached={handleEndReached}
        onEndReachedThreshold={LOAD_AHEAD_SCREENS}
        initialNumToRender={12}
        windowSize={9}
        showsVerticalScrollIndicator={false}
        testID="mobile-cast-list"
      />
    );
  },
);
MobileCastList.displayName = "MobileCastList";

export default MobileCastList;

const PHOTO_EMPTY = "rgba(255, 255, 255, 0.1)";
const INITIALS_COLOR = "rgba(255, 255, 255, 0.45)";

const styles = StyleSheet.create({
  character: {
    color: Colors.dark.videoDescriptionText,
    fontSize: 14,
    lineHeight: 18,
    marginTop: 1,
  },
  footer: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    justifyContent: "center",
    paddingVertical: 16,
  },
  footerText: {
    color: Colors.dark.videoDescriptionText,
    fontSize: 14,
  },
  initials: {
    color: INITIALS_COLOR,
    fontSize: 17,
    fontWeight: "700",
  },
  name: {
    color: Colors.dark.whiteText,
    fontSize: 16,
    fontWeight: "600",
  },
  photo: {
    alignItems: "center",
    backgroundColor: PHOTO_EMPTY,
    borderRadius: PHOTO_SIZE / 2,
    height: PHOTO_SIZE,
    justifyContent: "center",
    overflow: "hidden",
    width: PHOTO_SIZE,
  },
  row: {
    alignItems: "center",
    flexDirection: "row",
    gap: 14,
    height: MOBILE_CAST_ROW_HEIGHT,
  },
  words: {
    flex: 1,
  },
});
