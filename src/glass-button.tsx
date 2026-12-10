// GlassButton — a button made of liquid glass. It swells under the finger and grows when pressed.
// A finger that holds it and drags away pulls it after itself, stretched like gel (`pull={false}`
// keeps it in its place).
//
//   <GlassButton icon={<ArrowRight />} onPress={start}>Get started</GlassButton>      // clear glass
//   <GlassButton material="tinted" color="#2563EB" onPress={save}>Save</GlassButton>
//
// Clear glass bends the page behind it. Tinted glass is painted in `color`. A label or an icon
// that changes (Save → Saved) comes in letter by letter: that is GlassSwap of glass-layer.tsx.
// Return a Promise from `onPress` and the button stays pending (no second press) until it settles.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, type GestureResponderEvent, type PressableProps, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import type { GlassBackdropHandle } from './backdrop';
import { useGlassTheme } from './backdrop';
import type { GlassTempo } from './engine';
import { GlassLayer, GlassSwap, glassLook, type GlassMaterial, type GlassOptics } from './glass-layer';

export type GlassButtonSize = 'sm' | 'md' | 'lg' | 'xl';

export type GlassButtonProps = Omit<PressableProps, 'children' | 'style' | 'onPress'> & {
  children?: ReactNode;
  /** Glass look. Default `clear`. */
  material?: GlassMaterial;
  /** Tinted glass: its colour. */
  color?: string;
  /** The label's colour. Default: what reads on the glass (dark on light glass, white on dark). */
  textColor?: string;
  size?: GlassButtonSize;
  /** An icon element, or a function given the label's colour and the icon's size. */
  icon?: ReactNode | ((color: string, size: number) => ReactNode);
  iconPosition?: 'start' | 'end';
  /** Clear glass: how much tint covers the backdrop (0–1). */
  tint?: number;
  /** Hold and drag: the button follows the finger a little way, stretches along the pull and swings back when let go. Default `true`. */
  pull?: boolean;
  /** Corner radius. Left out, the button is a pill. */
  radius?: number;
  /** `quick`: a label or an icon that changes comes in over 250 ms instead of about 400. Default: the page's tempo. */
  tempo?: GlassTempo;
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  /** Return a Promise and the button is pending until it settles. */
  onPress?: (event: GestureResponderEvent) => void | Promise<unknown>;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export const BUTTON_SIZES: Record<GlassButtonSize, { height: number; gap: number; pad: number; text: number; icon: number }> = {
  sm: { height: 32, gap: 6, pad: 16, text: 13, icon: 14 },
  md: { height: 40, gap: 8, pad: 20, text: 14, icon: 16 },
  lg: { height: 48, gap: 8, pad: 24, text: 15, icon: 18 },
  xl: { height: 64, gap: 10, pad: 32, text: 18, icon: 20 },
};

export function GlassButton({
  children,
  material = 'clear',
  color,
  textColor,
  size = 'md',
  icon,
  iconPosition = 'end',
  tint,
  pull = true,
  radius,
  tempo,
  optics,
  backdrop,
  onPress,
  disabled,
  style,
  textStyle,
  ...rest
}: GlassButtonProps) {
  const theme = useGlassTheme();
  const [pending, setPending] = useState(false);
  const s = BUTTON_SIZES[size];
  const off = !!disabled || pending;
  // Text follows the glass's own tone, so it reads on any backdrop.
  const tone = glassLook(material, theme.surface, color, tint ?? 0.6, optics).tone;
  const ink = textColor ?? (tone === 'light' ? '#171717' : '#ffffff');
  const mark = typeof icon === 'function' ? icon(ink, s.icon) : icon;
  const label: StyleProp<TextStyle> = [{ color: ink, fontSize: s.text, fontWeight: '600' }, textStyle];
  const press = (event: GestureResponderEvent) => {
    const result = onPress?.(event);
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      setPending(true);
      (result as Promise<unknown>).then(
        () => setPending(false),
        () => setPending(false),
      );
    }
  };
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: off, busy: pending }} disabled={off} onPress={press} {...rest} style={[styles.outer, !!disabled && styles.off, style]}>
      <GlassLayer
        material={material}
        color={color}
        tint={tint}
        pull={pull}
        radius={radius}
        optics={optics}
        backdrop={backdrop}
        interactive={!off}
        style={[styles.glass, { height: s.height, paddingHorizontal: s.pad, gap: s.gap }]}>
        {/* A label or an icon that changes comes in anew, as in every glass button (GlassSwap). */}
        {mark && iconPosition === 'start' ? <GlassSwap tempo={tempo}>{mark}</GlassSwap> : null}
        <GlassSwap style={label} tempo={tempo}>
          {children}
        </GlassSwap>
        {mark && iconPosition === 'end' ? <GlassSwap tempo={tempo}>{mark}</GlassSwap> : null}
      </GlassLayer>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  outer: { alignSelf: 'flex-start' },
  off: { opacity: 0.4 },
  glass: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
});

export default GlassButton;
