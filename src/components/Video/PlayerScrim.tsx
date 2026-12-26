// src/components/Video/PlayerScrim.tsx
//
// What the TV player draws over the picture, under the captions and the
// controls: the gradients the controls are read against and the even dim of
// a paused picture. The rules are in src/utils/playerScrim.ts.
//
// Each gradient is a still drawing in a view of its own. Only the views'
// opacity and position change, on the native thread: a gradient comes in
// from its edge of the picture as it appears, and goes back as it leaves.
import { memo, useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import {
  PlayerScrimMode,
  SCRIM_GRADIENTS,
  SCRIM_GRADIENT_OUT_MS,
  SCRIM_STRENGTH,
  ScrimGradient,
  ScrimStop,
} from "@/src/utils/playerScrim";

const SCRIM_COLOR = "#000000";

/**
 * A gradient comes in over this long, the top one a little sooner. How long
 * it takes to go is SCRIM_GRADIENT_OUT_MS.
 */
const GRADIENT_IN_MS = 420;
const TOP_GRADIENT_IN_MS = 360;
/** The even dim deepens slowly and lifts at once, at a key press. */
const DIM_IN_MS = 800;
const DIM_OUT_MS = 180;
/**
 * How far out from its place a gradient starts, as a part of its own size:
 * all of it, so it is seen to come in from the edge of the picture.
 */
const BLEED = 1;

/** Which way each gradient darkens, as SVG gradient vector ends. */
const DIRECTION: Record<
  ScrimGradient,
  { x1: string; y1: string; x2: string; y2: string }
> = {
  top: { x1: "0", y1: "0", x2: "0", y2: "1" },
  bottom: { x1: "0", y1: "0", x2: "0", y2: "1" },
  episodes: { x1: "0", y1: "0", x2: "0", y2: "1" },
  right: { x1: "0", y1: "0", x2: "1", y2: "0" },
};

const GradientFill = memo(
  ({ id, stops }: { id: ScrimGradient; stops: readonly ScrimStop[] }) => (
    <Svg width="100%" height="100%" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={id} {...DIRECTION[id]}>
          {stops.map((stop) => (
            <Stop
              key={stop.offset}
              offset={stop.offset}
              stopColor={SCRIM_COLOR}
              stopOpacity={stop.opacity}
            />
          ))}
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  ),
);
GradientFill.displayName = "GradientFill";

/** Runs `value` to `target`: eased out on the way up, in and out back. */
const useStrength = (target: number, inMs: number) => {
  const value = useRef(new Animated.Value(0)).current;
  const shown = useRef(0);
  useEffect(() => {
    const rising = target > shown.current;
    shown.current = target;
    Animated.timing(value, {
      toValue: target,
      duration: rising ? inMs : SCRIM_GRADIENT_OUT_MS,
      easing: rising ? Easing.out(Easing.cubic) : Easing.inOut(Easing.ease),
      useNativeDriver: true,
    }).start();
  }, [target, inMs, value]);
  return value;
};

interface PlayerScrimProps {
  mode: PlayerScrimMode;
  /** The even dim over the whole picture, 0 to 1. */
  dim: number;
}

const PlayerScrim = memo(({ mode, dim }: PlayerScrimProps) => {
  const { width, height } = useWindowDimensions();
  const strength = SCRIM_STRENGTH[mode];
  const top = useStrength(strength.top, TOP_GRADIENT_IN_MS);
  const bottom = useStrength(strength.bottom, GRADIENT_IN_MS);
  const episodes = useStrength(strength.episodes, GRADIENT_IN_MS);
  const right = useStrength(strength.right, GRADIENT_IN_MS);

  const dimValue = useRef(new Animated.Value(0)).current;
  const dimShown = useRef(0);
  useEffect(() => {
    const deeper = dim > dimShown.current;
    dimShown.current = dim;
    Animated.timing(dimValue, {
      toValue: dim,
      duration: deeper ? DIM_IN_MS : DIM_OUT_MS,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: true,
    }).start();
  }, [dim, dimValue]);

  // Each gradient starts off its edge of the picture.
  const offset = (gradient: ScrimGradient, size: number) =>
    SCRIM_GRADIENTS[gradient].extent * size * BLEED;
  const slide = (value: Animated.Value, from: number) =>
    value.interpolate({ inputRange: [0, 1], outputRange: [from, 0] });

  return (
    <View style={styles.fill} pointerEvents="none" focusable={false}>
      <Animated.View
        style={[styles.fill, styles.dim, { opacity: dimValue }]}
        testID="player-scrim-dim"
      />
      <Animated.View
        style={[
          styles.top,
          {
            height: `${SCRIM_GRADIENTS.top.extent * 100}%`,
            opacity: top,
            transform: [{ translateY: slide(top, -offset("top", height)) }],
          },
        ]}
      >
        <GradientFill id="top" stops={SCRIM_GRADIENTS.top.stops} />
      </Animated.View>
      <Animated.View
        style={[
          styles.bottom,
          {
            height: `${SCRIM_GRADIENTS.bottom.extent * 100}%`,
            opacity: bottom,
            transform: [
              { translateY: slide(bottom, offset("bottom", height)) },
            ],
          },
        ]}
      >
        <GradientFill id="bottom" stops={SCRIM_GRADIENTS.bottom.stops} />
      </Animated.View>
      <Animated.View
        style={[
          styles.bottom,
          {
            height: `${SCRIM_GRADIENTS.episodes.extent * 100}%`,
            opacity: episodes,
            transform: [
              { translateY: slide(episodes, offset("episodes", height)) },
            ],
          },
        ]}
      >
        <GradientFill id="episodes" stops={SCRIM_GRADIENTS.episodes.stops} />
      </Animated.View>
      <Animated.View
        style={[
          styles.right,
          {
            width: `${SCRIM_GRADIENTS.right.extent * 100}%`,
            opacity: right,
            transform: [{ translateX: slide(right, offset("right", width)) }],
          },
        ]}
      >
        <GradientFill id="right" stops={SCRIM_GRADIENTS.right.stops} />
      </Animated.View>
    </View>
  );
});
PlayerScrim.displayName = "PlayerScrim";

const styles = StyleSheet.create({
  bottom: {
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
  },
  dim: {
    backgroundColor: SCRIM_COLOR,
  },
  fill: {
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  right: {
    bottom: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  top: {
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
});

export default PlayerScrim;
