import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
} from "react-native";

import TVCastGrid from "@/src/components/TV/Cast/TVCastGrid";
import TVCastTabStrip from "@/src/components/TV/Cast/TVCastTabStrip";
import { FullScreenNotice } from "@/src/components/TV/FullScreenNotice";
import { Colors } from "@/src/constants/Colors";
import { useTVAppState } from "@/src/context/TVAppStateContext";
import { useCastGroup } from "@/src/data/hooks/queries/useCastQueries";
import { useCastViewStore } from "@/src/stores/castViewStore";
import { CastRequest, castGroupHeading } from "@/src/utils/cast";
import { titleCreditsKey } from "@/src/utils/credits";

/** Faces to a row on the full screen. */
const COLUMNS = 8;
const FACE_SIZE = 72;
/**
 * The list reaches the bottom of the screen: the row in focus keeps this
 * far from it, in dp (a TV may not show its outermost edge).
 */
const FOCUS_MARGIN = 28;

/**
 * One title's cast, full screen: faces, names and who they play, in the
 * website's groups (src/utils/cast.ts).
 *
 * Opened from a media-info screen's Cast tile, which hands the cast it has
 * already loaded through castViewStore: opening asks for nothing. A group
 * with more people than were handed is continued a page at a time as the
 * focus goes down it (useCastGroup). A film and a show have one group; were
 * an episode's cast handed, its groups would be tabs, as they are in the
 * player.
 */
export default function TitleCastPage() {
  const { setMode } = useTVAppState();
  const params = useLocalSearchParams<{
    type: "movie" | "tv";
    id: string;
    title?: string;
  }>();

  useEffect(() => {
    setMode("media-info");
  }, [setMode]);

  const key = titleCreditsKey({ type: params.type, id: params.id });
  const handed = useCastViewStore((state) =>
    state.key === key ? state : null,
  );
  const groups = handed?.groups;
  const title = handed?.title ?? params.title ?? "";

  const [activeId, setActiveId] = useState(groups?.[0]?.id);
  const active = groups?.find((group) => group.id === activeId) ?? groups?.[0];
  const tabbed = !!groups && groups.length > 1;

  // The title as its page asked /media for it: a film, or a show's own cast.
  const request = useMemo<CastRequest | null>(
    () =>
      params.id && (params.type === "movie" || params.type === "tv")
        ? { mediaType: params.type, mediaId: params.id }
        : null,
    [params.type, params.id],
  );
  const { group, hasMore, loadingMore, loadMore } = useCastGroup(
    active,
    request,
  );

  const firstFace = useRef<View>(null);
  const enterFaces = useCallback(() => {
    firstFace.current?.requestTVFocus();
  }, []);

  const goBack = useCallback(() => {
    router.back();
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      goBack();
      return true;
    });
    return () => sub.remove();
  }, [goBack]);

  if (!groups || !active || !group) {
    return (
      <View style={styles.container}>
        <FullScreenNotice
          title="No cast to show"
          message="This title's cast is not available right now."
          icon="people-outline"
          actions={[{ label: "Go back", onPress: goBack, preferred: true }]}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {tabbed ? (
          <View style={styles.tabs}>
            <TVCastTabStrip
              groups={groups}
              activeId={active.id}
              onActivate={setActiveId}
              onEnter={enterFaces}
              autoFocus
            />
          </View>
        ) : (
          <Text style={styles.heading}>{castGroupHeading(group)}</Text>
        )}
      </View>
      <TVFocusGuideView autoFocus style={styles.listGuide}>
        <TVCastGrid
          // A group that replaces another starts from its top.
          key={active.id}
          group={group}
          columns={COLUMNS}
          faceSize={FACE_SIZE}
          autoFocusFirst={!tabbed}
          firstFaceRef={firstFace}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
          focusMargin={FOCUS_MARGIN}
          style={styles.list}
          contentContainerStyle={styles.scrollContent}
        />
      </TVFocusGuideView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#141414",
    flex: 1,
  },
  header: {
    paddingBottom: 8,
    paddingHorizontal: 40,
    paddingTop: 28,
  },
  heading: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 1,
    marginTop: 6,
    textTransform: "uppercase",
  },
  list: {
    flex: 1,
  },
  listGuide: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 32,
    paddingHorizontal: 32,
    paddingTop: 4,
  },
  tabs: {
    marginLeft: -12,
    marginTop: 6,
  },
  title: {
    color: Colors.dark.whiteText,
    fontSize: 28,
    fontWeight: "bold",
  },
});
