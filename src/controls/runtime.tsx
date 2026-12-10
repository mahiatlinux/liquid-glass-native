// The glass controls' canvas: one lens over what the control draws beneath it.
//
// On the web each control has a <canvas> of its own, drawn by a small WebGL runtime: the control
// paints a `bg` layer (track, fill, mark) with Canvas2D, hands the runtime one lens in design
// units (LensState), and the runtime's shader bends `bg` through it. Here there is one native
// lens for the whole kit, so a control's canvas is a GlassFrameView:
//
//   const canvas = useGlassCanvas({ left, top, width, height, unit, step, draw, rest, tokens, surface })
//   <GlassCanvas canvas={canvas} beneath={<Track … />} />        // fills the control's own box
//
// - `beneath` is what the web paints on `bg`: ordinary views in the canvas's own coordinates
//   (CSS px from its top-left), recorded by a GlassBackdrop that is the glass's leading child, so
//   the lens bends them live. What moves in it follows Animated values that `draw` writes.
// - The finger comes through a TouchArea around the canvas (the web's pointer events), which lets
//   a parent list scroll.
// - `step(dt, reducedMotion)` advances the control's springs, `draw()` returns the lens of this
//   frame, and `lensFrame` maps it to the engine's GlassFrame field for field. They run on the
//   kit's frame loop (`drive`) only while something moves; `canvas.invalidate()` wakes it, as
//   every React render does.
//
// Left out, with no meaning here: `cursorLight` (no cursor on a phone: the rim is lit as in a
// studio), `fgUnderLens` (segmented labels: GlassLens does that), `alwaysRender` and `stats`
// (the site's own measuring of GPU passes), the shared WebGL context and its loss.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import type { GlassBackdropHandle } from '../backdrop';
import { drive, rgbOf, type GlassFrame } from '../engine';
import { GlassFrameView, type GlassFrameRef } from '../glass-frame';
import { NativeGlassBackdrop, NativeGlassView } from '../native';
import type { LensState } from './physics';
import { reducedMotion, touchOf } from './shared';
import type { GlassTokens } from './tokens';

export type GlassViewSpec = {
  /** The canvas's box from the control's top-left, in CSS px: where the web kit puts its <canvas>. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** CSS px per design unit. */
  unit: number;
  /** Advance animation; return true while anything still moves. */
  step?: (dt: number, reducedMotion: boolean) => boolean;
  /** Write what moves beneath the glass (the Animated values of `beneath`) and return the lens. */
  draw: () => LensState;
  /** The lens before the first frame: the control at rest, worked out from its props alone. */
  rest: LensState;
  /** The theme's colours: the frost of a lens that names none. */
  tokens: GlassTokens;
  /** What the glass sits on (a card, the page): it shows through the lens where nothing is drawn beneath it. */
  surface: string;
};

/** How strong the frost's darker rim is as a line: its mean over the line's width. */
const FROST_RIM = 0.6;

type Box = Pick<GlassViewSpec, 'left' | 'top' | 'width' | 'height' | 'unit' | 'tokens' | 'surface'>;

/**
 * A control's lens as the engine's frame: what the web runtime sends its shader (`render` in
 * runtime.ts), in the engine's own terms. The frost's darker rim (`frostEdge`, which gathers in the
 * outer tenth of the bevel) has no field there: it is the border line, as strong as the frost.
 * `shiftX` (the picture sliding under 2.4 units inside a lens that moves fast) is left out.
 */
export function lensFrame(lens: LensState, box: Box): GlassFrame | null {
  if (lens.visible === false) return null;
  const u = box.unit;
  const hx = Math.max(lens.hx, 0.5);
  const hy = Math.max(lens.hy, 0.5);
  return {
    left: box.left,
    top: box.top,
    width: box.width,
    height: box.height,
    unit: u,
    cx: lens.x * u,
    cy: lens.y * u,
    // (The web shader stretches the lens's own space; the body is as much wider and flatter.)
    hx: hx * lens.stretchX * u,
    hy: hy * lens.stretchY * u,
    radius: Math.max(0, Math.min(lens.radius, Math.min(lens.hx, lens.hy) - 0.5)) * Math.min(lens.stretchX, lens.stretchY) * u,
    bodyX: 0,
    bevel: Math.max(lens.bevel, 1),
    shadow: lens.shadowOpacity,
    shadowSoftness: lens.shadowSoftness,
    shadowOffset: lens.shadowOffset,
    strength: 1,
    color: rgbOf(lens.frostCenter ?? box.tokens.frostCenter),
    surface: rgbOf(box.surface),
    edgeClear: 0,
    ...(lens.frost > 0.01 ? { border: rgbOf(lens.frostEdge ?? box.tokens.frostEdge), borderAlpha: FROST_RIM * lens.frost, borderWidth: Math.max(0.5, lens.bevel * 0.1 * u) } : null),
    refraction: {
      refract: lens.refract,
      magnify: lens.mag,
      dispersion: lens.disp,
      blurCenter: lens.blurCenter,
      blurEdge: lens.blurEdge,
      frost: lens.frost,
    },
    // The control's own light, as shares of the engine's (rim 0.55, caustic 0.08, inner 0.1, top reflection 0.3).
    tune: { rim: lens.rim / 0.55, caustic: lens.caustic / 0.08, inner: lens.inner / 0.1, reflection: lens.topRefl / 0.3 },
    cursorLight: true,
    pointerLight: true,
  };
}

/** Without the native glass: the lens as a flat shape in its frost colour. */
function flatStyle(frame: GlassFrame | null): ViewStyle {
  if (!frame) return { opacity: 0 };
  const c = frame.color;
  return {
    opacity: 1,
    left: frame.left + frame.cx - frame.hx,
    top: frame.top + frame.cy - frame.hy,
    width: frame.hx * 2,
    height: frame.hy * 2,
    borderRadius: Math.min(frame.radius, frame.hx, frame.hy),
    backgroundColor: `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${Math.max(frame.refraction?.frost ?? 1, 0.72)})`,
  };
}

export type GlassCanvasHandle = {
  /** The canvas hands itself over here as it mounts: the glass, and the flat shape in its place where there is none. */
  attach: (glass: GlassFrameRef | null) => void;
  attachFlat: (view: View | null) => void;
  /** The control at rest, as a frame: what is shown until the first frame is drawn. */
  rest: GlassFrame | null;
  box: { left: number; top: number; width: number; height: number };
  /** Draw again, and go on for as long as the control's `step` says it moves. */
  invalidate: () => void;
};

/**
 * Runs a control's glass. The spec is read fresh every frame, so callers keep animation state in
 * refs and simply pass a new spec.
 */
export function useGlassCanvas(spec: GlassViewSpec): GlassCanvasHandle {
  const glass = useRef<GlassFrameRef>(null);
  const flat = useRef<View>(null);
  const specRef = useRef(spec);

  const tick = useCallback((dt: number) => {
    const s = specRef.current;
    const moving = s.step?.(dt, reducedMotion()) ?? false;
    const frame = lensFrame(s.draw(), s);
    glass.current?.setFrame(frame);
    if (!NativeGlassView) flat.current?.setNativeProps({ style: flatStyle(frame) });
    return moving;
  }, []);
  const invalidate = useCallback(() => void drive(tick), [tick]);

  // Any React render (new props, theme, size) repaints once.
  useEffect(() => {
    specRef.current = spec;
    invalidate();
  });
  useEffect(() => drive(tick), [tick]);

  const attach = useCallback((view: GlassFrameRef | null) => {
    glass.current = view;
  }, []);
  const attachFlat = useCallback((view: View | null) => {
    flat.current = view;
  }, []);

  return { attach, attachFlat, rest: lensFrame(spec.rest, spec), box: { left: spec.left, top: spec.top, width: spec.width, height: spec.height }, invalidate };
}

export type GlassCanvasProps = {
  canvas: GlassCanvasHandle;
  /** What lies beneath the glass, in the canvas's own coordinates: the web kit's `bg` layer. */
  beneath?: ReactNode;
  /** Crisp content above the glass, in the control's coordinates: the web kit's `fg` layer. */
  children?: ReactNode;
  disabled?: boolean;
  /**
   * The page behind the control, for a control that floats over it: it shows through the glass where
   * nothing of the control's own lies. Default none: the control's `surface`, as on the web.
   */
  backdrop?: GlassBackdropHandle | null;
  /** The room its TouchArea has around the control (`slop` there): the canvas keeps to the control's own box. */
  slop?: Slop;
};

/** A control's canvas: it fills the control's box, and the glass may reach past it (the canvas's own box). */
export function GlassCanvas({ canvas, beneath, children, disabled, backdrop = null, slop = NO_SLOP }: GlassCanvasProps) {
  // (Kept from the mount: a later frame comes from the loop, never from a render.)
  const [first] = useState(canvas.rest);
  const { attach, attachFlat, box } = canvas;
  const { left, top, width, height } = box;
  const place: ViewStyle = { position: 'absolute', left, top, width, height };
  return (
    <GlassFrameView
      ref={attach}
      frame={first}
      under={1}
      backdrop={backdrop}
      interactive
      disabled={disabled}
      // The touch is the TouchArea's around it; nothing inside is a target.
      pointerEvents="box-only"
      style={{ position: 'absolute', left: slop.x, right: slop.x, top: slop.y, bottom: slop.y }}>
      {/* The glass finds this one by itself: a backdrop among its own leading children. */}
      {NativeGlassBackdrop ? (
        <NativeGlassBackdrop collapsable={false} pointerEvents="none" style={place}>
          {beneath}
        </NativeGlassBackdrop>
      ) : (
        <View pointerEvents="none" style={place}>
          {beneath}
        </View>
      )}
      {NativeGlassView ? null : <View ref={attachFlat} pointerEvents="none" style={[styles.flat, flatStyle(first)]} />}
      {children}
    </GlassFrameView>
  );
}

/** Room around a control that still counts as a press on it, dp on each side. */
export type Slop = { x: number; y: number };
const NO_SLOP: Slop = { x: 0, y: 0 };
/** A finger has gone sideways once it has moved this far (dp), and further across than down. */
const SIDEWAYS = 3;

/** Where the finger is in the window (dp), and when (ms). */
export type Finger = { x: number; y: number; t: number };

export type TouchAreaProps = Omit<ViewProps, 'children' | 'pointerEvents'> & {
  /** `false`: touches pass it by. */
  enabled?: boolean;
  slop?: Slop;
  /** A finger came down, `local` dp from the control's left edge (exact while `slop.x` is 0). Return `false` and it is let be. */
  onDown: (at: Finger, local: number) => boolean | void;
  onMove: (at: Finger) => void;
  /** It lifted; or, `cancelled`, the page took it (a scroll, a system gesture). */
  onUp: (at: Finger, cancelled: boolean) => void;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/**
 * The web kit's pointer events with `touch-action: pan-y`, on the responder system: one finger at a
 * time (a second changes nothing), taken as it lands. A list around the control can still scroll:
 * the finger is the page's until it goes sideways, and from then on the control's alone.
 *
 * React Native lets a view shut out the native scroll only as it becomes the responder, so there are
 * two: the inner one takes the finger as it lands, the outer one takes it over as it goes sideways.
 */
export function TouchArea({ enabled = true, slop = NO_SLOP, onDown, onMove, onUp, children, style, ...rest }: TouchAreaProps) {
  const held = useRef<{ id: string; from: Finger; last: Finger; sure: boolean } | null>(null);
  const read = (touch: { pageX: number; pageY: number }, e: GestureResponderEvent): Finger => ({ x: touch.pageX, y: touch.pageY, t: e.nativeEvent.timestamp });
  const down = (e: GestureResponderEvent) => {
    if (held.current) return;
    const at = read(e.nativeEvent, e);
    if (onDown(at, e.nativeEvent.locationX) === false) return;
    held.current = { id: String(e.nativeEvent.identifier), from: at, last: at, sure: false };
  };
  const move = (e: GestureResponderEvent) => {
    const h = held.current;
    const touch = h ? touchOf(e, h.id) : undefined;
    if (!h || !touch) return;
    h.last = read(touch, e);
    onMove(h.last);
  };
  const lift = (e: GestureResponderEvent) => {
    const h = held.current;
    const touch = h ? touchOf(e, h.id, true) : undefined;
    // (Another finger lifted: the one that holds the control goes on.)
    if (!h || !touch) return;
    held.current = null;
    onUp(read(touch, e), false);
  };
  // Every finger is up, or the touch is gone: whatever is still held lets go.
  const end = (cancelled: boolean) => {
    const h = held.current;
    if (!h) return;
    held.current = null;
    onUp(h.last, cancelled);
  };
  return (
    <View
      {...rest}
      collapsable={false}
      onMoveShouldSetResponderCapture={(e) => {
        const h = held.current;
        const touch = h && !h.sure ? touchOf(e, h.id) : undefined;
        if (!h || !touch) return false;
        const dx = Math.abs(touch.pageX - h.from.x);
        return dx > SIDEWAYS && dx > Math.abs(touch.pageY - h.from.y);
      }}
      onResponderGrant={() => {
        if (held.current) held.current.sure = true;
        // (`true`: nothing native, a scroll view around it, takes the touch from here on.)
        return true;
      }}
      onResponderMove={move}
      onResponderEnd={lift}
      onResponderRelease={() => end(false)}
      onResponderTerminate={() => end(true)}
      onResponderTerminationRequest={() => false}
      style={style}>
      <View
        collapsable={false}
        onStartShouldSetResponder={() => enabled}
        onResponderGrant={down}
        onResponderMove={move}
        onResponderEnd={lift}
        onResponderRelease={() => end(false)}
        // (Taken over by the view around it: the same finger goes on there.)
        onResponderTerminate={() => {
          if (!held.current?.sure) end(true);
        }}
        style={{ position: 'absolute', left: -slop.x, right: -slop.x, top: -slop.y, bottom: -slop.y }}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flat: { position: 'absolute', boxShadow: '0 1px 2px rgba(0,0,0,0.14), 0 3px 8px rgba(0,0,0,0.12)' },
});
