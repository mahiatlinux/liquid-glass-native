// RangeSlider — a slider whose thumb is a lens of liquid glass. At rest the thumb is a white pill;
// held, it swells into a clear lens that bends the track it slides over, stretched by its speed.
//
//   <RangeSlider label="Volume" value={volume} onChange={setVolume} startIcon="volume" />
//   <RangeSlider value={weight} onChange={setWeight} min={0} max={50} step={2.5} color="#22C55E" showValue={false} accessibilityLabel="Weight" />
//
// The web kit takes the keyboard, the label and the screen reader's gestures from UI SDK; here the
// track is one view with the `adjustable` accessibility role, whose swipes step the value. Dropped,
// with no meaning on a phone: the keyboard focus ring and `name` (form submission). Without a
// `label` there is none (the web kit's default label is its demo's). As on the web, a touch that
// the page takes for a scroll leaves the value as it found it.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useRef, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import type { GlassBackdropHandle } from '../backdrop';
import { Track } from './draw';
import { Icon, type IconName } from './Icon';
import { PRESS, pressedLens, saturate, scaleOptics, sliderOptics, stepSpring, type LensState, type Spring } from './physics';
import { GlassCanvas, TouchArea, useGlassCanvas, type Finger, type Slop } from './runtime';
import { useControlTheme, useElementSize, useSyncedState, type Theme } from './shared';

/** One of the kit's icons, none, or a function given the icon's colour and size. */
export type RangeSliderIcon = IconName | 'none' | ((color: string, size: number) => ReactNode);

export type RangeSliderProps = {
  value?: number;
  onChange?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  /** The slider's name for a screen reader. Default: the label. */
  accessibilityLabel?: string;
  theme?: Theme;
  /** Colour of the filled part of the track. Defaults to the kit's blue. */
  color?: string;
  /** What the slider sits on: it shows through the clear lens around the track. Default: the page's surface. */
  surface?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  startIcon?: RangeSliderIcon;
  endIcon?: RangeSliderIcon;
  showValue?: boolean;
  /** At rest: 1 (default) = a flat white pill, 0 = clear glass. Held, it is always clear glass. */
  restFrost?: number;
  /** Size of the lens while held: 1 (default) is the full lens, down to 0.57, where it is no taller than the thumb at rest. Its optics shrink with it. */
  lensScale?: number;
  refraction?: number;
  dispersion?: number;
  rimIntensity?: number;
  magnification?: number;
  motionStretch?: number;
  motionSmoothing?: number;
  pressSpeed?: number;
  pressBounce?: number;
  /** The page behind a slider that floats over it. Default none: `surface`. */
  backdrop?: GlassBackdropHandle | null;
  labelStyle?: StyleProp<TextStyle>;
  style?: StyleProp<ViewStyle>;
};

// The hero slider's design units (params.ts / engine.ts).
const TRACK = 32;
const LENS = { w: 245, h: 120 };
const REST = { w: 132, h: 68 };
const PRESS_LEAD = 22;
/** The smallest `lensScale`: a held lens as tall as the thumb at rest. Above 1 it would leave the canvas. */
const MIN_LENS = REST.h / LENS.h;
const MARGIN = { x: 80, top: 80, bottom: 220 };
const trackHeights = { sm: 8, md: 12, lg: 18, xl: 26 };
/** A press this far above or below the thumb's row is one on it. (None at the sides: where a press lands along the track matters.) */
const SLOP: Slop = { x: 0, y: 6 };
/** The web's neutral-500: icons and the value. */
const MUTED = '#737373';

export function RangeSlider({
  value = 50,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  label,
  accessibilityLabel,
  theme,
  color,
  surface,
  size = 'md',
  startIcon = 'none',
  endIcon = 'none',
  showValue = true,
  restFrost = 1,
  lensScale = 1,
  refraction = 37,
  dispersion = 0.12,
  rimIntensity = 0.55,
  magnification = 0,
  motionStretch = 3,
  motionSmoothing = 30,
  pressSpeed = PRESS.omega,
  pressBounce = 1 - PRESS.zeta,
  backdrop,
  labelStyle,
  style,
}: RangeSliderProps) {
  const [current, setCurrent] = useSyncedState(value, onChange);
  const [onLayout, { width: areaW }] = useElementSize();
  const look = useControlTheme(theme, surface);

  const unit = trackHeights[size] / TRACK;
  const length = Math.max(areaW / unit, 1);
  const areaH = REST.h * unit + 8;
  const fraction = max > min ? saturate((current - min) / (max - min)) : 0;

  const sim = useRef({ value: { x: fraction, v: 0 } as Spring, press: { x: 0, v: 0 } as Spring, stretch: 0, pressed: false });
  // `before`: the value the press found, put back if the page takes the touch for a scroll before it has moved the thumb.
  const drag = useRef<{ startX: number; startFraction: number; before: number; moved: boolean } | null>(null);
  // Where the fill ends, as a share of the track: written on every frame, with the thumb.
  const [filled] = useState(() => new Animated.Value(fraction, { useNativeDriver: true }));
  const scale = Math.min(1, Math.max(MIN_LENS, lensScale)) || 1;
  const full = { ...sliderOptics, refraction, dispersion, rimIntensity, magnification };
  // At 1 nothing is scaled: the lens and its optics are the ones the slider has always had.
  const optics = scale === 1 ? full : scaleOptics(full, scale);
  const held = scale === 1 ? LENS : { w: LENS.w * scale, h: LENS.h * scale };

  const glassCenter = (at: number, press: number) => {
    const lens = pressedLens(press, REST, held, restFrost, optics);
    const pc = saturate(press);
    const inset = lens.hx * (1 - 0.44 * pc);
    return { lens, x: Math.min(length - inset, Math.max(inset, at * length - PRESS_LEAD * scale * pc)) };
  };
  const lensAt = (at: number, press: number, stretch: number): LensState => {
    const { lens, x } = glassCenter(at, press);
    return {
      ...lens,
      x: MARGIN.x + x,
      y: MARGIN.top,
      stretchX: 1 + Math.abs(stretch),
      stretchY: 1 - Math.abs(stretch) * 0.45,
      shiftX: stretch * -60,
      // The resting thumb is a white pill in both themes; it turns to glass only while held.
      frostCenter: '#ffffff',
      frostEdge: '#e9ebef',
      // (Nothing is drawn until the track has its width.)
      visible: areaW > 0,
    };
  };

  const canvas = useGlassCanvas({
    left: -MARGIN.x * unit,
    top: areaH / 2 - MARGIN.top * unit,
    width: areaW + MARGIN.x * 2 * unit,
    height: (MARGIN.top + MARGIN.bottom) * unit,
    unit,
    tokens: look.tokens,
    surface: look.surface,
    rest: lensAt(fraction, 0, 0),
    step(dt, reduced) {
      const s = sim.current;
      const pressTarget = s.pressed ? 1 : 0;
      if (reduced) {
        s.value = { x: fraction, v: 0 };
        s.press = { x: pressTarget, v: 0 };
        s.stretch = 0;
        return false;
      }
      const moving = stepSpring(s.value, fraction, Math.max(motionSmoothing, 0.01), 1, dt);
      // Velocity-driven squash & stretch
      const speed = s.value.v * length;
      const stretch = Math.max(-0.04, Math.min(0.04, speed * 3e-5 * motionStretch));
      s.stretch += (stretch - s.stretch) * Math.min(1, dt * 18);
      const zeta = Math.min(1, Math.max(0.05, 1 - pressBounce));
      const pressing = stepSpring(s.press, pressTarget, Math.max(pressSpeed, 0.01), zeta, dt);
      return moving || pressing || Math.abs(s.stretch) > 1e-4;
    },
    draw() {
      const s = sim.current;
      filled.setValue(s.value.x);
      return lensAt(s.value.x, s.press.x, s.stretch);
    },
  });

  const snap = (raw: number) => Math.min(max, Math.max(min, Math.round(raw / step) * step));
  const setFraction = (f: number) => {
    const next = snap(min + saturate(f) * (max - min));
    if (next !== current) setCurrent(next);
  };

  const onDown = (at: Finger, x: number) => {
    if (areaW <= 0) return false;
    const s = sim.current;
    s.pressed = true;
    const { lens, x: gx } = glassCenter(s.value.x, s.press.x);
    let start = fraction;
    // Touched the track rather than the glass: jump there, then drag relative to it.
    if (Math.abs(x / unit - gx) > lens.hx + 8) {
      start = x / areaW;
      setFraction(start);
    }
    drag.current = { startX: at.x, startFraction: start, before: current, moved: false };
    canvas.invalidate();
    return true;
  };
  const onMove = (at: Finger) => {
    const d = drag.current;
    if (!d) return;
    const dx = at.x - d.startX;
    if (Math.abs(dx) > 3) d.moved = true;
    setFraction(d.startFraction + dx / areaW);
  };
  const onUp = (_at: Finger, cancelled: boolean) => {
    const d = drag.current;
    // A touch the page took for a scroll leaves the value as it found it.
    if (d && cancelled && !d.moved) setCurrent(d.before);
    drag.current = null;
    sim.current.pressed = false;
    canvas.invalidate();
  };

  const iconSize = Math.max(14, trackHeights[size] + 4);
  const glyph = (icon: RangeSliderIcon) => (icon === 'none' ? null : typeof icon === 'function' ? icon(MUTED, iconSize) : <Icon name={icon} size={iconSize} color={MUTED} />);
  return (
    <View style={[styles.field, style]}>
      {label || showValue ? (
        <View style={styles.head}>
          <Text style={[styles.label, { color: look.name === 'dark' ? '#ffffff' : '#171717' }, labelStyle]}>{label}</Text>
          {showValue ? <Text style={styles.value}>{Math.round(current)}</Text> : null}
        </View>
      ) : null}
      <View style={styles.row}>
        {glyph(startIcon)}
        <TouchArea
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={accessibilityLabel ?? label}
          // (A screen reader reads whole numbers: a value with a fraction is given as text.)
          accessibilityValue={Number.isInteger(current) && Number.isInteger(min) && Number.isInteger(max) ? { min, max, now: current } : { text: String(+current.toFixed(4)) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => {
            const by = e.nativeEvent.actionName === 'increment' ? 1 : e.nativeEvent.actionName === 'decrement' ? -1 : 0;
            // (A swipe is worth a twentieth of the way, or one step where that is more.)
            if (by) setCurrent(snap(current + by * Math.max(step, (max - min) / 20)));
          }}
          slop={SLOP}
          onDown={onDown}
          onMove={onMove}
          onUp={onUp}
          onLayout={onLayout}
          style={[styles.area, { height: areaH }]}>
          <GlassCanvas
            canvas={canvas}
            backdrop={backdrop}
            slop={SLOP}
            beneath={
              <Track
                x={MARGIN.x * unit}
                y={MARGIN.top * unit}
                length={areaW}
                height={TRACK * unit}
                fillEnd={filled.interpolate({ inputRange: [0, 1], outputRange: [MARGIN.x * unit, MARGIN.x * unit + areaW] })}
                track={look.tokens.track}
                accent={color ?? look.tokens.accent}
              />
            }
          />
        </TouchArea>
        {glyph(endIcon)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { width: '100%', maxWidth: 448, flexShrink: 1, flexDirection: 'column', gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  label: { fontSize: 13, fontWeight: '500' },
  value: { fontSize: 13, fontWeight: '500', color: MUTED, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  area: { flex: 1 },
});

export default RangeSlider;
