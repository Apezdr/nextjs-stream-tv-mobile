import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import MobileCastList from "@/src/components/Mobile/Cast/MobileCastList";
import { Colors } from "@/src/constants/Colors";
import { useCastGroup } from "@/src/data/hooks/queries/useCastQueries";
import { useCastViewStore } from "@/src/stores/castViewStore";
import { CastRequest } from "@/src/utils/cast";
import { titleCreditsKey } from "@/src/utils/credits";

/**
 * One title's cast on the phone, everyone in it: a list of photos, names
 * and who they play, in the website's groups (src/utils/cast.ts). An
 * episode has two, "Guest stars" and "Series cast", as tabs; a film and a
 * show have one.
 *
 * Opened from "See all" or the "+N" tile of a cast rail on an info page,
 * which hands the cast it has already loaded through castViewStore: the
 * page draws at once, and on a phone opening it asks for nothing. The
 * people past the ones handed come a page at a time as the list is
 * scrolled toward them (useCastGroup).
 */
export default function MobileCastPage() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    type: "movie" | "tv";
    id: string;
    season?: string;
    episode?: string;
    title?: string;
    // The group whose rail was pressed: the tab the page opens on.
    group?: string;
  }>();

  const key = titleCreditsKey({
    type: params.type,
    id: params.id,
    season: params.season,
    episode: params.episode,
  });
  const handed = useCastViewStore((state) =>
    state.key === key ? state : null,
  );
  const groups = handed?.groups;
  const title = handed?.title ?? params.title ?? "";

  const [activeId, setActiveId] = useState<string | undefined>(params.group);
  const active = groups?.find((group) => group.id === activeId) ?? groups?.[0];
  const tabbed = !!groups && groups.length > 1;

  // The title as its page asked /media for it. An episode is named by both
  // its numbers or by neither.
  const request = useMemo<CastRequest | null>(() => {
    if (!params.id || (params.type !== "movie" && params.type !== "tv")) {
      return null;
    }
    const season = params.season ? parseInt(params.season, 10) : NaN;
    const episode = params.episode ? parseInt(params.episode, 10) : NaN;
    return Number.isFinite(season) && Number.isFinite(episode)
      ? { mediaType: params.type, mediaId: params.id, season, episode }
      : { mediaType: params.type, mediaId: params.id };
  }, [params.type, params.id, params.season, params.episode]);
  const { group, hasMore, loadingMore, loadMore } = useCastGroup(
    active,
    request,
  );

  const listPadding = useMemo(
    () => [styles.listContent, { paddingBottom: insets.bottom + 24 }],
    [insets.bottom],
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerBackButton}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={Colors.dark.whiteText} />
        </TouchableOpacity>
        <View style={styles.headerWords}>
          <Text style={styles.headerTitle} accessibilityRole="header">
            {active && !tabbed ? `${active.label} · ${active.total}` : "Cast"}
          </Text>
          {title ? (
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {title}
            </Text>
          ) : null}
        </View>
      </View>

      {tabbed && active ? (
        <View style={styles.tabs} accessibilityRole="tablist">
          {groups.map((entry) => {
            const selected = entry.id === active.id;
            return (
              <TouchableOpacity
                key={entry.id}
                style={[styles.tab, selected && styles.tabSelected]}
                onPress={() => setActiveId(entry.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                testID={`mobile-cast-tab-${entry.id}`}
              >
                <Text
                  style={[styles.tabText, selected && styles.tabTextSelected]}
                >
                  {entry.label} · {entry.total}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      {active && group ? (
        <MobileCastList
          // A group that replaces another starts from its top.
          key={active.id}
          group={group}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
          contentContainerStyle={listPadding}
        />
      ) : (
        <View style={styles.centered}>
          <Text style={styles.empty}>
            This title's cast is not available right now.
          </Text>
        </View>
      )}
    </View>
  );
}

// The page's ground, as the Credits page has it.
const PAGE_BACKGROUND = "#141414";
const TAB_BACKGROUND = "rgba(255, 255, 255, 0.08)";

const styles = StyleSheet.create({
  centered: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
    padding: 24,
  },
  container: {
    backgroundColor: PAGE_BACKGROUND,
    flex: 1,
  },
  empty: {
    color: Colors.dark.videoDescriptionText,
    fontSize: 15,
    textAlign: "center",
  },
  header: {
    alignItems: "center",
    borderBottomColor: Colors.dark.outline,
    borderBottomWidth: 1,
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  headerBackButton: {
    marginRight: 8,
    padding: 8,
  },
  headerSubtitle: {
    color: Colors.dark.videoDescriptionText,
    fontSize: 13,
    marginTop: 1,
  },
  headerTitle: {
    color: Colors.dark.whiteText,
    fontSize: 18,
    fontWeight: "600",
  },
  headerWords: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  tab: {
    backgroundColor: TAB_BACKGROUND,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  tabSelected: {
    backgroundColor: Colors.dark.whiteText,
  },
  tabText: {
    color: Colors.dark.videoDescriptionText,
    fontSize: 14,
    fontWeight: "600",
  },
  tabTextSelected: {
    color: PAGE_BACKGROUND,
  },
  tabs: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 4,
  },
});
