// GlassAccordion — a list of glass pills that each open into a card. Press a pill and it grows,
// in width and height together, into a card that holds its content, while the other pills make
// room. Its label leaves at once; the content arrives once the card has room for it. Up and down
// buttons step from card to card without closing one, and a close button, or the back button,
// hands the card back to its pill.
//
//   <GlassAccordion>
//     <GlassAccordionPrevious />
//     <GlassAccordionNext />
//     <GlassAccordionList>
//       <GlassAccordionItem value="salah">
//         <GlassAccordionTrigger>Salah</GlassAccordionTrigger>
//         <GlassAccordionContent>Five prayers a day, facing the Kaaba.</GlassAccordionContent>
//       </GlassAccordionItem>
//       <GlassAccordionItem value="sawm">…</GlassAccordionItem>
//     </GlassAccordionList>
//     <GlassAccordionClose />
//   </GlassAccordion>
//
// The buttons are yours to place, with `style` (they show only while a card is open); leave them
// out and the back button, or another pill, still closes a card. `value` and `onValueChange` say
// which card is open, to show something beside the list that goes with it.
//
// `variant="tiles"` is the other accordion: a block of glass tiles that lie against each other
// and part to let one open, for questions and answers. Its items are the accordion's own
// children, with no list and no buttons, and pressing an open tile closes it:
//
//   <GlassAccordion variant="tiles" defaultValue={['hours']}>
//     <GlassAccordionItem value="hours">
//       <GlassAccordionTrigger>When does the fast begin and end?</GlassAccordionTrigger>
//       <GlassAccordionContent>From dawn until sunset.</GlassAccordionContent>
//     </GlassAccordionItem>
//   </GlassAccordion>
//
// One item is open at a time unless `multiple` is set; `collapsible={false}` keeps one open.
// Both wear the glass of everything that opens over the page (Dialog's pane): they frost and
// bend the page behind them, so put the accordion over something.
//
// On the web UI SDK owns the behaviour (the open items, the controller) and CSS the sizes; here
// both are this file's. Each tile and each pill is a GlassFrameView: its springs are stepped in
// JS and its glass is handed the same size on the same frame. An item's children are its trigger
// and its content.
//
// What the platform changed: the back button stands in for Escape, and where the web moves the
// keyboard's focus into a card and back to its pill, a screen reader's focus goes there instead.
// The keyboard itself, `hiddenUntilFound` (find in page) and a trigger's underline on hover are
// dropped, and so is the room each glass kept in its picture of the page (`slack`, `except`): the
// native glass reads the page live. An answer's blur needs Android 12; below it only fades.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useGlassTheme, type GlassBackdropHandle } from './backdrop';
import { clamp, DESIGN_HEIGHT, drive, resolveColor, rgbOf, type GlassFrame, type GlassTempo } from './engine';
import { GlassFrameView, type GlassFrameRef } from './glass-frame';
import { GlassLayer, glassLook, useGlassTempo, useGlassTone, type GlassOptics } from './glass-layer';
import { NativeGlassView } from './native';

export type GlassAccordionVariant = 'pills' | 'tiles';

/** Why items opened or closed: a trigger was pressed, or a controller or a button changed them. */
export type GlassAccordionChangeReason = 'trigger-press' | 'imperative';
/** What `onValueChange` and `onOpenChange` receive: why, and `cancel()` to stop the change. */
export type GlassAccordionChangeDetails = { reason: GlassAccordionChangeReason; cancel: () => void; readonly canceled: boolean };
/** `inside`: asked for where the reader is (a trigger, the close button, back), so a screen reader's focus follows the card. */
type Cause = { reason?: GlassAccordionChangeReason; inside?: boolean };

/**
 * Opens and closes items from outside the accordion: an "Expand all" button, a link to a
 * question on the page. Make one with `createAccordionController()` and pass it as `controller`.
 */
export type GlassAccordionController = {
  /** The open items' values. */
  getValue: () => string[];
  /** Sets the open items. Only the first counts unless `multiple` is set. Returns false when canceled. */
  setValue: (value: string[], options?: Cause) => boolean;
  isOpen: (value: string) => boolean;
  /** Opens an item. With one item open at a time, closes the others. */
  open: (value: string, options?: Cause) => boolean;
  /** Closes an item, unless it's the one item that must stay open. */
  close: (value: string, options?: Cause) => boolean;
  toggle: (value: string, options?: Cause) => boolean;
  /** Opens every enabled item. Only when `multiple` is set. */
  openAll: (options?: Cause) => boolean;
  /** Closes every item that may close. */
  closeAll: (options?: Cause) => boolean;
};

export type GlassAccordionProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** `pills` (default): pills that each open into a card. `tiles`: a block of tiles that part to let one open. */
  variant?: GlassAccordionVariant;
  /** Tiles: whether the height goes a little past its size before it settles (default true). `false`: it settles without a bounce. */
  bounce?: boolean;
  /** `quick`: a pill grows into its card in 300 ms and shrinks in 250, tiles part and close in 250 with a subtler bounce (Emil Kowalski's timings), not 450 ms and about 650. Default: the page's tempo (`setGlassTempo`), else `default`. */
  tempo?: GlassTempo;
  /** The glass: how much tint covers the page (0–1, default 0.6: white on a light page, black on a dark one). */
  tint?: number;
  /** The glass: how much the page is frosted, like CSS `blur()` (default 10.25). */
  blur?: number;
  /** Fine-tuning of the glass: tint colour, the rim line, frost mix, bend. Merged over the accordion's own. */
  optics?: GlassOptics;
  /** The backdrop the glass bends. Default: the nearest GlassScope's. `null`: none. */
  backdrop?: GlassBackdropHandle | null;
  /** The open items' values. Pass it to control the accordion. */
  value?: string[];
  /** The items open at first, when uncontrolled. */
  defaultValue?: string[];
  /** Runs when items want to open or close. `details.reason` says why, and `details.cancel()` stops it. */
  onValueChange?: (value: string[], details: GlassAccordionChangeDetails) => void;
  /** Whether several items can be open at once. Otherwise opening one closes the others. */
  multiple?: boolean;
  /** Whether the open item can close when only one may be open (default true). With `false`, one item always stays open. */
  collapsible?: boolean;
  /** Stops every item from opening or closing. */
  disabled?: boolean;
  /** Whether closed content stays in the tree, hidden. */
  keepMounted?: boolean;
  /** Opens and closes items from anywhere. Create one with `createAccordionController()`. */
  controller?: GlassAccordionController;
  /** Pills: the back button hands the open card back to its pill, as Escape does on the web (default true). */
  closeOnBack?: boolean;
  /** The text's colour. Default: what reads on the glass (dark on light glass, white on dark). */
  textColor?: string;
};

export type GlassAccordionListProps = { children?: ReactNode; style?: StyleProp<ViewStyle> };

export type GlassAccordionItemProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Names the item in the accordion's `value`. Left out, it is given one. */
  value?: string;
  /** Stops the item from opening or closing. */
  disabled?: boolean;
  /** Runs before the item opens or closes, before the accordion's `onValueChange`. `details.cancel()` stops it. */
  onOpenChange?: (open: boolean, details: GlassAccordionChangeDetails) => void;
  /** Runs once the item has finished opening or closing. */
  onOpenChangeComplete?: (open: boolean) => void;
};

export type GlassAccordionTriggerProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  /** Stops this trigger from opening or closing the item. */
  disabled?: boolean;
};

export type GlassAccordionContentProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  /** Whether the content stays in the tree, hidden, while closed. Overrides the accordion's. */
  keepMounted?: boolean;
};

/** The up, down and close buttons. `children` replaces the icon. */
export type GlassAccordionControlProps = {
  children?: ReactNode;
  /** On the span around the button: where it stands. */
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  onPress?: (event: GestureResponderEvent) => void;
};

/**
 * The pills' motion, taken from Chánh Đại's Apple Accordion (chanhdai.com/components/apple-accordion,
 * MIT: the classes of its item, trigger and content). A pill becomes a card over 450 ms on
 * cubic-bezier(0.645, 0.045, 0.355, 1), width and height together. Its label leaves in 150 ms,
 * a tenth smaller, and comes back over 300 ms once the card has mostly shrunk (200 ms in). The
 * content leaves in 150 ms and arrives over 400 ms, rising 16 px, 150 ms after the card began
 * to grow. The size is written on every frame, with the glass's. (The label's and the content's
 * times are in LABEL and CONTENT.)
 */
const MORPH = { seconds: 0.45, closeSeconds: 0.45, ease: [0.645, 0.045, 0.355, 1] as const };
/**
 * The quick tempo (`tempo="quick"`, GlassTempo in engine.ts): Emil Kowalski's budget for UI, under
 * 300 ms and closing faster than opening. The card grows in 300 ms and shrinks in 250; the
 * content arrives over 200 ms, 100 ms in, and leaves in 120; the label comes back over 150 ms
 * once the card is 150 ms into shrinking (LABEL_QUICK, CONTENT_QUICK).
 */
const MORPH_QUICK = { seconds: 0.3, closeSeconds: 0.25 };

/**
 * The tiles' motion, measured on Skiper UI's "Bouncy accordion" (skiper-ui.com/v1/skiper103) from a
 * 16 ms recording of its DOM. The height is a spring of stiffness 300 and damping 20 on a mass
 * of 1 (zeta 0.58): it goes 11% past its size about 240 ms in and has settled by 650 ms, and
 * closing it sinks as far under nothing and comes back. Without the bounce the same spring is
 * critically damped (2√300 ≈ 35). The space around the open tile and the corners run on the
 * same spring.
 */
const STIFFNESS = 300;
const DAMPING = { bounce: 20, flat: 35 };
/**
 * The quick tempo: quicker, and its bounce subtler, in Emil Kowalski's budget (under 300 ms, a
 * bounce of 0.1–0.3). Stiffness 545 and damping 35 (zeta 0.75) go about 3% past the size and are
 * within 2% of it by 250 ms; without the bounce, critically damped (2√545 ≈ 47), also 250 ms.
 */
const TILES_QUICK = { stiffness: 545, bounce: 35, flat: 47 };
/** How far the open tile steps away from its neighbours, and how round a tile's free corners are. */
const GAP = 10;
const CORNER = 18;
/** A pill's corners, and its card's. */
const ROUND = 28;

/**
 * The accordion's own glass: that of every surface that opens over the page (Dialog's pane and
 * GlassPopup's surfaces have the same values). Card's saturation under a 60% tint (white, or
 * black on a dark page), a 10.25 px frost that lets 11% of the sharp page through and is a
 * little heavier at the rim, a bend that stays close to the edge, and a 0.3 px line: black at
 * 8% on light glass, white at 79% on dark. No light of its own: a pill, a card and a tile are
 * surfaces. (The up, down and close buttons are button glass, with its own look.)
 */
const TINT = 0.6;
const BLUR = 10.25;
const OPTICS: GlassOptics = {
  bendMode: 'radial',
  borderColor: '#000000',
  borderAlpha: 0.08,
  borderWidth: 0.3,
  frostMix: 0.89,
  frostEdge: 1.15,
  saturation: 1.5,
  refraction: 1,
  bendDepth: 0.7,
  bendCurve: 12,
  dispersion: 0,
  magnify: 0,
  light: 0,
  shadow: 0,
};
const DARK = { tintColor: '#000000', borderColor: '#ffffff', borderAlpha: 0.79 };

/** The label gets out of the way at once, and returns only after the card has mostly shrunk back, so it never spills over the card (ms). */
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1);
const LABEL = { out: 150, back: 300, wait: 200, ease: EASE_OUT };
const LABEL_QUICK = { out: 150, back: 150, wait: 150, ease: Easing.bezier(0.23, 1, 0.32, 1) };
/** The content leaves fast, and arrives once the card has room for it (ms). It rises `rise` as it comes. */
const CONTENT = { in: 400, wait: 150, out: 150, rise: 16, ease: EASE_OUT };
const CONTENT_QUICK = { in: 200, wait: 100, out: 120, rise: 16, ease: Easing.bezier(0.23, 1, 0.32, 1) };
/** The answer clears as it comes: 0.3 s, from a 2 px blur and nothing to sharp, and back as it goes. */
const ANSWER = { time: 300, blur: 2, ease: Easing.bezier(0.22, 1, 0.36, 1) };

const HAS_GLASS = !!NativeGlassView;

// ── What both accordions share ──

/** An item the up and down buttons can step to: its `value`, and whether it can open. */
type Entry = { value: string; disabled: boolean };
type Steps = { open: boolean; next: (offset: -1 | 1) => Entry | undefined; step: (offset: -1 | 1) => void; close: () => void };

type Shape = { radius?: number; corners?: [number, number, number, number] };
/** The glass of a surface, for a frame of any size: GlassLayer's `lens()` for glass that holds still (`swell={false}`). */
type SurfaceGlass = { tone: 'light' | 'dark'; color: string; tint: number; frame: (w: number, h: number, shape?: Shape) => GlassFrame | null };

function surfaceGlass(page: string, tint: number, blur: number, optics: GlassOptics): SurfaceGlass {
  const look = glassLook('clear', page, undefined, tint, optics);
  const o = optics;
  const line = look.line;
  const color = rgbOf(look.color);
  const surface = rgbOf(page);
  // The engine scales the shadow with the light too; divide it back out, so they tune apart.
  const strength = Math.max(clamp(o.light ?? 1, 0, 3), 1e-4);
  const cast = (o.shadow ?? 1) > 0;
  const softly = 34 * 0.6 * Math.max(0.05, o.shadowSoftness ?? 1) * 1.5;
  const below = (22 * 0.5 * Math.max(0, o.shadowOffset ?? 1) * 1.6 + softly) / DESIGN_HEIGHT;
  const bevel = DESIGN_HEIGHT * 0.42;
  const borderAlpha = line?.borderColor ? (line.borderAlpha ?? 0) * resolveColor(line.borderColor)[3] : 0;
  const outlineAlpha = line?.outlineAlpha ?? 0;
  const tune = {
    rim: o.rim ?? 1,
    rimWidth: o.rimWidth ?? 1,
    fresnel: o.fresnel ?? 1,
    inner: o.inner ?? 1,
    reflection: o.reflection ?? 1,
    caustic: o.caustic ?? 1,
    mirror: o.mirror ?? 1,
    bendCurve: o.bendCurve ?? 1.6,
    bendDepth: o.bendDepth ?? 1,
    saturation: o.saturation ?? 1,
    frostEdge: o.frostEdge ?? 1,
  };
  return {
    tone: look.tone,
    color: look.color,
    tint: look.tint,
    frame(w, h, shape) {
      if (!(w >= 2) || !(h >= 2)) return null;
      // The glass is shaded for its own height.
      const sh = Math.max(1, h);
      const beside = cast && (o.shadowSoftness ?? 1) > 1 ? Math.ceil((sh * softly) / DESIGN_HEIGHT) + 8 : 0;
      // A bezel: its bevel's width and the pull at the very edge.
      const bevelWidth = o.bendMode !== 'bezel' ? 0 : o.bendDepth === undefined ? Math.min(0.3 * Math.min(w, h), 36) : (clamp(o.bendDepth) * Math.min(w, h)) / 2;
      const bezelBend = (o.refraction ?? 2) * 0.5 * bevelWidth;
      const outward = bevelWidth > 0 && bezelBend < 0 ? Math.ceil(-bezelBend) + 2 : 0;
      const padX = Math.max(8, beside, outward);
      const above = Math.max(10, Math.ceil(beside / 3), outward);
      // Below the glass the layer keeps room for its drop shadow. Glass that casts none needs no more there than above it.
      const padBottom = Math.max(!cast ? above : Math.round(sh * Math.max(0.8, below + 0.08) + 4) + (beside > 0 ? 8 : 0), outward);
      const unit = sh / DESIGN_HEIGHT;
      // The glass takes the host's corners; round enough is a pill. Corners that differ keep each its own.
      const first = shape?.corners ? shape.corners[0] : shape?.radius;
      const pill = first === undefined || first >= Math.min(w, h) / 2 - 0.5;
      const radius = pill ? 999 : first;
      const each = !pill && shape?.corners && shape.corners.some((r) => Math.abs(r - first) > 0.01) ? shape.corners : undefined;
      const frame: GlassFrame = {
        left: -padX,
        top: -above,
        width: w + 2 * padX,
        height: h + above + padBottom,
        unit,
        cx: padX + w / 2,
        cy: above + h / 2,
        hx: w / 2,
        hy: h / 2,
        radius,
        corners: each,
        bodyX: 0,
        // Shading bands deeper than a square corner would meet in diagonal seams: the bevel stays
        // within the corner, and the bend keeps the depth it has on a pill.
        bevel: (pill ? bevel : Math.min(bevel, (radius / unit) * 1.2)) * Math.max(0.05, o.bevel ?? 1),
        band: pill ? undefined : bevel * 0.35 * Math.max(0.05, o.bendDepth ?? 1),
        shadow: (0.12 * 0.55 * Math.max(0, o.shadow ?? 1)) / strength,
        shadowSoftness: 34 * 0.6 * Math.max(0.05, o.shadowSoftness ?? 1),
        shadowOffset: 22 * 0.5 * Math.max(0, o.shadowOffset ?? 1),
        shadowFlush: o.shadowFlush,
        strength,
        color,
        surface,
        edgeClear: 0.2,
        tune,
        cursorLight: false,
        refraction: {
          refract: 44 * Math.max(0, o.refraction ?? 1),
          magnify: Math.max(0, o.magnify ?? 0),
          dispersion: Math.max(0, o.dispersion ?? 0.12),
          blurCenter: Math.max(0, o.clearBlur ?? 0.35),
          blurEdge: Math.max(0, o.clearBlurEdge ?? 2.2),
          frost: clamp(look.tint),
          blur: Math.max(0, blur),
          blurMix: o.frostMix ?? 1,
          radial: o.bendMode === 'radial' ? 0.065 * Math.max(0, o.refraction ?? 1) : undefined,
          bezel: bevelWidth > 0 ? { depth: bevelWidth, bend: bezelBend, zoom: o.zoom ?? 1, split: 0.2 * Math.max(0, o.dispersion ?? 0.6), shine: o.rimShine ?? 0 } : undefined,
        },
        // What the rim of clear glass mirrors: the page around it.
        reflection: { height: sh },
      };
      if (line?.borderColor && borderAlpha > 0) {
        frame.border = rgbOf(line.borderColor);
        frame.borderAlpha = borderAlpha;
        frame.borderWidth = line.borderWidth ?? 1;
      }
      if (outlineAlpha > 0) frame.outline = { color: rgbOf(line?.outlineColor || '#000000'), alpha: outlineAlpha, width: Math.max(0, line?.outlineWidth ?? 1) };
      return frame;
    },
  };
}

const detailsOf = (reason: GlassAccordionChangeReason): GlassAccordionChangeDetails => {
  let canceled = false;
  return {
    reason,
    cancel: () => {
      canceled = true;
    },
    get canceled() {
      return canceled;
    },
  };
};

type ItemProps = { disabled: boolean; onOpenChange?: (open: boolean, details: GlassAccordionChangeDetails) => void };
type Options = {
  controlled?: readonly string[];
  multiple: boolean;
  collapsible: boolean;
  disabled: boolean;
  onValueChange?: (value: string[], details: GlassAccordionChangeDetails) => void;
};

/** Which items are open, and the items in the order they lie in: what UI SDK's accordion keeps on the web. */
function createModel(initial: readonly string[]) {
  let own: readonly string[] = initial;
  let options: Options = { multiple: false, collapsible: true, disabled: false };
  const items = new Map<string, ItemProps & { value: string; seq: number; y: number | null }>();
  let entries: readonly Entry[] = [];
  let listed = '[]';
  let seq = 0;
  let inside = false;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());
  const now = () => options.controlled ?? own;
  const itemDisabled = (key: string) => options.disabled || !!items.get(key)?.disabled;
  const locked = (key: string) => !options.multiple && !options.collapsible && now().includes(key);
  /** The items as they lie on the page (by where each is laid out, once all of them are), else as they came. */
  const list = () => {
    const all = [...items.values()];
    const placed = all.every((item) => item.y !== null);
    all.sort((a, b) => (placed ? (a.y as number) - (b.y as number) : 0) || a.seq - b.seq);
    const next = all.map((item) => ({ value: item.value, disabled: item.disabled }));
    const key = JSON.stringify(next);
    if (key === listed) return;
    listed = key;
    entries = next;
    tell();
  };
  const setValue = (value: readonly string[], cause: Cause = {}) => {
    const reason = cause.reason ?? 'imperative';
    const from = now();
    const next = options.multiple ? [...value] : value.slice(0, 1);
    for (const key of new Set([...from, ...next])) {
      const open = next.includes(key);
      if (open === from.includes(key)) continue;
      const told = items.get(key)?.onOpenChange;
      if (!told) continue;
      const details = detailsOf(reason);
      told(open, details);
      if (details.canceled) return false;
    }
    if (next.length === from.length && next.every((key, i) => key === from[i])) return false;
    const details = detailsOf(reason);
    options.onValueChange?.(next, details);
    if (details.canceled) return false;
    inside = !!cause.inside;
    if (options.controlled === undefined) {
      own = next;
      tell();
    }
    return true;
  };
  const setOpen = (key: string, open: boolean, cause?: Cause) => {
    const value = now();
    if (value.includes(key) === open) return false;
    if (!open && locked(key)) return false;
    return setValue(!open ? value.filter((item) => item !== key) : options.multiple ? [...value, key] : [key], cause);
  };
  return {
    sync: (next: Options) => {
      options = next;
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** The open items while nobody controls them. */
    own: () => own,
    entries: () => entries,
    register: (key: string) => {
      items.set(key, { value: key, seq: ++seq, y: null, disabled: false });
      list();
      return () => {
        items.delete(key);
        list();
      };
    },
    update: (key: string, props: ItemProps) => {
      const item = items.get(key);
      if (!item) return;
      item.disabled = props.disabled;
      item.onOpenChange = props.onOpenChange;
      list();
    },
    place: (key: string, y: number) => {
      const item = items.get(key);
      if (!item || item.y === y) return;
      item.y = y;
      list();
    },
    itemDisabled,
    locked,
    /** Whether the last change was asked for inside the accordion (see Cause). */
    inside: () => inside,
    getValue: () => [...now()],
    setValue,
    isOpen: (key: string) => now().includes(key),
    open: (key: string, cause?: Cause) => setOpen(key, true, cause),
    close: (key: string, cause?: Cause) => setOpen(key, false, cause),
    toggle: (key: string, cause?: Cause) => setOpen(key, !now().includes(key), cause),
    openAll: (cause?: Cause) => {
      if (!options.multiple) return false;
      const enabled = entries.filter((entry) => !itemDisabled(entry.value)).map((entry) => entry.value);
      return setValue([...new Set([...now(), ...enabled])], cause);
    },
    closeAll: (cause?: Cause) => setValue(now().filter((key) => locked(key) || itemDisabled(key)), cause),
  };
}
type Model = ReturnType<typeof createModel>;

const attachers = new WeakMap<GlassAccordionController, (model: Model | null) => void>();
/** Makes a controller: pass it to a `<GlassAccordion controller={…}>`, then open and close its items from anywhere. Before the accordion is there, its methods do nothing. */
export function createAccordionController(): GlassAccordionController {
  let model: Model | null = null;
  const controller: GlassAccordionController = {
    getValue: () => model?.getValue() ?? [],
    setValue: (value, options) => model?.setValue(value, options) ?? false,
    isOpen: (value) => model?.isOpen(value) ?? false,
    open: (value, options) => model?.open(value, options) ?? false,
    close: (value, options) => model?.close(value, options) ?? false,
    toggle: (value, options) => model?.toggle(value, options) ?? false,
    openAll: (options) => model?.openAll(options) ?? false,
    closeAll: (options) => model?.closeAll(options) ?? false,
  };
  attachers.set(controller, (next) => {
    model = next;
  });
  return controller;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => live && setReduced(value),
      () => {},
    );
    const watch = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      live = false;
      watch.remove();
    };
  }, []);
  return reduced;
}

/**
 * Whether closed content is still to be seen (`exiting`: it stays until its item has closed,
 * `ms` after it began to), and how many times the item has opened or closed since it came
 * (`turn`: nothing plays for the state it was mounted with). `done` is told once each motion is over.
 */
function usePresence(open: boolean, ms: number, done?: (open: boolean) => void) {
  const [state, setState] = useState({ open, turn: 0, exiting: false });
  if (state.open !== open) setState({ open, turn: state.turn + 1, exiting: !open });
  const tell = useRef(done);
  useEffect(() => {
    tell.current = done;
  });
  useEffect(() => {
    if (!state.turn) return;
    const timer = setTimeout(() => {
      setState((was) => (was.exiting ? { ...was, exiting: false } : was));
      tell.current?.(open);
    }, ms);
    return () => clearTimeout(timer);
  }, [state.turn, open, ms]);
  return { exiting: state.exiting && !open, turn: state.turn };
}

/** Where the web moves the keyboard's focus, a screen reader's goes. */
function readFrom(view: View | null) {
  if (!view) return;
  AccessibilityInfo.isScreenReaderEnabled().then(
    (on) => on && AccessibilityInfo.sendAccessibilityEvent(view, 'focus'),
    () => {},
  );
}

// ── The pills ──

/** A CSS `cubic-bezier(x1, y1, x2, y2)`: how far along (0–1) it is at a share of its time (0–1). */
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  const slope = (a: number, b: number, t: number) => 3 * a * (1 - t) ** 2 + 6 * (b - a) * t * (1 - t) + 3 * (1 - b) * t * t;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const d = slope(x1, x2, t);
      if (Math.abs(d) < 1e-6) break;
      t = Math.min(1, Math.max(0, t - (at(x1, x2, t) - x) / d));
    }
    return at(y1, y2, t);
  };
}

const EASE = bezier(...MORPH.ease);

/** One side of a pill on its way from one size to another: where it is (`x`), `t` seconds into `d`. `k`: how much shorter than MORPH this way is (see `head`). */
type Tween = { from: number; to: number; x: number; t: number; d: number; k: number };
type Size = { w: number; h: number };
type PillParts = { values: { width: Animated.Value; height: Animated.Value }; glass: RefObject<GlassFrameRef | null>; setSized: (sized: boolean) => void };
type Pill = PillParts & {
  open: boolean;
  /** Seen by `aim` once: a pill met for the first time is where it rests. */
  met: boolean;
  width: Tween;
  height: Tween;
  /** On its way. At rest it is as large as what it shows. */
  moving: boolean;
  /** It has opened or closed, and what it will show has not been measured yet. */
  pending: boolean;
  sized: boolean;
  /** Its label's size and its card's, as they were last laid out. */
  heading: Size | null;
  panel: Size | null;
};

const tween = (): Tween => ({ from: 0, to: 0, x: 0, t: 0, d: 0, k: 1 });

/**
 * Heads a side for a new size, from where it is. Turned back before it arrived, the way back
 * takes as much less time as the way it had come was short of the whole: what a CSS transition
 * does when it is reversed, so a pill pressed again half way does not crawl back.
 */
function head(side: Tween, from: number, to: number, time: { seconds: number; closeSeconds: number }) {
  const back = side.t < side.d && Math.abs(to - side.from) < 0.5;
  const come = side.d > 0 ? EASE(Math.min(1, side.t / side.d)) : 1;
  side.k = back ? Math.min(1, Math.max(0, come * side.k + (1 - side.k))) : 1;
  side.from = side.x = from;
  side.to = to;
  side.t = 0;
  side.d = (to >= from ? time.seconds : time.closeSeconds) * side.k;
}

/** `dt` seconds on. Returns whether the side still moves. */
function walk(side: Tween, dt: number) {
  side.t += dt;
  if (side.t >= side.d) {
    side.x = side.to;
    return false;
  }
  side.x = side.from + (side.to - side.from) * EASE(side.t / side.d);
  return true;
}

/** Puts a side where it rests, with no way left to go. */
function rest(side: Tween, at: number) {
  side.from = side.to = side.x = at;
  side.t = side.d = 0;
  side.k = 1;
}

/**
 * Drives the pills of one accordion: told which are open whenever that changes, it heads each
 * pill that changed for its new size, and writes width and height, and the glass's frame, every
 * frame until it is there. (On the web it reads the DOM; here each part tells it its size.)
 */
function createPills() {
  const pills = new Map<string, Pill>();
  let glass: SurfaceGlass | null = null;
  let quick = false;
  let reduced = false;
  let running = false;
  let release: (() => void) | null = null;

  /** A pill's size as its tweens have it, and its glass at that size on the same frame. */
  const write = (pill: Pill) => {
    pill.values.width.setValue(pill.width.x);
    pill.values.height.setValue(pill.height.x);
    pill.glass.current?.setFrame(glass ? glass.frame(pill.width.x, pill.height.x, { radius: ROUND }) : null);
  };

  const advance = (dt: number) => {
    let moving = false;
    for (const pill of pills.values()) {
      if (!pill.moving) continue;
      // (Both sides are stepped: `||` alone would leave the height where it is.)
      const wide = walk(pill.width, dt);
      const tall = walk(pill.height, dt);
      pill.moving = wide || tall;
      write(pill);
      moving ||= pill.moving;
    }
    return moving;
  };
  const run = () => {
    if (running) return;
    running = true;
    release = drive((dt) => (running = advance(dt)));
  };

  /** Heads a pill for what it shows now: its label, or its content. `still`: go there at once. */
  const start = (pill: Pill, still: boolean) => {
    const arriving = pill.open ? pill.panel : pill.heading;
    // (A card comes into the tree as it opens: the pill sets off once the card has been laid out.)
    pill.pending = !arriving;
    if (!arriving) return;
    const grows = !still && !reduced && pill.sized;
    if (grows) {
      // (A pill caught half way turns where it is.)
      const time = quick ? MORPH_QUICK : MORPH;
      head(pill.width, pill.width.x, arriving.w, time);
      head(pill.height, pill.height.x, arriving.h, time);
    } else {
      rest(pill.width, arriving.w);
      rest(pill.height, arriving.h);
    }
    pill.moving = grows;
    // Before the next paint: an opening pill starts from the size it has, not from its card's.
    write(pill);
    if (!pill.sized) {
      pill.sized = true;
      pill.setSized(true);
    }
    if (grows) run();
  };

  return {
    add(key: string, parts: PillParts) {
      const pill: Pill = { ...parts, open: false, met: false, width: tween(), height: tween(), moving: false, pending: false, sized: false, heading: null, panel: null };
      pills.set(key, pill);
      return () => {
        if (pills.get(key) === pill) pills.delete(key);
      };
    },
    look(next: SurfaceGlass) {
      glass = next;
      for (const pill of pills.values()) if (pill.sized) write(pill);
    },
    pace(isQuick: boolean, isReduced: boolean) {
      quick = isQuick;
      reduced = isReduced;
    },
    /** Heads every pill that opened or closed for its new size. */
    aim(open: readonly string[]) {
      for (const [key, pill] of pills) {
        const now = open.includes(key);
        if (!pill.met) {
          // A pill met for the first time is where it rests: nothing plays as the page loads.
          pill.met = true;
          pill.open = now;
          start(pill, true);
          continue;
        }
        if (now === pill.open) continue;
        pill.open = now;
        // A pill that opens is lit softly as it grows (the engine's rule, above GLOW).
        if (now) pill.glass.current?.light();
        start(pill, false);
      }
    },
    /** A part has been laid out: the label (`heading`) or the card (`panel`). */
    measure(key: string, part: 'heading' | 'panel', w: number, h: number) {
      const pill = pills.get(key);
      if (!pill) return;
      const was = pill[part];
      if (was && Math.abs(was.w - w) < 0.01 && Math.abs(was.h - h) < 0.01) return;
      pill[part] = { w, h };
      if (!pill.met || part !== (pill.open ? 'panel' : 'heading')) return;
      if (pill.pending) return start(pill, false);
      if (pill.moving) {
        // What it grows into has changed size on the way: it ends there.
        pill.width.to = w;
        pill.height.to = h;
        return;
      }
      // At rest it is as large as what it shows.
      start(pill, true);
    },
    stop() {
      release?.();
      running = false;
    },
  };
}
type Pills = ReturnType<typeof createPills>;

// ── The tiles ──

type Spring = { x: number; v: number; to: number };
type TileParts = {
  values: { marginTop: Animated.Value; marginBottom: Animated.Value; panel: Animated.Value; sink: Animated.Value };
  glass: RefObject<GlassFrameRef | null>;
  setSettled: (settled: boolean) => void;
};
type Tile = TileParts & {
  /** Seen by `aim` once: a tile met for the first time is where it rests. */
  met: boolean;
  /** The panel's height: under 0 it is the space the tile gives up below. */
  height: Spring;
  /** Open and settled: the height is the content's own. */
  settled: boolean;
  /** Whether it was open when it was last aimed: a tile that has just opened is lit once. */
  open: boolean;
  marginTop: Spring;
  marginBottom: Spring;
  top: Spring;
  bottom: Spring;
  /** As they were last laid out: the tile's width, its trigger's height and its content's. */
  wide: number;
  trigger: number;
  content: number;
};

const spring = (x: number): Spring => ({ x, v: 0, to: x });

/** One step of a spring on a mass of 1, in slices of a quarter of a millisecond at most (coarser ones lose some of the bounce). Returns whether it still moves. */
function step(s: Spring, stiffness: number, damping: number, dt: number) {
  if (s.x === s.to && s.v === 0) return false;
  const slices = Math.max(1, Math.ceil(dt / 0.00025));
  const h = dt / slices;
  for (let i = 0; i < slices; i++) {
    s.v += (-stiffness * (s.x - s.to) - damping * s.v) * h;
    s.x += s.v * h;
  }
  if (Math.abs(s.x - s.to) < 0.05 && Math.abs(s.v) < 0.5) {
    s.x = s.to;
    s.v = 0;
    return false;
  }
  return true;
}

/**
 * Drives the tiles of one accordion: told which are open whenever that changes, it aims each
 * tile's springs at its new rest, and writes height, space and the glass's frame (its corners
 * with it) every frame until they rest.
 */
function createTiles() {
  const tiles = new Map<string, Tile>();
  let glass: SurfaceGlass | null = null;
  let feel = { k: STIFFNESS, c: DAMPING.bounce };
  let reduced = false;
  let running = false;
  let release: (() => void) | null = null;

  /** The tile's glass: as wide as the tile, as tall as its trigger and its panel, with the corners its springs have. */
  const draw = (tile: Tile) => {
    const top = Math.max(0, tile.top.x);
    const bottom = Math.max(0, tile.bottom.x);
    const tall = tile.trigger + (tile.settled ? tile.content : tile.height.x);
    tile.glass.current?.setFrame(glass ? glass.frame(tile.wide, tall, { corners: [top, top, bottom, bottom] }) : null);
  };
  /** Writes a tile as its springs have it. */
  const write = (tile: Tile) => {
    tile.values.marginTop.setValue(tile.marginTop.x);
    tile.values.marginBottom.setValue(tile.marginBottom.x);
    // A height cannot go under nothing: what is left over pulls the tile's own end up instead.
    tile.values.panel.setValue(tile.settled ? tile.content : Math.max(0, tile.height.x));
    tile.values.sink.setValue(tile.settled || tile.height.x >= 0 ? 0 : tile.height.x);
    draw(tile);
  };
  const settle = (tile: Tile, settled: boolean) => {
    if (tile.settled === settled) return;
    tile.settled = settled;
    tile.setSettled(settled);
  };

  /** One frame of the springs, `dt` seconds on: every tile is stepped and written. Returns whether any still moves. */
  const advance = (dt: number) => {
    const { k, c } = feel;
    let moving = false;
    for (const tile of tiles.values()) {
      if (!tile.met) continue;
      const springs = [tile.height, tile.marginTop, tile.marginBottom, tile.top, tile.bottom];
      const was = springs.map((s) => s.x);
      const height = step(tile.height, k, c, dt);
      const edges = [tile.marginTop, tile.marginBottom, tile.top, tile.bottom].map((s) => step(s, k, c, dt)).some(Boolean);
      // Open and at rest: the content keeps its own height from here (it may wrap, or grow).
      const settles = !height && tile.height.to > 0 && !tile.settled;
      // (A spring that came to rest on this frame no longer moves, and still changed its tile.)
      if (settles || springs.some((s, i) => s.x !== was[i])) write(tile);
      if (settles) settle(tile, true);
      moving ||= height || edges;
    }
    return moving;
  };
  const run = () => {
    if (running) return;
    running = true;
    release = drive((dt) => (running = advance(dt)));
  };

  return {
    add(key: string, parts: TileParts) {
      const tile: Tile = { ...parts, met: false, height: spring(0), settled: false, open: false, marginTop: spring(0), marginBottom: spring(0), top: spring(0), bottom: spring(0), wide: 0, trigger: 0, content: 0 };
      tiles.set(key, tile);
      return () => {
        if (tiles.get(key) === tile) tiles.delete(key);
      };
    },
    look(next: SurfaceGlass) {
      glass = next;
      for (const tile of tiles.values()) if (tile.met) draw(tile);
    },
    /** (Read on every frame: a change of tempo or bounce takes effect at once.) */
    pace(next: { k: number; c: number }, isReduced: boolean) {
      feel = next;
      reduced = isReduced;
    },
    /** Aims every tile at its rest for what is open now. `order`: the tiles as they lie, top to bottom. */
    aim(order: readonly string[], openNow: readonly string[]) {
      const open = order.map((key) => openNow.includes(key));
      let moving = false;
      order.forEach((key, i) => {
        const tile = tiles.get(key);
        if (!tile) return;
        const above = i > 0 && open[i - 1];
        const below = i < order.length - 1 && open[i + 1];
        const at = {
          marginTop: open[i] ? GAP : i === 0 || above ? 0 : -1,
          marginBottom: open[i] ? GAP : 0,
          top: open[i] || i === 0 || above ? CORNER : 0,
          bottom: open[i] || i === order.length - 1 || below ? CORNER : 0,
        };
        if (!tile.met) {
          // A tile met for the first time is where it rests: nothing plays as the page loads.
          tile.met = true;
          tile.open = open[i];
          tile.settled = open[i];
          tile.marginTop = spring(at.marginTop);
          tile.marginBottom = spring(at.marginBottom);
          tile.top = spring(at.top);
          tile.bottom = spring(at.bottom);
          write(tile);
          return;
        }
        // A tile that opens is lit softly as it parts from the others (the engine's rule, above GLOW).
        if (open[i] && !tile.open && !reduced) tile.glass.current?.light();
        tile.open = open[i];
        tile.marginTop.to = at.marginTop;
        tile.marginBottom.to = at.marginBottom;
        tile.top.to = at.top;
        tile.bottom.to = at.bottom;
        if (open[i]) {
          // Up to the content's height, from wherever the panel is. (An open tile at rest keeps its own.)
          if (!tile.settled) tile.height.to = tile.content;
        } else {
          // A tile at rest comes down from the height it has; one caught half way turns where it is.
          if (tile.settled) {
            tile.height.x = tile.content;
            tile.height.v = 0;
          }
          tile.height.to = 0;
        }
        const springs = [tile.height, tile.marginTop, tile.marginBottom, tile.top, tile.bottom];
        if (reduced) {
          for (const s of springs) {
            s.x = s.to;
            s.v = 0;
          }
        }
        const turned = springs.some((s) => s.x !== s.to || s.v !== 0);
        // Before the next paint: a closing panel starts from the height it has, written on it.
        const closing = !open[i] && tile.settled;
        if (closing) tile.settled = false;
        if (turned || reduced || closing) write(tile);
        if (closing) tile.setSettled(false);
        if (reduced && open[i] && tile.content > 0) settle(tile, true);
        moving ||= turned;
      });
      if (moving) run();
    },
    /** A part has been laid out: the tile (its width), its trigger or its content (their heights). */
    measure(key: string, part: 'wide' | 'trigger' | 'content', size: number) {
      const tile = tiles.get(key);
      if (!tile || Math.abs(tile[part] - size) < 0.01) return;
      tile[part] = size;
      if (!tile.met) return;
      if (part === 'content' && tile.open && !tile.settled) {
        // The content came into the tree as the tile opened: up to its height from here.
        tile.height.to = size;
        if (reduced) {
          tile.height.x = size;
          tile.height.v = 0;
          write(tile);
          if (size > 0) settle(tile, true);
        } else run();
        return;
      }
      if (part === 'content' && tile.settled) return write(tile);
      draw(tile);
    },
    stop() {
      release?.();
      running = false;
    },
  };
}
type Tiles = ReturnType<typeof createTiles>;

// ── The parts ──

type Glass = {
  variant: GlassAccordionVariant;
  quick: boolean;
  reduced: boolean;
  disabled: boolean;
  keepMounted: boolean;
  model: Model;
  tiles: Tiles;
  pills: Pills;
  /** The open items, and the items in the order they lie in. */
  open: readonly string[];
  entries: readonly Entry[];
  /** The text's colour on the glass, and the look without the glass. */
  ink: string;
  flat: ViewStyle;
  /** How wide a card may be: 400, and never wider than the accordion less 80. */
  card: number;
  backdrop: GlassBackdropHandle | null | undefined;
};
type Item = {
  id: string;
  open: boolean;
  disabled: boolean;
  /** Closed, and still to be seen. */
  exiting: boolean;
  /** How many times it has opened or closed since it came. */
  turn: number;
  /** A tile: open and at rest, its panel is as tall as its content. */
  settled: boolean;
  /** A pill: its size is written on it. */
  sized: boolean;
  tile: TileParts['values'] | null;
};

const GlassContext = createContext<Glass | null>(null);
const StepsContext = createContext<Steps | null>(null);
const ItemContext = createContext<Item | null>(null);

export function GlassAccordion({
  children,
  style,
  variant = 'pills',
  bounce = true,
  tempo,
  tint = TINT,
  blur = BLUR,
  optics,
  backdrop,
  value,
  defaultValue,
  onValueChange,
  multiple = false,
  collapsible = true,
  disabled = false,
  keepMounted = false,
  controller,
  closeOnBack = true,
  textColor,
}: GlassAccordionProps) {
  const theme = useGlassTheme();
  const quick = useGlassTempo(tempo) === 'quick';
  const reduced = useReducedMotion();
  const [model] = useState(() => createModel(defaultValue ?? []));
  const [tiles] = useState(createTiles);
  const [pills] = useState(createPills);
  const own = useSyncExternalStore(model.subscribe, model.own, model.own);
  const entries = useSyncExternalStore(model.subscribe, model.entries, model.entries);
  const open = value ?? own;
  const [wide, setWide] = useState(0);

  useLayoutEffect(() => {
    model.sync({ controlled: value, multiple, collapsible, disabled, onValueChange });
  });
  // The controller opens and closes through the accordion's own model.
  useEffect(() => {
    if (!controller) return;
    const attach = attachers.get(controller);
    attach?.(model);
    return () => attach?.(null);
  }, [controller, model]);

  // Yours over the accordion's own; a line colour or opacity of yours applies to dark glass too.
  const surface = useMemo(
    () =>
      surfaceGlass(theme.surface, tint, blur, {
        ...OPTICS,
        ...optics,
        dark: { ...DARK, tint, ...(optics?.borderColor ? { borderColor: optics.borderColor } : null), ...(optics?.borderAlpha !== undefined ? { borderAlpha: optics.borderAlpha } : null), ...optics?.dark },
      }),
    [theme.surface, tint, blur, optics],
  );
  useLayoutEffect(() => {
    tiles.pace(quick ? { k: TILES_QUICK.stiffness, c: bounce ? TILES_QUICK.bounce : TILES_QUICK.flat } : { k: STIFFNESS, c: bounce ? DAMPING.bounce : DAMPING.flat }, reduced);
    pills.pace(quick, reduced);
  }, [tiles, pills, quick, bounce, reduced]);
  useLayoutEffect(() => {
    tiles.look(surface);
    pills.look(surface);
  }, [tiles, pills, surface]);
  // What is open has changed, or the items have: every tile and pill is headed for its rest.
  useLayoutEffect(() => {
    if (variant === 'tiles') {
      tiles.aim(
        entries.map((entry) => entry.value),
        open,
      );
    } else pills.aim(open);
  }, [variant, tiles, pills, entries, open]);
  useEffect(
    () => () => {
      tiles.stop();
      pills.stop();
    },
    [tiles, pills],
  );
  // The back button hands the open card back to its pill, as Escape does on the web.
  const closable = variant === 'pills' && closeOnBack && open.length > 0;
  useEffect(() => {
    if (!closable) return;
    const watch = BackHandler.addEventListener('hardwareBackPress', () => model.closeAll({ inside: true }));
    return () => watch.remove();
  }, [closable, model]);

  const glass = useMemo<Glass>(() => {
    const rgb = resolveColor(surface.color);
    return {
      variant,
      quick,
      reduced,
      disabled,
      keepMounted,
      model,
      tiles,
      pills,
      open,
      entries,
      ink: textColor ?? (surface.tone === 'light' ? '#171717' : '#ffffff'),
      // The look without the glass: a plain panel in the glass's tint, with a line on its rim.
      flat: HAS_GLASS
        ? {}
        : {
            backgroundColor: `rgba(${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)},${Math.max(surface.tint, 0.72)})`,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: surface.tone === 'light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)',
          },
      card: wide > 0 ? Math.max(120, Math.min(400, wide - 80)) : 400,
      backdrop,
    };
  }, [variant, quick, reduced, disabled, keepMounted, model, tiles, pills, open, entries, surface, wide, backdrop, textColor]);

  const steps = useMemo<Steps>(() => {
    /** The item `offset` away from the open one that can open, if there is one. */
    const next = (now: readonly string[], offset: -1 | 1) => {
      let i = entries.findIndex((entry) => now.includes(entry.value));
      if (i === -1) return undefined;
      do {
        i += offset;
      } while (entries[i] && (disabled || entries[i].disabled));
      return entries[i];
    };
    return {
      open: open.length > 0,
      next: (offset) => next(open, offset),
      // (From what is open as the button is pressed, not as it was last drawn.)
      step: (offset) => {
        const to = next(model.getValue(), offset);
        if (to) model.setValue([to.value]);
      },
      close: () => void model.closeAll({ inside: true }),
    };
  }, [entries, open, model, disabled]);

  if (variant === 'tiles')
    return (
      <GlassContext.Provider value={glass}>
        <View style={[styles.tiles, style]}>{children}</View>
      </GlassContext.Provider>
    );
  return (
    <GlassContext.Provider value={glass}>
      <StepsContext.Provider value={steps}>
        <View
          style={[styles.pills, style]}
          onLayout={(e: LayoutChangeEvent) => {
            const w = e.nativeEvent.layout.width;
            setWide((was) => (was === w ? was : w));
          }}>
          {children}
        </View>
      </StepsContext.Provider>
    </GlassContext.Provider>
  );
}

/** The pills, one under the other, each as wide as its own label. (The tiles need no list.) */
export function GlassAccordionList({ children, style }: GlassAccordionListProps) {
  return (
    <View accessibilityRole="list" style={[styles.list, style]}>
      {children}
    </View>
  );
}

/** One item: a trigger and the content it opens. `value` names it in the accordion's `value`. */
export function GlassAccordionItem({ value, ...rest }: GlassAccordionItemProps) {
  const glass = useContext(GlassContext);
  if (!glass) throw new Error('GlassAccordionItem must be used inside <GlassAccordion>.');
  const generated = useId();
  const id = value ?? generated;
  return glass.variant === 'tiles' ? <TileItem key={id} id={id} glass={glass} {...rest} /> : <PillItem key={id} id={id} glass={glass} {...rest} />;
}

type ItemInner = Omit<GlassAccordionItemProps, 'value'> & { id: string; glass: Glass };

function TileItem({ id, glass, children, style, disabled = false, onOpenChange, onOpenChangeComplete }: ItemInner) {
  const { model, tiles } = glass;
  const open = glass.open.includes(id);
  const [values] = useState(() => ({ marginTop: new Animated.Value(0), marginBottom: new Animated.Value(0), panel: new Animated.Value(0), sink: new Animated.Value(0) }));
  const [settled, setSettled] = useState(open);
  const frame = useRef<GlassFrameRef>(null);
  useLayoutEffect(() => model.register(id), [model, id]);
  useLayoutEffect(() => {
    model.update(id, { disabled, onOpenChange });
  });
  useLayoutEffect(() => tiles.add(id, { values, glass: frame, setSettled }), [tiles, id, values]);
  // (It stays to be seen until the spring has closed it: 0.7 s covers the bounce, 0.4 s when quick.)
  const { exiting, turn } = usePresence(open, glass.quick ? 400 : 700, onOpenChangeComplete);
  const off = disabled || glass.disabled;
  const item = useMemo<Item>(() => ({ id, open, disabled: off, exiting, turn, settled, sized: false, tile: values }), [id, open, off, exiting, turn, settled, values]);

  // A tile at rest: alone at an end of the block its outer corners are round; open, all four are,
  // and the tile above and the tile below round the corners that face it. (The glass has the
  // springs' corners on every frame; these are the shadow's, and the look without the glass.)
  const i = glass.entries.findIndex((entry) => entry.value === id);
  const isOpen = (at: number) => !!glass.entries[at] && glass.open.includes(glass.entries[at].value);
  const top = open || i <= 0 || isOpen(i - 1) ? CORNER : 0;
  const bottom = open || i === -1 || i === glass.entries.length - 1 || isOpen(i + 1) ? CORNER : 0;
  const corners: ViewStyle = { borderTopLeftRadius: top, borderTopRightRadius: top, borderBottomLeftRadius: bottom, borderBottomRightRadius: bottom };

  return (
    <ItemContext.Provider value={item}>
      <Animated.View
        style={[{ marginTop: values.marginTop, marginBottom: values.marginBottom }, style]}
        onLayout={(e: LayoutChangeEvent) => {
          model.place(id, e.nativeEvent.layout.y);
          tiles.measure(id, 'wide', e.nativeEvent.layout.width);
        }}>
        <GlassFrameView ref={frame} interactive backdrop={glass.backdrop} style={[styles.tile, corners, glass.flat]}>
          {/* A slight shadow, under the glass: an outer box shadow never paints inside its own box. */}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, corners, styles.shadow]} />
          {children}
        </GlassFrameView>
      </Animated.View>
    </ItemContext.Provider>
  );
}

function PillItem({ id, glass, children, style, disabled = false, onOpenChange, onOpenChangeComplete }: ItemInner) {
  const { model, pills } = glass;
  const open = glass.open.includes(id);
  const [values] = useState(() => ({ width: new Animated.Value(0), height: new Animated.Value(0) }));
  const [sized, setSized] = useState(false);
  const frame = useRef<GlassFrameRef>(null);
  useLayoutEffect(() => model.register(id), [model, id]);
  useLayoutEffect(() => {
    model.update(id, { disabled, onOpenChange });
  });
  useLayoutEffect(() => pills.add(id, { values, glass: frame, setSized }), [pills, id, values]);
  // (The card stays to be seen until it has shrunk back: 450 ms, 250 when quick.)
  const { exiting, turn } = usePresence(open, glass.quick ? 250 : 450, onOpenChangeComplete);
  const off = disabled || glass.disabled;
  const item = useMemo<Item>(() => ({ id, open, disabled: off, exiting, turn, settled: false, sized, tile: null }), [id, open, off, exiting, turn, sized]);
  return (
    <ItemContext.Provider value={item}>
      {/* A pill is as large as what it shows: closed that is its label, open its content. Once that has been laid out, its size is written on it, on every frame of its way from one to the other. */}
      <Animated.View accessibilityRole="none" style={[styles.pill, sized ? { width: values.width, height: values.height } : null, style]} onLayout={(e: LayoutChangeEvent) => model.place(id, e.nativeEvent.layout.y)}>
        <GlassFrameView ref={frame} interactive backdrop={glass.backdrop} style={[styles.round, sized ? styles.fill : null, glass.flat]}>
          {/* A slight shadow, under the glass: an outer box shadow never paints inside its own box. */}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.round, styles.shadow]} />
          {/* What the pill shows is cut to its shape while it grows. (Not the pill itself: its glass reaches past its edge.) */}
          <View style={[styles.clip, sized ? styles.fill : null]}>{children}</View>
        </GlassFrameView>
      </Animated.View>
    </ItemContext.Provider>
  );
}

/** Text of yours in the accordion's own type; anything else as it is. */
function Words({ children, style }: { children?: ReactNode; style: StyleProp<TextStyle> }) {
  return typeof children === 'string' || typeof children === 'number' ? <Text style={style}>{children}</Text> : <>{children}</>;
}

/**
 * The label: a button that opens its item. A pill's carries a plus, and goes while its card is
 * open; a tile's carries an arrow that turns over, and closes the tile too.
 */
export function GlassAccordionTrigger({ children, style, textStyle, disabled = false }: GlassAccordionTriggerProps) {
  const glass = useContext(GlassContext);
  const item = useContext(ItemContext);
  if (!glass || !item) throw new Error('GlassAccordionTrigger must be used inside <GlassAccordionItem>.');
  return glass.variant === 'tiles' ? (
    <TileTrigger glass={glass} item={item} style={style} textStyle={textStyle} disabled={disabled}>
      {children}
    </TileTrigger>
  ) : (
    <PillTrigger glass={glass} item={item} style={style} textStyle={textStyle} disabled={disabled}>
      {children}
    </PillTrigger>
  );
}

type TriggerInner = GlassAccordionTriggerProps & { glass: Glass; item: Item };

function TileTrigger({ glass, item, children, style, textStyle, disabled }: TriggerInner) {
  const off = !!disabled || item.disabled;
  const [turned] = useState(() => new Animated.Value(item.open ? 1 : 0));
  useEffect(() => {
    const run = Animated.timing(turned, { toValue: item.open ? 1 : 0, duration: glass.reduced ? 0 : 200, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [turned, item.open, glass.reduced]);
  const text = typeof children === 'string' || typeof children === 'number';
  return (
    <Pressable
      accessibilityRole="button"
      // (Also when the open item can't close, as the APG asks.)
      accessibilityState={{ expanded: item.open, disabled: off || (item.open && glass.model.locked(item.id)) }}
      disabled={off}
      onPress={() => glass.model.toggle(item.id, { reason: 'trigger-press', inside: true })}
      onLayout={(e: LayoutChangeEvent) => glass.tiles.measure(item.id, 'trigger', e.nativeEvent.layout.height)}
      style={[styles.question, off ? styles.off : null, style]}>
      {text ? <Text style={[styles.questionText, { color: glass.ink }, textStyle]}>{children}</Text> : <View style={styles.grow}>{children}</View>}
      <Animated.View style={[styles.arrow, { transform: [{ rotate: turned.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }]}>
        <Chevron color={glass.ink} size={16} />
      </Animated.View>
    </Pressable>
  );
}

function PillTrigger({ glass, item, children, style, textStyle, disabled }: TriggerInner) {
  const off = !!disabled || item.disabled;
  const { quick, reduced } = glass;
  // The label leaves in 150 ms, a tenth smaller, and comes back once the card has mostly shrunk.
  const [shown] = useState(() => new Animated.Value(item.open ? 0 : 1));
  useEffect(() => {
    const time = quick ? LABEL_QUICK : LABEL;
    const run = Animated.timing(shown, { toValue: item.open ? 0 : 1, duration: item.open ? time.out : time.back, delay: item.open ? 0 : time.wait, easing: time.ease, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, item.open, quick]);
  // Its card has closed and no other has opened: a screen reader is back on the pill.
  const label = useRef<View>(null);
  const back = !item.open && item.turn > 0 && glass.open.length === 0;
  const { model } = glass;
  useEffect(() => {
    if (back && model.inside()) readFrom(label.current);
  }, [back, model]);
  return (
    // Open, the label lies over the card's corner, unseen.
    <Animated.View
      pointerEvents={item.open ? 'none' : 'auto'}
      accessibilityElementsHidden={item.open}
      importantForAccessibility={item.open ? 'no-hide-descendants' : 'auto'}
      onLayout={(e: LayoutChangeEvent) => glass.pills.measure(item.id, 'heading', e.nativeEvent.layout.width, e.nativeEvent.layout.height)}
      style={[item.sized || item.open ? styles.corner : null, styles.heading, { opacity: shown, transform: [{ scale: shown.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 1 : 0.9, 1] }) }] }]}>
      <Pressable
        ref={label}
        accessibilityRole="button"
        accessibilityState={{ expanded: item.open, disabled: off }}
        disabled={off || item.open}
        onPress={() => glass.model.toggle(item.id, { reason: 'trigger-press', inside: true })}
        style={[styles.label, off ? styles.off : null, style]}>
        <PlusCircle color={glass.ink} size={28} />
        <Words style={[styles.labelText, { color: glass.ink }, textStyle]}>{children}</Words>
      </Pressable>
    </Animated.View>
  );
}

/**
 * The content. It leaves the tree while closed; `keepMounted` keeps it, hidden (it can be set on
 * the accordion for all).
 */
export function GlassAccordionContent({ children, style, textStyle, keepMounted }: GlassAccordionContentProps) {
  const glass = useContext(GlassContext);
  const item = useContext(ItemContext);
  if (!glass || !item) throw new Error('GlassAccordionContent must be used inside <GlassAccordionItem>.');
  if (!item.open && !item.exiting && !(keepMounted ?? glass.keepMounted)) return null;
  return glass.variant === 'tiles' ? (
    <TileContent glass={glass} item={item} style={style} textStyle={textStyle}>
      {children}
    </TileContent>
  ) : (
    <PillContent glass={glass} item={item} style={style} textStyle={textStyle}>
      {children}
    </PillContent>
  );
}

type ContentInner = Omit<GlassAccordionContentProps, 'keepMounted'> & { glass: Glass; item: Item };

function TileContent({ glass, item, children, style, textStyle }: ContentInner) {
  // The answer clears as it comes, and goes as it came. Nothing plays for a tile that was open as it came.
  const [shown] = useState(() => new Animated.Value(item.open && item.turn === 0 ? 1 : 0));
  useEffect(() => {
    const run = Animated.timing(shown, { toValue: item.open ? 1 : 0, duration: glass.reduced ? 0 : ANSWER.time, easing: ANSWER.ease, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, item.open, glass.reduced]);
  // Open and at rest the panel is as tall as its content, which may wrap or grow. On its way its
  // height is the spring's, and the content lies in it at its own height, cut.
  const free = item.settled && item.open;
  const rgb = resolveColor(glass.ink);
  const ink = `rgba(${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)},0.7)`;
  return (
    <Animated.View
      pointerEvents={item.open ? 'auto' : 'none'}
      accessibilityElementsHidden={!item.open}
      importantForAccessibility={item.open ? 'auto' : 'no-hide-descendants'}
      style={free || !item.tile ? null : [styles.panel, { height: item.tile.panel, marginBottom: item.tile.sink }]}>
      <Animated.View onLayout={(e: LayoutChangeEvent) => glass.tiles.measure(item.id, 'content', e.nativeEvent.layout.height)} style={[free ? null : styles.over, styles.answer, { opacity: shown, filter: glass.reduced ? undefined : [{ blur: shown.interpolate({ inputRange: [0, 1], outputRange: [ANSWER.blur, 0] }) }] }, style]}>
        <Words style={[styles.answerText, { color: ink }, textStyle]}>{children}</Words>
      </Animated.View>
    </Animated.View>
  );
}

function PillContent({ glass, item, children, style, textStyle }: ContentInner) {
  const { quick, reduced } = glass;
  // The content leaves fast, and arrives once the card has room for it. Nothing plays for a card that was open as it came.
  const [shown] = useState(() => new Animated.Value(item.open && item.turn === 0 ? 1 : 0));
  useEffect(() => {
    const time = quick ? CONTENT_QUICK : CONTENT;
    const run = Animated.timing(shown, { toValue: item.open ? 1 : 0, duration: item.open ? time.in : time.out, delay: item.open ? time.wait : 0, easing: time.ease, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, item.open, quick]);
  const rise = (quick ? CONTENT_QUICK : CONTENT).rise;
  // A pill pressed open: a screen reader goes on in its card. (The up and down buttons keep it, so pressing one again keeps stepping.)
  const card = useRef<View>(null);
  const opened = item.open && item.turn > 0;
  const { model } = glass;
  useEffect(() => {
    if (opened && model.inside()) readFrom(card.current);
  }, [opened, model]);
  return (
    // The card's content is sized by its own text, not by the pill it grows out of: it is laid
    // out in a room as wide as a card may be, and is as wide as it needs to be in there.
    <View
      pointerEvents={item.open ? 'box-none' : 'none'}
      accessibilityElementsHidden={!item.open}
      importantForAccessibility={item.open ? 'auto' : 'no-hide-descendants'}
      style={[styles.room, item.sized || !item.open ? [styles.corner, { width: glass.card }] : { maxWidth: glass.card }]}>
      <Animated.View
        ref={card}
        onLayout={(e: LayoutChangeEvent) => glass.pills.measure(item.id, 'panel', e.nativeEvent.layout.width, e.nativeEvent.layout.height)}
        style={[styles.card, { opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : rise, 0] }) }] }, style]}>
        <Words style={[styles.cardText, { color: glass.ink }, textStyle]}>{children}</Words>
      </Animated.View>
    </View>
  );
}

/**
 * An up, down or close button: button glass, as a 36 px disc. It is there only while a card is
 * open: the span around it fades and grows it in, and carries your `style`.
 */
function Control({ children, style, shown, disabled = false, accessibilityLabel, onPress }: GlassAccordionControlProps & { shown: boolean; disabled?: boolean }) {
  const glass = useContext(GlassContext);
  const [seen] = useState(() => new Animated.Value(shown ? 1 : 0));
  const [grown] = useState(() => new Animated.Value(shown ? 1 : 0));
  useEffect(() => {
    const run = Animated.parallel([
      Animated.timing(seen, { toValue: shown ? 1 : 0, duration: shown ? 250 : 150, easing: EASE_OUT, useNativeDriver: true }),
      Animated.timing(grown, { toValue: shown ? 1 : 0, duration: 150, easing: EASE_OUT, useNativeDriver: true }),
    ]);
    run.start();
    return () => run.stop();
  }, [seen, grown, shown]);
  const off = disabled || !shown;
  return (
    <Animated.View
      pointerEvents={shown ? 'box-none' : 'none'}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
      style={[styles.control, { opacity: seen, transform: [{ scale: grown.interpolate({ inputRange: [0, 1], outputRange: [glass?.reduced ? 1 : 0.9, 1] }) }] }, style]}>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled }} disabled={off} hitSlop={4} onPress={onPress} style={disabled ? styles.off : null}>
        <GlassLayer pull={false} interactive={!off} backdrop={glass?.backdrop} style={styles.disc}>
          {children}
        </GlassLayer>
      </Pressable>
    </Animated.View>
  );
}

/** Opens the item above the open one, without closing the card. Dimmed when there is none. */
export function GlassAccordionPrevious({ children, onPress, accessibilityLabel = 'Previous', ...rest }: GlassAccordionControlProps) {
  const steps = useContext(StepsContext);
  const to = steps?.next(-1);
  return (
    <Control accessibilityLabel={accessibilityLabel} shown={!!steps?.open} disabled={!to} onPress={(event) => (steps?.step(-1), onPress?.(event))} {...rest}>
      {children ?? <Mark kind="up" />}
    </Control>
  );
}

/** Opens the item below the open one, without closing the card. Dimmed when there is none. */
export function GlassAccordionNext({ children, onPress, accessibilityLabel = 'Next', ...rest }: GlassAccordionControlProps) {
  const steps = useContext(StepsContext);
  const to = steps?.next(1);
  return (
    <Control accessibilityLabel={accessibilityLabel} shown={!!steps?.open} disabled={!to} onPress={(event) => (steps?.step(1), onPress?.(event))} {...rest}>
      {children ?? <Mark kind="down" />}
    </Control>
  );
}

/** Closes the open card. */
export function GlassAccordionClose({ children, onPress, accessibilityLabel = 'Close', ...rest }: GlassAccordionControlProps) {
  const steps = useContext(StepsContext);
  return (
    <Control accessibilityLabel={accessibilityLabel} shown={!!steps?.open} onPress={(event) => (steps?.close(), onPress?.(event))} {...rest}>
      {children ?? <Mark kind="close" />}
    </Control>
  );
}

// ── The glyphs (the web's inline SVGs, drawn with views) ──

/** A button's own icon, in the tone of its glass. */
function Mark({ kind }: { kind: 'up' | 'down' | 'close' }) {
  const color = useGlassTone() === 'dark' ? '#ffffff' : '#171717';
  return kind === 'close' ? <Cross color={color} size={20} /> : <Chevron color={color} size={20} up={kind === 'up'} width={2.1} />;
}

function Chevron({ color, size, up = false, width = 1.5 }: { color: string; size: number; up?: boolean; width?: number }) {
  const arm = size * 0.354;
  return (
    <View pointerEvents="none" style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: arm, height: arm, borderRightWidth: width, borderBottomWidth: width, borderColor: color, borderBottomRightRadius: width / 2, transform: [{ translateY: (up ? 1 : -1) * arm * 0.35 }, { rotate: up ? '225deg' : '45deg' }] }} />
    </View>
  );
}

function Cross({ color, size, width = 2.1 }: { color: string; size: number; width?: number }) {
  const bar: ViewStyle = { position: 'absolute', width: size * 0.707, height: width, borderRadius: width / 2, backgroundColor: color };
  return (
    <View pointerEvents="none" style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={[bar, { transform: [{ rotate: '45deg' }] }]} />
      <View style={[bar, { transform: [{ rotate: '-45deg' }] }]} />
    </View>
  );
}

function PlusCircle({ color, size }: { color: string; size: number }) {
  const line = (size / 24) * 1.5;
  const bar: ViewStyle = { position: 'absolute', backgroundColor: color, borderRadius: line / 2 };
  return (
    <View pointerEvents="none" style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: (size * 20) / 24 + line, height: (size * 20) / 24 + line, borderRadius: size, borderWidth: line, borderColor: color }} />
      <View style={[bar, { width: size / 3, height: line }]} />
      <View style={[bar, { width: line, height: size / 3 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  tiles: { alignSelf: 'stretch', flexDirection: 'column' },
  pills: { alignSelf: 'stretch' },
  list: { flexDirection: 'column', alignItems: 'flex-start', gap: 12 },
  fill: { flex: 1 },
  grow: { flex: 1 },
  off: { opacity: 0.4 },
  shadow: { boxShadow: '0 1px 2px rgba(0, 0, 0, 0.05)' },
  // A tile.
  tile: { paddingHorizontal: 24 },
  question: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, paddingVertical: 10 },
  questionText: { flex: 1, fontSize: 16, lineHeight: 24, fontWeight: '600', textAlign: 'left' },
  arrow: { marginTop: 4, opacity: 0.6 },
  panel: { overflow: 'hidden' },
  over: { position: 'absolute', left: 0, right: 0, top: 0 },
  answer: { paddingBottom: 10 },
  answerText: { fontSize: 16, lineHeight: 26 },
  // A pill.
  pill: { alignSelf: 'flex-start' },
  round: { borderRadius: ROUND },
  // (A row: what lies over its corner is as wide as its own content, not as the pill.)
  clip: { overflow: 'hidden', borderRadius: ROUND, flexDirection: 'row', alignItems: 'flex-start' },
  corner: { position: 'absolute', left: 0, top: 0 },
  heading: { flexDirection: 'row', transformOrigin: 'left center' },
  label: { height: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingRight: 32, borderRadius: ROUND },
  labelText: { fontSize: 16, fontWeight: '500' },
  room: { alignItems: 'flex-start' },
  card: { flexDirection: 'column', gap: 12, padding: 28 },
  cardText: { fontSize: 16, lineHeight: 24 },
  control: { alignSelf: 'flex-start' },
  disc: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});

export default GlassAccordion;
