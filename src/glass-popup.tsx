// GlassPopup — the gooey popup, as a building block. A surface (a select's list, a menu, a
// popover) and the control that opens it are one body of liquid glass: the surface swells out of
// the whole anchor, a neck gathers between them, thins and snaps, both halves take the jolt, and
// the options come in one after another. Closing is the same motion played backwards.
//
//   const popup = useGlassPopup()
//   const [open, setOpen] = useState(false)
//   <Pressable accessibilityRole="button" onPress={() => setOpen(!open)}>
//     <GlassPopupAnchor popup={popup} style={{ height: 48, paddingHorizontal: 20 }}>   // the control's glass
//       <Text>Open</Text>
//     </GlassPopupAnchor>
//   </Pressable>
//   <GlassPopupSurface popup={popup} open={open} onClose={() => setOpen(false)} count={2}>
//     <GlassPopupItem index={0}>…</GlassPopupItem>          // index: its place in the queue
//     <GlassPopupItem index={1}>…</GlassPopupItem>
//   </GlassPopupSurface>
//
// `useGlassPopup({ opening: 'morph' })` is the other way out: the control itself becomes the
// surface. The same two glasses as above (Button's on the control, Card's on the surface) and
// the same light, with the surface coming out over the control: it grows from the control's box
// to its own (round all the way, a little past it, then settled), the control's label softens
// and goes, its glass gives way to the card and the list comes into focus inside. The surface
// lies over the control then: give it `over="center"` or `over="edge"`. It closes by a calmer
// motion of its own: the content goes first, the surface slides back into the control and slows as it lands.
// `useGlassPopup({ opening: 'grow' })` is the third way: the control's glass is the surface.
// One shape on one spring: the control's outline grows into the surface's, wherever the surface
// lies (below, above or beside the control), and shrinks back along the same path. The side the
// surface lies on runs ahead, the other follows. The control's label goes as the glass leaves it,
// and the surface's content stays in place while the glass opens over it. Reversed half way, it
// carries on from where it is. The press that opens it lights the glass where it landed, and that
// light fades in its place: it does not widen with the glass as the others' does, and nothing
// spills past its edge. GlassMenu is built on it.
// The light of a press follows the kit's rule (above GLOW in engine.ts): the control is a button
// and takes the flash of a press, which here goes on to open the surface; the surface is a
// surface, and a press in it is lit by the glass's own light (LIGHT), where it lands. The list
// of a stretching or a morphing surface keeps its choice light on top of that.
// Shut, the control is a button: held, it stays shut, swells and is pulled after the finger
// (PULL in engine.ts), and the surface opens when the press is let go on it, from wherever the
// pull has the glass. Let go away from the control, nothing opens.
// A label that comes back letter by letter: the label of a morphing control goes in
// <GlassPopupText> (GlassPopover and GlassDropdownMenu do it for their own triggers). The moment
// its surface is back in, the label returns letter by letter.
//
// What is different from the web kit, and why:
// - There, two canvases draw the one shape: the control's beneath its label, the rest in the
//   popup's layer, each leaving the popup out of its picture of the page. Here glass looks through
//   the live page, which has the control in it. So while the surface is out, the layer over the
//   app (GlassPortal: put a GlassRoot around the app) draws the whole shape as one lens, control
//   and all, with a copy of the control's content on it, and the control on the page is hidden.
//   At rest the control is a GlassLayer like any button: its swell, pull and flash run in the native
//   view, and the same springs run here beside it, so the surface takes over from wherever they are.
// - That lens leaves out the rim's mirror of the page: it would take a picture of the page at the
//   very frame the surface opens.
// - What the portal holds keeps the glass theme but no other context of yours (see portal.tsx):
//   that goes for the surface's content and for the copy of the control's.
// - UI SDK's part is written here: placing the surface (it flips, keeps inside the safe area and
//   clear of the keyboard, and scrolls what does not fit), a press outside, Android's back. What
//   only a keyboard or a mouse does is left out: arrow keys, typeahead, the hover, and the
//   opening without motion that a key brings. Reduced motion takes that path instead.
// - A letter fades in (the web kit's also comes out of a blur: text alone cannot be blurred here).
// - From the thirteenth option on, the options arrive together: a long list does not queue for seconds.
// Without the native glass the surface is a plain panel that fades, and the control a flat one.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import {
  Children,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  I18nManager,
  Keyboard,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { useGlassTheme, type GlassBackdropHandle } from './backdrop';
import { reducedMotion } from './controls/shared';
import {
  clamp,
  DESIGN_HEIGHT,
  drive,
  GLOW,
  GLOW_SMALL,
  GOOEY,
  lerp,
  luminance,
  MENU,
  mixRgb,
  MORPH,
  MORPH_GLOW,
  MORPH_GLOW_SMALL,
  PULL,
  QUICK,
  resolveColor,
  rgbOf,
  rubberBand,
  smooth,
  SPRINGS,
  stepSpring,
  tempoOf,
  type GlassFrame,
  type GlassTempo,
  type Rgb,
  type Spring,
} from './engine';
import { GlassFrameView, type GlassFrameRef } from './glass-frame';
import { GlassLayer, glassLook, useGlassTempo, type GlassLayerProps, type GlassLayerRef, type GlassOptics } from './glass-layer';
import { hasLens, NativeGlassView } from './native';
import { GlassPortal } from './portal';

/** The control is GlassButton's glass: its tint, no frost, its light and shadow. */
const TINT = 0.6;
/**
 * The surface wears the glass of everything that opens over the page (a dialog's pane has the same
 * values, glass-dialog.tsx), from the moment it leaves the control. It is tuned over a page of
 * text: a 60% tint, white on a light page and black on a dark one, a 10.25 px frost that lets
 * 11% of the sharp page through and is a little heavier at the rim, what shows through 1.5 times
 * as vivid, and a bend that stays close to the edge.
 */
const CARD = { tint: 0.6, darkTint: 0.6, dark: [0, 0, 0] as Rgb, blur: 10.25, frostMix: 0.89, frostEdge: 1.15, saturation: 1.5, bendCurve: 12, bendDepth: 0.7 };
/** Under a control painted in its own colour, the surface's tint covers this much. */
const FILLED = 0.92;
/** Where the lens does not run nothing is blurred behind the glass: its colour covers at least this much, so what is on it reads. */
const FLAT = 0.95;
/** The surface has no light of its own: this 0.3 px line draws its edge (black at 8% on light glass, white at 79% on dark), a soft shadow lifts it. */
const LINE = { alpha: 0.08, darkAlpha: 0.79, width: 0.3 };
/** That shadow, under light glass and under dark. */
const SHADOW = { light: '0 20px 48px rgba(0, 0, 0, 0.105), 0 3px 10px rgba(0, 0, 0, 0.045)', dark: '0 22px 55px rgba(0, 0, 0, 0.34)' };
/**
 * The same glass as a GlassCard's props, for a card that belongs to a surface and lies beside it
 * (a menu's submenu): `<GlassCard {...SURFACE_CARD} />`.
 */
export const SURFACE_CARD: { tint: number; blur: number; optics: GlassOptics } = {
  tint: CARD.tint,
  blur: CARD.blur,
  optics: {
    borderColor: '#000000',
    borderAlpha: LINE.alpha,
    borderWidth: LINE.width,
    frostMix: CARD.frostMix,
    frostEdge: CARD.frostEdge,
    saturation: CARD.saturation,
    bendDepth: CARD.bendDepth,
    bendCurve: CARD.bendCurve,
    dark: { tint: CARD.darkTint, tintColor: '#000000', borderColor: '#ffffff', borderAlpha: LINE.darkAlpha },
  },
};
type Filters = Exclude<NonNullable<ViewStyle['filter']>, string>;
/** Room around the glass in the layer it is drawn in: for its swell, and below it for the control's shadow. */
const PAD = 28;
const PAD_BOTTOM = 56;
const TUNE = GOOEY;
/** Closing, a stretching surface's list is gone this long (seconds) after the close begins, ahead of the glass. */
const LIST_OUT = 0.07;
/** The bridge forms fast; once the thread has broken, what is left of the tension lets go at once. */
const ATTACH = { omega: 28, zeta: 1 };
const LET_GO = { omega: 16, zeta: 1 };
/** How far through the opening the near edge has crossed the gap, and the list shows. */
const NEAR_EDGE = 0.3;
/** Closed, the control answers the finger as GlassButton does (GlassLayer's own values). */
const PRESS_SCALE = 1.08;
const HOVER_GROW = 0.08;
const MAX_GROW_PX = 6;
/** A morphing control lights up as it takes its surface back (with MORPH.closeSoft off): this much of a press, at its middle. */
const SETTLE_GLOW = 0.7;
/** A light fades at least this fast while the surface goes back in. */
const LEAVE_FADE = 9;
/** What a morphing popup's light does to the content on it: how much it brightens it (× the light there), and the soft white bloom it leaves around it (px, alpha). */
const CONTENT_GLOW = { lift: 0.55, bloom: 7, alpha: 0.65 };
/** Each letter of a label that comes back: how long it takes and how long after the one before it starts (seconds); at the quick tempo, and with reduced motion. */
const LETTER = { duration: 0.4, quick: 0.25, gap: 0.01, reduced: 0.15 };
/** A morphing surface's content follows each side of the glass, at most this much (×) off its even size: past it, text would look stretched. */
const MAX_STRETCH = 1.06;
/** A blur of the content under this (dp) is no blur, and it changes in steps of half a dp: each change draws the content again. */
const SOFT_MIN = 0.75;
/** Content taller than this many dp is not blurred or brightened: a long list would be drawn again whole on every frame. */
const SOFT_TALLEST = 520;
/** The last place in the queue: the options after it arrive with it. */
const QUEUE = 12;
/** The surface stays this far from the safe area's edges (dp). */
const EDGE = 8;
/** The frames the two controls, the layer's and the page's, are both on the screen as one takes over from the other: never none. */
const OVERLAP = 3;

/**
 * How much (0–1) a box `ox, oy` off the glass's middle, `w × h` half its size, must shrink to lie
 * inside the rounded glass `g` (half sizes `hx, hy`, corner radius `r`).
 */
function fitIn(g: { hx: number; hy: number; r: number }, ox: number, oy: number, w: number, h: number) {
  const r = Math.min(g.r, g.hx, g.hy);
  const inside = (k: number) => {
    const dx = Math.abs(ox * k) + w * k;
    const dy = Math.abs(oy * k) + h * k;
    if (dx > g.hx + 0.5 || dy > g.hy + 0.5) return false;
    const qx = dx - (g.hx - r);
    const qy = dy - (g.hy - r);
    return qx <= 0 || qy <= 0 || qx * qx + qy * qy <= (r + 0.5) * (r + 0.5);
  };
  if (inside(1)) return 1;
  let lo = 0.2;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (inside(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

// ---------------------------------------------------------------------------------------------
// Where the surface lies.

/** A box in the portal's own coordinates (dp). */
export type GlassPopupRect = { left: number; top: number; width: number; height: number };
type Rect = GlassPopupRect & { right: number; bottom: number };
const rect = (left: number, top: number, width: number, height: number): Rect => ({ left, top, width, height, right: left + width, bottom: top + height });

export type GlassPopupSide = 'top' | 'bottom' | 'left' | 'right';
export type GlassPopupAlign = 'start' | 'center' | 'end';
/** Where a surface lies over its control, if it does: around it, or from its edge, growing away from it. */
export type GlassPopupOver = 'center' | 'edge';

/**
 * Where a surface of this size lies against its anchor: on its side, flipped to the other when
 * there is no room on this one and more on that, kept inside `area`, and as tall as fits.
 */
export function placePopup({
  anchor,
  size,
  area,
  side = 'bottom',
  align = 'center',
  sideOffset = 0,
  alignOffset = 0,
  over,
}: {
  anchor: GlassPopupRect;
  size: { width: number; height: number };
  area: GlassPopupRect;
  side?: GlassPopupSide;
  align?: GlassPopupAlign;
  sideOffset?: number;
  alignOffset?: number;
  over?: GlassPopupOver;
}): GlassPopupRect & { side: GlassPopupSide } {
  const right = area.left + area.width;
  const bottom = area.top + area.height;
  const a = rect(anchor.left, anchor.top, anchor.width, anchor.height);
  const width = Math.min(size.width, area.width);
  let height = Math.min(size.height, area.height);
  const along = (from: number, length: number, own: number, flip: boolean) => {
    const at = align === 'center' ? 'center' : (align === 'start') !== flip ? 'start' : 'end';
    return at === 'center' ? from + (length - own) / 2 : at === 'start' ? from + alignOffset : from + length - own - alignOffset;
  };
  let left: number;
  let top: number;
  let at = side;
  if (over === 'center' || side === 'top' || side === 'bottom') {
    left = along(a.left, a.width, width, I18nManager.isRTL);
    if (over === 'center') {
      // Around its control, whatever the control's height: it never flips.
      top = a.top + a.height / 2 - height / 2;
    } else {
      // (Over its control's edge, it starts at the far one: pulled back by the control's whole height.)
      const pulled = over === 'edge' ? -a.height : 0;
      const below = bottom - (a.bottom + sideOffset + pulled);
      const above = a.top - sideOffset - pulled - area.top;
      const room = side === 'top' ? above : below;
      const other = side === 'top' ? below : above;
      if (height > room && other > room) at = side === 'top' ? 'bottom' : 'top';
      // (A control with no room on either side is covered rather than given a list one option tall.)
      height = Math.min(height, Math.max(at === 'top' ? above : below, 120));
      top = at === 'top' ? a.top - sideOffset - pulled - height : a.bottom + sideOffset + pulled;
    }
  } else {
    const after = right - (a.right + sideOffset);
    const before = a.left - sideOffset - area.left;
    const room = side === 'left' ? before : after;
    const other = side === 'left' ? after : before;
    if (width > room && other > room) at = side === 'left' ? 'right' : 'left';
    left = at === 'left' ? a.left - sideOffset - width : a.right + sideOffset;
    top = along(a.top, a.height, height, false);
  }
  return { left: clamp(left, area.left, Math.max(area.left, right - width)), top: clamp(top, area.top, Math.max(area.top, bottom - height)), width, height, side: at };
}

/** A view that can say where it is. */
type Measured = { measure: View['measure'] };
/** The layer and what is in it, measured together: the layer's size and place, the anchor in the layer, and where the room ends at the bottom (a keyboard). */
export type GlassPopupField = { x: number; y: number; width: number; height: number; floor: number; anchor: GlassPopupRect };
/** Measures `anchor` in the coordinates of `root` (both by the same ruler, so wherever the app lies in its window it adds up). */
export function measureIn(root: Measured | null, anchor: Measured | null, found: (field: GlassPopupField) => void) {
  if (!root || !anchor) return;
  root.measure((_x, _y, width, height, x, y) => {
    anchor.measure((_ax, _ay, w, h, ax, ay) => {
      if (!(w > 1 && h > 1 && width > 1)) return;
      const keys = Keyboard.metrics();
      const floor = keys && keys.height > 0 ? Math.min(height, keys.screenY - y) : height;
      found({ x, y, width, height, floor, anchor: rect(ax - x, ay - y, w, h) });
    });
  });
}

/** What of a field a surface may lie on: clear of the system's bars and of a keyboard, with a little air. */
export function areaOf(field: GlassPopupField, insets: { top: number; right: number; bottom: number; left: number }): GlassPopupRect {
  const left = insets.left + EDGE;
  const top = insets.top + EDGE;
  return { left, top, width: Math.max(1, field.width - insets.right - EDGE - left), height: Math.max(1, Math.min(field.height - insets.bottom, field.floor) - EDGE - top) };
}

/** The safe area around the page. (Read on the page and handed to the portal, which may lie outside the provider.) */
export function usePopupInsets() {
  const insets = useContext(SafeAreaInsetsContext);
  return useMemo(() => insets ?? { top: StatusBar.currentHeight ?? 0, right: 0, bottom: 24, left: 0 }, [insets]);
}

// ---------------------------------------------------------------------------------------------
// What the two glasses look like.

type Control = { surface: string; color?: string; tint?: number; optics?: GlassOptics; radius?: number };
type Card = { tint?: number; blur?: number; optics?: GlassOptics };
type Look = {
  surface: Rgb;
  /** The control's tint and how much of it covers: Button's, or all of it on a control painted in its own colour. */
  tint: Rgb;
  cover: number;
  /** And the surface's: the card's, or the control's colour over nearly all of it, so the list keeps its colour. */
  cardTint: Rgb;
  cardCover: number;
  /** The glass reads as light (dark text on it, a black hairline) or dark. */
  light: boolean;
  line: { color: Rgb; alpha: number; width: number };
  card: { blur: number; frostMix: number; frostEdge: number; saturation: number; bendCurve: number; bendDepth: number };
  own: GlassOptics | undefined;
  ownLine: { color: Rgb; alpha: number; width: number } | null;
  radius: number | undefined;
};
const bright = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 0.5;

function lookOf(control: Control, card: Card): Look {
  const own = control.color ? undefined : glassLook('clear', control.surface, undefined, control.tint ?? TINT, control.optics);
  const tint = rgbOf(control.color ?? own!.color);
  // The surface follows the page, or a control painted in its own colour.
  const page = bright(rgbOf(control.surface));
  const base: Rgb = control.color ? tint : page ? [1, 1, 1] : CARD.dark;
  const o = card.optics;
  const given = o?.tintColor ?? (!control.color && !page ? o?.dark?.tintColor : undefined);
  const cardTint = given ? rgbOf(given) : base;
  const light = bright(cardTint);
  const toned = light ? o : { ...o, ...o?.dark };
  const line = toned?.borderColor;
  const ownLine = own?.line?.borderColor;
  return {
    surface: rgbOf(control.surface),
    tint,
    cover: control.color ? 1 : own!.tint,
    cardTint,
    cardCover: (light ? undefined : o?.dark?.tint) ?? card.tint ?? (control.color ? FILLED : light ? CARD.tint : CARD.darkTint),
    light,
    line: { color: line ? rgbOf(line) : light ? [0, 0, 0] : [1, 1, 1], alpha: toned?.borderAlpha ?? (light ? LINE.alpha : LINE.darkAlpha), width: toned?.borderWidth ?? LINE.width },
    card: {
      blur: card.blur ?? CARD.blur,
      frostMix: o?.frostMix ?? CARD.frostMix,
      frostEdge: o?.frostEdge ?? CARD.frostEdge,
      saturation: o?.saturation ?? CARD.saturation,
      bendCurve: o?.bendCurve ?? CARD.bendCurve,
      bendDepth: o?.bendDepth ?? CARD.bendDepth,
    },
    own: control.optics,
    ownLine: ownLine ? { color: rgbOf(ownLine), alpha: (own?.line?.borderAlpha ?? 0) * resolveColor(ownLine)[3], width: own?.line?.borderWidth ?? 1 } : null,
    radius: control.radius,
  };
}

/** What reads on a glass: its ink, the same ink at `alpha`, and whether the glass is dark. */
export type GlassPopupInk = { onDark: boolean; ink: string; soft: (alpha: number) => string };
export const popupInk = (onDark: boolean): GlassPopupInk => ({
  onDark,
  ink: onDark ? '#ffffff' : '#171717',
  soft: (alpha) => (onDark ? `rgba(255,255,255,${alpha})` : `rgba(23,23,23,${alpha})`),
});

// ---------------------------------------------------------------------------------------------
// The shared physics and shape of one popup.

/** A value components read and are told of. */
function channel<T>(first: T) {
  let now = first;
  const listeners = new Set<() => void>();
  return {
    read: () => now,
    set: (next: T) => {
      if (Object.is(now, next)) return;
      now = next;
      for (const tell of [...listeners]) tell();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
type Channel<T> = ReturnType<typeof channel<T>>;
const useChannel = <T,>(source: Channel<T>) => useSyncExternalStore(source.subscribe, source.read, source.read);

type Phase = {
  /** The layer over the app draws the surface (and the control with it). */
  out: boolean;
  /** The layer has the control: the page's own is hidden. */
  away: boolean;
  /** A morphing control's label: as it is, gone, or coming back letter by letter. */
  label: 'shown' | 'away' | 'in';
  /** Counts the surfaces that have gone back in: the control takes each like a hover, and lets go again. */
  nods: number;
};
const REST: Phase = { out: false, away: false, label: 'shown', nods: 0 };

type Panel = { box: GlassPopupRect; field: GlassPopupField; radius: number; pad: number; count: number };
type Views = {
  glass: RefObject<GlassFrameRef | null>;
  clip: RefObject<View | null>;
  ride: RefObject<View | null>;
  soft: RefObject<View | null>;
  face: RefObject<View | null>;
  shadow: RefObject<View | null>;
  /** The control has changed size while the surface was out. */
  moved: (anchor: GlassPopupRect) => void;
};

/** The shared physics and shape of one popup: the control and the surface are one lens. */
function createMorph(matchWidth: boolean, opening: GlassPopupOpening, from: GlassPopupFrom) {
  /** Its own tempo (the `tempo` prop), if it has one; else the page's (see GlassTempo in engine.ts). */
  let tempo: GlassTempo | undefined;
  const quick = () => tempoOf(tempo) === 'quick';
  const morphs = opening === 'morph';
  /** `opening: 'grow'`: one shape, the control's outline growing into the surface's, on `open` alone. */
  const grows = opening === 'grow';
  /** Which way a morphing surface comes into place: 1 from above (the control is thrown down), -1 from below. */
  const way = from === 'bottom' ? -1 : 1;

  const phase = channel<Phase>(REST);
  const face = channel<ReactNode>(null);
  const control = channel<Control>({ surface: '#ffffff' });
  let card: Card = {};
  let look = lookOf(control.read(), card);

  /** Plain views are moved on the native side: each value is sent once, when it changes. */
  const values = {
    /** The surface's content: how much of it shows, and where it rides. */
    out: new Animated.Value(0),
    x: new Animated.Value(0),
    y: new Animated.Value(0),
    sx: new Animated.Value(1),
    sy: new Animated.Value(1),
    /** Seconds since the first option started to come in. */
    items: new Animated.Value(0),
    /** The copy of the control's content. */
    label: new Animated.Value(0),
    labelX: new Animated.Value(0),
    labelY: new Animated.Value(0),
    labelSx: new Animated.Value(1),
    labelSy: new Animated.Value(1),
    /** The page has moved under an open surface: all of it goes along. */
    shiftX: new Animated.Value(0),
    shiftY: new Animated.Value(0),
  };
  const sent = new Map<Animated.Value, number>();
  const put = (value: Animated.Value, to: number, digits = 3) => {
    const next = Number(to.toFixed(digits));
    if (sent.get(value) === next) return;
    sent.set(value, next);
    value.setValue(next);
  };

  let views: Views | null = null;
  /** Boxes and blurs are written to their views, and only when they change: each write is a pass of the layout. */
  const written = new Map<RefObject<View | null>, string>();
  const write = (view: RefObject<View | null>, style: ViewStyle) => {
    const key = JSON.stringify(style);
    if (!view.current || written.get(view) === key) return;
    written.set(view, key);
    view.current.setNativeProps({ style });
  };

  let host: Measured | null = null;
  /** The control's own size (dp). */
  let size = { width: 0, height: 0 };
  let panel: Panel | null = null;
  /** Where the control rests, in the layer. */
  let rest: Rect = rect(0, 0, 0, 0);
  const shift = { x: 0, y: 0 };
  let goal: 0 | 1 = 0;
  const isOpen = () => goal === 1;

  const open: Spring = { x: 0, v: 0 };
  const bridge: Spring = { x: 0, v: 0 };
  const recoil: Spring = { x: 0, v: 0 };
  // `opening: 'morph'`: the control becomes the surface. `open` is the side that grows the most,
  // `cross` the other one, and `calm` what follows without a bounce (corners, frost, focus).
  const cross: Spring = { x: 0, v: 0 };
  const calm: Spring = { x: 0, v: 0 };
  /** Seconds since a morphing control was pressed open: its surface comes out after the throw. */
  let waited = 0;
  /** The surface's way into place: it comes down from above on a soft spring of its own (0 = still up, 1 = in place). */
  const drop: Spring = { x: 0, v: 0 };
  /** And seconds since it was asked to close: it may stay out a moment first. */
  let lingered = 0;
  // The control's own swell under the finger, and the pull, while the popup is shut. The native
  // view shows them; these run beside it, so the surface can take over from where they are.
  const swPress: Spring = { x: 0, v: 0 };
  const swX: Spring = { x: 0, v: 0 };
  const swY: Spring = { x: 0, v: 0 };
  const swScale: Spring = { x: 1, v: 0 };
  const pullX: Spring = { x: 0, v: 0 };
  const pullY: Spring = { x: 0, v: 0 };
  const stretch = { x: 1, y: 1 };
  let pullable = true;
  /** The finger that holds the control: where it came down and where it is now (from the control's centre), and the page's point it started at. */
  const finger = { x: 0, y: 0, fromX: 0, fromY: 0, pageX: 0, pageY: 0 };
  // The light a press lets in: how bright, how far it has spread, where it landed (from the
  // control's centre, px) and how long it still holds.
  const glow: Spring = { x: 0, v: 0 };
  const glowSpread: Spring = { x: 0, v: 0 };
  const glowAt = { x: 0, y: 0 };
  let glowHold = 0;
  /** This light opens the surface: it grows with it. */
  let glowWide = false;
  /** This light is a choice in the list: it stays around the choice and leaves with the surface. */
  let glowList = false;
  /** How small the control is, 0–1 (as the bridge reads it): which set of light values it takes. */
  let glowSmall = 0;
  const smallness = (width: number, height: number) => 1 - smooth(2, 2.4, width / Math.max(height, 1));
  /** The light's values for this control: the wide set, the small set on a small one, a blend in between. A morphing control has its own pair. */
  const glowTune = (): typeof GLOW => {
    const wideSet = morphs ? MORPH_GLOW : GLOW;
    const smallSet = morphs ? MORPH_GLOW_SMALL : GLOW_SMALL;
    if (glowSmall <= 0) return wideSet;
    if (glowSmall >= 1) return smallSet;
    const mixed = { ...wideSet };
    for (const key of Object.keys(mixed) as (keyof typeof GLOW)[]) mixed[key] = lerp(wideSet[key], smallSet[key], glowSmall);
    return mixed;
  };
  /** How many presses' worth of light is asked for: each adds to what is still lit (a choice in the list adds GLOW.select of one). */
  let glowLevel = 0;
  let pressed = false;
  let wasShut = true;
  let moving = false;
  let joined = false;
  let wasJoined = false;
  let pushed = false;
  let snapped = false;
  /** The opening as it played, frame by frame; and where a rewind of it has got to (seconds, or null). */
  let rec: { t: number; open: number; bridge: number; rc: number; reveal: number; snapped: boolean; cross: number; calm: number; drop: number }[] = [];
  let recT = 0;
  let rewind: number | null = null;
  /** Frames drawn since the surface came out; and the frames left before the layer lets go of a surface that is back in. */
  let drawn = 0;
  let leaving = 0;

  // The list comes in once the panel is open, one option after another (`reveal` = seconds since
  // the first one started); closing fades them out together.
  let reveal = 0;
  let out = 0;
  const places = () => Math.min(panel?.count ?? 0, QUEUE + 1);
  const stepItems = (dt: number, still: boolean, fixed?: number) => {
    if (grows) {
      // The whole list is in its place from the start: it shows as the glass opens over it, and goes as the glass closes.
      const follows = still ? goal : smooth(MENU.contentFrom, Math.max(MENU.contentTo, MENU.contentFrom + 0.01), clamp(open.x));
      // Closing, the content goes ahead of the glass, in MENU.closeFade seconds.
      out = !still && !goal ? Math.min(follows, Math.max(0, out - dt / Math.max(MENU.closeFade, 0.01))) : follows;
      reveal = out > 0 ? 99 : 0;
    } else if (morphs) {
      // The whole list is there from the start, inside the growing glass: it fades up as it comes into focus, not in a queue.
      const follows = still ? goal : smooth(0, Math.max(MORPH.contentFade, 0.01), clamp(calm.x));
      // (A soft close lets the content go ahead of the glass, in MORPH.closeFade seconds.)
      out = !still && !goal && MORPH.closeSoft > 0.5 ? Math.min(follows, Math.max(0, out - dt / Math.max(MORPH.closeFade, 0.01))) : follows;
      reveal = out > 0 ? 99 : 0;
    } else if (fixed !== undefined) {
      // Rewinding: the list is wherever it was at that moment of the opening, and fades ahead of the glass.
      reveal = fixed;
      out = Math.max(0, out - dt / LIST_OUT);
    } else if (still) {
      reveal = goal ? 99 : 0;
      out = goal;
    } else if (goal) {
      out = 1;
      if (open.x > TUNE.itemsAt) reveal = Math.min(reveal + dt, 99);
    } else {
      out = Math.max(0, out - dt / LIST_OUT);
      if (!out) reveal = 0;
    }
    const fade = Math.max(TUNE.itemsFade, 0.01);
    const all = places() * TUNE.itemsGap + fade;
    put(values.items, Math.min(reveal, all));
    put(values.out, out);
    return morphs || grows ? false : goal ? reveal < all : out > 0;
  };

  let rebounding = false;
  /**
   * The reaction: a morphing surface has just gone back in, and its way in carries the control on.
   * The same throw as the opening's, the other way: along the surface's return, or up from the middle.
   */
  const rebound = () => {
    // (A soft close ends quietly: the control is not thrown.)
    if (!morphs || MORPH.closeSoft > 0.5) return;
    const off = panel ? panel.box.top + panel.box.height / 2 - (rest.top + rest.height / 2) : 0;
    recoil.x = 0;
    recoil.v = ((off < -4 ? 1 : -1) * MORPH.kick * MORPH.closeKick) / Math.max(MORPH.weight, 0.1);
    rebounding = recoil.v !== 0;
  };

  /**
   * Light at this point (from the control's centre), or at that centre. `gain` dims it; a point in
   * the list is not held to the control's box, and its light stays around it. `wide`: the press
   * that opens the surface, whose light grows with the surface until it covers it. Any other press
   * on the control (the one that closes the surface) lights the control alone.
   */
  const light = (x?: number, y?: number, gain = 1, inList = false, wide = !inList && !isOpen()) => {
    // The rule (see GLOW in engine.ts): this light is a button's, so it is the control's. The
    // surface that opens is a surface, lit by the glass's own light (LIGHT) where it is pressed.
    // A choice in a list lights the list around itself (GLOW.select): a list that stretches or
    // morphs out does it here, where that light can leave with the surface; a growing one
    // (a menu) leaves it to the native view, as every other surface does (see `pick`).
    if (grows && inList) return;
    // A growing surface takes no more of this light than the press: it stays at its point and
    // fades, without widening with the surface.
    if (grows) wide = false;
    // A light that is still bright keeps spreading from where it is: only a fresh one starts small.
    if (glow.x < 0.08) glowSpread.x = glowSpread.v = 0;
    // A press on the control stays in its box; a choice in the list lands where it is.
    const reach = inList ? Infinity : 0.5;
    glowAt.x = x === undefined ? 0 : clamp(x, -size.width * reach, size.width * reach);
    glowAt.y = y === undefined ? 0 : clamp(y, -size.height * reach, size.height * reach);
    glowSmall = smallness(size.width, size.height);
    const tune = glowTune();
    glowLevel = Math.min(Math.max(glow.x, 0) + gain * (inList ? tune.select : 1), tune.stack);
    glowWide = wide;
    glowList = inList;
    glowHold = tune.hold;
  };
  const stepGlow = (dt: number) => {
    // The light that opens the surface is a flash: it lets go once the surface is part of the
    // way out, however long the press is held, and fades faster than a press on its own.
    const opens = glowWide && isOpen();
    const tune = glowTune();
    const on = opens ? open.x < tune.coverUntil : pressed || glowHold > 0;
    glowHold = Math.max(0, glowHold - dt);
    // (The layer is gone as soon as the surface is back in: what is still lit has to be out by then.)
    const fades = phase.read().out && !isOpen() ? Math.max(tune.fadeSpeed, LEAVE_FADE) : tune.fadeSpeed;
    const a = stepSpring(glow, on ? glowLevel : 0, { omega: on ? tune.riseSpeed : opens ? tune.coverFadeSpeed : fades, zeta: 1 }, dt);
    const b = stepSpring(glowSpread, on || glow.x > 0.004 ? 1 : 0, { omega: tune.spreadSpeed, zeta: 1 }, dt);
    // A press held still changes nothing: the loop rests until the hold runs out or the press ends.
    return glowHold > 0 || a || (b && glow.x > 0.004);
  };

  const maxScale = () => 1 + (2 * MAX_GROW_PX) / Math.max(size.width, 1);

  /** The surface is back in its control: the page's own control takes over, and the layer lets go a few frames later. */
  const land = (still: boolean) => {
    const was = phase.read();
    if (!was.out) return;
    // The popup has just gone back in: the control takes it like a hover, and lets go again.
    // (Not after a soft close, which lands slowing down and ends still.)
    const nod = !still && !(morphs && MORPH.closeSoft > 0.5);
    // A morphing control lights up with that swell. A press still lit is topped up, never added to.
    // (Not after a soft close, which ends without a light.)
    if (nod && morphs && glow.x < SETTLE_GLOW) light(undefined, undefined, SETTLE_GLOW - Math.max(glow.x, 0), false, false);
    // A label that comes back letter by letter (GlassPopupText) does so at that moment, at once.
    phase.set({ out: true, away: false, label: morphs && !still ? 'in' : 'shown', nods: nod && was.away ? was.nods + 1 : was.nods });
    leaving = OVERLAP;
    drawn = 0;
  };
  const finish = () => {
    phase.set({ ...phase.read(), out: false });
    drawn = 0;
    leaving = 0;
    shift.x = shift.y = 0;
  };

  /** A press swells the control and grows it, as the native view does with the one on the page; an open popup holds it still. */
  const stepSwell = (dt: number, still: boolean) => {
    const shut = !isOpen() && open.x < 0.004;
    if (shut && !wasShut) land(still);
    wasShut = shut;
    if (still) {
      swPress.x = swX.x = swY.x = swPress.v = swX.v = swY.v = swScale.v = 0;
      swScale.x = 1;
      glow.x = glow.v = glowSpread.x = glowSpread.v = glowHold = 0;
      pullX.x = pullX.v = pullY.x = pullY.v = 0;
      stretch.x = stretch.y = 1;
      return false;
    }
    const down = pressed && shut;
    // (There is no hover on a phone: a finger is both the pointer that rests on the glass and the press.)
    const hov = down ? 1 : 0;
    const a = stepSpring(swPress, hov, SPRINGS.press, dt);
    const b = stepSpring(swX, hov, SPRINGS.hoverX, dt);
    const c = stepSpring(swY, hov, SPRINGS.hoverY, dt);
    const d = stepSpring(swScale, down ? Math.min(PRESS_SCALE, maxScale()) : 1, SPRINGS.press, dt);
    const e = stepGlow(dt);
    const f = stepPull(dt, down && pullable && PULL.on);
    return a || b || c || d || e || f;
  };

  /** Shut, the control is a button: a finger that holds it pulls it (PULL in engine.ts). Open, its glass is the surface's, and swings back to its place. */
  const stepPull = (dt: number, held: boolean) => {
    if (!held && !pullX.x && !pullY.x && !pullX.v && !pullY.v) {
      stretch.x = stretch.y = 1;
      return false;
    }
    const w = Math.max(size.width, 1);
    const h = Math.max(size.height, 1);
    const longest = Math.max(w, h);
    const small = longest <= PULL.smallUntil;
    const limit = small ? PULL.smallReach + PULL.smallReachPerPx * longest : Math.min(PULL.reachMax, PULL.reach + PULL.reachPerPx * longest);
    // Small glass: how far the finger has gone since the press. Larger: how far past the edge it is.
    const dx = !held ? 0 : small ? finger.x - finger.fromX : finger.x - clamp(finger.x, -w / 2, w / 2);
    const dy = !held ? 0 : small ? finger.y - finger.fromY : finger.y - clamp(finger.y, -h / 2, h / 2);
    const spring = held ? { omega: (2 * Math.PI) / (PULL.follow + PULL.followPerPx * longest), zeta: 1 } : { omega: (2 * Math.PI) / PULL.release, zeta: 1 - PULL.releaseBounce };
    const a = stepSpring(pullX, rubberBand(dx, limit, PULL.resistance), spring, dt);
    const b = stepSpring(pullY, rubberBand(dy, limit, PULL.resistance), spring, dt);
    const most = small ? PULL.smallStretchMax : PULL.stretchMax;
    const kx = Math.min(most, (PULL.stretch * Math.abs(pullX.x)) / w + PULL.stretchPerSpeed * Math.abs(pullX.v));
    const ky = Math.min(most, (PULL.stretch * Math.abs(pullY.x)) / h + PULL.stretchPerSpeed * Math.abs(pullY.v));
    stretch.x = (1 + kx) / Math.sqrt(1 + ky);
    stretch.y = (1 + ky) / Math.sqrt(1 + kx);
    return held || a || b;
  };

  /** The surface's glass, whichever way it comes out: Card's tint, frost, colour and bend, and the hairline at its edge. */
  const surfaceGlass = () => ({
    frost: look.cardCover,
    blur: look.card.blur,
    bendCurve: look.card.bendCurve,
    bendDepth: look.card.bendDepth,
    borderAlpha: look.line.alpha,
    borderWidth: look.line.width,
    color: look.cardTint,
    saturation: look.card.saturation,
    borderShade: luminance(look.line.color),
  });

  /** Everything the lens needs, in the layer's dp. */
  const measure = () => {
    if (!panel || rest.width < 2 || rest.height < 2) return null;
    // The control, unscaled, where the pull has it. A pull also stretches it: that is drawn by the
    // lens, so the glass is still a pill, as long and as thin as the pull makes it.
    const a = rect(rest.left + pullX.x, rest.top + pullY.x, rest.width, rest.height);
    const sc = Math.max(0.5, swScale.x);
    glowSmall = smallness(a.width, a.height);
    const sk = lerp(1, Math.min(PRESS_SCALE, maxScale()), clamp(swPress.x, -0.12, 1.15));
    const grow = a.height * HOVER_GROW;
    const c = rect(panel.box.left, panel.box.top, panel.box.width, panel.box.height);
    const b = clamp(bridge.x, 0, 1.1);
    // The jolt in steps of 1/128 (a fortieth of a pixel on the glass): its long, slow tail
    // gives the same frame many times over.
    const thrown = Math.round(recoil.x * 128) / 128;
    // (A morphing control is thrown as a whole, below: it is not squeezed.)
    const rc = morphs ? 0 : thrown;
    const dir = c.top < a.top ? -1 : 1;
    // The trigger: it sags towards the panel while they hold on, and jolts away when they part.
    // The pull on it grows as the panel comes out and eases off as it goes back in, so the
    // trigger is already at rest when the popup leaves.
    const hold = b * smooth(0, 0.6, clamp(open.x));
    const body = {
      cx: a.left + a.width / 2,
      // (A morphing control is thrown down by its own weight at the press, before its surface comes out.)
      cy: a.top + a.height / 2 + dir * (TUNE.triggerSag * hold - TUNE.triggerJolt * rc) + (morphs ? way * MORPH.throw * thrown : 0),
      hx: ((a.width / 2) * sk + grow * swX.x) * stretch.x - 1.5 * hold + 3.2 * rc,
      hy: ((a.height / 2) * sk + grow * swY.x) * stretch.y + hold - 2 * rc,
    };
    let blob: GlassFrame['blob'];
    /** How far the surface sticks out of the control, 0–1: its shadow comes with it. */
    let stands = 0;
    joined = false;
    if (!morphs && !grows) {
      const y = clamp(open.x, -0.04, 1.08);
      const t = clamp(y);
      const edge = dir < 0 ? a.top : a.bottom;
      const panelNear = dir < 0 ? c.bottom : c.top;
      const panelFar = dir < 0 ? c.top : c.bottom;
      // The panel starts inside the trigger. Its near edge crosses the gap first and leans back
      // towards the trigger while the bridge holds; a jolt throws it the other way.
      // (A panel still inside the trigger has nowhere to be thrown.)
      const jolt = dir * TUNE.panelJolt * rc * smooth(0, 0.35, t);
      const near = lerp(edge - dir * 6, panelNear - dir * TUNE.neckPull * b, smooth(0, NEAR_EDGE, t)) + jolt;
      const far = lerp(edge - dir, panelFar, y) + jolt * 0.5;
      const hx = lerp(a.width * 0.3, c.width / 2, y) * (1 - 0.012 * rc);
      const hy = Math.max(Math.abs(far - near) / 2, 0.5);
      stands = smooth(0, 48, dir * (far - edge));
      // The softness follows how far the panel sticks out: at full strength a panel still inside
      // the trigger would swell it, and with none the two bodies would meet in a visible crease.
      // How small the control is: 1 for a single icon or about five letters (up to twice as wide
      // as it is tall), 0 from 2.4 times as wide (seven letters).
      const small = 1 - smooth(2, 2.4, a.width / a.height);
      const k = Math.max(lerp(TUNE.neckSoftness, TUNE.smallNeckSoftness, small) * b * smooth(0, 90, dir * (far - edge)), 0.05);
      // Two facing edges stay bridged while the softness is over twice the gap between them.
      joined = k > 2 * Math.max(dir * (near - (body.cy + dir * body.hy)), 0);
      blob = {
        x: lerp(body.cx, c.left + c.width / 2, t) - body.cx,
        y: (near + far) / 2 - body.cy,
        hx,
        hy,
        // Still attached, the panel is rounder: surface tension lets go as the neck does.
        r: Math.min(lerp(panel.radius, panel.radius * 1.8, b), hx, hy),
        k,
        // The bridge spans the whole trigger at first and gathers into a neck at its middle. On a
        // small control a neck that narrow would stand out as a ridge: there it is no thinner
        // than the control's height allows, and the softness fades towards its far edge.
        neck: { x: 0, w: Math.max(a.width * lerp(0.2, 0.6, clamp(b)), small * a.height * lerp(TUNE.smallNeck, TUNE.smallNeckWide, clamp(b))) },
        fade: { amount: clamp(TUNE.smallEdgeFade) * small, reach: TUNE.smallEdgeReach },
        // One surface from start to finish: the card's glass, melted into the control's at the neck.
        material: surfaceGlass(),
      };
    }
    // `opening: 'morph'`: the same two glasses, the surface coming out over the control itself. It
    // grows from the control's box to its own, in the card's glass from the first frame, while the
    // control under it keeps Button's glass until it gives way (`card`, below).
    let morph: { cx: number; cy: number; hx: number; hy: number; r: number; zoomX: number; zoomY: number } | undefined;
    if (morphs) {
      // The side that has further to go leads, on `open`; the other follows on `cross`.
      const tall = Math.abs(c.height - a.height) >= Math.abs(c.width - a.width);
      const lead = open.x;
      const follow = cross.x;
      // Thinner across while the first side is ahead, wider once the other has passed it.
      const lean = clamp(1 - MORPH.pinch * (lead - follow), 0.5, 1.3);
      // It starts round, in the control's middle (MORPH.seed: 0 = a circle as tall as the control, 1 = the control's own box).
      const hx = Math.max(lerp(lerp(Math.min(body.hx, body.hy), body.hx, clamp(MORPH.seed)), c.width / 2, tall ? follow : lead) * (tall ? lean : 1), 1);
      const hy = Math.max(lerp(body.hy, c.height / 2, tall ? lead : follow) * (tall ? 1 : lean), 1);
      const cx = lerp(body.cx, c.left + c.width / 2, tall ? follow : lead);
      // It comes out of the control where the throw has taken it, and opens towards its own middle.
      // As it grows it is carried MORPH.drop px above its place (below it, coming from below), and comes into it on a soft spring of its own.
      const cy = lerp(body.cy, c.top + c.height / 2, tall ? lead : follow) - way * MORPH.drop * (clamp(lead) - Math.min(drop.x, clamp(lead)));
      // Round all the way while it grows; the surface's own corners as it settles.
      const r = Math.min(lerp(Math.min(hx, hy), panel.radius, smooth(Math.min(MORPH.cornersFrom, 0.99), 1, clamp(calm.x))), hx, hy);
      // How far the surface sticks out of the control, as the stretch counts it: its shadow comes with it.
      stands = smooth(0, 48, 2 * Math.max(hx - body.hx, hy - body.hy));
      // Two shapes laid over each other, with a clean edge where they meet; gooey only if asked for.
      blob = { x: cx - body.cx, y: cy - body.cy, hx, hy, r, k: MORPH.gooey > 0.5 ? Math.max(MORPH.softness, 0.05) : 0.05, material: surfaceGlass() };
      const fx = hx / (c.width / 2);
      const fy = hy / (c.height / 2);
      const even = Math.sqrt(fx * fy);
      morph = {
        cx,
        cy,
        hx,
        hy,
        r,
        // The content is as large as the glass is far along (MORPH.zoom of that: 0 keeps it full size),
        // side by side: it takes the swing of each, as far as its text can stretch without showing it.
        zoomX: lerp(1, clamp(even * clamp(fx / even, 1 / MAX_STRETCH, MAX_STRETCH), 0.1, 1.5), clamp(MORPH.zoom)),
        zoomY: lerp(1, clamp(even * clamp(fy / even, 1 / MAX_STRETCH, MAX_STRETCH), 0.1, 1.5), clamp(MORPH.zoom)),
      };
    }
    // `opening: 'grow'`: one shape. The control's outline (as it is right now, swollen under the
    // finger or not) grows into the surface's box, the side the surface lies on ahead of the other.
    let grown: { cx: number; cy: number; hx: number; hy: number; r: number } | undefined;
    if (grows) {
      const p = open.x;
      // Which side leads: the one the surface lies on. Below or above the control, it pours down or up first.
      const apartY = c.top >= a.bottom - 0.5 || c.bottom <= a.top + 0.5;
      const apartX = c.left >= a.right - 0.5 || c.right <= a.left + 0.5;
      const offX = Math.abs(c.left + c.width / 2 - body.cx) / Math.max(c.width, 1);
      const offY = Math.abs(c.top + c.height / 2 - body.cy) / Math.max(c.height, 1);
      const alongY = apartY === apartX ? offY >= offX : apartY;
      // (Past the end the spring is followed as it is: the shape lands a little past its box and comes back.)
      const ease = (leads: boolean) => (p >= 1 ? p : leads ? 1 - (1 - Math.max(p, 0)) ** MENU.lead : Math.max(p, 0) ** MENU.follow);
      const px = ease(!alongY);
      const py = ease(alongY);
      const hx = Math.max(lerp(body.hx, c.width / 2, px), 0.5);
      const hy = Math.max(lerp(body.hy, c.height / 2, py), 0.5);
      const cx = lerp(body.cx, c.left + c.width / 2, px);
      const cy = lerp(body.cy, c.top + c.height / 2, py);
      // Corners: from the control's (a pill, or its own) to the surface's own, and no tighter than MENU.round of the shorter side on the way.
      const half = Math.min(hx, hy);
      const far = clamp(p);
      const own = lerp(Math.min(body.hx, body.hy, look.radius ?? Infinity), Math.min(panel.radius, half), far);
      const round = Math.min(half, Math.max(own, 2 * MENU.round * half * smooth(0, 0.1, far)));
      const r = Math.min(half, lerp(own, round, 1 - smooth(MENU.roundFrom, Math.max(MENU.roundUntil, MENU.roundFrom + 0.01), far)));
      stands = smooth(0, 48, 2 * Math.max(hx - body.hx, hy - body.hy));
      // The same shape as a blob of the control's, for what follows the surface: its light and its shadow.
      blob = { x: cx - body.cx, y: cy - body.cy, hx, hy, r, k: 0.05, material: surfaceGlass() };
      grown = { cx, cy, hx, hy, r };
    }
    const t = clamp(open.x);
    // A morphing control gives way to the card over it as the surface settles. A growing one, early
    // on the way. (A stretching surface is a glass of its own, melted into the control's: the control stays what it is.)
    const cardness = grows
      ? smooth(MENU.frostFrom, Math.max(MENU.frostTo, MENU.frostFrom + 0.01), t)
      : morphs
        ? smooth(MORPH.frostFrom, Math.max(MORPH.frostTo, MORPH.frostFrom + 0.01), clamp(calm.x))
        : 0;
    // What the control's own content takes of all this: the sag and the throw, and the squash.
    const sway = { y: body.cy - (a.top + a.height / 2), sx: 1 + (3.2 * rc - 1.5 * hold) / (a.width / 2), sy: 1 + (hold - 2 * rc) / (a.height / 2) };
    // The list rides the panel the same way (its near edge is thrown twice as far as its far one).
    const ride = 0.75 * dir * TUNE.panelJolt * rc * smooth(0, 0.35, t);
    // The light: around where the press landed, a little wider as it fades. The light that opens
    // the surface moves to the surface's middle and widens with it, until it covers it whole.
    // A choice in the list keeps its light around itself, and the light leaves with the surface:
    // a surface on its way back in is never lit whole. A press on the control while the surface
    // is out (the one that closes it) lights the control alone.
    const tune = glowTune();
    const wide = glowWide && blob && tune.cover > 0 ? smooth(0, 1, t) : 0;
    const spreading = clamp(glowSpread.x);
    // A soft close takes a choice's light along: it slides into the control with the surface and
    // fades there in its own time, where the opening played backwards puts it out as it leaves.
    const carried = morphs && glowList && MORPH.closeSoft > 0.5 && !isOpen();
    const home = carried ? 1 - smooth(0, 1, t) : 0;
    const reach = a.height * sc * (glowList ? tune.selectReach + tune.selectSpread * spreading : tune.reach + tune.spread * spreading);
    const lit =
      glow.x > 0.004
        ? {
            x: lerp(lerp(glowAt.x, 0, home), blob?.x ?? 0, wide),
            y: lerp(lerp(glowAt.y - sway.y, 0, home), blob?.y ?? 0, wide),
            r: lerp(lerp(reach, Math.min(reach, a.height * sc * MORPH.closeGlowReach), home), Math.max(reach, 2 * tune.cover * Math.hypot(blob?.hx ?? 0, blob?.hy ?? 0)), wide),
            amount: Math.max(0, glow.x) * tune.amount * (glowList && !carried ? smooth(Math.min(tune.selectLeave, 0.99), 1, t) : 1),
            blob: glowWide || glowList ? 1 : 0,
            spill: tune.halo,
          }
        : undefined;
    // Parted: the control has given way, and the surface is the whole lens.
    return { a, c, sc, body, blob, t, card: cardness, stands, sway, ride, lit, morph, grow: grown, parted: morphs && cardness >= 0.999 };
  };
  type Shape = NonNullable<ReturnType<typeof measure>>;

  /** How strong the light is at a point of the glass, as a filter for what lies on it. */
  const litAt = (s: Shape, x: number, y: number): Filters => {
    if (!s.lit) return [];
    const d = Math.hypot(x - s.lit.x, y - s.lit.y) / Math.max(s.lit.r, 1);
    const a = s.lit.amount * Math.exp(-d * d);
    if (a < 0.06) return [];
    const step = Math.round(a * 8) / 8;
    return [
      { brightness: 1 + step * CONTENT_GLOW.lift },
      { dropShadow: { offsetX: 0, offsetY: 0, standardDeviation: CONTENT_GLOW.bloom * Math.min(step, 1), color: `rgba(255, 255, 255, ${(CONTENT_GLOW.alpha * Math.min(step / 2, 1)).toFixed(2)})` } },
    ];
  };
  const blurOf = (soft: number): Filters => (soft >= SOFT_MIN ? [{ blur: Math.round(soft * 2) / 2 }] : []);

  /** The content moves with its glass: the control's label and the list take the sag, the throw and the squash. */
  const carry = (s: Shape) => {
    if (!views || !panel) return;
    const { clip, ride, soft, face: label, shadow } = views;
    put(values.labelX, pullX.x, 2);
    put(values.labelY, pullY.x + s.sway.y, 2);
    put(values.labelSx, s.sc * stretch.x * s.sway.sx, 4);
    put(values.labelSy, s.sc * stretch.y * s.sway.sy, 4);
    // The surface's drop shadow follows the surface as it swells out of the control.
    if (s.blob && s.stands > 0) {
      const bx = s.body.cx + s.blob.x;
      const by = s.body.cy + s.blob.y;
      write(shadow, {
        left: Number((bx - s.blob.hx).toFixed(1)),
        top: Number((by - s.blob.hy).toFixed(1)),
        width: Number((2 * s.blob.hx).toFixed(1)),
        height: Number((2 * s.blob.hy).toFixed(1)),
        borderRadius: Number(s.blob.r.toFixed(1)),
        opacity: Number(s.stands.toFixed(2)),
      });
    } else write(shadow, { opacity: 0 });
    /** Cuts the content to this box of the glass (from the surface's top-left), while the content keeps its place. */
    const cut = (left: number, top: number, width: number, height: number, radius: number) => {
      const [l, u, w, h] = [left, top, width, height].map((v) => Number(v.toFixed(1)));
      write(clip, { left: l, top: u, width: Math.max(w, 0), height: Math.max(h, 0), borderRadius: Number(radius.toFixed(1)) });
      write(ride, { left: -l, top: -u });
    };
    const calmly = s.c.height <= SOFT_TALLEST;
    if (grows) {
      // The control's label goes as the glass leaves it, and is back as the glass lands on it.
      const away = smooth(MENU.labelFrom, Math.max(MENU.labelTo, MENU.labelFrom + 0.01), s.t);
      put(values.label, 1 - away);
      write(label, { filter: blurOf(away < 1 ? MENU.labelBlur * away : 0) });
      // The content stays in its place: the glass opens over it. It is cut to the glass only while
      // it shows and the glass is still smaller than it on some side, and softened only while it fades.
      const g = s.grow;
      if (g && out > 0) {
        const left = Math.max(g.cx - g.hx - s.c.left, 0);
        const top = Math.max(g.cy - g.hy - s.c.top, 0);
        cut(left, top, Math.min(g.cx + g.hx - s.c.left, s.c.width) - left, Math.min(g.cy + g.hy - s.c.top, s.c.height) - top, g.r);
      }
      write(soft, { filter: blurOf(calmly && out > 0 && out < 1 ? MENU.contentBlur * (1 - out) : 0) });
      return;
    }
    if (!morphs) {
      put(values.label, 1);
      put(values.y, s.ride, 2);
      cut(0, 0, s.c.width, s.c.height, panel.radius);
      return;
    }
    // The control's label leaves as its glass does: softer, then gone. Back in, it is the page's
    // own that returns, letter by letter: this one stays away.
    const gone = isOpen() ? smooth(0, MORPH.labelOut, s.t) : 1;
    put(values.label, 1 - gone);
    // (The light reaches what lies on the glass too, as strong as it is there.)
    if (gone < 1) write(label, { filter: [...litAt(s, 0, 0), ...blurOf(MORPH.labelBlur * gone)] });
    const m = s.morph;
    if (!m) return;
    if (Math.abs(open.x - 1) < 1e-3 && Math.abs(cross.x - 1) < 1e-3 && calm.x > 0.999 && drop.x > 0.9995) {
      put(values.x, 0);
      put(values.y, 0);
      put(values.sx, 1);
      put(values.sy, 1);
      cut(0, 0, s.c.width, s.c.height, panel.radius);
    } else {
      // The list rides the glass: as large as the glass is far along, cut to its shape, coming into focus.
      // While the glass is still round, the list's corners would stick out of it and be cut: the
      // list shrinks a little more, as much as its box needs to lie inside the rounded glass.
      const inner = { w: Math.max(s.c.width / 2 - panel.pad, 1), h: Math.max(s.c.height / 2 - panel.pad, 1) };
      const fit = fitIn(m, 0, 0, inner.w * m.zoomX, inner.h * m.zoomY);
      put(values.x, m.cx - (s.c.left + s.c.width / 2), 2);
      put(values.y, m.cy - (s.c.top + s.c.height / 2), 2);
      put(values.sx, m.zoomX * fit, 4);
      put(values.sy, m.zoomY * fit, 4);
      cut(m.cx - m.hx - s.c.left, m.cy - m.hy - s.c.top, 2 * m.hx, 2 * m.hy, m.r);
    }
    // (A light kept to the control never reaches the surface's content.)
    const onList = calmly && out > 0 && s.lit?.blob ? litAt(s, m.cx - s.body.cx, m.cy - s.body.cy) : [];
    write(soft, { filter: [...onList, ...blurOf(calmly && out > 0 ? MORPH.contentBlur * (1 - smooth(0, 1, clamp(calm.x))) : 0)] });
  };

  /** The whole body of glass as one lens. `card`: 0 is the control's glass (the surface melted into it wears its own), 1 the surface alone. */
  const lensFor = (s: Shape): GlassFrame => {
    // Room for the furthest a throw can carry a morphing control, and for MORPH.drop, where its surface is on the way out.
    const thrown = morphs ? Math.ceil((Math.abs(MORPH.throw) * MORPH.kick) / (Math.sqrt(Math.max(MORPH.weight, 0.1)) * Math.max(MORPH.swingSpeed, 1))) : 0;
    const dropped = morphs ? way * MORPH.drop : 0;
    const L = Math.floor(Math.min(rest.left - PULL.reachMax - 4, s.c.left) - PAD);
    const T = Math.floor(Math.min(rest.top - PULL.reachMax - thrown, s.c.top - Math.max(dropped, 0)) - PAD);
    const R = Math.ceil(Math.max(rest.right + PULL.reachMax + 4, s.c.right) + PAD);
    const B = Math.ceil(Math.max(rest.bottom + PULL.reachMax + thrown, s.c.bottom + Math.max(-dropped, 0)) + PAD_BOTTOM);
    const card = s.card;
    const o = look.own;
    // A swollen control's bevel and shadow swell with it.
    const unit = (s.a.height * s.sc) / DESIGN_HEIGHT;
    const bevel = DESIGN_HEIGHT * 0.42;
    const pill = look.radius === undefined;
    const radius = pill ? 999 : look.radius! * (s.body.hy / (s.a.height / 2));
    const strength = Math.max(o?.light ?? 1, 1e-4);
    const line = card > 0 ? look.line : look.ownLine;
    const frame: GlassFrame = {
      left: L,
      top: T,
      width: R - L,
      height: B - T,
      unit,
      cx: s.body.cx - L,
      cy: s.body.cy - T,
      hx: s.body.hx,
      hy: s.body.hy,
      radius,
      bodyX: 0,
      blob: s.blob,
      // Square corners: the bevel stays within them, and the bend keeps the depth it has on a pill (as GlassLayer does).
      bevel: pill ? bevel : Math.min(bevel, (radius / unit) * 1.2),
      band: pill || card > 0.5 ? undefined : bevel * 0.35 * (o?.bendDepth ?? 1),
      // The engine scales the shadow with `strength`, so both leave together as the card arrives.
      shadow: (0.12 * lerp(0.55, 1, s.t) * (o?.shadow ?? 1)) / strength,
      shadowSoftness: 34 * lerp(0.6, 1, s.t) * (o?.shadowSoftness ?? 1),
      shadowOffset: 22 * lerp(0.5, 1, s.t) * (o?.shadowOffset ?? 1),
      shadowFlush: o?.shadowFlush,
      strength: (1 - card) * strength,
      // (Only the surface is frosted, so its rim's frost can be set for the whole lens.)
      tune: {
        bendCurve: lerp(o?.bendCurve ?? 1.6, look.card.bendCurve, card),
        bendDepth: lerp(o?.bendDepth ?? 1, look.card.bendDepth, card),
        saturation: lerp(o?.saturation ?? 1, look.card.saturation, card),
        frostEdge: look.card.frostEdge,
        fresnel: (1 - card) * (o?.fresnel ?? 1),
        rim: o?.rim,
        rimWidth: o?.rimWidth,
        inner: o?.inner,
        reflection: o?.reflection,
        caustic: o?.caustic,
      },
      color: card > 0 ? mixRgb(look.tint, look.cardTint, card) : look.tint,
      border: line?.color,
      borderAlpha: line ? (card > 0 ? card : 1) * line.alpha : undefined,
      borderWidth: line?.width,
      surface: look.surface,
      edgeClear: 0.2,
      cursorLight: false,
      // The light may spill past the surface's edge, never past the control's.
      glow: s.lit && { x: s.lit.x, y: s.lit.y, r: s.lit.r, amount: s.lit.amount, blob: s.lit.blob, halo: s.lit.blob ? { around: 'blob', amount: s.stands * s.lit.spill } : undefined },
      refraction: {
        refract: 44 * (o?.refraction ?? 1),
        magnify: 0,
        dispersion: lerp(o?.dispersion ?? 0.12, 0, card),
        blurCenter: o?.clearBlur ?? 0.35,
        blurEdge: o?.clearBlurEdge ?? 2.2,
        frost: hasLens ? lerp(look.cover, look.cardCover, card) : FLAT,
        blur: look.card.blur * card,
        blurMix: look.card.frostMix,
      },
    };
    const g = s.grow ?? (s.parted && s.morph ? s.morph : undefined);
    if (!g || !s.blob) {
      // Shut, the control is itself alone.
      if (s.t < 0.004 && !isOpen()) frame.blob = undefined;
      return frame;
    }
    // A growing shape is the whole lens, with no control beside it, and so is a morphing surface its
    // control has given way to; the light is seen from its own centre. (A growing surface has no halo.)
    frame.cx = g.cx - L;
    frame.cy = g.cy - T;
    frame.hx = g.hx;
    frame.hy = g.hy;
    frame.radius = g.r;
    frame.blob = undefined;
    if (frame.glow && s.lit) frame.glow = { ...frame.glow, x: s.lit.x - s.blob.x, y: s.lit.y - s.blob.y, blob: 1, halo: grows || !s.lit.blob ? undefined : { around: 'body', amount: s.stands * s.lit.spill } };
    return frame;
  };

  const draw = () => {
    const s = measure();
    if (!s || !views) return;
    const frame = lensFor(s);
    // (The glass's own view lies on the surface's box: the frame is told from there.)
    views.glass.current?.setFrame({ ...frame, left: frame.left - s.c.left, top: frame.top - s.c.top });
    carry(s);
    drawn++;
  };

  /** The page may scroll under a surface on its way in, and a control may change size while its surface is out: both are followed. */
  const follow = () => {
    host?.measure((_x, _y, w, h, pageX, pageY) => {
      if (!panel || !(w > 1 && h > 1)) return;
      const left = pageX - panel.field.x;
      const top = pageY - panel.field.y;
      if (Math.abs(w - rest.width) > 0.5 || Math.abs(h - rest.height) > 0.5) {
        rest = rect(left - shift.x, top - shift.y, w, h);
        views?.moved(rest);
        wake();
      } else if (Math.abs(left - rest.left - shift.x) > 0.3 || Math.abs(top - rest.top - shift.y) > 0.3) {
        shift.x = left - rest.left;
        shift.y = top - rest.top;
      }
      put(values.shiftX, shift.x, 1);
      put(values.shiftY, shift.y, 1);
    });
  };

  const still = () => {
    open.x = cross.x = calm.x = drop.x = goal;
    open.v = cross.v = calm.v = drop.v = bridge.x = bridge.v = recoil.x = recoil.v = 0;
    rebounding = false;
  };
  const advance = (dt: number, atOnce: boolean): boolean => {
    const live = !!panel;
    // The surface has no box yet (it is still being placed): the glass waits for it.
    if (goal && !live) return (moving = true);
    if (atOnce) {
      still();
      stepItems(dt, true);
      rec = [];
      rewind = null;
      return (moving = false);
    }
    if (goal && open.x === 0 && !pushed) {
      // Opened without a press (from code): the light starts at the control's centre.
      if (!pressed && !glowHold && glow.x < 0.08) light(undefined, undefined, 1, false, true);
      rec = [];
      recT = 0;
    }
    if (grows) {
      pushed = !!goal;
      // One spring, both ways: turned round half way, it carries on from where it is at the speed it has.
      const spring = goal
        ? { omega: (2 * Math.PI) / Math.max(quick() ? QUICK.menu.open : MENU.open, 0.05), zeta: 1 - clamp(MENU.openBounce, 0, 0.95) }
        : { omega: (2 * Math.PI) / Math.max(quick() ? QUICK.menu.close : MENU.close, 0.05), zeta: 1 - clamp(MENU.closeBounce, 0, 0.95) };
      moving = stepSpring(open, goal, spring, dt);
      stepItems(dt, false);
      // Back on the control, as good as still: the popup leaves.
      if (!goal && open.x <= 0.012 && Math.abs(open.v) <= 0.15) {
        open.x = open.v = 0;
        stepItems(dt, true);
        moving = false;
      }
      return moving;
    }
    // Quick (QUICK in engine.ts): the same motion played faster, in place by 250 ms and gone by 200.
    if (quick()) {
      const pace = morphs ? QUICK.morph : QUICK.stretch;
      dt *= goal ? pace.open : pace.close;
    }
    // A morphing surface may stay as it is for a moment before it goes back in (MORPH.closeDelay).
    if (goal) {
      lingered = 0;
      rebounding = false;
    } else if (morphs && rewind === null && open.x > 0.004 && lingered < MORPH.closeDelay) {
      lingered += dt;
      return (moving = true);
    }
    // Closing is the opening played backwards: the same frames, in reverse.
    // (MORPH.closeSoft: a morphing surface goes back in on a spring of its own instead, below.)
    const soft = morphs && MORPH.closeSoft > 0.5;
    if (!goal && rewind === null && rec.length > 1 && open.x > 0.004 && !soft) {
      // Skip the settled tail, where nothing visible is left to undo.
      const shown = places() * TUNE.itemsGap + TUNE.itemsFade;
      let i = rec.length - 1;
      // (A morph landed past the surface and came back: that swell is undone too, only its rest is skipped.)
      const rested = (f: (typeof rec)[number]) =>
        morphs ? Math.abs(f.open - 1) < 0.012 && Math.abs(f.cross - 1) < 0.012 && f.calm > 0.95 && Math.abs(f.rc) < 0.01 && f.drop > 0.995 : f.open >= 0.995 && f.bridge <= 0.02 && f.reveal >= shown;
      while (i > 0 && rested(rec[i])) i--;
      rewind = rec[Math.min(i + 1, rec.length - 1)].t;
    }
    if (goal && rewind !== null) {
      // Reopened on the way back: the opening carries on from this very frame.
      const at = rewind;
      rec = rec.filter((f) => f.t <= at);
      recT = at;
      rewind = null;
      open.v = cross.v = calm.v = bridge.v = recoil.v = 0;
      pushed = open.x > 0.02;
    }
    if (rewind !== null) {
      rewind -= dt * (morphs ? MORPH.closePace : TUNE.closeSpeed / Math.max(TUNE.openSpeed, 0.1));
      if (rewind <= 0) {
        rewind = null;
        rec = [];
        open.x = open.v = cross.x = cross.v = calm.x = calm.v = drop.x = drop.v = bridge.x = bridge.v = recoil.x = recoil.v = 0;
        pushed = snapped = wasJoined = false;
        stepItems(dt, true);
        rebound();
        return (moving = rebounding);
      }
      let j = rec.length - 2;
      while (j > 0 && rec[j].t > rewind) j--;
      const f0 = rec[j];
      const f1 = rec[j + 1];
      const u = clamp((rewind - f0.t) / Math.max(f1.t - f0.t, 1e-4));
      open.x = lerp(f0.open, f1.open, u);
      bridge.x = lerp(f0.bridge, f1.bridge, u);
      recoil.x = lerp(f0.rc, f1.rc, u);
      cross.x = lerp(f0.cross, f1.cross, u);
      calm.x = lerp(f0.calm, f1.calm, u);
      drop.x = lerp(f0.drop, f1.drop, u);
      drop.v = 0;
      open.v = cross.v = calm.v = bridge.v = recoil.v = 0;
      snapped = f0.snapped;
      wasJoined = joined;
      stepItems(dt, false, lerp(f0.reveal, f1.reveal, u));
      return (moving = true);
    }
    if (morphs) {
      // The control becomes the surface: two sides on two springs, and what follows calmly.
      // (Shut with no opening to play back, it goes in at once and without a bounce.)
      // (Or asked to close softly: one spring for every side, so it lands slowing down.)
      const back = { omega: soft ? MORPH.closeSpeed : MORPH.openSpeed * 1.5, zeta: 1 };
      // Its weight: the press throws the control down (by MORPH.throw) and it swings back.
      // Heavier glass is thrown less and swings slower, as in the stretch.
      const heavy = Math.max(MORPH.weight, 0.1);
      if (goal && !pushed) {
        pushed = true;
        // (Reopened on its way back in: it carries on from where it is, with no throw and no wait.)
        if (open.x > 0.02) waited = Math.max(MORPH.openDelay, MORPH.dropDelay);
        else {
          waited = 0;
          recoil.v += MORPH.kick / heavy;
        }
      }
      if (!goal) pushed = false;
      // The surface waits for the throw (MORPH.openDelay), then opens out of the control.
      const held = goal === 1 && waited < MORPH.openDelay;
      if (goal) waited += dt;
      const m1 = held || stepSpring(open, goal, goal ? { omega: MORPH.openSpeed, zeta: MORPH.openDamping } : back, dt);
      const m2 = held || stepSpring(cross, goal, goal ? { omega: MORPH.crossSpeed, zeta: MORPH.crossDamping } : back, dt);
      const m3 = held || stepSpring(calm, goal, goal ? { omega: MORPH.calmSpeed, zeta: 1 } : back, dt);
      // The surface comes down into place on a soft spring of its own, MORPH.dropDelay after the press.
      const falls = goal === 1 && waited >= MORPH.dropDelay;
      const m5 = (goal === 1 && !falls) || stepSpring(drop, falls ? 1 : goal, goal ? { omega: MORPH.dropSpeed, zeta: Math.min(MORPH.dropDamping, 1) } : back, dt);
      let m4 = stepSpring(recoil, 0, goal || rebounding ? { omega: MORPH.swingSpeed / Math.sqrt(heavy), zeta: Math.min(MORPH.swingDamping, 0.999) } : back, dt);
      if (m4 && Math.abs(recoil.x) < 0.006 && Math.abs(recoil.v) < 0.02) {
        recoil.x = recoil.v = 0;
        m4 = false;
      }
      stepItems(dt, false);
      if (!goal && Math.max(open.x, cross.x, calm.x) < 0.004) {
        // Gone in on its spring, with no opening to play back: the same reaction.
        if (open.x || cross.x || calm.x) {
          rebound();
          m4 = rebounding;
        }
        open.x = open.v = cross.x = cross.v = calm.x = calm.v = drop.x = drop.v = 0;
        if (!m4) {
          recoil.x = recoil.v = 0;
          rebounding = false;
        }
        return (moving = rebounding);
      }
      moving = m1 || m2 || m3 || m4 || m5;
      if (goal && moving && rec.length < 1500) {
        recT += dt;
        rec.push({ t: recT, open: open.x, bridge: 0, rc: recoil.x, reveal, snapped: false, cross: cross.x, calm: calm.x, drop: drop.x });
      }
      return moving;
    }
    const weight = Math.max(TUNE.weight, 0.1);
    const kick = TUNE.kick / weight;
    const m1 = stepSpring(open, goal, goal ? { omega: TUNE.openSpeed, zeta: TUNE.openDamping } : { omega: TUNE.closeSpeed, zeta: 0.7 }, dt);
    const attached = live && (goal ? open.x < TUNE.detachAt : true);
    const m2 = stepSpring(bridge, attached ? 1 : 0, attached || !goal ? ATTACH : snapped ? LET_GO : { omega: TUNE.snapSpeed, zeta: 1 }, dt);
    // Jolts: the panel pushing out, the neck snapping, the panel bumping back in.
    if (goal && !pushed && open.x > 0.02) {
      pushed = true;
      recoil.v += kick * 0.5;
    }
    if (!goal) pushed = snapped = false;
    if (wasJoined && !joined && goal && !snapped) {
      snapped = true;
      recoil.v += kick;
    }
    if (!wasJoined && joined && !goal) recoil.v += kick * 0.5;
    wasJoined = joined;
    let m3 = stepSpring(recoil, 0, { omega: TUNE.recoilSpeed / Math.sqrt(weight), zeta: Math.min(TUNE.recoilDamping, 0.999) }, dt);
    // The jolt dies out slowly: for its last seconds it moves the glass by less than a
    // fiftieth of a pixel. That is rest, and the loop may stop.
    if (m3 && Math.abs(recoil.x) < 0.006 && Math.abs(recoil.v) < 0.02) {
      recoil.x = recoil.v = 0;
      m3 = false;
    }
    const m4 = stepItems(dt, false);
    // Only once nothing of the panel shows outside the trigger.
    if (!goal && open.x < 0.004) {
      still();
      stepItems(dt, true);
      wasJoined = false;
      return (moving = false);
    }
    moving = m1 || m2 || m3 || m4;
    if (goal && moving && rec.length < 1500) {
      recT += dt;
      rec.push({ t: recT, open: open.x, bridge: bridge.x, rc: recoil.x, reveal, snapped, cross: 0, calm: 0, drop: 0 });
    }
    return moving;
  };

  /** The one place the springs advance. */
  const step = (dt: number) => {
    const { out: showing } = phase.read();
    const atOnce = reducedMotion();
    if (showing) follow();
    // The popup first: the control's swell reads where it has got to.
    const morphing = advance(dt, atOnce);
    // (A morphing control that is thrown back as its surface lands is on the page again once it is still.)
    const swelling = rebounding ? stepGlow(dt) : stepSwell(dt, atOnce);
    if (showing && panel) draw();
    let more = morphing || swelling;
    if (leaving > 0) {
      more = true;
      if (--leaving === 0) finish();
    } else if (showing && panel && !phase.read().away && (goal || open.x > 0)) {
      more = true;
      // The layer's control has been drawn: the page's own may go.
      if (drawn >= 2) phase.set({ ...phase.read(), away: true, label: morphs ? 'away' : 'shown' });
    }
    return more;
  };
  const wake = () => {
    // (Without the native glass nothing here moves: the surface is a plain panel that fades.)
    if (NativeGlassView) drive(step);
  };

  return {
    matchWidth,
    opening,
    from,
    phase,
    face,
    control,
    values,
    /** Its own tempo, or `undefined` for the page's. (Read on every frame: a change takes effect at once, with nothing made again.) */
    setTempo: (next: GlassTempo | undefined) => {
      tempo = next;
    },
    tempo: () => tempo,
    setHost: (next: Measured | null) => {
      host = next;
    },
    /** Where the control lies in the layer. */
    locate: (root: Measured | null, found: (field: GlassPopupField) => void) => measureIn(root, host, found),
    setSize: (width: number, height: number) => {
      size = { width, height };
      if (phase.read().out) wake();
    },
    setControl: (next: Control, pull: boolean) => {
      pullable = pull;
      control.set(next);
      look = lookOf(next, card);
      if (phase.read().out) wake();
    },
    setCard: (next: Card) => {
      card = next;
      look = lookOf(control.read(), card);
      if (phase.read().out) wake();
    },
    /** A finger on the page (its point there): where the press that holds the control has gone. */
    touch: (pageX: number, pageY: number, down: boolean) => {
      if (down) {
        finger.pageX = pageX;
        finger.pageY = pageY;
      }
      if (!down && !pressed) return;
      finger.x = finger.fromX + pageX - finger.pageX;
      finger.y = finger.fromY + pageY - finger.pageY;
      if (pressed) wake();
    },
    /** A press on the control, from its top-left; or its end. */
    press: (down: boolean, x: number, y: number) => {
      pressed = down;
      if (down) {
        finger.x = finger.fromX = x - size.width / 2;
        finger.y = finger.fromY = y - size.height / 2;
        light(finger.x, finger.y);
      }
      wake();
    },
    /** A press on the page while the surface is out (a point of the layer): on the control, it lights the control alone. */
    pressOut: (pageX: number, pageY: number) => {
      if (!panel || morphs || grows) return;
      const x = pageX - panel.field.x - shift.x - (rest.left + rest.width / 2);
      const y = pageY - panel.field.y - shift.y - (rest.top + rest.height / 2);
      if (Math.abs(x) > rest.width / 2 || Math.abs(y) > rest.height / 2) return;
      light(x, y, 1, false, false);
      wake();
    },
    /** A choice in the list lights the surface where it lands, around the choice alone. */
    pick: (pageX: number, pageY: number, height: number) => {
      if (!panel) return;
      const x = pageX - panel.field.x - shift.x;
      const y = pageY - panel.field.y - shift.y;
      if (grows) {
        views?.glass.current?.light({ x: x - (panel.box.left + panel.box.width / 2), y: y - (panel.box.top + panel.box.height / 2), choice: height });
        return;
      }
      light(x - (rest.left + rest.width / 2), y - (rest.top + rest.height / 2), 1, true);
      wake();
    },
    setOpen: (next: boolean) => {
      if (next === isOpen()) return;
      goal = next ? 1 : 0;
      if (next) {
        leaving = 0;
        // (Shut again before a single frame, it still has to land.)
        wasShut = false;
        if (!phase.read().out) phase.set({ ...phase.read(), out: true });
      }
      wake();
    },
    attach: (next: Views | null) => {
      views = next;
      written.clear();
      // The views' values belong to the native side from here on.
      if (next) for (const value of Object.values(values)) Animated.timing(value, { toValue: sent.get(value) ?? (value === values.sx || value === values.sy || value === values.labelSx || value === values.labelSy ? 1 : 0), duration: 0, useNativeDriver: true }).start();
    },
    setPanel: (next: Panel | null) => {
      const moved = next && panel && next.field !== panel.field;
      panel = next;
      if (!next) return;
      if (moved || !drawn) {
        rest = rect(next.field.anchor.left, next.field.anchor.top, next.field.anchor.width, next.field.anchor.height);
        size = { width: rest.width, height: rest.height };
        shift.x = shift.y = 0;
        put(values.shiftX, 0);
        put(values.shiftY, 0);
      }
      wake();
    },
    /** The plain panel has faded out (without the native glass, where nothing here moves). */
    left: () => {
      if (!isOpen() && phase.read().out) finish();
    },
    /** The surface has left the page, open or not: the control is itself again. */
    reset: () => {
      goal = 0;
      panel = null;
      still();
      rec = [];
      rewind = null;
      pushed = snapped = joined = wasJoined = false;
      wasShut = true;
      reveal = out = 0;
      finish();
      phase.set({ ...phase.read(), away: false, label: 'shown' });
    },
  };
}

export type GlassPopup = ReturnType<typeof createMorph>;

/**
 * How the surface comes out. `stretch`: it swells out of the control and holds on by a neck that
 * thins and snaps. `morph`: the control itself becomes the surface, which then lies over it (`over`
 * on the surface). `grow`: the control's glass grows into the surface wherever it lies (below,
 * above or beside the control) and shrinks back.
 */
export type GlassPopupOpening = 'stretch' | 'morph' | 'grow';

/**
 * With `opening: 'morph'`, which way the surface comes into place. `top`: the control is thrown
 * down and the surface comes down from above. `bottom`: the other way up.
 */
export type GlassPopupFrom = 'top' | 'bottom';

/** One gooey popup: hand the result to its GlassPopupAnchor and GlassPopupSurface. `matchWidth` keeps the surface as wide as the anchor; `opening` picks the motion (see GlassPopupOpening) and `from` the way a morphing surface comes in (see GlassPopupFrom). */
export function useGlassPopup({ matchWidth = false, opening = 'stretch', from = 'top', tempo }: { matchWidth?: boolean; opening?: GlassPopupOpening; from?: GlassPopupFrom; tempo?: GlassTempo } = {}): GlassPopup {
  const popup = useMemo(() => createMorph(matchWidth, opening, from), [matchWidth, opening, from]);
  useEffect(() => popup.setTempo(tempo), [popup, tempo]);
  return popup;
}

/** Why a popup opened or closed. */
export type GlassPopupReason = 'trigger-press' | 'item-press' | 'close-press' | 'outside-press' | 'back-press';

/** Whether it is open: yours (`open`), or its own. */
export function usePopupOpen(open: boolean | undefined, defaultOpen: boolean, onOpenChange: ((open: boolean, details: { reason: GlassPopupReason }) => void) | undefined) {
  const [own, setOwn] = useState(defaultOpen);
  const now = open ?? own;
  const change = (next: boolean, reason: GlassPopupReason) => {
    if (next === now) return;
    if (open === undefined) setOwn(next);
    onOpenChange?.(next, { reason });
  };
  return [now, change] as const;
}

/**
 * The popup a control inside may anchor: GlassDropdownMenu provides it, and a GlassButtonGroup
 * under it becomes the anchor, so the menu swells out of the whole group.
 */
export const GlassPopupContext = createContext<GlassPopup | null>(null);

// ---------------------------------------------------------------------------------------------
// The control.

/** What of the control's style lays out its content, without what places the control on the page. */
const PLACES = /^(margin|flex$|flexGrow|flexShrink|flexBasis|alignSelf|position|left$|right$|top$|bottom$|start$|end$|inset|min|max|width$|height$|aspectRatio|transform|opacity|zIndex|elevation|boxShadow)/;
function insideOf(style: StyleProp<ViewStyle>): ViewStyle {
  const flat = StyleSheet.flatten(style) ?? {};
  return Object.fromEntries(Object.entries(flat).filter(([key]) => !PLACES.test(key))) as ViewStyle;
}

/** What of it lines the content up, for a wrapper that takes the layout's place. */
function lineOf(style: StyleProp<ViewStyle>): ViewStyle {
  const { flexDirection, alignItems, justifyContent, flexWrap, gap, rowGap, columnGap, width, minWidth, flex, flexGrow, alignSelf } = StyleSheet.flatten(style) ?? {};
  // (Only in a control with a width of its own: a line that grows in one that hugs its content takes the whole row.)
  const wide = width !== undefined || minWidth !== undefined || !!flex || !!flexGrow || alignSelf === 'stretch';
  return { flexDirection, alignItems, justifyContent, flexWrap, gap, rowGap, columnGap, flexGrow: wide ? 1 : 0 };
}

export type GlassPopupAnchorProps = Omit<GlassLayerProps, 'ref' | 'material' | 'droplet' | 'pulse' | 'pulseHold' | 'swell' | 'corners' | 'blur' | 'live' | 'restHeight' | 'held' | 'button' | 'interactive' | 'disabled' | 'surface'> & {
  popup: GlassPopup;
  /** Paints the control in its own colour: the glass takes it whole, and the surface follows it. Left out, the control is clear glass. */
  color?: string;
  disabled?: boolean;
  /** The content comes back as one piece after a morph, with a fade. (`false`: it brings its own, GlassPopupText.) */
  fades?: boolean;
};

/** The control's glass: Button's, with its swell, its light and its pull. It is the control's body: its style and its content are the control's. */
export function GlassPopupAnchor({ popup, color, tint, optics, radius, pull = true, disabled = false, fades = false, style, children, onLayout, onTouchStart, onTouchMove, ...rest }: GlassPopupAnchorProps) {
  const theme = useGlassTheme();
  const { away, label, nods } = useChannel(popup.phase);
  const tempo = useGlassTempo();
  const probe = useRef<View>(null);
  const layer = useRef<GlassLayerRef>(null);
  const [back] = useState(() => new Animated.Value(1));

  useEffect(() => {
    popup.setHost({ measure: (done) => probe.current?.measure(done) });
    return () => popup.setHost(null);
  }, [popup]);
  useEffect(() => popup.setControl({ surface: theme.surface, color, tint, optics, radius }, pull), [popup, theme.surface, color, tint, optics, radius, pull]);
  // What lies on the control, for the layer over the app to show while it has the control.
  useEffect(() => popup.face.set(<View style={[insideOf(style), styles.fill]}>{children}</View>), [popup, children, style]);
  useEffect(() => () => popup.face.set(null), [popup]);
  useEffect(() => {
    if (!fades) return;
    if (label === 'away') return back.setValue(0);
    const run = Animated.timing(back, { toValue: 1, duration: label === 'in' ? 1000 * (tempo === 'quick' ? LETTER.quick : LETTER.duration) : 0, easing: Easing.out(Easing.ease), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [back, fades, label, tempo]);

  // With the opening played backwards (MORPH.closeSoft off), a morphing control lights up as it takes its surface back.
  const taken = useRef(nods);
  useEffect(() => {
    if (taken.current === nods) return;
    taken.current = nods;
    if (popup.opening === 'morph') layer.current?.light();
  }, [popup, nods]);

  // A control painted in its own colour is glass that this colour covers whole.
  const glass = useMemo<GlassOptics | undefined>(() => (color ? { ...optics, tintColor: color, dark: { ...optics?.dark, tint: 1, tintColor: color } } : optics), [optics, color]);
  return (
    <GlassLayer
      {...rest}
      ref={layer}
      material="clear"
      tint={color ? 1 : (tint ?? TINT)}
      radius={radius}
      optics={glass}
      pull={pull}
      interactive={!disabled}
      // The surface has gone back in, and the control swells once, as under a hover. The layer plays
      // that for a droplet that changes; it has none here, so this is all the change does.
      droplet={nods % 2 ? 'merged' : 'apart'}
      onGlassPress={popup.press}
      onTouchStart={(event) => {
        popup.touch(event.nativeEvent.pageX, event.nativeEvent.pageY, true);
        onTouchStart?.(event);
      }}
      onTouchMove={(event) => {
        popup.touch(event.nativeEvent.pageX, event.nativeEvent.pageY, false);
        onTouchMove?.(event);
      }}
      onLayout={(event) => {
        popup.setSize(event.nativeEvent.layout.width, event.nativeEvent.layout.height);
        onLayout?.(event);
      }}
      style={[style, away ? styles.hidden : null]}>
      {/* The control's box, for the surface to find it by. */}
      <View ref={probe} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} />
      {fades ? <Animated.View style={[lineOf(style), { opacity: back }]}>{children}</Animated.View> : children}
    </GlassLayer>
  );
}

/** Something that comes back in: after its place in the line of letters. */
function Returning({ going, index, children, style }: { going: boolean; index: number; children: ReactNode; style?: StyleProp<TextStyle> }) {
  const tempo = useGlassTempo();
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!going) return;
    const still = reducedMotion();
    const run = Animated.timing(shown, {
      toValue: 1,
      duration: 1000 * (still ? LETTER.reduced : tempo === 'quick' ? LETTER.quick : LETTER.duration),
      delay: still ? 0 : index * LETTER.gap * 1000,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [shown, going, index, tempo]);
  return typeof children === 'string' ? <Animated.Text style={[style, { opacity: shown }]}>{children}</Animated.Text> : <Animated.View style={{ opacity: shown }}>{children}</Animated.View>;
}

const NEVER = channel<Phase>(REST);
/**
 * The label of a morphing control, coming back letter by letter the moment the surface is back in.
 * `delay` (seconds) starts it that much later. Read aloud as one string.
 */
export function GlassPopupText({ children, delay = 0, style }: { children: string; delay?: number; style?: StyleProp<TextStyle> }) {
  const popup = useContext(GlassPopupContext);
  const { label } = useChannel(popup?.phase ?? NEVER);
  return (
    <View style={styles.shrink}>
      {/* The word itself keeps the label's size (and shows until the first surface has been out). */}
      <Text numberOfLines={1} style={[style, label === 'shown' ? null : styles.hidden]}>
        {children}
      </Text>
      {label === 'shown' ? null : (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.letters}>
          {Array.from(children, (char, i) => (
            <Returning key={i} going={label === 'in'} index={i + delay / LETTER.gap} style={style}>
              {char}
            </Returning>
          ))}
        </View>
      )}
    </View>
  );
}

/** An icon beside that label: it comes back with the first letter. */
function Mark({ children }: { children: ReactNode }) {
  const popup = useContext(GlassPopupContext);
  const { label } = useChannel(popup?.phase ?? NEVER);
  if (label === 'shown') return <View>{children}</View>;
  return (
    <Returning going={label === 'in'} index={0}>
      {children}
    </Returning>
  );
}

export type GlassPopupLabel = ReactNode | ((color: string, size: number) => ReactNode);
/** A control's children, given its ink: plain text among them is set in `style`, the rest is as it is. */
export function wordsOf(children: GlassPopupLabel, ink: string, icon: number, style: StyleProp<TextStyle>, spell = false): ReactNode {
  const given = typeof children === 'function' ? children(ink, icon) : children;
  // (Text beside text is one word: `{count} left` is two children.)
  const parts: ReactNode[] = [];
  for (const child of Children.toArray(given)) {
    const last = parts.length - 1;
    if (typeof child === 'string' || typeof child === 'number') {
      if (typeof parts[last] === 'string') parts[last] = `${parts[last]}${child}`;
      else parts.push(String(child));
    } else parts.push(child);
  }
  return parts.map((part, i) => {
    if (typeof part !== 'string') return spell ? <Mark key={i}>{part}</Mark> : part;
    if (!part.trim()) return null;
    if (spell) {
      return (
        <GlassPopupText key={i} style={style}>
          {part.trim()}
        </GlassPopupText>
      );
    }
    return (
      <Text key={i} numberOfLines={1} style={[styles.shrink, style]}>
        {part.trim()}
      </Text>
    );
  });
}

/** A control's children, each plain text among them in GlassPopupText: its label comes back letter by letter. */
export const spellLabel = (children: GlassPopupLabel, ink: string, icon: number, style: StyleProp<TextStyle>) => wordsOf(children, ink, icon, style, true);

/** What reads on a control's own glass, before its popup is asked: painted in `color`, or clear over the page. */
export function useControlInk(color?: string, tint?: number, optics?: GlassOptics): GlassPopupInk {
  const { surface } = useGlassTheme();
  return popupInk((color ? (bright(rgbOf(color)) ? 'light' : 'dark') : glassLook('clear', surface, undefined, tint ?? TINT, optics).tone) === 'dark');
}

/** An arrowhead, as the kit's icons draw it (a 24-unit box, round strokes). */
export function GlassChevron({ color, size, to, opacity = 1 }: { color: string; size: number; to: 'down' | 'right'; opacity?: number }) {
  const unit = size / 24;
  const side = 9.5 * unit;
  const back = -3 * unit;
  return (
    <View pointerEvents="none" style={[styles.glyph, { width: size, height: size, opacity }]}>
      <View
        style={{
          width: side,
          height: side,
          borderColor: color,
          borderRightWidth: 2 * unit,
          borderBottomWidth: 2 * unit,
          borderBottomRightRadius: unit,
          transform: [{ translateX: to === 'right' ? back * (I18nManager.isRTL ? -1 : 1) : 0 }, { translateY: to === 'down' ? back : 0 }, { rotate: to === 'down' ? '45deg' : I18nManager.isRTL ? '135deg' : '-45deg' }],
        }}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// The surface.

const InkContext = createContext<GlassPopupInk | null>(null);
/** The ink of the surface this is on (dark on light glass, white on dark): for content of your own. Outside a surface, what reads on the page. */
export function useGlassPopupInk(): GlassPopupInk {
  const { dark } = useGlassTheme();
  return useContext(InkContext) ?? popupInk(dark);
}

/** Lights the surface around a choice pressed on it: the press, and the height of what was pressed. */
type Pick = (event: GestureResponderEvent, height: number) => void;
const PickContext = createContext<Pick | null>(null);
/** For a control of yours on the surface: call it on `onPressIn` and the glass lights up around it, as around an option. */
export const useGlassPopupPick = (): Pick => {
  const pick = useContext(PickContext);
  return pick ?? nothing;
};
const nothing = () => {};

/** What lies on a surface that is not a popup's own (a submenu): its ink, and what its choices light. */
export function GlassPopupInside({ ink, pick, children }: { ink: GlassPopupInk; pick: Pick; children?: ReactNode }) {
  return (
    <GlassPopupContext.Provider value={null}>
      <QueueContext.Provider value={null}>
        <InkContext.Provider value={ink}>
          <PickContext.Provider value={pick}>{children}</PickContext.Provider>
        </InkContext.Provider>
      </QueueContext.Provider>
    </GlassPopupContext.Provider>
  );
}

const QueueContext = createContext<Animated.Value | null>(null);
/** One option of a stretching surface: it comes in when its turn does. `index`: its place in the queue. (The other openings bring the whole list at once.) */
export function GlassPopupItem({ index, children, style }: { index: number; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const items = useContext(QueueContext);
  if (!items) return <View style={style}>{children}</View>;
  const at = clamp(index, 0, QUEUE) * TUNE.itemsGap;
  const come = (outputRange: [number, number]) => items.interpolate({ inputRange: [at, at + TUNE.itemsFade], outputRange, extrapolate: 'clamp' });
  return <Animated.View style={[style, { opacity: come([0, 1]), transform: [{ translateY: come([6, 0]) }] }]}>{children}</Animated.View>;
}

/** Android's back closes what is open, the last one opened first. */
export function useBackClose(open: boolean, close: () => void) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const watch = BackHandler.addEventListener('hardwareBackPress', () => {
      latest.current();
      return true;
    });
    return () => watch.remove();
  }, [open]);
}

export type GlassPopupSurfaceProps = Omit<ViewProps, 'children' | 'style' | 'pointerEvents'> & {
  popup: GlassPopup;
  open: boolean;
  /** A press outside, or Android's back, asks it to close. */
  onClose: (reason: GlassPopupReason) => void;
  children?: ReactNode;
  /** Which side of its control it lies on (default `bottom`); it flips when there is no room. A stretching or morphing surface lies above or below. */
  side?: GlassPopupSide;
  /** How it lines up with its control (default `center`). */
  align?: GlassPopupAlign;
  sideOffset?: number;
  alignOffset?: number;
  /** For a morphing surface: it lies over its control, around it (`center`) or from its edge (`edge`). */
  over?: GlassPopupOver;
  /** How many options come in one after another (a stretching surface). */
  count?: number;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  /** Taller content scrolls. It never grows past the screen. */
  maxHeight?: number;
  /** The surface's corners (default 24). */
  radius?: number;
  /** The room around its content (default 6). */
  pad?: number;
  /** `false`: your content scrolls itself. Default `true`: what does not fit scrolls. */
  scroll?: boolean;
  /** The point of the content (dp from its top) that shows in the middle as it opens: the selected option. */
  scrollTo?: number;
  /** How much tint covers the page behind it (0–1), and how much the page is frosted. */
  tint?: number;
  blur?: number;
  /** Fine-tuning of the surface's glass: its tint colour, line, frost and bend. */
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  /** The content's own style. */
  style?: StyleProp<ViewStyle>;
};

/** The surface, in the layer over the app. Its children are its content. */
export function GlassPopupSurface({ popup, open, tint, blur, optics, ...rest }: GlassPopupSurfaceProps) {
  const { out } = useChannel(popup.phase);
  const control = useChannel(popup.control);
  const insets = usePopupInsets();
  const card = useMemo<Card>(() => ({ tint, blur, optics }), [tint, blur, optics]);
  const dark = !lookOf(control, card).light;
  useEffect(() => popup.setCard(card), [popup, card]);
  useEffect(() => popup.setOpen(open), [popup, open]);
  useEffect(() => () => popup.reset(), [popup]);
  useBackClose(open, () => rest.onClose('back-press'));
  if (!open && !out) return null;
  return (
    <GlassPortal>
      <Surface {...rest} popup={popup} open={open} dark={dark} insets={insets} />
    </GlassPortal>
  );
}

function Surface({
  popup,
  open,
  onClose,
  dark,
  insets,
  children,
  side,
  align,
  sideOffset,
  alignOffset,
  over,
  count = 0,
  width,
  minWidth,
  maxWidth = Infinity,
  maxHeight = Infinity,
  radius = 24,
  pad = 6,
  scroll = true,
  scrollTo,
  backdrop,
  style,
  ...rest
}: Omit<GlassPopupSurfaceProps, 'tint' | 'blur' | 'optics'> & { dark: boolean; insets: ReturnType<typeof usePopupInsets> }) {
  const face = useChannel(popup.face);
  const window = useWindowDimensions();
  const { values } = popup;
  const root = useRef<View>(null);
  const glass = useRef<GlassFrameRef>(null);
  const clip = useRef<View>(null);
  const ride = useRef<View>(null);
  const soft = useRef<View>(null);
  const label = useRef<View>(null);
  const shadow = useRef<View>(null);
  const list = useRef<ScrollView>(null);
  const [field, setField] = useState<GlassPopupField | null>(null);
  // Where the control's copy lies: the control may change size while its surface is out.
  const [held, setHeld] = useState<GlassPopupRect | null>(null);
  const [wide, setWide] = useState(0);
  const [tall, setTall] = useState(0);

  useEffect(() => {
    popup.attach({ glass, clip, ride, soft, face: label, shadow, moved: setHeld });
    return () => popup.attach(null);
  }, [popup]);

  const locate = useCallback(
    () =>
      popup.locate(root.current, (found) => {
        setField(found);
        setHeld(found.anchor);
      }),
    [popup],
  );
  // (Opened again on its way back in, or the window has changed: the page may have moved since.)
  useEffect(() => {
    if (open) locate();
  }, [open, locate, window.width, window.height]);

  const area = useMemo(() => (field ? areaOf(field, insets) : null), [field, insets]);
  const own = popup.matchWidth && field ? field.anchor.width : width;
  const spot = useMemo(
    () => (field && area && wide > 1 && tall > 1 ? placePopup({ anchor: field.anchor, size: { width: wide, height: Math.min(tall + 2 * pad, maxHeight) }, area, side, align, sideOffset, alignOffset, over }) : null),
    [field, area, wide, tall, pad, maxHeight, side, align, sideOffset, alignOffset, over],
  );
  useLayoutEffect(() => {
    if (field && spot) popup.setPanel({ box: spot, field, radius, pad, count });
  }, [popup, field, spot, radius, pad, count]);
  useEffect(() => () => popup.setPanel(null), [popup]);

  // The option that is chosen shows as the list opens.
  const placed = !!spot;
  const room = spot ? spot.height - 2 * pad : 0;
  const at = useRef({ scrollTo, room });
  useEffect(() => {
    at.current = { scrollTo, room };
  });
  useEffect(() => {
    if (placed && at.current.scrollTo !== undefined) list.current?.scrollTo({ y: Math.max(0, at.current.scrollTo - at.current.room / 2), animated: false });
  }, [placed]);

  // Without the native glass: a plain panel that fades (160 ms).
  const plain = !NativeGlassView;
  const [fade] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!plain || (open && !placed)) return;
    const run = Animated.timing(fade, { toValue: open ? 1 : 0, duration: 160, easing: Easing.ease, useNativeDriver: true });
    run.start(({ finished }) => {
      if (finished && !open) popup.left();
    });
    return () => run.stop();
  }, [plain, open, placed, fade, popup]);

  const ink = useMemo(() => popupInk(dark), [dark]);
  const pick = useMemo<Pick>(() => (event, height) => popup.pick(event.nativeEvent.pageX, event.nativeEvent.pageY, height), [popup]);
  const most = area ? Math.min(maxWidth, area.width) : undefined;
  const onContent = (_width: number, height: number) => setTall((was) => (Math.abs(was - height) < 0.5 ? was : height));
  const content = scroll ? (
    <ScrollView
      ref={list}
      overScrollMode="never"
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      scrollEnabled={tall > room + 0.5}
      onContentSizeChange={onContent}
      style={[styles.list, { borderRadius: Math.max(0, radius - pad) }]}
      contentContainerStyle={style}>
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.list, style]} onLayout={(event: LayoutChangeEvent) => onContent(0, event.nativeEvent.layout.height)}>
      {children}
    </View>
  );
  const inside = (
    <GlassPopupInside ink={ink} pick={pick}>
      <QueueContext.Provider value={popup.opening === 'stretch' && !plain ? values.items : null}>
        <Animated.View
          accessibilityViewIsModal
          {...rest}
          collapsable={false}
          onLayout={(event: LayoutChangeEvent) => {
            const next = event.nativeEvent.layout.width;
            setWide((was) => (Math.abs(was - next) < 0.5 ? was : next));
          }}
          style={[
            styles.content,
            { width: own === undefined ? undefined : Math.min(own, most ?? own), minWidth: own === undefined && minWidth !== undefined ? Math.min(minWidth, most ?? minWidth) : undefined, maxWidth: most, maxHeight: spot ? spot.height : area ? Math.min(maxHeight, area.height) : undefined },
            plain ? null : { opacity: values.out, transform: [{ translateX: values.x }, { translateY: values.y }, { scaleX: values.sx }, { scaleY: values.sy }] },
          ]}>
          <View ref={soft} collapsable={false} style={[styles.shrink, { padding: pad }]}>
            {content}
          </View>
        </Animated.View>
      </QueueContext.Provider>
    </GlassPopupInside>
  );
  const box: ViewStyle = spot ? { left: spot.left, top: spot.top, width: spot.width, height: spot.height } : styles.waiting;
  return (
    <View ref={root} collapsable={false} pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={locate}>
      {open ? (
        // What takes a press outside the surface: it closes as the finger comes down. (`onPress`: an assistive tool's press.)
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          style={StyleSheet.absoluteFill}
          onPressIn={(event) => {
            popup.pressOut(event.nativeEvent.pageX, event.nativeEvent.pageY);
            onClose('outside-press');
          }}
          onPress={() => onClose('outside-press')}
        />
      ) : null}
      {plain ? (
        <Animated.View
          pointerEvents={open ? 'auto' : 'none'}
          style={[styles.plain, box, { borderRadius: radius, opacity: fade, boxShadow: SHADOW[dark ? 'dark' : 'light'], backgroundColor: dark ? 'rgb(23,23,23)' : 'rgb(255,255,255)', borderColor: dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.1)' }]}>
          {/* (Wide enough for the content to be measured in, whatever the panel's own box.) */}
          <View pointerEvents="box-none" style={[styles.ride, field ? { width: field.width, height: field.height } : null]}>
            {inside}
          </View>
        </Animated.View>
      ) : (
        <Animated.View collapsable={false} pointerEvents={open ? 'box-none' : 'none'} style={[StyleSheet.absoluteFill, { transform: [{ translateX: values.shiftX }, { translateY: values.shiftY }] }]}>
          {/* The surface's drop shadow: an outer box shadow never paints inside its own box, so it lies around the glass. */}
          <View ref={shadow} collapsable={false} pointerEvents="none" style={[styles.shadow, { boxShadow: SHADOW[dark ? 'dark' : 'light'] }]} />
          <GlassFrameView ref={glass} interactive backdrop={backdrop} pointerEvents={open ? 'auto' : 'none'} style={[styles.glass, box]}>
            <View ref={clip} collapsable={false} pointerEvents="box-none" style={styles.clip}>
              <View ref={ride} collapsable={false} pointerEvents="box-none" style={[styles.ride, field ? { width: field.width, height: field.height } : null]}>
                {inside}
              </View>
            </View>
          </GlassFrameView>
          {/* The control's content, on the control's glass, while the layer has both. */}
          {held ? (
            <Animated.View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.glass,
                { left: held.left, top: held.top, width: held.width, height: held.height },
                { opacity: values.label, transform: [{ translateX: values.labelX }, { translateY: values.labelY }, { scaleX: values.labelSx }, { scaleY: values.labelSy }] },
              ]}>
              <View ref={label} collapsable={false} style={StyleSheet.absoluteFill}>
                <GlassPopupContext.Provider value={null}>{face}</GlassPopupContext.Provider>
              </View>
            </Animated.View>
          ) : null}
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
  hidden: { opacity: 0 },
  shrink: { flexShrink: 1 },
  glyph: { alignItems: 'center', justifyContent: 'center' },
  letters: { position: 'absolute', left: -20, right: -20, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  glass: { position: 'absolute' },
  // (Before it is placed nothing of it shows: its content is laid out to be measured.)
  waiting: { left: 0, top: 0, width: '100%', height: '100%' },
  clip: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', overflow: 'hidden' },
  ride: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' },
  content: { position: 'absolute', left: 0, top: 0 },
  list: { flexGrow: 0, flexShrink: 1 },
  shadow: { position: 'absolute', left: 0, top: 0, width: 0, height: 0, opacity: 0 },
  plain: { position: 'absolute', borderWidth: StyleSheet.hairlineWidth, overflow: 'visible' },
});
