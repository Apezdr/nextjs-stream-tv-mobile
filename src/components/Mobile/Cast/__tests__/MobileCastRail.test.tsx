// The cast rail on the phone's info pages: who is in it, and when it offers
// the full list.
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@/src/components/common/OptimizedImage", () => ({
  __esModule: true,
  default: () => null,
}));

import React from "react";
import { Text } from "react-native";
import {
  ReactTestInstance,
  ReactTestRenderer,
  act,
  create,
} from "react-test-renderer";

import MobileCastRail from "@/src/components/Mobile/Cast/MobileCastRail";
import { castGroups } from "@/src/utils/cast";

const castOf = (held: number, total: number) =>
  castGroups(
    {
      cast: Array.from({ length: held }, (_, index) => ({
        id: index + 1,
        name: `Person ${index + 1}`,
        character: `Role ${index + 1}`,
        profile_path: index % 2 ? `/p${index + 1}.jpg` : null,
      })),
      castCount: total,
    },
    { isEpisode: false },
  )[0];

const mounted = new Set<ReactTestRenderer>();
afterEach(() => {
  act(() => mounted.forEach((renderer) => renderer.unmount()));
  mounted.clear();
});

function draw(held: number, total: number, limit: number) {
  const onSeeAll = jest.fn();
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <MobileCastRail
        group={castOf(held, total)}
        heading="Cast"
        limit={limit}
        onSeeAll={onSeeAll}
      />,
    );
  });
  mounted.add(renderer);
  return { root: renderer.root, onSeeAll };
}

const words = (root: ReactTestInstance) =>
  root.findAllByType(Text).map((text) => [text.props.children].flat().join(""));
/** The pressable with a test id (the outermost component that carries it). */
const pressable = (root: ReactTestInstance, testID: string) =>
  root.findAll(
    (node) => node.props.testID === testID && !!node.props.onPress,
  )[0];

describe("MobileCastRail", () => {
  it("shows the first people of a long cast, and offers the rest twice", () => {
    const { root, onSeeAll } = draw(24, 183, 10);
    const lines = words(root);
    expect(lines).toContain("Cast");
    expect(lines).toContain("Person 10");
    expect(lines).not.toContain("Person 11");
    expect(lines).toContain("See all 183");
    expect(lines).toContain("+173");

    act(() => pressable(root, "cast-rail-see-all-cast").props.onPress());
    act(() => pressable(root, "cast-rail-more-cast").props.onPress());
    expect(onSeeAll).toHaveBeenCalledTimes(2);
  });

  it("offers nothing more for a cast it shows whole", () => {
    const { root } = draw(7, 7, 10);
    const lines = words(root);
    expect(lines).toContain("Person 7");
    expect(lines.some((line) => line.startsWith("See all"))).toBe(false);
    expect(lines.some((line) => line.startsWith("+"))).toBe(false);
    expect(pressable(root, "cast-rail-see-all-cast")).toBeUndefined();
  });
});
