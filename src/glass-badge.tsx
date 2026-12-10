// GlassBadge — a small tinted glass drop with text flowing through it ("New ▪ New ▪ …").
// The text is drawn beneath the glass, so the rim bends the letters as they pass.
//
//   <View>
//     <Card />
//     <GlassBadge style={{ position: 'absolute', top: -8, right: -8 }}>New</GlassBadge>
//   </View>
//
// Colour: `color` (default blue) and `textColor`. Reduced motion: still, centred text.
// Where the lens does not run the same text flows through a flat pill.
//
// How it is built here: the web kit paints the tint and the text into the picture its lens
// bends. Here they are views of their own beneath the glass, in a backdrop of the badge's own
// that the glass reads (GlassFrameView's `under`), and the flow is one native loop.
// (The web kit also speeds the flow up while the pointer rests on the badge's parent: there is
// no hover on a phone. And it shows what sits behind the badge through the tint, softly blurred:
// this glass reads its own backdrop, so the page's surface colour shows through instead.)
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { useGlassTheme } from './backdrop';
import { resolveColor, rgbOf, type GlassFrame } from './engine';
import { GlassFrameView } from './glass-frame';
import { hasLens, NativeGlassBackdrop } from './native';

export type GlassBadgeProps = {
  children: string;
  /** The badge's colour. Default blue. */
  color?: string;
  /** The text's colour. Default white. */
  textColor?: string;
  /** Separator colour. Default: the text colour. */
  dotColor?: string;
  /** Loops per second. */
  speed?: number;
  /** Opacity of the tint over the backdrop (0–1). */
  tint?: number;
  /** The colour of the page the badge sits on. Default: the GlassProvider's surface. */
  surface?: string;
  /** Yours over the badge's own: 64 wide, 22 tall. */
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

const OPTION_UNITS = 80;
const OPTICS = (OPTION_UNITS * 1.35) / 120;
/** The space the flow leaves around each word (6 at either end), and the separator's size. */
const GAP = 6;
const DOT = 4;
/** Until the word is measured: room for it at its own width, and as many of it as the web kit's plain look has. */
const ROOM = 2000;
const COPIES = 4;

export function GlassBadge({ children, color = '#3291FF', textColor = '#ffffff', dotColor, speed = 0.4, tint = 0.82, surface, style, textStyle }: GlassBadgeProps) {
  const theme = useGlassTheme();
  const page = surface ?? theme.surface;
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  // One word with its space and its separator: the flow's period.
  const [period, setPeriod] = useState(0);
  const [still, setStill] = useState(false);
  const [flow] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (on) => {
        if (live) setStill(on);
      },
      () => {},
    );
    const watch = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => {
      live = false;
      watch.remove();
    };
  }, []);

  // The flow: one period in 1 / `speed` seconds, for ever, on the UI thread.
  useEffect(() => {
    if (!period || still || !(speed > 0)) return;
    flow.setValue(0);
    const run = Animated.loop(Animated.timing(flow, { toValue: 1, duration: 1000 / speed, easing: Easing.linear, useNativeDriver: true }));
    run.start();
    return () => run.stop();
  }, [flow, period, still, speed]);

  const w = size?.w ?? 0;
  const h = size?.h ?? 0;
  // The badge's lens, as the web kit's `lens()` gives it. It holds still: what moves is beneath it.
  const frame = useMemo<GlassFrame | null>(() => {
    if (w < 2 || h < 2) return null;
    const padX = 6;
    const padTop = 8;
    const padBottom = Math.round(h * 0.9 + 6);
    const ground = rgbOf(page);
    return {
      left: -padX,
      top: -padTop,
      width: w + 2 * padX,
      height: h + padTop + padBottom,
      unit: h / OPTION_UNITS,
      cx: padX + w / 2,
      cy: padTop + h / 2,
      hx: w / 2,
      hy: h / 2,
      radius: 999,
      bodyX: 0,
      bevel: OPTION_UNITS * 0.42,
      shadow: 0.1,
      shadowSoftness: 30 * OPTICS,
      shadowOffset: 12 * OPTICS,
      strength: 1,
      color: ground,
      surface: ground,
      edgeClear: 0,
      refraction: {
        refract: 22 * OPTICS,
        magnify: 0.1,
        dispersion: 0.12,
        blurCenter: 0,
        blurEdge: 2.2,
        frost: 0,
      },
      cursorLight: true,
      pointerLight: true,
      // What the rim of a clear badge mirrors: what is around it. A badge in its own
      // colour (`tint` above a clear button's 0.6) mirrors nothing.
      reflection: tint > 0.6 ? undefined : { height: h },
    };
  }, [w, h, page, tint]);

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((was) => (was && was.w === width && was.h === height ? was : { w: width, h: height }));
  };
  const measure = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    setPeriod((was) => (Math.abs(was - width) < 0.01 ? was : width));
  };

  // The tint over what is behind: the badge's colour, as opaque as `tint`.
  const rgba = resolveColor(color);
  const paint = `rgba(${Math.round(rgba[0] * 255)},${Math.round(rgba[1] * 255)},${Math.round(rgba[2] * 255)},${Math.max(0, Math.min(1, tint)) * rgba[3]})`;
  const type: StyleProp<TextStyle> = [styles.text, { color: textColor }, textStyle];
  // Enough words to fill the badge while one period of them leaves at its start.
  const copies = period && w ? Math.ceil(w / period) + 1 : COPIES;
  const inside = (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, styles.fill, { backgroundColor: paint }]}>
      {still ? (
        <View style={[StyleSheet.absoluteFill, styles.centre]}>
          <Text numberOfLines={1} style={type}>
            {children}
          </Text>
        </View>
      ) : (
        // (The text's middle lies half a px under the badge's, as the web kit draws it.)
        <Animated.View style={[styles.flow, { width: period ? copies * period : ROOM, transform: [{ translateX: flow.interpolate({ inputRange: [0, 1], outputRange: [0, -period] }) }, { translateY: 0.5 }] }]}>
          {Array.from({ length: copies }, (_, i) => (
            <View key={i} style={styles.word} onLayout={i === 0 ? measure : undefined}>
              {/* The separator lies on the line between two words. */}
              <View style={[styles.dot, { backgroundColor: dotColor ?? textColor }]} />
              <Text numberOfLines={1} style={[type, styles.spaced]}>
                {children}
              </Text>
            </View>
          ))}
        </Animated.View>
      )}
    </View>
  );

  // Without the lens: the flat pill, and the same flow through it.
  if (!NativeGlassBackdrop || !hasLens) {
    return (
      <View accessible accessibilityRole="text" accessibilityLabel={children} pointerEvents="none" onLayout={onLayout} style={[styles.host, style]}>
        {inside}
      </View>
    );
  }
  const Backdrop = NativeGlassBackdrop;
  return (
    // A badge is not pressed: touches go on to what it sits on.
    <GlassFrameView frame={frame} under={1} pointerEvents="none" accessible accessibilityRole="text" accessibilityLabel={children} onLayout={onLayout} style={[styles.host, style]}>
      {/* Beneath the glass, and what it bends: the tint and the text. */}
      <Backdrop collapsable={false} style={StyleSheet.absoluteFill}>
        {inside}
      </Backdrop>
    </GlassFrameView>
  );
}

const styles = StyleSheet.create({
  host: { width: 64, height: 22 },
  fill: { borderRadius: 999, overflow: 'hidden' },
  centre: { alignItems: 'center', justifyContent: 'center' },
  flow: { position: 'absolute', left: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center' },
  word: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
  dot: { width: DOT, height: DOT, marginHorizontal: -DOT / 2 },
  text: { fontSize: 12, fontWeight: '600', letterSpacing: -0.12, includeFontPadding: false },
  spaced: { paddingHorizontal: GAP },
});

export default GlassBadge;
