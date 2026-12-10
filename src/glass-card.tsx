// GlassCard — a card made of liquid glass. Your content sits on it; its face frosts and tints
// whatever lies behind the card, so the text stays readable, and its rim pulls it towards the centre.
//
//   <GlassCard style={{ width: 256, padding: 20 }}>…</GlassCard>                  // frosted glass
//   <GlassCard live …>…</GlassCard>                                               // something moves behind it
//   <GlassCard blur={0} tint={0.3} …>…</GlassCard>                                // clearer glass
//   <GlassCard material="tinted" color="#0EA5E9" …>…</GlassCard>
//
// The glass takes the card's corners (28 unless you bring a `radius`) and stays still under the
// finger: a card holds content, it is not a button. Size and padding are yours, with `style`.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useMemo, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import type { GlassBackdropHandle } from './backdrop';
import { GlassLayer, type GlassMaterial, type GlassOptics } from './glass-layer';

export type GlassCardProps = Omit<ViewProps, 'pointerEvents'> & {
  children?: ReactNode;
  /** Glass look. Default `clear`: frosts and bends what is behind. `tinted` is painted in `color`. */
  material?: GlassMaterial;
  color?: string;
  /** Clear glass: how much tint covers the backdrop (0–1). Default: 0.85 of white on a light page, 0.62 of a dark grey on a dark one; yours applies to both. */
  tint?: number;
  /** Clear glass: how much the backdrop is frosted, like CSS `blur()` (default 3). `0` shows it sharp. */
  blur?: number;
  /** For content that moves behind the card: the rim's picture of the page is taken again as it moves. */
  live?: boolean;
  /** Corner radius (default 28). */
  radius?: number;
  /** `false`: no drop shadow under the card. */
  shadow?: boolean;
  /** Fine-tuning of the glass: tint colour, a rim line, frost mix, bend, light and shadow. Merged over the card's own. */
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  style?: StyleProp<ViewStyle>;
};

// The card's own glass: the rim pulls the backdrop towards the centre by 6.5% of the screen,
// fading as (1 − d / (0.7 × half))^12, so the bend stays close to the edge; then a 3 px frost over
// the bent picture, 1.5 times as saturated, under an 85% white tint (62% of rgb(40 40 40) on a dark
// page). Light glass draws no line at its edge. Dark glass has a white line at 45% just inside its
// rim, 0.95 px wide, and a 0.1 px black outline at 17% on its very edge (DARK, below). The dark
// tint, the frost and the saturation are those of Glisse's glass (github.com/0kzh/glisse, MIT).
// No colour split, no light. The drop shadow is a box shadow, two soft layers under the card.
export const CARD_OPTICS: GlassOptics = {
  bendMode: 'radial',
  borderColor: '#000000',
  borderAlpha: 0,
  borderWidth: 0.95,
  outlineColor: '#000000',
  outlineAlpha: 0,
  outlineWidth: 0.1,
  frostMix: 1,
  frostEdge: 1,
  saturation: 1.5,
  refraction: 1,
  bendDepth: 0.7,
  bendCurve: 12,
  dispersion: 0,
  magnify: 0,
  light: 0,
  shadow: 0,
};
export const CARD_SHADOW = '0 16.5px 36px rgba(0, 0, 0, 0.08), 0 26.4px 55.9px rgba(0, 0, 0, 0.08)';
export const CARD_TINT = 0.85;
/** Dark glass: its own tint colour and cover, a white line just inside the rim and a faint black outline on the very edge. */
export const CARD_DARK = { tintColor: '#282828', tint: 0.62, borderColor: '#ffffff', borderAlpha: 0.45, outlineColor: '#000000', outlineAlpha: 0.17 };
const BLUR = 3;

/** The card's optics with yours over them (for other glass that wears the card's look: a dialog, a popup's surface). */
export function cardOptics(optics?: GlassOptics, tint?: number): GlassOptics {
  return {
    ...CARD_OPTICS,
    ...optics,
    dark: {
      tintColor: CARD_DARK.tintColor,
      tint: tint ?? CARD_DARK.tint,
      borderColor: optics?.borderColor ?? CARD_DARK.borderColor,
      borderAlpha: optics?.borderAlpha ?? CARD_DARK.borderAlpha,
      outlineColor: optics?.outlineColor ?? CARD_DARK.outlineColor,
      outlineAlpha: optics?.outlineAlpha ?? CARD_DARK.outlineAlpha,
      ...optics?.dark,
    },
  };
}

export function GlassCard({ children, material = 'clear', color, tint, blur = BLUR, live = false, radius = 28, shadow = true, optics, backdrop, style, ...rest }: GlassCardProps) {
  // Yours over the card's own. Dark glass has its own tint, line and outline; a `tint`, a line or
  // outline colour, or a line or outline opacity of yours applies to it too.
  const glass = useMemo(() => cardOptics(optics, tint), [optics, tint]);
  return (
    <GlassLayer {...rest} material={material} color={color} tint={tint ?? CARD_TINT} blur={blur} live={live} swell={false} radius={radius} optics={glass} backdrop={backdrop} style={style}>
      {/* The drop shadow: an outer box shadow never paints inside its own box, so it lies around the glass. */}
      {shadow ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, boxShadow: CARD_SHADOW }]} /> : null}
      {children}
    </GlassLayer>
  );
}

export default GlassCard;
