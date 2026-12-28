// src/components/Mobile/Cast/MobileCastRail.tsx
//
// A group of a title's cast on the phone's info pages: a heading and a row
// of portraits that scrolls sideways. The row is a look at the cast, not
// the cast: it holds the group's first people, and when there are more it
// ends in a "+159" tile and the heading gains "See all 183". Both open the
// full list (the cast screen), which loads the rest as it is scrolled.
import { Ionicons } from "@expo/vector-icons";
import { memo } from "react";
import {
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  TouchableOpacity,
  View,
} from "react-native";

import OptimizedImage from "@/src/components/common/OptimizedImage";
import { Colors } from "@/src/constants/Colors";
import { CastGroup, castRail } from "@/src/utils/cast";

interface MobileCastRailProps {
  group: CastGroup;
  /** The section's heading: "Cast", "Guest Stars". */
  heading: string;
  /** People in the row. The rest are behind "See all". */
  limit: number;
  /** Open the full list on this group. */
  onSeeAll: () => void;
  /** The page's own look for a section heading. */
  headingStyle?: StyleProp<TextStyle>;
}

const MobileCastRail = memo(
  ({ group, heading, limit, onSeeAll, headingStyle }: MobileCastRailProps) => {
    const { people, more } = castRail(group, limit);
    if (people.length === 0) return null;

    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={[styles.heading, headingStyle]}>{heading}</Text>
          {more > 0 ? (
            <TouchableOpacity
              style={styles.seeAll}
              onPress={onSeeAll}
              hitSlop={SEE_ALL_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={`See all ${group.total} of ${heading}`}
              testID={`cast-rail-see-all-${group.id}`}
            >
              <Text style={styles.seeAllText}>See all {group.total}</Text>
              <Ionicons
                name="chevron-forward"
                size={16}
                color={Colors.dark.videoDescriptionText}
              />
            </TouchableOpacity>
          ) : null}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.list}
        >
          {people.map((person) => (
            <View key={person.key} style={styles.member}>
              <View style={styles.portrait}>
                {person.photo ? (
                  <OptimizedImage
                    source={{ uri: person.photo }}
                    style={styles.image}
                    contentFit="cover"
                    priority="normal"
                    width={120}
                    quality={75}
                  />
                ) : (
                  <View style={[styles.image, styles.placeholder]}>
                    <Ionicons
                      name="person"
                      size={40}
                      color={Colors.dark.videoDescriptionText}
                    />
                  </View>
                )}
              </View>
              <View style={styles.info}>
                <Text style={styles.name} numberOfLines={2}>
                  {person.name}
                </Text>
                {person.character ? (
                  <Text style={styles.character} numberOfLines={2}>
                    {person.character}
                  </Text>
                ) : null}
              </View>
            </View>
          ))}
          {more > 0 ? (
            <TouchableOpacity
              style={styles.member}
              onPress={onSeeAll}
              accessibilityRole="button"
              accessibilityLabel={`${more} more: see all ${group.total} of ${heading}`}
              testID={`cast-rail-more-${group.id}`}
            >
              <View style={[styles.portrait, styles.placeholder]}>
                <Text style={styles.moreText}>+{more}</Text>
              </View>
              <View style={styles.info}>
                <Text style={styles.character}>See all</Text>
              </View>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </View>
    );
  },
);
MobileCastRail.displayName = "MobileCastRail";

export default MobileCastRail;

const SEE_ALL_HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

const styles = StyleSheet.create({
  character: {
    color: Colors.dark.videoDescriptionText,
    fontSize: 11,
    textAlign: "center",
  },
  container: {
    marginBottom: 24,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  heading: {
    color: Colors.dark.whiteText,
    fontSize: 18,
    fontWeight: "bold",
  },
  image: {
    height: "100%",
    width: "100%",
  },
  info: {
    alignItems: "center",
  },
  list: {
    gap: 16,
    paddingHorizontal: 4,
  },
  member: {
    width: 80,
  },
  moreText: {
    color: Colors.dark.whiteText,
    fontSize: 18,
    fontWeight: "bold",
  },
  name: {
    color: Colors.dark.whiteText,
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 2,
    textAlign: "center",
  },
  placeholder: {
    alignItems: "center",
    backgroundColor: Colors.dark.cardBackground,
    justifyContent: "center",
  },
  portrait: {
    borderRadius: 8,
    elevation: 2,
    height: 120,
    marginBottom: 8,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    width: 80,
  },
  seeAll: {
    alignItems: "center",
    flexDirection: "row",
    gap: 2,
  },
  seeAllText: {
    color: Colors.dark.videoDescriptionText,
    fontSize: 14,
    fontWeight: "600",
  },
});
