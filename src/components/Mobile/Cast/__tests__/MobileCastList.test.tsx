// The phone's list of a cast group: what a row says, when the next page is
// asked for, and what the list says under its rows.
jest.mock("@/src/components/common/OptimizedImage", () => {
  const { View } = jest.requireActual("react-native");
  const Photo = ({ source }: { source: string }) => (
    <View testID="cast-photo" accessibilityHint={source} />
  );
  return { __esModule: true, default: Photo };
});

import React from "react";
import { FlatList, Text } from "react-native";
import {
  ReactTestInstance,
  ReactTestRenderer,
  act,
  create,
} from "react-test-renderer";

import MobileCastList, {
  MOBILE_CAST_LOADING,
  MOBILE_CAST_ROW_HEIGHT,
} from "@/src/components/Mobile/Cast/MobileCastList";
import { castGroups } from "@/src/utils/cast";

const person = (id: number, extra: object = {}) => ({
  id,
  name: `Person ${id}`,
  character: `Role ${id}`,
  profile_path: `/p${id}.jpg`,
  ...extra,
});
/** A film's cast as its page holds it: the first `held` of `total`. */
const castOf = (held: number, total: number, extra: object[] = []) =>
  castGroups(
    {
      cast: Array.from({ length: held }, (_, index) =>
        person(index + 1, extra[index]),
      ),
      castCount: total,
    },
    { isEpisode: false },
  )[0];

const mounted = new Set<ReactTestRenderer>();
afterEach(() => {
  act(() => mounted.forEach((renderer) => renderer.unmount()));
  mounted.clear();
});

function draw(props: Partial<React.ComponentProps<typeof MobileCastList>>) {
  const onLoadMore = jest.fn();
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <MobileCastList
        group={castOf(24, 183)}
        hasMore={false}
        loadingMore={false}
        onLoadMore={onLoadMore}
        {...props}
      />,
    );
  });
  mounted.add(renderer);
  return { root: renderer.root, onLoadMore };
}

const words = (root: ReactTestInstance) =>
  root
    .findAllByType(Text)
    .map((text) => text.props.children)
    .filter((children): children is string => typeof children === "string");
const reachEnd = (root: ReactTestInstance) =>
  act(() => root.findByType(FlatList).props.onEndReached({}));

describe("MobileCastList", () => {
  it("gives each person a row with a name and who they play", () => {
    const { root } = draw({ group: castOf(3, 3) });
    expect(words(root)).toEqual(
      expect.arrayContaining(["Person 1", "Role 1", "Person 3", "Role 3"]),
    );
    expect(root.findByType(FlatList).props.data).toHaveLength(3);
    // Every row is the same height: the list need not measure them.
    expect(root.findByType(FlatList).props.getItemLayout(null, 4)).toEqual({
      length: MOBILE_CAST_ROW_HEIGHT,
      offset: MOBILE_CAST_ROW_HEIGHT * 4,
      index: 4,
    });
  });

  it("draws initials for a person without a photo, and no line for one without a part", () => {
    const { root } = draw({
      group: castOf(2, 2, [
        { name: "Rebecca Ferguson", profile_path: null, character: "" },
      ]),
    });
    expect(words(root)).toContain("RF");
    expect(words(root)).not.toContain("Role 1");
    // The other person's photo, at the size TMDB is asked for.
    const photos = root.findAllByProps({ testID: "cast-photo" });
    expect(
      photos.some((photo) =>
        String(photo.props.accessibilityHint).endsWith("/p2.jpg"),
      ),
    ).toBe(true);
  });

  it("asks for the next page as the list nears its end, while there is one", () => {
    const more = draw({ hasMore: true });
    reachEnd(more.root);
    expect(more.onLoadMore).toHaveBeenCalledTimes(1);

    // Not while a page is on its way, and not when there is none.
    const busy = draw({ hasMore: true, loadingMore: true });
    reachEnd(busy.root);
    expect(busy.onLoadMore).not.toHaveBeenCalled();
    const whole = draw({ group: castOf(7, 7) });
    reachEnd(whole.root);
    expect(whole.onLoadMore).not.toHaveBeenCalled();
  });

  it("says a page is on its way, and nothing while the rest can still be had", () => {
    const waiting = draw({ hasMore: true });
    expect(words(waiting.root)).not.toContain(MOBILE_CAST_LOADING);
    expect(
      waiting.root.findAllByProps({ testID: "mobile-cast-remainder" }),
    ).toEqual([]);

    const loading = draw({ hasMore: true, loadingMore: true });
    expect(words(loading.root)).toContain(MOBILE_CAST_LOADING);
  });

  it("says how many it shows when the rest cannot be had", () => {
    const { root } = draw({ group: castOf(24, 183), hasMore: false });
    expect(words(root)).toContain("The first 24 of 183");
    // A list that arrived whole says nothing.
    const whole = draw({ group: castOf(7, 7) });
    expect(words(whole.root).some((line) => line.startsWith("The first"))).toBe(
      false,
    );
  });
});
