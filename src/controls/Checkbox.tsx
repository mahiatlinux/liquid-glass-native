// Checkbox — a cap of clear glass over a recessed box. Checked, the box fills with the accent
// colour and a check draws itself in beneath the glass, which bends both; pressed, the cap swells.
//
//   <Checkbox checked={on} onChange={setOn} label="Remember this device" />
//   <Checkbox checked={on} onChange={setOn} shape="circle" color="#22C55E" accessibilityLabel="Done" />
//
// The web kit takes the checkbox's role and keyboard from UI SDK; here the control is a view with
// the `checkbox` accessibility role, and its label toggles it as a <label> does. Dropped, with no
// meaning on a phone: the keyboard focus ring and `name` (form submission). Without a `label` it is
// the box alone (the web kit's default label is its demo's). What the web paints beneath the glass
// on a canvas is views here, so `useGlassCap` takes the mark as a node and not as a drawing.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import type { GlassBackdropHandle } from '../backdrop';
import { DrawnStroke, RoundRect } from './draw';
import { PRESS, pressedLens, saturate, scaleOptics, sliderOptics, stepSpring, type LensState, type Spring } from './physics';
import { GlassCanvas, TouchArea, useGlassCanvas, type Finger, type GlassCanvasHandle, type Slop } from './runtime';
import { useControlTheme, useSyncedState, type Theme } from './shared';

export type CheckboxProps = {
  checked?: boolean;
  onChange?: (checked: boolean) => void;
  /** Written beside the box; a press on it toggles too. */
  label?: string;
  description?: string;
  /** The checkbox's name for a screen reader. Default: the label. */
  accessibilityLabel?: string;
  theme?: Theme;
  /** Colour of the box while checked. Defaults to the kit's blue. */
  color?: string;
  /** Colour of the check. Default white. */
  markColor?: string;
  /** What the checkbox sits on: it shows through the glass around the box. Default: the page's surface. */
  surface?: string;
  shape?: 'rounded' | 'circle';
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  /** Lens swell while pressed. */
  swell?: number;
  /** The page behind a checkbox that floats over it. Default none: `surface`. */
  backdrop?: GlassBackdropHandle | null;
  labelStyle?: StyleProp<TextStyle>;
  style?: StyleProp<ViewStyle>;
};

const boxSizes = { sm: 18, md: 22, lg: 28 };
// A 100-unit glass cap over a recessed box.
const BOX = 100;
const MARGIN = { x: 40, top: 40, bottom: 120 };
// The cap overhangs the box and bends it at rest too, so the glass always reads as glass.
const CAP = 1.2;
const REST_BEND = 0.55;
/** A press this close to the box is one on it. */
const SLOP: Slop = { x: 10, y: 10 };
/** A finger that has slid this far (dp) from where it landed has left the box: let go there, it toggles nothing. */
const LEAVE = 28;

/** For a control that is a glass cap over a recessed box whose mark lies beneath it (the web kit shares it with its RadioGroup). */
export function useGlassCap({
  box,
  radius,
  on,
  pressed,
  swell,
  color,
  theme,
  surface,
  mark,
}: {
  box: number;
  /** In units of a box 100 wide. */
  radius: number;
  on: boolean;
  pressed: () => boolean;
  swell: number;
  color?: string;
  theme?: Theme;
  surface?: string;
  /** The mark, in the box's own coordinates (dp from its top-left). `progress`: 0–1 as the fill arrives. */
  mark: (progress: Animated.Value, box: number) => ReactNode;
}): { canvas: GlassCanvasHandle; beneath: ReactNode } {
  const unit = box / BOX;
  const look = useControlTheme(theme, surface);
  const sim = useRef({ fill: { x: on ? 1 : 0, v: 0 } as Spring, press: { x: 0, v: 0 } as Spring });
  // Written on every frame, with the cap: how far the fill has arrived.
  const [fill] = useState(() => new Animated.Value(on ? 1 : 0, { useNativeDriver: true }));

  const lensAt = (press: number): LensState => {
    const scaled = scaleOptics(sliderOptics, (BOX * CAP * swell) / 120);
    const o = { ...scaled, restRefraction: scaled.refraction * REST_BEND, cornerRadius: radius * CAP * swell };
    const lens = pressedLens(press, { w: BOX * CAP, h: BOX * CAP }, { w: BOX * CAP * swell, h: BOX * CAP * swell }, 0, o);
    return { ...lens, radius: radius * (lens.hy / (BOX / 2)), x: MARGIN.x + BOX / 2, y: MARGIN.top + BOX / 2, stretchX: 1, stretchY: 1, shiftX: 0 };
  };

  const canvas = useGlassCanvas({
    left: -MARGIN.x * unit,
    top: -MARGIN.top * unit,
    width: (BOX + MARGIN.x * 2) * unit,
    height: (BOX + MARGIN.top + MARGIN.bottom) * unit,
    unit,
    tokens: look.tokens,
    surface: look.surface,
    rest: lensAt(0),
    step(dt, reduced) {
      const s = sim.current;
      if (reduced) {
        s.fill = { x: on ? 1 : 0, v: 0 };
        s.press = { x: pressed() ? 1 : 0, v: 0 };
        return false;
      }
      const a = stepSpring(s.fill, on ? 1 : 0, 18, 1, dt);
      const b = stepSpring(s.press, pressed() ? 1 : 0, PRESS.omega, PRESS.zeta, dt);
      return a || b;
    },
    draw() {
      const s = sim.current;
      fill.setValue(saturate(s.fill.x));
      return lensAt(s.press.x);
    },
  });

  const r = (radius / BOX) * box;
  const x = MARGIN.x * unit;
  const y = MARGIN.top * unit;
  return {
    canvas,
    // Recessed box, accent fill, then the mark — all beneath the glass.
    beneath: (
      <>
        <RoundRect x={x} y={y} w={box} h={box} r={r} color={look.tokens.well} />
        <RoundRect x={x} y={y} w={box} h={box} r={r} color={color ?? look.tokens.accent} opacity={fill} />
        <View style={{ position: 'absolute', left: x, top: y, width: box, height: box }}>{mark(fill, box)}</View>
      </>
    ),
  };
}

/** The check's corners, from the box's centre, as shares of the box. */
const CHECK = [
  [-0.27, 0.02],
  [-0.08, 0.2],
  [0.29, -0.2],
];

export function Checkbox({
  checked = true,
  onChange,
  label,
  description,
  accessibilityLabel,
  theme,
  color,
  markColor = '#ffffff',
  surface,
  shape = 'rounded',
  size = 'md',
  disabled = false,
  swell = 1.18,
  backdrop,
  labelStyle,
  style,
}: CheckboxProps) {
  const [on, setOn] = useSyncedState(checked, onChange);
  const look = useControlTheme(theme, surface);
  const box = boxSizes[size];
  const pressedRef = useRef(false);
  const from = useRef<Finger | null>(null);
  const { canvas, beneath } = useGlassCap({
    box,
    radius: shape === 'circle' ? BOX / 2 : 30,
    on,
    pressed: () => pressedRef.current,
    swell,
    color,
    theme,
    surface,
    // The check stroke draws itself in as the fill arrives.
    mark: (progress, b) => (
      <Animated.View
        needsOffscreenAlphaCompositing
        style={[StyleSheet.absoluteFill, { opacity: progress.interpolate({ inputRange: [0, 0.02, 0.0201, 1], outputRange: [0, 0, 0.0201, 1] }) }]}>
        <DrawnStroke points={CHECK.map(([px, py]) => [b / 2 + px * b, b / 2 + py * b] as const)} width={b * 0.13} color={markColor} progress={progress} />
      </Animated.View>
    ),
  });

  const press = (held: boolean) => {
    if (pressedRef.current === held) return;
    pressedRef.current = held;
    canvas.invalidate();
  };
  const inside = (at: Finger) => !!from.current && Math.hypot(at.x - from.current.x, at.y - from.current.y) < LEAVE;

  const control = (
    <TouchArea
      accessible
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={description}
      accessibilityState={{ checked: on, disabled }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate' && !disabled) setOn(!on);
      }}
      enabled={!disabled}
      slop={SLOP}
      onDown={(at) => {
        from.current = at;
        press(true);
      }}
      onMove={(at) => press(inside(at))}
      onUp={(at, cancelled) => {
        const taps = !cancelled && inside(at);
        from.current = null;
        press(false);
        if (taps) setOn(!on);
      }}
      style={[{ width: box, height: box, flexShrink: 0 }, disabled ? styles.off : null]}>
      <GlassCanvas canvas={canvas} beneath={beneath} disabled={disabled} backdrop={backdrop} slop={SLOP} />
    </TouchArea>
  );

  if (!label) return <View style={[styles.bare, style]}>{control}</View>;

  return (
    <View style={[styles.row, style]}>
      {control}
      {/* As a <label> does: a press on the words toggles the checkbox. */}
      <Pressable accessible={false} disabled={disabled} onPress={() => setOn(!on)} style={[styles.words, { minHeight: box }]}>
        <Text style={[styles.label, { color: look.name === 'dark' ? '#ffffff' : '#171717' }, labelStyle]}>{label}</Text>
        {description ? <Text style={styles.description}>{description}</Text> : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bare: { flexDirection: 'row' },
  row: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  off: { opacity: 0.4 },
  words: { flexDirection: 'column', justifyContent: 'center', flexShrink: 1 },
  label: { fontSize: 13, lineHeight: 20, fontWeight: '500' },
  description: { fontSize: 12, color: '#737373' },
});

export default Checkbox;
