// GlassTabs — a segmented control whose selection travels as a magnifying lens of liquid glass.
//
//   <GlassTabs options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]} value={view} onValueChange={setView} accessibilityLabel="View" />
//
// A tap sends the lens to the option. Held on another option, glass grows out of the press;
// dragged, the lens follows the finger and chooses the option it is let go over.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { useGlassTheme } from './backdrop';
import { GlassLens, type GlassLensBox } from './glass-lens';

export type GlassTabOption<T extends string> = {
  value: T;
  label?: ReactNode;
  /** An icon element, or a function given the option's colour and the icon's size. */
  icon?: ReactNode | ((color: string, size: number) => ReactNode);
  accessibilityLabel?: string;
};

export type GlassTabsProps<T extends string> = {
  options: readonly GlassTabOption<T>[];
  value: T | null;
  onValueChange: (value: T) => void;
  accessibilityLabel?: string;
  /** Side by side (default) or stacked. */
  orientation?: 'horizontal' | 'vertical';
  size?: 'sm' | 'md' | 'lg';
  /** `true`: the options share the control's width evenly. */
  fill?: boolean;
  /** The colour of the selected pill: the lens's colour. Default: white, a dark grey on a dark page. */
  highlightColor?: string;
  /** The track's colour. Default: 5% black, 8% white on a dark page. */
  trackColor?: string;
  /** The labels' colour, and the selected label's. */
  textColor?: string;
  selectedTextColor?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

const sizes = {
  sm: { height: 28, pad: 12, text: 12, gap: 6, icon: 14 },
  md: { height: 32, pad: 14, text: 13, gap: 6, icon: 16 },
  lg: { height: 40, pad: 16, text: 14, gap: 8, icon: 16 },
};
// Outer corners concentric with the pill items (item half-height + the track's padding).
const stacked = { sm: 18, md: 20, lg: 24 };

export function GlassTabs<T extends string>({
  options,
  value,
  onValueChange,
  accessibilityLabel,
  orientation = 'horizontal',
  size = 'md',
  fill = false,
  highlightColor,
  trackColor,
  textColor,
  selectedTextColor,
  disabled,
  style,
  textStyle,
}: GlassTabsProps<T>) {
  const { dark } = useGlassTheme();
  const vertical = orientation === 'vertical';
  const s = sizes[size];
  const [boxes, setBoxes] = useState<Record<string, GlassLensBox>>({});
  const highlight = highlightColor ?? (dark ? '#404040' : '#ffffff');
  const track = trackColor ?? (dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)');
  const ink = textColor ?? (dark ? '#a3a3a3' : '#737373');
  const inkSelected = selectedTextColor ?? (dark ? '#ffffff' : '#171717');
  const measured = options.every((o) => boxes[o.value]);
  const list = measured ? options.map((o) => boxes[o.value]) : [];
  const selected = measured ? options.findIndex((o) => o.value === value) : -1;
  const shape: ViewStyle = { flexDirection: vertical ? 'column' : 'row', alignItems: vertical ? 'stretch' : 'center', gap: 4, padding: 4, borderRadius: vertical ? stacked[size] : 999 };

  const row = (color: string, live: boolean) =>
    options.map((o) => {
      const mark = typeof o.icon === 'function' ? o.icon(color, s.icon) : o.icon;
      const inner = (
        <>
          {mark}
          {o.label !== undefined && o.label !== null && o.label !== '' ? (
            typeof o.label === 'string' || typeof o.label === 'number' ? (
              <Text numberOfLines={1} style={[{ color, fontSize: s.text, fontWeight: '600' }, textStyle]}>
                {o.label}
              </Text>
            ) : (
              o.label
            )
          ) : null}
        </>
      );
      const item: ViewStyle = { height: s.height, paddingHorizontal: fill && !vertical ? 6 : s.pad, gap: s.gap, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 999, flexGrow: fill && !vertical ? 1 : 0, flexBasis: fill && !vertical ? 0 : undefined };
      if (!live) return <View key={o.value} style={item}>{inner}</View>;
      return (
        <Pressable
          key={o.value}
          accessibilityRole="tab"
          accessibilityLabel={o.accessibilityLabel}
          accessibilityState={{ selected: o.value === value, disabled: !!disabled }}
          disabled={disabled}
          onPress={() => onValueChange(o.value)}
          onLayout={(e: LayoutChangeEvent) => {
            const { x, y, width, height } = e.nativeEvent.layout;
            const box = { x: x + width / 2, y: y + height / 2, w: width, h: height };
            setBoxes((was) => {
              const old = was[o.value];
              return old && old.x === box.x && old.y === box.y && old.w === box.w && old.h === box.h ? was : { ...was, [o.value]: box };
            });
          }}
          style={item}>
          {inner}
        </Pressable>
      );
    });

  return (
    <GlassLens
      options={list}
      selected={selected}
      onSelect={(i) => {
        const o = options[i];
        if (o && o.value !== value) onValueChange(o.value);
      }}
      orientation={orientation}
      color={highlight}
      disabled={disabled}
      style={[fill ? styles.fill : styles.hug, disabled ? styles.off : null, style]}
      under={
        <View accessibilityRole="tablist" accessibilityLabel={accessibilityLabel} style={[shape, { backgroundColor: track }]}>
          {row(ink, true)}
        </View>
      }>
      <View style={shape}>{row(inkSelected, false)}</View>
    </GlassLens>
  );
}

const styles = StyleSheet.create({
  hug: { alignSelf: 'flex-start' },
  fill: { alignSelf: 'stretch' },
  off: { opacity: 0.4 },
});

export default GlassTabs;
