// What lies beneath the glass of a control. The web kit paints it on a canvas (`drawTrack`,
// `roundRect`); here it is ordinary views inside the control's GlassCanvas, in the canvas's own
// coordinates (CSS px from its top-left), so the lens bends them live:
//
//   <Track x={x} y={y} length={w} height={h} fillEnd={end} track={tokens.track} accent={tokens.accent} />
//
// What moves follows an Animated value the control writes on every frame, from the same step
// that moves the glass: a value made with `useNativeDriver: true`, so that a frame is a few
// transforms and no React Native layout. (`scaleOptics` is in physics.ts. The web file's `drawLabel`, `drawIcon`
// and `fontFamily` paint text and icons on a canvas, which no control here does: a label is a
// Text and an icon is the Icon of Icon.tsx.)
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { Animated, StyleSheet, View } from 'react-native';

export type TrackProps = {
  /** The track's left end and its centre line, from the canvas's top-left. */
  x: number;
  y: number;
  length: number;
  height: number;
  /** Where the accent fill ends, from the canvas's left: a number, or a value written on every frame. */
  fillEnd: number | Animated.Value | Animated.AnimatedInterpolation<number>;
  track: string;
  accent: string;
  /** The fill's opacity (default 1). */
  fillOpacity?: number | Animated.Value;
};

/** Slider-style track: flat inactive pill plus a flat accent fill ending at `fillEnd`. */
export function Track({ x, y, length, height, fillEnd, track, accent, fillOpacity = 1 }: TrackProps) {
  const long = Math.max(length, 0);
  // The fill is never shorter than a circle, and there is none while it ends at the track's start.
  // It is one pill as long as the track, slid in from the left under the track's own round end.
  const span = Math.max(long - height, 0.001);
  const shift =
    typeof fillEnd === 'number'
      ? Math.min(Math.max(fillEnd - x - height, 0), span) - span
      : fillEnd.interpolate({ inputRange: [x + height, x + height + span], outputRange: [-span, 0], extrapolate: 'clamp' });
  const there = typeof fillEnd === 'number' ? (fillEnd > x ? 1 : 0) : fillEnd.interpolate({ inputRange: [x, x + 0.01], outputRange: [0, 1], extrapolate: 'clamp' });
  const opacity = typeof there === 'number' && typeof fillOpacity === 'number' ? there * fillOpacity : Animated.multiply(there, fillOpacity);
  return (
    <View style={[styles.track, { left: x, top: y - height / 2, width: long, height, borderRadius: height / 2, backgroundColor: track }]}>
      <Animated.View style={[styles.fill, { width: Math.max(long, height), height, borderRadius: height / 2, backgroundColor: accent, opacity, transform: [{ translateX: shift }] }]} />
    </View>
  );
}

export type RoundRectProps = { x: number; y: number; w: number; h: number; r: number; color: string; opacity?: number | Animated.Value | Animated.AnimatedInterpolation<number> };

/** A filled rounded box (the web kit's `roundRect` and the `fill` after it). */
export function RoundRect({ x, y, w, h, r, color, opacity }: RoundRectProps) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  return <Animated.View style={[styles.fill, { left: x, top: y, width: Math.max(w, 0), height: Math.max(h, 0), borderRadius: rr, backgroundColor: color, opacity }]} />;
}

export type DrawnStrokeProps = {
  /** The corners of the stroke, from its start, in the canvas's coordinates. */
  points: readonly (readonly [number, number])[];
  width: number;
  color: string;
  /** How much of the stroke is drawn, 0–1. */
  progress: Animated.Value;
};

/** A stroke with round ends and corners that draws itself in (the web kit's dashed path and its offset). */
export function DrawnStroke({ points, width, color, progress }: DrawnStrokeProps) {
  const legs = points.slice(1).map((to, i) => {
    const from = points[i];
    return { x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2, length: Math.hypot(to[0] - from[0], to[1] - from[1]), angle: Math.atan2(to[1] - from[1], to[0] - from[0]) };
  });
  const whole = legs.reduce((sum, leg) => sum + leg.length, 0) || 1;
  // The share of the way at which the pen is at each corner.
  const stops = points.map((_, i) => legs.slice(0, i).reduce((sum, leg) => sum + leg.length, 0) / whole);
  const dot = { position: 'absolute', left: -width / 2, top: -width / 2, width, height: width, borderRadius: width / 2, backgroundColor: color } as const;
  return (
    <>
      {legs.map((leg, i) => {
        const part = { inputRange: [stops[i], stops[i + 1]], extrapolate: 'clamp' as const };
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: leg.x - leg.length / 2,
              top: leg.y - width / 2,
              width: leg.length,
              height: width,
              backgroundColor: color,
              // It grows from its own start: scaled about its middle, and moved back by what that takes off its near end.
              transform: [{ rotate: `${leg.angle}rad` }, { translateX: progress.interpolate({ ...part, outputRange: [-leg.length / 2, 0] }) }, { scaleX: progress.interpolate({ ...part, outputRange: [0.001, 1] }) }],
            }}
          />
        );
      })}
      {/* The round start, the corners as the pen passes them, and the pen's own round tip. */}
      {points.slice(0, -1).map(([x, y], i) => (
        <Animated.View key={i} style={[dot, { opacity: i ? progress.interpolate({ inputRange: [stops[i] - 0.001, stops[i]], outputRange: [0, 1], extrapolate: 'clamp' }) : 1, transform: [{ translateX: x }, { translateY: y }] }]} />
      ))}
      <Animated.View
        style={[
          dot,
          {
            transform: [
              { translateX: progress.interpolate({ inputRange: stops, outputRange: points.map((p) => p[0]), extrapolate: 'clamp' }) },
              { translateY: progress.interpolate({ inputRange: stops, outputRange: points.map((p) => p[1]), extrapolate: 'clamp' }) },
            ],
          },
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  track: { position: 'absolute', overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0 },
});
