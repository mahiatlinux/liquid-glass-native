// The controls' icon set: thirteen glyphs on a 24 × 24 grid, stroked with round ends.
//
//   <Icon name="volume" size={16} color="#737373" />
//   <StrokePath d="M5 12h14" size={18} color="#fff" strokeWidth={2.25} />      // any such path
//
// The web kit draws them as SVG. Here they are views, so the kit needs no drawing library: a
// circle is a ring, and a path is cut into straight strokes with round ends, as many on a curve as
// its bend needs (a sixteenth of a unit off at most). `currentColor` is the `color` prop.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { resolveColor } from '../engine';

export const iconNames = ['sun', 'moon', 'plus', 'minus', 'check', 'close', 'search', 'arrow-right', 'chevron-down', 'settings', 'bell', 'volume', 'sparkle'] as const;

export type IconName = (typeof iconNames)[number];

// 24 × 24 stroke paths; circles are [cx, cy, r].
export const iconShapes: Record<IconName, { paths: string[]; circles?: [number, number, number][] }> = {
  sun: {
    circles: [[12, 12, 4]],
    paths: ['M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4'],
  },
  moon: { paths: ['M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z'] },
  plus: { paths: ['M12 5v14M5 12h14'] },
  minus: { paths: ['M5 12h14'] },
  check: { paths: ['m5 12.5 4.5 4.5L19 7.5'] },
  close: { paths: ['M6 6l12 12M18 6 6 18'] },
  search: { circles: [[11, 11, 6.5]], paths: ['m16 16 4.5 4.5'] },
  'arrow-right': { paths: ['M4.5 12h15M13.5 6l6 6-6 6'] },
  'chevron-down': { paths: ['m6 9 6 6 6-6'] },
  settings: {
    circles: [[12, 12, 3]],
    paths: [
      'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z',
    ],
  },
  bell: { paths: ['M18 8.5a6 6 0 1 0-12 0c0 7-3 8.5-3 8.5h18s-3-1.5-3-8.5Z', 'M13.7 20.5a2 2 0 0 1-3.4 0'] },
  volume: { paths: ['M11 5 6 9H2.5v6H6l5 4V5Z', 'M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13'] },
  sparkle: { paths: ['M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7Z'] },
};

type Point = [number, number];
/** A straight stroke, in the path's own units: its middle, length and angle (radians). */
type Stroke = { x: number; y: number; length: number; angle: number };

/** How far a curve's strokes may lie off the curve (units of the 24 × 24 grid). */
const TOLERANCE = 1 / 16;

/** The points along an SVG arc from `from` to `to`, `from` left out (the SVG specification's own conversion, for circles and upright ellipses). */
function arcPoints(from: Point, rx: number, ry: number, large: boolean, sweep: boolean, to: Point): Point[] {
  const dx = (from[0] - to[0]) / 2;
  const dy = (from[1] - to[1]) / 2;
  if ((!dx && !dy) || !rx || !ry) return [to];
  // An arc too small to reach its end is made just large enough.
  const grow = Math.sqrt(Math.max(1, (dx / rx) ** 2 + (dy / ry) ** 2));
  const a = rx * grow;
  const b = ry * grow;
  const under = (a * dy) ** 2 + (b * dx) ** 2;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((a * b) ** 2 - under) / under));
  const ox = (k * a * dy) / b;
  const oy = (-k * b * dx) / a;
  const cx = ox + (from[0] + to[0]) / 2;
  const cy = oy + (from[1] + to[1]) / 2;
  const start = Math.atan2((dy - oy) / b, (dx - ox) / a);
  let turn = Math.atan2((-dy - oy) / b, (-dx - ox) / a) - start;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;
  const most = 2 * Math.acos(Math.max(0, 1 - TOLERANCE / Math.max(a, b)));
  const steps = Math.max(1, Math.ceil(Math.abs(turn) / most));
  return Array.from({ length: steps }, (_, i): Point => {
    if (i === steps - 1) return to;
    const at = start + (turn * (i + 1)) / steps;
    return [cx + a * Math.cos(at), cy + b * Math.sin(at)];
  });
}

/** The points along a cubic curve, its start left out. */
function curvePoints(a: Point, b: Point, c: Point, d: Point): Point[] {
  // (A cubic strays from n even chords by three quarters of its largest second difference ÷ n² at most.)
  const bend = Math.max(Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]), Math.hypot(b[0] - 2 * c[0] + d[0], b[1] - 2 * c[1] + d[1]));
  const steps = Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / TOLERANCE)));
  return Array.from({ length: steps }, (_, i): Point => {
    const t = (i + 1) / steps;
    const u = 1 - t;
    const at = (n: 0 | 1) => u * u * u * a[n] + 3 * u * u * t * b[n] + 3 * u * t * t * c[n] + t * t * t * d[n];
    return [at(0), at(1)];
  });
}

const known = new Map<string, Stroke[]>();
/** An SVG path (M L H V C S A Z, either case) as straight strokes. */
function strokesOf(d: string): Stroke[] {
  const seen = known.get(d);
  if (seen) return seen;
  const strokes: Stroke[] = [];
  let at: Point = [0, 0];
  let start: Point = [0, 0];
  // The last control point of a cubic, which an S carries on from.
  let handle: Point | null = null;
  const line = (to: Point) => {
    const length = Math.hypot(to[0] - at[0], to[1] - at[1]);
    if (length > 1e-3) strokes.push({ x: (at[0] + to[0]) / 2, y: (at[1] + to[1]) / 2, length, angle: Math.atan2(to[1] - at[1], to[0] - at[0]) });
    at = to;
  };
  for (const [, command, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const n = (rest.match(/-?(?:\d*\.\d+|\d+)/g) ?? []).map(Number);
    const kind = command.toUpperCase();
    const own = command !== kind;
    const point = (i: number): Point => (own ? [at[0] + n[i], at[1] + n[i + 1]] : [n[i], n[i + 1]]);
    if (kind === 'Z') {
      line(start);
      handle = null;
      continue;
    }
    const size = kind === 'H' || kind === 'V' ? 1 : kind === 'C' ? 6 : kind === 'S' ? 4 : kind === 'A' ? 7 : 2;
    for (let i = 0; i + size <= n.length; i += size) {
      let next: Point | null = null;
      if (kind === 'M' && i === 0) at = start = point(i);
      else if (kind === 'M' || kind === 'L') line(point(i));
      else if (kind === 'H') line([own ? at[0] + n[i] : n[i], at[1]]);
      else if (kind === 'V') line([at[0], own ? at[1] + n[i] : n[i]]);
      else if (kind === 'A') arcPoints(at, n[i], n[i + 1], n[i + 3] !== 0, n[i + 4] !== 0, point(i + 5)).forEach(line);
      else if (kind === 'C' || kind === 'S') {
        const first: Point = kind === 'C' ? point(i) : handle ? [2 * at[0] - handle[0], 2 * at[1] - handle[1]] : at;
        const second = point(i + size - 4);
        const end = point(i + size - 2);
        next = second;
        curvePoints(at, first, second, end).forEach(line);
      }
      handle = next;
    }
  }
  known.set(d, strokes);
  return strokes;
}

export type StrokePathProps = {
  /** An SVG path, or several. */
  d: string | readonly string[];
  /** Whole circles: [cx, cy, r]. */
  circles?: readonly (readonly [number, number, number])[];
  size: number;
  color: string;
  /** In units of the 24 × 24 grid (default 2). */
  strokeWidth?: number;
  style?: StyleProp<ViewStyle>;
};

/** Paths of the 24 × 24 grid, stroked with round ends and joins. */
export function StrokePath({ d, circles, size, color, strokeWidth = 2, style }: StrokePathProps) {
  const unit = size / 24;
  const w = strokeWidth * unit;
  // Strokes overlap at their joins, so a see-through colour is the opacity of the whole glyph.
  const [r, g, b, a] = resolveColor(color);
  const ink = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" needsOffscreenAlphaCompositing={a < 1} style={[{ width: size, height: size, opacity: a }, style]}>
      {circles?.map(([cx, cy, radius]) => (
        <View key={`${cx}-${cy}-${radius}`} style={{ position: 'absolute', left: (cx - radius) * unit - w / 2, top: (cy - radius) * unit - w / 2, width: 2 * radius * unit + w, height: 2 * radius * unit + w, borderRadius: radius * unit + w / 2, borderWidth: w, borderColor: ink }} />
      ))}
      {(typeof d === 'string' ? [d] : d).flatMap(strokesOf).map((line, i) => (
        <View key={i} style={{ position: 'absolute', left: (line.x - line.length / 2) * unit - w / 2, top: line.y * unit - w / 2, width: line.length * unit + w, height: w, borderRadius: w / 2, backgroundColor: ink, transform: [{ rotate: `${line.angle}rad` }] }} />
      ))}
    </View>
  );
}

export type IconProps = {
  name?: IconName;
  size?: number;
  strokeWidth?: number;
  /** The glyph's colour (the web's `currentColor`). */
  color?: string;
  style?: StyleProp<ViewStyle>;
};

export function Icon({ name = 'sparkle', size = 15, strokeWidth = 2, color = '#737373', style }: IconProps) {
  const shape = iconShapes[name];
  return <StrokePath d={shape.paths} circles={shape.circles} size={size} strokeWidth={strokeWidth} color={color} style={style} />;
}

export default Icon;
