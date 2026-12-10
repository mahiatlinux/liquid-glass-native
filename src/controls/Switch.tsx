// Switch — an on/off switch whose knob is a lens of liquid glass. At rest the knob is a white
// pill; pressed, or on its way across the track, it swells into a clear lens that bends the
// track beneath it. Tap it, drag the knob, or flick it.
//
//   <Switch checked={on} onChange={setOn} label="Notifications" description="Push and email" />
//   <Switch checked={on} onChange={setOn} color="#22C55E" accessibilityLabel="Sound" />      // bare, green
//
// The web kit takes the switch's role and keyboard from UI SDK; here the control is a view with
// the `switch` accessibility role, and its label toggles it as a <label> does. Dropped, with no
// meaning on a phone: the keyboard focus ring and `name` (form submission). Without a `label` it is
// the switch alone (the web kit's default label is its demo's). The web's switch keeps every touch;
// here a finger that goes up or down scrolls the list the switch is in, and toggles nothing.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import type { GlassBackdropHandle } from '../backdrop';
import { Track } from './draw';
import { PRESS, pressedLens, saturate, scaleOptics, sliderOptics, stepSpring, type LensState, type Spring } from './physics';
import { GlassCanvas, TouchArea, useGlassCanvas, type Finger } from './runtime';
import { useControlTheme, useSyncedState, type Theme } from './shared';

export type SwitchProps = {
  checked?: boolean;
  onChange?: (checked: boolean) => void;
  /** Written beside the switch; a press on it toggles too. */
  label?: string;
  description?: string;
  /** The switch's name for a screen reader. Default: the label. */
  accessibilityLabel?: string;
  theme?: Theme;
  /** Colour of the track while on. Defaults to the kit's blue. */
  color?: string;
  /** What the switch sits on: it shows through the clear knob around the track. Default: the page's surface. */
  surface?: string;
  size?: 'sm' | 'md' | 'lg';
  labelSide?: 'left' | 'right';
  disabled?: boolean;
  /** Pressed lens size relative to the resting knob. */
  lensScale?: number;
  refraction?: number;
  knobBounce?: number;
  /** The page behind a switch that floats over it. Default none: `surface`. */
  backdrop?: GlassBackdropHandle | null;
  labelStyle?: StyleProp<TextStyle>;
  style?: StyleProp<ViewStyle>;
};

// Design units: a 60-unit-tall track with a 51-unit frosted knob (iOS proportions).
const TRACK = { w: 137, h: 60 };
const KNOB = { w: 81, h: 51 };
const PAD = (TRACK.h - KNOB.h) / 2;
const MARGIN = { x: 60, top: 50, bottom: 130 };
const heights = { sm: 22, md: 28, lg: 36 };
/** A flick: let go while the knob still moves at least `speed` px per ms (over the last `window` ms), and it goes the way it was flicked. */
const FLICK = { speed: 0.11, window: 80 };
/** A press this close to the switch is one on it. */
const SLOP = { x: 8, y: 10 };

export function Switch({
  checked = false,
  onChange,
  label,
  description,
  accessibilityLabel,
  theme,
  color,
  surface,
  size = 'md',
  labelSide = 'right',
  disabled = false,
  lensScale = 1.55,
  refraction = 26,
  knobBounce = 0.3,
  backdrop,
  labelStyle,
  style,
}: SwitchProps) {
  const [on, setOn] = useSyncedState(checked, onChange);
  const look = useControlTheme(theme, surface);
  const unit = heights[size] / TRACK.h;
  const w = TRACK.w * unit;
  const h = TRACK.h * unit;
  const travel = TRACK.w - KNOB.w - PAD * 2;

  const sim = useRef({
    pos: { x: on ? 1 : 0, v: 0 } as Spring,
    press: { x: 0, v: 0 } as Spring,
    pressed: false,
    dragPos: null as number | null,
  });
  // Where the finger has been lately: a flick toggles whatever the knob's place.
  const drag = useRef<{ startX: number; startPos: number; moved: boolean; trail: { x: number; t: number }[] } | null>(null);
  // How much of the track is in the `on` colour: written on every frame, with the knob.
  const [fill] = useState(() => new Animated.Value(on ? 1 : 0, { useNativeDriver: true }));

  /** The knob as a lens, `pos` of the way across (0–1) and `press` of the way to the clear lens. */
  const lensAt = (pos: number, press: number): LensState => {
    const k = (KNOB.h * lensScale) / 120;
    const o = { ...scaleOptics(sliderOptics, k), refraction, cornerRadius: 999 };
    const lens = pressedLens(press, KNOB, { w: KNOB.w * lensScale, h: KNOB.h * lensScale }, 1, o);
    return {
      ...lens,
      x: MARGIN.x + PAD + KNOB.w / 2 + pos * travel,
      y: MARGIN.top + TRACK.h / 2,
      stretchX: 1,
      stretchY: 1,
      shiftX: 0,
      // The resting knob stays a white pill in both themes.
      frostCenter: '#ffffff',
      frostEdge: '#e9ebef',
    };
  };

  const canvas = useGlassCanvas({
    left: -MARGIN.x * unit,
    top: -MARGIN.top * unit,
    width: (TRACK.w + MARGIN.x * 2) * unit,
    height: (TRACK.h + MARGIN.top + MARGIN.bottom) * unit,
    unit,
    tokens: look.tokens,
    surface: look.surface,
    rest: lensAt(on ? 1 : 0, 0),
    step(dt, reduced) {
      const s = sim.current;
      const target = s.dragPos ?? (on ? 1 : 0);
      if (reduced) {
        s.pos = { x: target, v: 0 };
        s.press = { x: s.pressed ? 1 : 0, v: 0 };
        return false;
      }
      // The knob swells into the clear lens while it crosses the track, then settles.
      const travelling = s.dragPos === null && Math.abs(s.pos.x - target) > 0.08;
      const a = s.dragPos !== null ? stepSpring(s.pos, target, 40, 1, dt) : stepSpring(s.pos, target, 15, 1 - knobBounce, dt);
      const b = stepSpring(s.press, s.pressed || travelling ? 1 : 0, PRESS.omega, PRESS.zeta, dt);
      return a || b;
    },
    draw() {
      const s = sim.current;
      fill.setValue(saturate(s.pos.x));
      return lensAt(s.pos.x, s.press.x);
    },
  });

  const onDown = (at: Finger) => {
    sim.current.pressed = true;
    drag.current = { startX: at.x, startPos: on ? 1 : 0, moved: false, trail: [{ x: at.x, t: at.t }] };
    canvas.invalidate();
  };
  const onMove = (at: Finger) => {
    const d = drag.current;
    if (!d) return;
    d.trail.push({ x: at.x, t: at.t });
    while (d.trail.length > 2 && at.t - d.trail[0].t > FLICK.window) d.trail.shift();
    const dx = at.x - d.startX;
    if (!d.moved && Math.abs(dx) < 3) return;
    d.moved = true;
    sim.current.dragPos = saturate(d.startPos + dx / (travel * unit));
    canvas.invalidate();
  };
  const onUp = (at: Finger, cancelled: boolean) => {
    const d = drag.current;
    drag.current = null;
    const s = sim.current;
    s.pressed = false;
    canvas.invalidate();
    if (!d) return;
    // Taken by the page (a scroll, a system gesture): nothing is toggled.
    if (cancelled) {
      s.dragPos = null;
      return;
    }
    const first = d.trail[0];
    const span = at.t - first.t;
    const speed = span > 0 && span <= FLICK.window * 2 ? (at.x - first.x) / span : 0;
    const next = !d.moved ? !on : Math.abs(speed) >= FLICK.speed ? speed > 0 : (s.dragPos ?? 0) > 0.5;
    s.dragPos = null;
    setOn(next);
  };

  const control = (
    <TouchArea
      accessible
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={description}
      accessibilityState={{ checked: on, disabled }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate' && !disabled) setOn(!on);
      }}
      enabled={!disabled}
      slop={SLOP}
      onDown={onDown}
      onMove={onMove}
      onUp={onUp}
      style={[{ width: w, height: h, flexShrink: 0 }, disabled ? styles.off : null]}>
      <GlassCanvas
        canvas={canvas}
        disabled={disabled}
        backdrop={backdrop}
        slop={SLOP}
        beneath={
          <Track
            x={MARGIN.x * unit}
            y={(MARGIN.top + TRACK.h / 2) * unit}
            length={w}
            height={h}
            fillEnd={(MARGIN.x + TRACK.w) * unit}
            track={look.tokens.track}
            accent={color ?? look.tokens.accent}
            fillOpacity={fill}
          />
        }
      />
    </TouchArea>
  );

  if (!label) return <View style={[styles.bare, style]}>{control}</View>;

  return (
    <View style={[styles.row, labelSide === 'left' ? styles.reverse : null, style]}>
      {control}
      {/* As a <label> does: a press on the words toggles the switch. */}
      <Pressable accessible={false} disabled={disabled} onPress={() => setOn(!on)} style={styles.words}>
        <Text style={[styles.label, { color: look.name === 'dark' ? '#ffffff' : '#171717' }, labelStyle]}>{label}</Text>
        {description ? <Text style={styles.description}>{description}</Text> : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bare: { flexDirection: 'row' },
  row: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 12 },
  reverse: { flexDirection: 'row-reverse' },
  off: { opacity: 0.4 },
  words: { flexDirection: 'column', flexShrink: 1 },
  label: { fontSize: 13, fontWeight: '500' },
  description: { fontSize: 12, color: '#737373' },
});

export default Switch;
