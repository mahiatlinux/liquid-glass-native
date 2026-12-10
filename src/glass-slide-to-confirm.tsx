// GlassSlideToConfirm — a slide-to-confirm track whose thumb is a liquid glass lens.
// Drag the thumb to the end to run one deliberate action; let go early and it springs back:
//
//   <GlassSlideToConfirm pendingLabel="Sending" successLabel="Sent" onConfirm={send}>
//     Slide to send $240
//   </GlassSlideToConfirm>
//   <GlassSlideToConfirm style={{ flex: 1 }} color="#2563EB" shortLabel="Start" resetAfter={700} onConfirm={start}>
//     Start Push day A
//   </GlassSlideToConfirm>
//
//   idle      ( › )  Slide to send $240       the thumb rests as frosted white glass; the label
//                                             is dim and a band of light keeps crossing it, at
//                                             rest and under the glass alike (`shimmer`)
//   drag      ███═( › )  to send $240         clear glass: it bends the fill and the label
//                                             it passes and stretches with its speed; its
//                                             icon takes the fill's text colour; the fill trails it
//                                             on a bridge that thins as they pull apart,
//                                             and the track swells around it like a membrane.
//                                             The end confirms as the thumb reaches it, finger
//                                             still down; against the start the wall gives a little
//   pending              Sending ((◌))        the track draws in to a ring around the thumb; the
//                                             chevron gives way to a spinner
//   success                 Sent  ( ✓ )       the glass takes the fill's colour and the
//                                             chevron's stroke bends into a check. It stays
//                                             confirmed, unless `resetAfter` is set or `resetKey`
//                                             changes: then the track opens first, the label leaving
//                                             with its edge, and the thumb flies home after it,
//                                             squashing a little as it lands against the start
//
// A finger that goes up or down over it scrolls the page; once it goes sideways it is the thumb's
// alone. With a screen reader it is a button: activating it glides the thumb to the end (the web's
// held Space). With reduced motion the thumb is a plain white disc that follows the finger.
//
// What is different from the web kit:
// - The label is optional, and `shortLabel` takes its place where it does not fit. `resetKey` is
//   new (as in GlassActionButton). Colours are props in place of classes: `color` and `textColor`
//   are the fill's, and `trackColor`, `labelColor`, `surface` follow the theme. `size` may be a height.
// - The web cuts the track, the fill and the fill's bridge out with a clip-path. Here they are
//   views that only move and scale, on the native driver: a pill is two pills cut by each other, the
//   track's bell the crown of an ellipse, the bridge a bar between two arcs. The fill itself does not
//   swell with the track (past the thumb's edge that came to about 1 px at the default size).
// - The shimmer's soft mask is a stack of narrowing windows on the lit label, each a little brighter.
// - The glass is drawn around the thumb alone, not over the whole track, and bends the page behind
//   the track too. The kept picture of the lit label and the arrow keys have no counterpart.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { useGlassTheme, type GlassBackdropHandle } from './backdrop';
import { StrokePath } from './controls/Icon';
import { TouchArea, type Finger } from './controls/runtime';
import { reducedMotion, useElementSize, useReducedMotion } from './controls/shared';
import { SPRINGS, clamp, drive, lerp, mixRgb, resolveColor, rgbOf, smooth, stepSpring, type GlassFrame, type Rgb, type Spring } from './engine';
import { GlassFrameView, type GlassFrameRef } from './glass-frame';
import type { GlassOptics } from './glass-layer';
import { NativeGlassBackdrop, NativeGlassView } from './native';

export type GlassSlideState = 'idle' | 'pending' | 'success';
export type GlassSlideSize = 'sm' | 'md' | 'lg' | 'xl';

export type GlassSlideToConfirmProps = {
  /** The instruction, written in the track and used as the slide's name: "Slide to send $240". */
  children?: string;
  /** Written in place of the instruction where that does not fit the track. The slide keeps its name. */
  shortLabel?: string;
  /** Runs once the thumb reaches the end. Return a promise to stay pending until it settles. */
  onConfirm: () => unknown;
  /** Called when `onConfirm` throws or rejects; the thumb springs back to the start. */
  onConfirmError?: (error: unknown) => void;
  /** Written beside the spinner while `onConfirm` runs. */
  pendingLabel?: string;
  /** Written beside the check once it succeeds. */
  successLabel?: string;
  /** Replaces the instruction after a failure, until the next slide. */
  errorLabel?: string;
  /** Share of the track the thumb must pass before letting go confirms. The end itself confirms without letting go. */
  threshold?: number;
  /** Milliseconds after a success before the track opens again. `0` stays confirmed. */
  resetAfter?: number;
  /** Change it to open the track again yourself; a running action's result is dropped. */
  resetKey?: unknown;
  /** Nudge the thumb every few seconds until it has been touched, to show that it moves. */
  hint?: boolean;
  /** The label is dim and a band of light crosses it again and again, at rest and while the thumb is dragged over it. `false` leaves the label plain. */
  shimmer?: boolean;
  /** The thumb's idle icon (default: a chevron): an element, or a function given its colour and size. */
  icon?: ReactNode | ((color: string, size: number) => ReactNode);
  /** A named size, or the track's height in dp. */
  size?: GlassSlideSize | number;
  /** Colour of the fill the thumb pulls behind it, which the thumb takes on a success. Default: the kit's blue. */
  color?: string;
  /** What is written on the fill, and the thumb's icon while it is clear glass over it. Default white. */
  textColor?: string;
  /** The track. Default: a faint wash of black, or of white on a dark page. */
  trackColor?: string;
  /** The label. Default: grey. With `shimmer` it is the dim label, and `shimmerColor` the light that crosses it. */
  labelColor?: string;
  shimmerColor?: string;
  /** `false` leaves the track bare: the thumb pulls no fill behind it, and `color` is the success alone. */
  fill?: boolean;
  /** The held thumb's rim mirrors the page around the track: a colourful neighbour lights the rim that faces it, and the icon glows. */
  mirror?: boolean;
  /** Fine-tuning of the thumb's glass: each a factor on its own (`refraction`, `bevel`, `shadow`, the light…), or a value (`magnify`, `dispersion`). */
  optics?: GlassOptics;
  /** The colour of the page. Default: the GlassProvider's. */
  surface?: string;
  /** The page behind the track. Default: the nearest GlassScope's. `null`: none. */
  backdrop?: GlassBackdropHandle | null;
  disabled?: boolean;
  /** The slide's name for a screen reader. Default: the instruction. */
  accessibilityLabel?: string;
  textStyle?: StyleProp<TextStyle>;
  style?: StyleProp<ViewStyle>;
};

/** The thumb is designed 80 units tall; the optics are scaled to the slider's 120-unit lens. */
const OPTION_UNITS = 80;
/**
 * A flick confirms too: let go while the thumb still moves forward at least `speed` px per ms
 * (over the last `window` ms of the drag) and is past `from` of the way, and it confirms as if
 * dragged to the end. Slower, or short of `from`, it goes back home.
 */
const FLICK = { speed: 0.6, from: 0.5, window: 80 };
const OPTICS = (OPTION_UNITS * 1.35) / 120;
/** The lens swells evenly while it is held or travels, so the thumb stays round. */
const SWELL = 0.12;
/** Speed stretches the thumb along its travel, like a drop: up to +20 % wide, −12 % tall. */
const STRETCH_W = 0.2;
const STRETCH_H = 0.12;
/** The fill's tail follows the thumb about 90 ms behind and overshoots it by a hair as it lands. */
const TAIL = { omega: 17, zeta: 0.8 };
/** The bridge between the tail and the thumb pinches in by this share of their distance, up to this share of the thumb's radius. */
const NECK_SLOPE = 0.2;
const NECK_PINCH = 0.74;
/** (The web draws the bridge's edge as a curve towards that pinch, which it comes three quarters of the way to.) */
const NECK_CURVE = 0.75;
/** The track swells around the held thumb like a membrane: a bell this share of the track's height tall… */
const BULGE = 0.043;
/** …growing by up to this share with the thumb's speed… */
const BULGE_SPEED = 0.8;
/** …this many thumb widths from its middle to either end of the ellipse whose crown it is (the web's bell, 1.35 thumb radii wide)… */
const BULGE_SPAN = 2.6;
/** …on an underdamped spring, so its edge wobbles once as it settles. */
const MEMBRANE = { omega: 24, zeta: 0.32 };
/** A thumb that lands past the end takes the track's end with it, by this share of its way… */
const RUBBER_TRACK = 0.78;
/** …but neither end of the track ever reaches further out than this (px), however hard the pull. */
const OVERFLOW = 16;
/** Pushed against the start the thumb leans into the wall: the wall gives this share of its way (up to the thumb's inset). */
const WALL_GIVE = 0.75;
/**
 * Landing against the start (not pushed there by a finger) the thumb squashes instead of passing
 * the wall: narrower by this share per thumb width it pushes in, at most this share, and taller
 * by this share of that.
 */
const SQUASH_RATE = 1.15;
const SQUASH = 0.2;
const SQUASH_TALL = 0.6;
/** Reaching this far (px) out from under the thumb, the fill is fully shown. */
const FILL_SHOWN = 6;
/** A screen reader's activation glides the thumb to the end in this many seconds. */
const HOLD_SECONDS = 0.9;
/** Milliseconds between two idle nudges. */
const HINT_EVERY = 4200;
/**
 * The label's shimmer (motion-primitives' Text Shimmer, at its defaults): the label is dim, and a
 * band of light reaching `spread` px per letter to either side of its middle crosses it from left
 * to right every `seconds`, `reach` of the label's width to either side of its middle. The band is
 * `steps` windows on the lit label, one inside the other. A window moves one way and the label in
 * it the other, so the label stays in its place: transforms alone, as on the web.
 */
const SHIMMER = { seconds: 2, spread: 2, reach: 0.75, steps: 7 };
/** Once confirmed, the spinner takes the chevron's place when the track is this far drawn in. */
const SPIN_AT = 0.6;
const SPIN = { omega: 18, zeta: 1 };
/** On a success the white disc dissolves into the fill's colour… */
const DISSOLVE = { omega: 40, zeta: 1 };
/** …and the chevron's three points travel to the check's. */
const MORPH = { omega: 20, zeta: 1 };
/**
 * A custom `icon` cannot bend into the check: the two swap in place instead. The one that leaves
 * shrinks to this scale, blurs by this many px and fades, while the other comes in the same way
 * reversed, both at once and in about 0.3 s.
 */
const SWAP = { omega: 30, zeta: 1 };
const SWAP_SCALE = 0.25;
const SWAP_BLUR = 4;
/** Opening again, the dissolved disc stays until the track is this far drawn in, and the thumb waits at the end until it is this close to open. */
const REFORM = 0.75;
const REOPEN = 0.09;
/**
 * As the check appears the thumb swells and settles, as a button does under the finger: by this
 * share of its width at most, on the button's own two springs (a kick that peaks at about 1 on each).
 */
const POP = 0.12;
const POP_KICK_X = 29;
const POP_KICK_Y = 18.7;
/** The track counts as drawn in around the thumb from here on (0–1 of the way): a success shows only then. */
const DRAWN = 0.99;
/** The track draws into the thumb, and opens out of it again, in one glide that does not rebound. */
const DRAW = { omega: 13.4, zeta: 1 };
/** Once the track is open again the thumb flies home, quicker than an early release springs back. */
const HOME = { omega: 22, zeta: 0.75 };
/** The icon changes colour over this long (seconds) as the glass clears and frosts over. */
const INK_FADE = 0.15;

/** The thumb's inset from the track's edge. */
const PAD = 4;
/** Room around the track that the glass's own picture of it keeps (its swell, its stretched ends). */
const ROOM = OVERFLOW + 8;
/** Room for any label at its own width. */
const WIDE = 2000;
/** The track's height is fixed: larger system text grows in it up to this. */
const FONT_SCALE = 1.3;

const sizes: Record<GlassSlideSize, { height: number; text: number; icon: number }> = {
  sm: { height: 40, text: 13, icon: 16 },
  md: { height: 48, text: 14, icon: 18 },
  lg: { height: 56, text: 15, icon: 20 },
  xl: { height: 96, text: 20, icon: 32 },
};
const sizeOf = (size: GlassSlideSize | number) => (typeof size === 'number' ? { ...(size < 44 ? sizes.sm : size < 52 ? sizes.md : size < 76 ? sizes.lg : sizes.xl), height: size } : sizes[size]);

const css = (c: Rgb) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
const WHITE: Rgb = [1, 1, 1];

// ------------------------------------------------------------------------------ the thumb's marks

// The thumb's mark is one stroke of three points: a chevron at 0, a check at 1.
const CHEVRON = [9.5, 5.5, 16, 12, 9.5, 18.5];
const CHECK = [4.5, 12.75, 10.5, 18.75, 19.5, 5.25];
const CHECK_PATH = 'M4.5 12.75L10.5 18.75L19.5 5.25';
/** Both legs on their way from one to the other: where a leg's middle is, how long it is and which way it points. */
const LEGS = [0, 2].map((i) => {
  const steps = 32;
  let last = 0;
  return Array.from({ length: steps + 1 }, (_, n) => {
    const k = n / steps;
    const p = [0, 1, 2, 3].map((j) => lerp(CHEVRON[i + j], CHECK[i + j], k));
    let angle = Math.atan2(p[3] - p[1], p[2] - p[0]);
    // (Turned the short way from the step before, so it never jumps round.)
    if (n) angle += Math.round((last - angle) / (2 * Math.PI)) * 2 * Math.PI;
    last = angle;
    return { k, x: (p[0] + p[2]) / 2, y: (p[1] + p[3]) / 2, length: Math.hypot(p[2] - p[0], p[3] - p[1]), angle };
  });
});
const LEG_STEPS = LEGS[0].map((s) => s.k);

/** The chevron that bends into a check as `morph` goes from 0 to 1. */
function MorphMark({ color, size, morph }: { color: string; size: number; morph: Animated.Value }) {
  const unit = size / 24;
  const w = 2.25 * unit;
  const along = (outputRange: number[]) => morph.interpolate({ inputRange: LEG_STEPS, outputRange, extrapolate: 'clamp' });
  return (
    <View style={{ width: size, height: size }}>
      {LEGS.map((leg, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: -size / 2,
            top: -w / 2,
            width: size,
            height: w,
            backgroundColor: color,
            transform: [{ translateX: along(leg.map((s) => s.x * unit)) }, { translateY: along(leg.map((s) => s.y * unit)) }, { rotate: morph.interpolate({ inputRange: LEG_STEPS, outputRange: leg.map((s) => `${s.angle}rad`), extrapolate: 'clamp' }) }, { scaleX: along(leg.map((s) => s.length / 24)) }],
          }}
        />
      ))}
      {/* Round ends, and a round joint. */}
      {[0, 2, 4].map((i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: -w / 2,
            top: -w / 2,
            width: w,
            height: w,
            borderRadius: w / 2,
            backgroundColor: color,
            transform: [
              { translateX: morph.interpolate({ inputRange: [0, 1], outputRange: [CHEVRON[i] * unit, CHECK[i] * unit], extrapolate: 'clamp' }) },
              { translateY: morph.interpolate({ inputRange: [0, 1], outputRange: [CHEVRON[i + 1] * unit, CHECK[i + 1] * unit], extrapolate: 'clamp' }) },
            ],
          }}
        />
      ))}
    </View>
  );
}

/** A ring with a gap that turns once in 0.8 s while `on`. Reduced motion: it breathes instead of turning. */
function Spinner({ color, size, on, still }: { color: string; size: number; on: boolean; still: boolean }) {
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!on) return;
    turn.setValue(0);
    const run = Animated.loop(
      still
        ? Animated.sequence([
            Animated.timing(turn, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
            Animated.timing(turn, { toValue: 0, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          ])
        : Animated.timing(turn, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true }),
    );
    run.start();
    return () => {
      // (It goes on turning while it fades out.)
      setTimeout(() => run.stop(), 250);
    };
  }, [turn, on, still]);
  return (
    <Animated.View style={still ? { opacity: turn.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }) } : { transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
      <StrokePath d="M21 12a9 9 0 1 1-6.22-8.56" size={size} color={color} strokeWidth={2.5} />
    </Animated.View>
  );
}

/** A status that has changed rises a little as it fades in. */
function Arrive({ children, plays, still }: { children: ReactNode; plays: boolean; still: boolean }) {
  const [shown] = useState(() => new Animated.Value(plays ? 0 : 1));
  useEffect(() => {
    if (!plays) return;
    const run = Animated.timing(shown, { toValue: 1, duration: still ? 150 : 380, easing: still ? Easing.out(Easing.ease) : Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, plays, still]);
  return <Animated.View style={{ opacity: shown, transform: [{ translateY: still ? 0 : shown.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }) }] }}>{children}</Animated.View>;
}

/** The band of light over a label `width` wide: see SHIMMER. */
function Band({ text, width, type, color }: { text: string; width: number; type: StyleProp<TextStyle>; color: string }) {
  const [way] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.loop(Animated.timing(way, { toValue: 1, duration: SHIMMER.seconds * 1000, easing: Easing.linear, useNativeDriver: true }));
    run.start();
    return () => run.stop();
  }, [way]);
  const half = SHIMMER.spread * Array.from(text).length;
  const far = SHIMMER.reach * width;
  // The light rises evenly from the band's ends to its middle: what each window adds to those around it.
  const level = (i: number) => (i + 0.5) / SHIMMER.steps;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: SHIMMER.steps }, (_, i) => {
        const reach = half * (1 - i / SHIMMER.steps);
        const left = width / 2 - reach;
        return (
          <Animated.View key={i} style={{ position: 'absolute', left, top: 0, bottom: 0, width: 2 * reach, overflow: 'hidden', opacity: i ? 1 - (1 - level(i)) / (1 - level(i - 1)) : level(0), transform: [{ translateX: way.interpolate({ inputRange: [0, 1], outputRange: [-far, far] }) }] }}>
            {/* (A hair wider than it measured, so that a rounded width never cuts it short.) */}
            <Animated.View style={{ position: 'absolute', left: -left, top: 0, width: width + 1, transform: [{ translateX: way.interpolate({ inputRange: [0, 1], outputRange: [far, -far] }) }] }}>
              <Text numberOfLines={1} maxFontSizeMultiplier={FONT_SCALE} style={[type, { color }]}>
                {text}
              </Text>
            </Animated.View>
          </Animated.View>
        );
      })}
    </View>
  );
}

// --------------------------------------------------------------------------- the track and the fill

/**
 * Every value the motion writes, on the native driver: a frame is transforms and opacities, with no
 * React render and no layout. Lengths are dp from the track's left edge at rest.
 */
const VALUES = {
  /** Where the thumb sits, and the flat disc's squash and stretch (where there is no glass). */
  thumb: 0, discX: 1, discY: 1,
  /** Both copies of the label: how far they have moved along, and how far they show. */
  shift: 0, fade: 1,
  /** The track: the cut at its right end, its left end in that cut, its bell in it, how much taller the bell is. */
  trackCut: 0, trackIn: 0, trackBell: 0, trackTall: 1, trackLeft: 0, bed: 1, done: 0, status: 0,
  /** The fill: its veil; its tail; its round front; the window on its copy of the label. */
  veil: 0, tailCut: 0, tailIn: 0, front: 0, copyCut: 0, copyIn: 0, copyBack: 0,
  /** The bridge: whether there is one, its middle, its width and how far it is pinched in. */
  bridge: 0, neckX: 0, barX: 1, barY: 1, edgeX: 1, edgeY: 1, edgeTop: 0, edgeLow: 0, arcX: 1, arcY: 1, arcAt: 0,
  /** The thumb's marks. */
  spin: 0, inkDark: 1, inkLight: 0, check: 0, morph: 0, leave: 1, come: 1, disc: 1,
};
type Key = keyof typeof VALUES;
type Values = Record<Key, Animated.Value>;
const KEYS = Object.keys(VALUES) as Key[];

/** What a scaled piece of the bridge is before it is scaled. */
const BAR = 100;
const EDGE = 20;
const ARC = 100;
const ARC_LINE = 34;
/** Pieces of one colour that meet overlap by this much, so no seam shows. */
const LAP = 0.7;

/**
 * A pill from `left` to `right` whose ends stay round while both move: two pills as long as it can
 * ever be, the inner one cut by the outer. The outer is moved to put its right end in place, the
 * inner to put its left end in place.
 */
function CutPill({ cut, inner, long, tall, color, flat = false, children }: { cut: Animated.Value; inner: Animated.Value; long: number; tall: number; color?: string; flat?: boolean; children?: ReactNode }) {
  return (
    <Animated.View style={[styles.piece, { width: long, height: tall, borderRadius: flat ? 0 : tall / 2, overflow: 'hidden', transform: [{ translateX: cut }] }]}>
      <Animated.View style={[styles.piece, { width: long, height: tall, borderRadius: tall / 2, overflow: children ? 'hidden' : 'visible', backgroundColor: color, transform: [{ translateX: inner }] }]}>{children}</Animated.View>
    </Animated.View>
  );
}

/** One edge of the bridge: a strip of fill with an arc cut out of it, the hole of a ring. */
function NeckEdge({ v, color, low = false }: { v: Values; color: string; low?: boolean }) {
  const ring = 2 * (ARC + ARC_LINE);
  return (
    <Animated.View style={[styles.piece, { left: -BAR / 2, top: -EDGE / 2, width: BAR, height: EDGE, overflow: 'hidden', transform: [{ translateX: v.neckX }, { translateY: low ? v.edgeLow : v.edgeTop }, { scaleX: v.edgeX }, { scaleY: low ? Animated.multiply(v.edgeY, -1) : v.edgeY }] }]}>
      <Animated.View style={[styles.piece, { left: (BAR - ring) / 2, top: (EDGE - ring) / 2, width: ring, height: ring, borderRadius: ring / 2, borderWidth: ARC_LINE, borderColor: color, transform: [{ translateY: v.arcAt }, { scaleX: v.arcX }, { scaleY: v.arcY }] }]} />
    </Animated.View>
  );
}

// ------------------------------------------------------------------------------- the thumb's glass

type Look = { h: number; d: number; color: Rgb; surface: Rgb; mirror: boolean; optics: GlassOptics | undefined };
type Pose = { shown: number; press: number; dissolve: number; stretchX: number; stretchY: number; spill: number };
const AT_REST: Pose = { shown: 0, press: 0, dissolve: 0, stretchX: 1, stretchY: 1, spill: 0 };

/** The thumb as a lens: frosted white at rest, clear while `press` is 1, in the fill's colour once it has dissolved. */
function thumbFrame({ h, d, color, surface, mirror, optics: o }: Look, { shown, press, dissolve, stretchX, stretchY, spill }: Pose): GlassFrame {
  const p = clamp(press, -0.12, 1.15);
  const pc = clamp(press);
  const frost = 1 - pc;
  const light = o?.light ?? 1;
  // Room for the thumb's shadow on either side: its far, soft part reaches about 0.6 of the
  // thumb's width past its edge while it is held, and the canvas fades out over its last 14 px.
  const padX = Math.round(d * 0.75 + 12) + spill;
  const padTop = Math.round(d * 0.3 + 6) + spill;
  const padBottom = Math.round(d * 1.1 + 8) + spill;
  return {
    left: PAD + shown - padX,
    top: -padTop,
    width: d + 2 * padX,
    height: h + padTop + padBottom,
    unit: d / OPTION_UNITS,
    cx: padX + d / 2,
    cy: padTop + h / 2,
    hx: (d / 2) * (1 + SWELL * p) * stretchX,
    hy: (d / 2) * (1 + SWELL * p) * stretchY,
    radius: 999,
    bodyX: 0,
    bevel: lerp(OPTION_UNITS * 0.42, 62 * OPTICS, pc) * (o?.bevel ?? 1),
    shadow: 0.12 * lerp(0.55, 1, pc) * (o?.shadow ?? 1),
    shadowSoftness: 34 * OPTICS * lerp(0.6, 1, pc) * (o?.shadowSoftness ?? 1),
    shadowOffset: 22 * OPTICS * lerp(0.5, 1, pc) * (o?.shadowOffset ?? 1),
    strength: 1,
    color: mixRgb(WHITE, color, clamp(dissolve)),
    surface,
    edgeClear: 0,
    refraction: {
      refract: lerp(6, 37, pc) * OPTICS * lerp(0.06, 1, pc) * (o?.refraction ?? 1),
      magnify: (o?.magnify ?? 0.12) * pc,
      dispersion: (o?.dispersion ?? 0.12) * pc,
      blurCenter: lerp(o?.clearBlur ?? 0.35, 4, frost),
      blurEdge: lerp(o?.clearBlurEdge ?? 2.2, 4, frost),
      frost,
    },
    tune: o
      ? { rim: light * (o.rim ?? 1), rimWidth: o.rimWidth, fresnel: light * (o.fresnel ?? 1), inner: light * (o.inner ?? 1), reflection: light * (o.reflection ?? 1), caustic: light * (o.caustic ?? 1), mirror: o.mirror, bendCurve: o.bendCurve, bendDepth: o.bendDepth, saturation: o.saturation }
      : undefined,
    cursorLight: true,
    pointerLight: true,
    // With `mirror`, what the thumb's rim mirrors while it is held (clear): the page around the track.
    reflection: mirror ? { height: d } : undefined,
  };
}

type Live = { run: () => void; threshold: number; hint: boolean; disabled: boolean; state: GlassSlideState; fill: boolean; custom: boolean; look: Look };
type Controller = {
  down: (at: Finger, local: number) => boolean;
  move: (at: Finger) => void;
  up: (at: Finger, cancelled: boolean) => void;
  /** Glides the thumb to the end by itself. */
  glide: () => void;
  unlock: () => void;
  wake: () => void;
  /** The track has been laid out, this wide. */
  sized: (width: number) => void;
  stop: () => void;
};

/** The slide's motion: every spring, what the finger does to them, and what they write. */
function createController(values: Values, glass: () => GlassFrameRef | null, live: () => Live): Controller {
  // Geometry (dp): track width and height, thumb diameter, the thumb's travel.
  let W = 0;
  let travel = 1;
  // The gesture. `locked`: the thumb's home is the end (the action is running or done).
  let input: 'none' | 'drag' | 'hold' = 'none';
  let locked = live().state !== 'idle';
  let arrived = locked;
  // Opening again: the track opens first, the thumb waits at the end.
  let reopening = false;
  let dragGoal = 0;
  /** Where the finger took the thumb, and where it has been lately: for a flick. */
  let grab = 0;
  let trail: { x: number; t: number }[] = [];
  let hold = 0;
  let nudged = false;
  // The glass is the thumb at rest too. Without it the thumb is a flat disc.
  const lensOn = !!NativeGlassView;
  /** The glass is clear: the icon is in the fill's text colour. */
  let traveling = false;
  let ink = 0;
  const x: Spring = { x: 0, v: 0 };
  // The fill's tail: it trails the thumb both ways. Ahead of it the thumb pulls a thinning
  // bridge; on the way back the tail is absorbed after the thumb has passed.
  const tail: Spring = { x: 0, v: 0 };
  let stretchX = 1;
  let stretchY = 1;
  let shown = 0;
  // The membrane: how far the track is pushed outward around the held thumb (0…1 and a wobble).
  const swell: Spring = { x: 0, v: 0 };
  // The thumb is flying home after the track opened again.
  let homing = false;
  const press: Spring = { x: 0, v: 0 };
  const collapse: Spring = { x: locked ? 1 : 0, v: 0 };
  // The thumb's marks: the spinner's share, the disc dissolved into the fill, chevron (0) to check (1).
  const spin: Spring = { x: 0, v: 0 };
  const dissolve: Spring = { x: 0, v: 0 };
  const morph: Spring = { x: 0, v: 0 };
  const swap: Spring = { x: 0, v: 0 };
  // The swell that greets the check, wider and taller on springs of their own.
  const popX: Spring = { x: 0, v: 0 };
  const popY: Spring = { x: 0, v: 0 };
  let greeted = live().state === 'success';

  const written: Partial<Record<Key, number>> = {};
  const put = (key: Key, value: number) => {
    const next = Math.round(value * 1e4) / 1e4;
    if (written[key] === next) return;
    written[key] = next;
    values[key].setValue(next);
  };

  /** Writes the springs to the views and the glass: thumb, fill, both labels, the retreating track. */
  const write = () => {
    if (W <= 0) return;
    const { look, fill, custom, state } = live();
    const { h, d } = look;
    const p = clamp(x.x / travel);
    const c = clamp(collapse.x);
    const off = c * travel;
    const r = d / 2;
    const long = W + 2 * OVERFLOW;
    // Landing against the start the thumb squashes into the wall; a finger only leans it in.
    const push = input === 'drag' ? 0 : Math.max(0, -x.x);
    const squash = Math.min(SQUASH, (SQUASH_RATE * push) / d);
    // Where the thumb sits: past the start it leans in only as far as its squashed edge stays inside the track.
    const at = Math.max(x.x, -(PAD + r * squash));
    shown = at;
    // The fill starts at the thumb's squashed edge, so its cap stays under the disc.
    const back = Math.min(0, shown + r * squash);
    const from = PAD + off + back;
    // In the fill's own box: where the tail's cap and the thumb sit.
    const tailAt = Math.max(0, tail.x - off - back);
    const headAt = Math.max(0, shown - off - back);
    const gap = headAt - tailAt;
    const shift = 12 * p;
    const speed = clamp(Math.abs(x.v) / (22 * d));
    // Against the start the wall gives a little; past the end the track stretches after the thumb.
    const lead = Math.min(OVERFLOW, WALL_GIVE * Math.min(PAD, Math.max(0, -at)));
    const stretch = Math.min(OVERFLOW, RUBBER_TRACK * Math.max(0, at - travel));
    stretchX = (1 + STRETCH_W * speed) * (1 - squash) * (1 + POP * popX.x);
    stretchY = (1 - STRETCH_H * speed) * (1 + SQUASH_TALL * squash) * (1 + POP * popY.x);
    put('thumb', shown);
    if (!lensOn) {
      put('discX', stretchX);
      put('discY', stretchY);
    }
    put('shift', shift);
    put('fade', (1 - 0.7 * p) * (1 - smooth(0, 1 / 3, c)));
    put('status', smooth(0.5, 1, c));

    // The track, and the membrane: how far the held thumb pushes it outward, in a bell around the thumb.
    const amp = Math.max(0, swell.x) * BULGE * h * (1 + BULGE_SPEED * speed);
    const left = off - lead;
    const cut = W + stretch - long;
    put('trackLeft', left);
    put('trackCut', cut);
    put('trackIn', left - cut);
    put('trackBell', PAD + shown + r - left);
    put('trackTall', 1 + (2 * amp) / h);

    // Lying only under the thumb, the fill would just fringe its edge: under the flat disc it
    // waits hidden, and under the glass it shows only as far as the glass is clear, so the
    // frosting lens never rims itself in blue. It comes out over its first few pixels of reach.
    const out = Math.max(tailAt, headAt) - 0.5;
    const show = fill ? lerp(lensOn ? clamp(press.x) : 0, 1, clamp(out / FILL_SHOWN)) : 0;
    put('veil', show < 0.01 ? 0 : show > 0.99 ? 1 : show);
    if (show >= 0.01) {
      // The fill's outline: the tail's pill and the thumb's disc, joined by a bridge that thins as they pull apart.
      const joined = gap > 0.5;
      const a = from + tailAt + r;
      const b = from + headAt + r;
      const end = joined ? b : a;
      // The tail ends flat at the bridge, and the round front closes the shape.
      const tailCut = a + LAP - long;
      put('tailCut', tailCut);
      put('tailIn', from - tailCut);
      put('front', end);
      const copyCut = end + r - long;
      put('copyCut', copyCut);
      put('copyIn', from - copyCut);
      put('copyBack', shift - from);
      put('bridge', joined ? 1 : 0);
      if (joined) {
        const deep = NECK_CURVE * Math.min(NECK_SLOPE * gap, NECK_PINCH * r);
        // The arc through both ends of the bridge's edge that is `deep` in at the middle.
        const bow = (gap * gap) / (8 * deep) + deep / 2;
        const wide = (gap + 2 * LAP) / BAR;
        const high = deep / EDGE;
        put('neckX', (a + b) / 2);
        put('barX', wide);
        put('barY', Math.max(0, d - 2 * deep + 2 * LAP) / d);
        put('edgeX', wide);
        put('edgeY', high);
        put('edgeTop', deep / 2);
        put('edgeLow', d - deep / 2);
        put('arcX', bow / ARC / wide);
        put('arcY', bow / ARC / high);
        put('arcAt', (deep / 2 - bow) / high);
      }
    }

    // The marks.
    const s = clamp(spin.x);
    const u = clamp(dissolve.x);
    // How far the check has taken the icon's place.
    const v = clamp(swap.x);
    // The grey track gives way under the dissolved disc, so no grey rim shows around it. Without the
    // glass the success colour comes in a little ahead of the disc's fading, and leaves a little
    // after it; with the glass, the glass itself takes the fill's colour.
    put('bed', 1 - u);
    if (!lensOn) {
      put('done', Math.sqrt(u));
      put('disc', 1 - u);
    }
    put('spin', s);
    put('inkDark', (1 - s) * (1 - v) * (1 - ink));
    put('inkLight', (1 - s) * (1 - v) * ink);
    put('check', (1 - s) * v);
    put('morph', clamp(morph.x));
    if (custom) {
      // A custom icon and the check swap in place: one shrinks, blurs and fades as the other comes in.
      put('leave', lerp(1, SWAP_SCALE, v));
      put('come', lerp(SWAP_SCALE, 1, v));
    }
    // A thumb that ended in success is lit past its edge (the engine's halo, which fades over
    // some 70 px): its canvas keeps that much more room, or the light would be cut off square. It is
    // made as the slide ends, not as the success shows.
    if (lensOn) glass()?.setFrame(thumbFrame(look, { shown, press: press.x, dissolve: dissolve.x, stretchX, stretchY, spill: state !== 'idle' ? 72 : 0 }));
  };

  const commit = () => {
    locked = true;
    input = 'none';
  };

  /** One step of every spring. */
  const tick = (dt: number) => {
    const still = reducedMotion();
    const { look, state: now, fill, custom } = live();
    const { d } = look;
    // (Nothing moves before the track has been laid out.)
    if (W <= 0) return false;
    let goal = locked ? travel : 0;
    if (input === 'drag') {
      // The finger may pass the start: the thumb follows it there ever less. It never passes
      // the end, which confirms as it is reached (`move`).
      goal = dragGoal < 0 ? (PAD * dragGoal) / (d / 2 - dragGoal) : Math.min(dragGoal, travel);
    } else if (input === 'hold') {
      hold = still ? 1 : Math.min(1, hold + dt / HOLD_SECONDS);
      goal = hold * travel;
      if (hold >= 1) commit();
    }
    let moving = false;
    if (still) {
      x.x = tail.x = goal;
      x.v = tail.v = swell.x = swell.v = press.x = press.v = 0;
      traveling = false;
      ink = 0;
    } else {
      const following = input !== 'none';
      if (following) homing = false;
      const a = stepSpring(x, goal, following ? SPRINGS.drag : homing ? HOME : SPRINGS.slide, dt);
      if (!a) homing = false;
      // The lens stays clear until it is within 6 % of the thumb's width from its target.
      const open = following || Math.abs(x.x - goal) > d * 0.06;
      const b = stepSpring(press, open ? 1 : 0, SPRINGS.press, dt);
      // While the lens is clear the icon is written in the fill's text colour. On a bare track
      // the clear glass shows the page itself, so a thumb that has landed keeps that colour
      // until the lens is half frosted over: the icon then never sits dark on dark glass.
      const landing = locked && input === 'none' && !fill && press.x > 0.5;
      traveling = open || landing;
      const tint = lensOn && traveling ? 1 : 0;
      ink = tint > ink ? Math.min(1, ink + dt / INK_FADE) : Math.max(tint, ink - dt / INK_FADE);
      const c = stepSpring(tail, x.x, TAIL, dt);
      const e = stepSpring(swell, following ? 1 : 0, MEMBRANE, dt);
      moving = a || b || c || e || ink !== tint;
    }
    // The thumb reached the end: the action starts and the track draws into the thumb.
    if (locked && !arrived && !reopening && Math.abs(x.x - travel) <= d * 0.06) {
      arrived = true;
      nudged = true;
      live().run();
    }
    const target = arrived ? 1 : 0;
    let closing = false;
    if (still) {
      collapse.x = target;
      collapse.v = 0;
    } else closing = stepSpring(collapse, target, DRAW, dt);
    // The track is open again: the thumb goes home.
    let freed = false;
    if (reopening && collapse.x <= REOPEN) {
      reopening = locked = false;
      freed = homing = true;
    }
    // A success shows once the track has drawn in around the thumb, however soon it came: the
    // glass takes the fill's colour and the icon turns into the check only then.
    const confirmed = now === 'success' && input === 'none' && collapse.x > DRAWN;
    // The check's first frame kicks the swell, once per success.
    if (confirmed && !greeted && !still) {
      popX.v += POP_KICK_X;
      popY.v += POP_KICK_Y;
      // The thumb is lit as it swells, as a button is by a press (the engine's rule, above GLOW).
      // (`on`: the native light is measured for a wide control here, for its view is the whole
      // track. A third of the thumb gives it the reach it has on a small one.)
      glass()?.light({ on: d * 0.35, press: true, brief: true });
    }
    greeted = confirmed;
    const spinGoal = now === 'pending' && collapse.x > SPIN_AT ? 1 : 0;
    // Opening again, the disc forms back once the track has let go of the thumb.
    const dissolveGoal = confirmed || (now !== 'success' && dissolve.x > 0.5 && collapse.x > REFORM) ? 1 : 0;
    const morphGoal = confirmed ? 1 : 0;
    let marking = false;
    if (still) {
      spin.x = spinGoal;
      dissolve.x = swap.x = dissolveGoal;
      morph.x = morphGoal;
      popX.x = popY.x = 0;
      spin.v = dissolve.v = morph.v = swap.v = popX.v = popY.v = 0;
    } else {
      // The spinner comes in softly and leaves as fast as the disc dissolves.
      const a = stepSpring(spin, spinGoal, spinGoal ? SPIN : DISSOLVE, dt);
      const b = stepSpring(dissolve, dissolveGoal, DISSOLVE, dt);
      const c = stepSpring(morph, morphGoal, MORPH, dt);
      // The default chevron bends into the check as the disc dissolves; a custom icon swaps with it at its own pace.
      const e = stepSpring(swap, dissolveGoal, custom ? SWAP : DISSOLVE, dt);
      const f = stepSpring(popX, 0, SPRINGS.hoverX, dt);
      const g = stepSpring(popY, 0, SPRINGS.hoverY, dt);
      marking = a || b || c || e || f || g;
    }
    write();
    return moving || closing || marking || freed || (input === 'hold' && !still);
  };
  const wake = () => void drive(tick);

  const usable = () => !locked && !live().disabled && live().state === 'idle' && W > 0;

  // The idle nudge: a small push the spring returns, until the thumb has been touched.
  const nudge = setInterval(() => {
    if (nudged || !live().hint || !usable() || input !== 'none' || reducedMotion() || AppState.currentState !== 'active') return;
    x.v = 8 * live().look.d;
    wake();
  }, HINT_EVERY);

  return {
    down(at, local) {
      if (input === 'drag' || !usable()) return false;
      const start = PAD + x.x;
      // Only the thumb starts a slide: a press elsewhere on the track does nothing.
      if (local < start - 10 || local > start + live().look.d + 10) return false;
      nudged = true;
      input = 'drag';
      // (From here on the finger is followed in the window's coordinates: the thumb is where the finger is, less `grab`.)
      grab = at.x - x.x;
      dragGoal = x.x;
      trail = [{ x: x.x, t: at.t }];
      wake();
      return true;
    },
    move(at) {
      if (input !== 'drag') return;
      dragGoal = at.x - grab;
      trail.push({ x: dragGoal, t: at.t });
      while (trail.length > 2 && at.t - trail[0].t > FLICK.window) trail.shift();
      // The end confirms by itself, without waiting for the finger to lift: a touch that ends
      // in a system gesture or outside the window may never send its end.
      if (dragGoal >= travel) commit();
      wake();
    },
    up(at, cancelled) {
      if (input !== 'drag') return;
      const way = clamp(dragGoal, 0, travel) / travel;
      const first = trail[0];
      const speed = first && at.t - first.t > 0 && at.t - first.t <= FLICK.window * 2 ? (dragGoal - first.x) / (at.t - first.t) : 0;
      trail = [];
      if (!cancelled && (way >= live().threshold || (way >= FLICK.from && speed >= FLICK.speed))) commit();
      else input = 'none';
      wake();
    },
    glide() {
      if (input !== 'none' || !usable()) return;
      nudged = true;
      input = 'hold';
      hold = clamp(x.x / travel);
      wake();
    },
    unlock() {
      if (!locked) return;
      // The track opens first; the thumb waits at the end, a white disc, and then goes home.
      arrived = false;
      reopening = true;
      input = 'none';
      wake();
    },
    wake,
    sized(width) {
      const { h } = live().look;
      W = width;
      travel = Math.max(1, W - h);
      if (arrived && input === 'none') x.x = tail.x = travel;
      write();
      wake();
    },
    stop() {
      clearInterval(nudge);
      // (Told to wake it and let go of it: nothing is left on the loop.)
      drive(tick)();
    },
  };
}

// ------------------------------------------------------------------------------------- the component

export function GlassSlideToConfirm({
  children,
  shortLabel,
  onConfirm,
  onConfirmError,
  pendingLabel,
  successLabel,
  errorLabel,
  threshold = 0.9,
  resetAfter = 0,
  resetKey,
  hint = true,
  shimmer = true,
  icon,
  size = 'md',
  color = '#3291FF',
  textColor = '#ffffff',
  trackColor,
  labelColor,
  shimmerColor,
  fill = true,
  mirror = false,
  optics,
  surface,
  backdrop,
  disabled = false,
  accessibilityLabel,
  textStyle,
  style,
}: GlassSlideToConfirmProps) {
  const s = sizeOf(size);
  const h = s.height;
  const d = h - 2 * PAD;
  const theme = useGlassTheme();
  const still = useReducedMotion();
  const [state, setState] = useState<GlassSlideState>('idle');
  const [failed, setFailed] = useState(false);
  // Swaps animate only after the first slide, never on mount.
  const [touched, setTouched] = useState(false);
  const [onLayout, { width: W }] = useElementSize();
  const [onText, { width: textWidth }] = useElementSize();
  const [onWhole, { width: wholeWidth }] = useElementSize();
  const [v] = useState(() => Object.fromEntries(KEYS.map((key) => [key, new Animated.Value(VALUES[key], { useNativeDriver: true })])) as Values);
  const glass = useRef<GlassFrameRef>(null);
  const controller = useRef<Controller | null>(null);
  const alive = useRef(true);
  // The action this slide waits for: an older one's result no longer reaches it.
  const runId = useRef(0);

  // A new `resetKey` opens the track again. (Derived during render: idle in the same paint as the new key.)
  const [seenKey, setSeenKey] = useState(resetKey);
  if (!Object.is(seenKey, resetKey)) {
    setSeenKey(resetKey);
    setState('idle');
    setFailed(false);
  }

  const run = () => {
    const id = ++runId.current;
    const current = () => alive.current && id === runId.current;
    setTouched(true);
    setFailed(false);
    setState('pending');
    // (An action that throws at once fails as one whose promise rejects does.)
    new Promise<unknown>((done) => done(onConfirm())).then(
      () => {
        if (current()) setState('success');
      },
      (error: unknown) => {
        if (current()) {
          setState('idle');
          setFailed(true);
          controller.current?.unlock();
        }
        onConfirmError?.(error);
      },
    );
  };

  const look: Look = { h, d, color: rgbOf(color), surface: rgbOf(surface ?? theme.surface), mirror, optics };
  const custom = icon !== undefined && icon !== null;
  // What the motion reads: always the latest props, without rebuilding it. A render may have
  // changed them, or the state: the springs are looked at again.
  const live = useRef<Live>({ run, threshold, hint, disabled, state, fill, custom, look });
  useEffect(() => {
    live.current = { run, threshold, hint, disabled, state, fill, custom, look };
    controller.current?.wake();
  });
  useEffect(() => {
    alive.current = true;
    const made = createController(
      v,
      () => glass.current,
      () => live.current,
    );
    controller.current = made;
    return () => {
      alive.current = false;
      controller.current = null;
      made.stop();
    };
  }, [v]);
  useEffect(() => {
    if (W > 0) controller.current?.sized(W);
  }, [W, h]);

  useEffect(() => {
    if (state !== 'success' || !resetAfter) return;
    const id = setTimeout(() => {
      setState('idle');
      setFailed(false);
      controller.current?.unlock();
    }, resetAfter);
    return () => clearTimeout(id);
  }, [state, resetAfter]);

  const lastKey = useRef(resetKey);
  useEffect(() => {
    if (Object.is(lastKey.current, resetKey)) return;
    lastKey.current = resetKey;
    runId.current++;
    controller.current?.unlock();
  }, [resetKey]);

  const statusText = state === 'pending' ? (pendingLabel ?? '') : state === 'success' ? (successLabel ?? '') : '';
  // The last status stays written while the track opens again, so it leaves with the track's edge.
  const [lastStatus, setLastStatus] = useState('');
  if (statusText && statusText !== lastStatus) setLastStatus(statusText);
  const said = statusText || (failed ? (errorLabel ?? '') : '');
  useEffect(() => {
    if (said) AccessibilityInfo.announceForAccessibility(said);
  }, [said]);

  const dark = theme.dark;
  const full = failed ? (errorLabel ?? children ?? '') : (children ?? '');
  // The label's own box: from the thumb at rest to the track's end, 8 px in on both sides.
  const room = Math.max(0, W - h - 16);
  const text = shortLabel && !failed && room > 0 && wholeWidth > room ? shortLabel : full;
  // Only the instruction shimmers: not an error, nor the label of a disabled slide.
  const shimmers = shimmer && !failed && !disabled && !still;
  const type: StyleProp<TextStyle> = [styles.text, { fontSize: s.text }, textStyle];
  const plain = failed ? (dark ? '#f87171' : '#dc2626') : (labelColor ?? (shimmers ? (dark ? '#737373' : '#a3a3a3') : dark ? '#d4d4d4' : '#525252'));
  const ink = '#171717';
  const clearInk = fill ? textColor : dark ? '#ffffff' : ink;
  const wash = resolveColor(trackColor ?? (dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)'));
  const bed = css([wash[0], wash[1], wash[2]]);
  const long = W + 2 * OVERFLOW;
  const laid = W > 0;
  const glyph = (tone: string) => (custom ? (typeof icon === 'function' ? icon(tone, s.icon) : icon) : <MorphMark color={tone} size={s.icon} morph={v.morph} />);
  const leaving: StyleProp<ViewStyle> = custom ? { transform: [{ scale: v.leave as unknown as number }] } : null;
  // The glass before the first frame: the thumb at rest. (Kept from the mount: a later one comes from the motion.)
  const [first] = useState(() => thumbFrame(look, AT_REST));
  const words = (tone: string, measured?: typeof onText) => (
    <Text numberOfLines={1} maxFontSizeMultiplier={FONT_SCALE} onLayout={measured} style={[type, { color: tone }]}>
      {text}
    </Text>
  );

  const Beneath = NativeGlassBackdrop ?? View;
  return (
    <TouchArea
      accessible
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? children ?? shortLabel}
      accessibilityState={{ disabled: disabled || state !== 'idle', busy: state === 'pending' }}
      accessibilityValue={statusText ? { text: statusText } : undefined}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate') controller.current?.glide();
      }}
      enabled={!disabled}
      onDown={(at, local) => controller.current?.down(at, local) ?? false}
      onMove={(at) => controller.current?.move(at)}
      onUp={(at, cancelled) => controller.current?.up(at, cancelled)}
      onLayout={onLayout}
      style={[styles.root, { minWidth: 2 * h }, disabled && styles.off, style, { height: h, minHeight: h }]}>
      <GlassFrameView ref={glass} frame={first} under={1} backdrop={backdrop} interactive disabled={disabled} pointerEvents="box-only" style={StyleSheet.absoluteFill}>
        {/* What lies beneath the thumb, and what its glass bends: the track, the label and the fill. */}
        <Beneath collapsable={false} pointerEvents="none" style={styles.beneath}>
          <View style={[styles.piece, { left: ROOM, top: ROOM, width: W, height: h }]}>
            {laid ? (
              <>
                {/* The track. Once confirmed its left edge retreats into the thumb, carrying the status
                    text. The bell around the held thumb lies in a copy of it as tall as the bell; both are
                    one wash of colour, so they are drawn solid and made see-through together. */}
                <Animated.View style={[StyleSheet.absoluteFill, { opacity: v.bed }]}>
                  <View needsOffscreenAlphaCompositing style={{ position: 'absolute', left: -OVERFLOW, right: -OVERFLOW, top: -8, bottom: -8, opacity: wash[3] }}>
                    <View style={[styles.piece, { left: OVERFLOW, top: 8, width: W, height: h }]}>
                      <CutPill cut={v.trackCut} inner={v.trackIn} long={long} tall={h} color={bed} />
                      <Animated.View style={[styles.piece, { width: W, height: h, transform: [{ scaleY: v.trackTall }] }]}>
                        <CutPill cut={v.trackCut} inner={v.trackIn} long={long} tall={h}>
                          <Animated.View style={[styles.piece, { left: -h / 2, width: h, height: h, borderRadius: h / 2, backgroundColor: bed, transform: [{ translateX: v.trackBell }, { scaleX: (2 * BULGE_SPAN * d) / h }] }]} />
                        </CutPill>
                      </Animated.View>
                    </View>
                  </View>
                </Animated.View>
                {NativeGlassView ? null : <Animated.View style={[styles.piece, { left: W - h, width: h, height: h, borderRadius: h / 2, backgroundColor: color, opacity: v.done }]} />}
                <Animated.View style={[styles.status, { left: -WIDE, width: WIDE, height: h, opacity: v.status, transform: [{ translateX: v.trackLeft }] }]}>
                  {lastStatus ? (
                    <Arrive key={lastStatus} plays={touched} still={still}>
                      <Text numberOfLines={1} maxFontSizeMultiplier={FONT_SCALE} style={[type, { color: dark ? '#ffffff' : '#171717' }]}>
                        {lastStatus}
                      </Text>
                    </Arrive>
                  ) : null}
                </Animated.View>

                {text ? (
                  <Animated.View style={[styles.label, { left: h, width: W - h, height: h, opacity: v.fade, transform: [{ translateX: v.shift }] }]}>
                    {/* The label dim, and over it the same label lit, in the windows of the band of light. */}
                    <View style={styles.words}>
                      {words(plain, onText)}
                      {shimmers && state === 'idle' && textWidth > 0 ? <Band key={text} text={text} width={textWidth} type={type} color={shimmerColor ?? (dark ? '#ffffff' : '#000000')} /> : null}
                    </View>
                  </Animated.View>
                ) : null}

                {/* The fill the thumb pulls behind it, with its own copy of the label. */}
                {fill ? (
                  <Animated.View needsOffscreenAlphaCompositing style={[StyleSheet.absoluteFill, { opacity: v.veil }]}>
                    <View style={[styles.piece, { top: PAD, width: W, height: d }]}>
                      <CutPill flat cut={v.tailCut} inner={v.tailIn} long={long} tall={d} color={color} />
                      <Animated.View style={[StyleSheet.absoluteFill, { opacity: v.bridge }]}>
                        <Animated.View style={[styles.piece, { left: -BAR / 2, width: BAR, height: d, backgroundColor: color, transform: [{ translateX: v.neckX }, { scaleX: v.barX }, { scaleY: v.barY }] }]} />
                        <NeckEdge v={v} color={color} />
                        <NeckEdge v={v} color={color} low />
                      </Animated.View>
                      <Animated.View style={[styles.piece, { left: -LAP, width: d / 2 + LAP, height: d, borderTopRightRadius: d / 2, borderBottomRightRadius: d / 2, backgroundColor: color, transform: [{ translateX: v.front }] }]} />
                    </View>
                    {/* The copy on the fill stays exactly over the label, wherever the fill starts and ends. */}
                    {text ? (
                      <Animated.View style={[styles.piece, { width: long, height: h, overflow: 'hidden', transform: [{ translateX: v.copyCut }] }]}>
                        <Animated.View style={[styles.piece, { width: long, height: h, overflow: 'hidden', transform: [{ translateX: v.copyIn }] }]}>
                          <Animated.View style={[styles.label, { left: h, width: W - h, height: h, opacity: v.fade, transform: [{ translateX: v.copyBack }] }]}><View style={styles.words}>{words(textColor)}</View></Animated.View>
                        </Animated.View>
                      </Animated.View>
                    ) : null}
                  </Animated.View>
                ) : null}
              </>
            ) : null}
            {/* How wide the whole instruction is, for `shortLabel`. */}
            {shortLabel && children ? (
              <View style={styles.sizer}>
                <Text numberOfLines={1} maxFontSizeMultiplier={FONT_SCALE} onLayout={onWhole} style={type}>
                  {children}
                </Text>
              </View>
            ) : null}
          </View>
        </Beneath>

        {/* The thumb: frosted white glass with a dark icon (a flat disc where there is no glass). It
            clears while it moves, the icon on top in the fill's text colour (on a bare track: dark on a
            light page, white on a dark one). Once confirmed the spinner takes the icon's place; on a
            success the glass takes the fill's colour. */}
        <Animated.View pointerEvents="none" style={[styles.piece, styles.center, { left: PAD, top: PAD, width: d, height: d, transform: [{ translateX: v.thumb }] }]}>
          {NativeGlassView ? null : <Animated.View style={[StyleSheet.absoluteFill, styles.disc, { borderRadius: d / 2, opacity: v.disc, transform: [{ scaleX: v.discX }, { scaleY: v.discY }] }]} />}
          <Animated.View style={[styles.mark, styles.center, { opacity: v.inkDark }]}>
            <Soft amount={custom ? v.leave : null}>
              <Animated.View style={leaving}>{glyph(ink)}</Animated.View>
            </Soft>
          </Animated.View>
          {/* With `mirror`, the mark glows while the glass is clear: a faint white light, just around itself. */}
          <Animated.View style={[styles.mark, styles.center, { opacity: v.inkLight }, mirror ? styles.glow : null]}>
            <Animated.View style={leaving}>{glyph(clearInk)}</Animated.View>
          </Animated.View>
          <Animated.View style={[styles.mark, styles.center, { opacity: v.spin }]}>
            <Spinner color={ink} size={s.icon} on={state === 'pending'} still={still} />
          </Animated.View>
          <Animated.View style={[styles.mark, styles.center, { opacity: v.check }]}>
            {custom ? (
              <Soft amount={v.come}>
                <Animated.View style={{ transform: [{ scale: v.come }] }}>
                  <StrokePath d={CHECK_PATH} size={s.icon} color={textColor} strokeWidth={2.5} />
                </Animated.View>
              </Soft>
            ) : (
              <MorphMark color={textColor} size={s.icon} morph={v.morph} />
            )}
          </Animated.View>
        </Animated.View>
      </GlassFrameView>
    </TouchArea>
  );
}

/** Blurs what it holds by SWAP_BLUR as `amount` goes from 1 down to SWAP_SCALE: a mark that leaves, or comes. */
function Soft({ amount, children }: { amount: Animated.Value | null; children: ReactNode }) {
  if (!amount) return children;
  const blur = amount.interpolate({ inputRange: [SWAP_SCALE, 1], outputRange: [SWAP_BLUR, 0], extrapolate: 'clamp' });
  return <Animated.View style={{ filter: [{ blur: blur as unknown as number }] }}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  root: { width: '100%', flexShrink: 1 },
  off: { opacity: 0.4 },
  beneath: { position: 'absolute', left: -ROOM, right: -ROOM, top: -ROOM, bottom: -ROOM },
  piece: { position: 'absolute', left: 0, top: 0 },
  center: { alignItems: 'center', justifyContent: 'center' },
  text: { fontWeight: '500' },
  label: { position: 'absolute', top: 0, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  words: { flexShrink: 1 },
  status: { position: 'absolute', top: 0, paddingRight: 12, alignItems: 'flex-end', justifyContent: 'center' },
  sizer: { position: 'absolute', left: 0, top: 0, width: WIDE, flexDirection: 'row', opacity: 0 },
  mark: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 },
  glow: { filter: [{ dropShadow: { offsetX: 0, offsetY: 0, standardDeviation: 5, color: 'rgba(255,255,255,0.35)' } }] },
  disc: { backgroundColor: '#ffffff', boxShadow: '0 1px 2px rgba(0,0,0,0.14), 0 3px 8px rgba(0,0,0,0.12)' },
});

export default GlassSlideToConfirm;
