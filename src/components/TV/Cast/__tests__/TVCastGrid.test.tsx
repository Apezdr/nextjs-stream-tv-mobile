// The grid of a cast's faces: what is drawn of a long list, when the next
// page is asked for, and what the list says under its faces.
// A photo that counts how often it was put on screen: a face drawn again
// in a new view puts its photo there a second time.
const mockPhotosDrawn: Record<string, number> = {};
jest.mock("@/src/components/common/OptimizedImage", () => {
  const { useEffect } = jest.requireActual("react");
  const Photo = ({ source }: { source: string }) => {
    useEffect(() => {
      mockPhotosDrawn[source] = (mockPhotosDrawn[source] ?? 0) + 1;
    }, [source]);
    return null;
  };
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

import TVCastGrid, {
  CAST_LOADING_MORE,
} from "@/src/components/TV/Cast/TVCastGrid";
import {
  CastGroup,
  CastPage,
  castGroupWithPages,
  castGroups,
} from "@/src/utils/cast";

const peopleFrom = (first: number, count: number, photos = false) =>
  Array.from({ length: count }, (_, index) => ({
    id: first + index,
    name: `Person ${first + index}`,
    character: `Role ${first + index}`,
    profile_path: photos ? `/p${first + index}.jpg` : null,
  }));

/** The first 24 of a cast of `total`, as a title's own answer holds them. */
const castOf = (total: number, held = 24, photos = false): CastGroup =>
  castGroups(
    { cast: peopleFrom(1, held, photos), castCount: total },
    { isEpisode: false },
  )[0];
const pageOf = (
  total: number,
  first: number,
  count: number,
  photos = false,
): CastPage => ({
  total,
  people: peopleFrom(first, count, photos),
});

const mounted = new Set<ReactTestRenderer>();
beforeEach(() => {
  Object.keys(mockPhotosDrawn).forEach((source) => {
    delete mockPhotosDrawn[source];
  });
});
afterEach(() => {
  act(() => mounted.forEach((renderer) => renderer.unmount()));
  mounted.clear();
});

type GridProps = React.ComponentProps<typeof TVCastGrid>;

function draw(props: GridProps) {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<TVCastGrid {...props} />);
  });
  mounted.add(renderer);
  return {
    root: renderer.root,
    update: (next: Partial<GridProps>) =>
      act(() => renderer.update(<TVCastGrid {...props} {...next} />)),
  };
}

/**
 * The faces drawn, in order. Found by the component's name: React Native
 * wraps Pressable on export, so the import is not the type drawn.
 */
const faces = (root: ReactTestInstance) =>
  root.findAll((node) => {
    if (typeof node.type === "string") return false;
    const type = node.type as { displayName?: string; name?: string };
    return (
      (type.displayName ?? type.name) === "Pressable" &&
      String(node.props.testID).startsWith("cast-face-")
    );
  });
const face = (root: ReactTestInstance, index: number) => {
  const found = faces(root).find(
    (node) => node.props.testID === `cast-face-${index}`,
  );
  if (!found) throw new Error(`Face ${index} is not drawn`);
  return found;
};
const focus = (root: ReactTestInstance, index: number) =>
  act(() => face(root, index).props.onFocus());
/** How many times the line's empty place is drawn under the faces. */
const linePlaces = (root: ReactTestInstance) =>
  root.findAll(
    (node) =>
      typeof node.type === "string" && node.props.testID === "cast-line-place",
  ).length;
const words = (root: ReactTestInstance) =>
  root
    .findAllByType(Text)
    .map((text) => text.props.children)
    .filter((children): children is string => typeof children === "string");

describe("TVCastGrid", () => {
  it("draws the people in rows, each with a name and who they play", () => {
    const { root } = draw({ group: castOf(7, 7), columns: 5 });
    const list = root.findByType(FlatList);
    expect(
      list.props.data.map((row: { people: unknown[] }) => row.people.length),
    ).toEqual([5, 2]);
    expect(faces(root)).toHaveLength(7);
    expect(face(root, 6).props.accessibilityLabel).toBe("Person 7, Role 7");
    expect(words(root)).toEqual(
      expect.arrayContaining(["P7", "Person 7", "Role 7"]),
    );
  });

  it("gives the first face the focus only when asked to", () => {
    const preferred = (root: ReactTestInstance) =>
      faces(root)
        .filter((node) => node.props.hasTVPreferredFocus)
        .map((node) => node.props.testID);
    const asked = draw({
      group: castOf(7, 7),
      columns: 5,
      autoFocusFirst: true,
    });
    expect(preferred(asked.root)).toEqual(["cast-face-0"]);
    const unasked = draw({ group: castOf(7, 7), columns: 5 });
    expect(preferred(unasked.root)).toEqual([]);
  });

  it("draws only the first rows of a long cast", () => {
    const group = castGroupWithPages(castOf(500), [pageOf(500, 25, 476)]);
    const { root } = draw({ group, columns: 5 });
    expect(root.findByType(FlatList).props.data).toHaveLength(100);
    expect(faces(root).length).toBeLessThan(60);
    // Rows out of view stay in the native tree, or the focus could not
    // come back up to them.
    expect(root.findByType(FlatList).props.removeClippedSubviews).toBe(false);
  });

  describe("asking for more", () => {
    it("asks when the focus reaches the last two rows, and not before", () => {
      const onLoadMore = jest.fn();
      const { root } = draw({
        group: castOf(183),
        columns: 5,
        hasMore: true,
        onLoadMore,
      });
      // Rows of 5, 5, 5, 5 and 4.
      focus(root, 0);
      focus(root, 14);
      expect(onLoadMore).not.toHaveBeenCalled();
      focus(root, 15);
      expect(onLoadMore).toHaveBeenCalledTimes(1);
      focus(root, 23);
      expect(onLoadMore).toHaveBeenCalledTimes(2);
    });

    it("does not ask while a page is on its way, or when there is no more", () => {
      const onLoadMore = jest.fn();
      const { root, update } = draw({
        group: castOf(183),
        columns: 5,
        hasMore: true,
        loadingMore: true,
        onLoadMore,
      });
      focus(root, 23);
      update({ hasMore: false, loadingMore: false });
      focus(root, 23);
      expect(onLoadMore).not.toHaveBeenCalled();
    });

    it("asks again from the new end once a page has arrived", () => {
      const onLoadMore = jest.fn();
      const first = castOf(183);
      const { root, update } = draw({
        group: first,
        columns: 5,
        hasMore: true,
        onLoadMore,
      });
      update({ group: castGroupWithPages(first, [pageOf(183, 25, 5)]) });
      // 29 people: rows of 5 × 5 and 4. Row 3 is no longer near the end.
      focus(root, 15);
      expect(onLoadMore).not.toHaveBeenCalled();
      focus(root, 20);
      expect(onLoadMore).toHaveBeenCalledTimes(1);
    });

    it("leaves the faces already drawn in place when a page arrives", () => {
      const first = castOf(183, 24, true);
      const { root, update } = draw({
        group: first,
        columns: 5,
        hasMore: true,
        onLoadMore: jest.fn(),
      });
      const photo = (id: number) =>
        mockPhotosDrawn[`https://image.tmdb.org/t/p/h632/p${id}.jpg`];
      expect([1, 20, 21, 24].map(photo)).toEqual([1, 1, 1, 1]);
      const handler = face(root, 23).props.onFocus;

      // The last row holds four, and the page fills it: a face in it that
      // has the focus must not be drawn again in a new view.
      update({ group: castGroupWithPages(first, [pageOf(183, 25, 5, true)]) });
      expect(faces(root)).toHaveLength(29);
      expect(face(root, 24).props.accessibilityLabel).toBe(
        "Person 25, Role 25",
      );
      expect([1, 20, 21, 24, 25, 29].map(photo)).toEqual([1, 1, 1, 1, 1, 1]);
      // Nor is a face that did not change given anything new to draw.
      expect(face(root, 23).props.onFocus).toBe(handler);
    });
  });

  describe("under the faces", () => {
    it("says nothing while the rest can still be had", () => {
      const { root } = draw({ group: castOf(183), columns: 5, hasMore: true });
      expect(words(root)).not.toContain("The first 24 of 183");
      expect(words(root)).not.toContain(CAST_LOADING_MORE);
    });

    it("says a page is on its way", () => {
      const { root } = draw({
        group: castOf(183),
        columns: 5,
        hasMore: true,
        loadingMore: true,
      });
      expect(words(root)).toContain(CAST_LOADING_MORE);
      expect(words(root)).not.toContain("The first 24 of 183");
    });

    it("says it is not showing everyone when the rest cannot be had", () => {
      const { root } = draw({ group: castOf(183), columns: 5 });
      expect(words(root)).toContain("The first 24 of 183");
    });

    it("says nothing when everyone is there", () => {
      const { root } = draw({ group: castOf(7, 7), columns: 5 });
      expect(root.findAllByProps({ testID: "cast-remainder" })).toEqual([]);
      expect(root.findAllByProps({ testID: "cast-loading" })).toEqual([]);
      expect(linePlaces(root)).toBe(0);
    });

    // A line that came and went with each page left the list shorter for a
    // frame as a page landed, and the list moved under the focus.
    it("keeps the line's place while more can come, and once the list has grown", () => {
      const cast = castOf(60);
      const { root, update } = draw({
        group: cast,
        columns: 5,
        hasMore: true,
      });
      expect(linePlaces(root)).toBe(1);

      update({ hasMore: true, loadingMore: true });
      expect(words(root)).toContain(CAST_LOADING_MORE);
      expect(linePlaces(root)).toBe(0);

      update({
        group: castGroupWithPages(cast, [pageOf(60, 25, 36)]),
        hasMore: false,
        loadingMore: false,
      });
      expect(words(root)).not.toContain(CAST_LOADING_MORE);
      expect(root.findAllByProps({ testID: "cast-remainder" })).toEqual([]);
      expect(linePlaces(root)).toBe(1);
    });
  });

  // Android stops moving a list for the focus once the view in focus is
  // clear of the list's fading edges: the edge is the margin.
  it("keeps the face in focus off the list's edge when given a margin", () => {
    const plain = draw({ group: castOf(40, 40), columns: 8 }).root;
    expect(plain.findByType(FlatList).props.fadingEdgeLength).toBeUndefined();

    const { root } = draw({
      group: castOf(40, 40),
      columns: 8,
      focusMargin: 28,
    });
    // Only the bottom edge is drawn as a fade.
    expect(root.findByType(FlatList).props.fadingEdgeLength).toEqual({
      start: 0,
      end: 28,
    });
  });

  it("draws a heading above the faces when given one", () => {
    const { root } = draw({
      group: castOf(7, 7),
      columns: 5,
      header: <Text>Cast · 7</Text>,
    });
    expect(words(root)[0]).toBe("Cast · 7");
  });
});
