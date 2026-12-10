// GlassButtonGroup — related actions in one body of liquid glass. The buttons share a single
// lens: press any of them and the whole body swells and grows.
//
//   <GlassButtonGroup accessibilityLabel="Message">
//     <GlassButtonGroupItem onPress={archive}>Archive</GlassButtonGroupItem>
//     <GlassButtonGroupItem onPress={report}>Report</GlassButtonGroupItem>
//     <GlassButtonGroupSeparator />
//     <GlassButtonGroupItem accessibilityLabel="More">{(color, size) => <Ellipsis color={color} size={size} />}</GlassButtonGroupItem>
//   </GlassButtonGroup>
//
// Nest groups to keep some actions together and some apart: the outer group only spaces them.
//
//   <GlassButtonGroup accessibilityLabel="Message">
//     <GlassButtonGroup><GlassButtonGroupItem accessibilityLabel="Back">…</GlassButtonGroupItem></GlassButtonGroup>
//     <GlassButtonGroup>…Archive, Report…</GlassButtonGroup>
//   </GlassButtonGroup>
//
// An item that is an icon can show its word under the finger: give it the word (`reveal`). The
// icon stays, the word comes in beside it and the body grows with it; the word stays a moment
// after the finger has lifted. `open` keeps the word shown.
//
//   <GlassButtonGroupItem reveal="Back">{(color, size) => <ArrowLeft color={color} size={size} />}</GlassButtonGroupItem>
//
// The glass is Button's. It is tinted white unless you colour it (`color="#2563EB"`);
// `material="clear"` bends the page behind it instead. The items are plain buttons with no
// glass of their own: do not put a GlassButton inside. An item's children may be a function
// given the label's colour and the icon's size, since an icon here does not inherit them.
// Under a GlassDropdownMenu or a GlassMenu the group is the menu's anchor: the list swells, or
// grows, out of its whole body (GlassPopup), and takes its colour.
// (The web kit's group is a toolbar with one tab stop and arrow keys between its items, and its
// `loop`; there is no keyboard focus on a phone, so the roles are kept and the keys are not.)
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { Children, createContext, isValidElement, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewProps,
  type ViewStyle,
} from 'react-native';

import { useGlassTheme, type GlassBackdropHandle } from './backdrop';
import type { GlassTempo } from './engine';
import { GLASS_REVEAL, GlassLayer, GlassReveal, GlassSwap, useGlassTone, type GlassMaterial, type GlassOptics } from './glass-layer';
import { GlassPopupAnchor, GlassPopupContext, useControlInk } from './glass-popup';

export type GlassButtonGroupSize = 'sm' | 'md' | 'lg';
export type GlassButtonGroupOrientation = 'horizontal' | 'vertical';

export type GlassButtonGroupProps = Omit<ViewProps, 'children' | 'style' | 'pointerEvents'> & {
  children?: ReactNode;
  /** Side by side (default) or stacked. */
  orientation?: GlassButtonGroupOrientation;
  /** Height of a horizontal group: 32, 40 or 48. Its items follow. */
  size?: GlassButtonGroupSize;
  /** Glass look. Default `tinted`: white, or your own `color`. `clear` bends the page behind it. */
  material?: GlassMaterial;
  /** Tinted glass: its colour. Default white, on a light page and a dark one. */
  color?: string;
  /** The items' colour. Default: what reads on the glass (dark on light glass, white on dark). */
  textColor?: string;
  /** Clear glass: how much tint covers the backdrop (0–1). */
  tint?: number;
  /** Stops every item from being used. Set on an outer group, it stops the groups in it too. */
  disabled?: boolean;
  /** `quick`: a label or an icon that changes comes in over 250 ms instead of about 400. Default: the page's tempo (`setGlassTempo`). Set on the outermost group. */
  tempo?: GlassTempo;
  /** Corner radius, in place of the group's own: a pill side by side, 16, 20 or 24 stacked. */
  radius?: number;
  /** Fine-tuning of the glass (see GlassOptics). */
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  style?: StyleProp<ViewStyle>;
};

export type GlassButtonGroupItemProps = Omit<PressableProps, 'children' | 'style'> & {
  /** The label, an icon, or a function given the label's colour and the icon's size. */
  children?: ReactNode | ((color: string, size: number) => ReactNode);
  /**
   * The item's word, for an item that is an icon: under the finger the word comes in beside the
   * icon, and goes again a moment after the finger has lifted. It is the item's
   * `accessibilityLabel` too, unless you give one.
   */
  reveal?: string;
  /** With `reveal`: keeps the word shown (the web kit's `--glass-open: 1`): a label where there is room, an icon that shows its word where there is not. */
  open?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};
// (`asChild`, the item on an element of your own, is the web's: a router link here is a Pressable with `onPress`.)

type Group = { size: GlassButtonGroupSize; vertical: boolean; ink?: string };

const GroupContext = createContext<Group>({ size: 'md', vertical: false });
/** Whether a toolbar is around (the outermost group is the toolbar, the groups in it are its groups), and what it hands down. */
const Bar = createContext<{ disabled: boolean; tempo?: GlassTempo } | null>(null);

// The body: its padding, and its corners when stacked (an item's half height plus the padding,
// so the items sit concentric in the corners). Side by side it is a pill.
const bodies: Record<GlassButtonGroupSize, { pad: number; stacked: number }> = {
  sm: { pad: 2, stacked: 16 },
  md: { pad: 4, stacked: 20 },
  lg: { pad: 4, stacked: 24 },
};

// A separator in a row is half an item tall.
const rules: Record<GlassButtonGroupSize, number> = { sm: 14, md: 16, lg: 20 };

// An item: its height (and least width), the space between its icon and its word, its padding at
// each end (an item with `reveal` goes between none and this), its text and its icon.
const items: Record<GlassButtonGroupSize, { height: number; gap: number; pad: number; text: number; icon: number }> = {
  sm: { height: 28, gap: 6, pad: 12, text: 13, icon: 14 },
  md: { height: 32, gap: 8, pad: 14, text: 14, icon: 16 },
  lg: { height: 40, gap: 8, pad: 18, text: 15, icon: 18 },
};
/** How long a word a finger brought stays after the finger has lifted (ms). */
const TOUCH_HOLD = 1200;

// The glass sizes its shadow by its height. A stack is several items tall: bring the shadow
// back to about one item's.
const STACKED: GlassOptics = { shadowOffset: 0.35, shadowSoftness: 0.35 };

// Tinted glass with no colour of your own is white, in light and dark.
const WHITE = '#ffffff';

/** What reads on glass of this tone; outside any glass, on the page. */
function useInk(own?: string) {
  const tone = useGlassTone();
  const { dark } = useGlassTheme();
  return own ?? ((tone ? tone === 'dark' : dark) ? '#ffffff' : '#171717');
}

export function GlassButtonGroup({
  children,
  orientation = 'horizontal',
  size = 'md',
  material = 'tinted',
  color,
  textColor,
  tint,
  disabled,
  tempo,
  radius,
  optics,
  backdrop,
  style,
  ...rest
}: GlassButtonGroupProps) {
  const vertical = orientation === 'vertical';
  const outer = useContext(Bar);
  const off = !!disabled || !!outer?.disabled;
  const pace = tempo ?? outer?.tempo;
  const bar = useMemo(() => ({ disabled: off, tempo: pace }), [off, pace]);
  const glass = useMemo(() => (vertical ? { ...STACKED, ...optics } : optics), [vertical, optics]);
  // Under a GlassDropdownMenu the group is the menu's anchor: the list swells out of its body.
  const popup = useContext(GlassPopupContext);
  const paint = material === 'tinted' ? (color ?? WHITE) : undefined;
  // (While the menu is out the items are shown in the layer over the app, off this glass: they are told its ink.)
  const read = useControlInk(paint, tint, glass).ink;
  const ink = textColor ?? (popup ? read : undefined);
  const group = useMemo<Group>(() => ({ size, vertical, ink }), [size, vertical, ink]);
  // The outermost group is the toolbar; a group nested in it is a group of the same toolbar.
  const role = outer ? 'group' : 'toolbar';
  // A group of groups is only a row (or a stack) with space between them: each inner group
  // is its own body of glass, so some actions sit together and some apart.
  if (Children.toArray(children).some((child) => isValidElement(child) && child.type === GlassButtonGroup)) {
    return (
      <View role={role} aria-disabled={off || undefined} {...rest} style={[styles.hug, vertical ? styles.stack : styles.row, styles.apart, style]}>
        <Bar.Provider value={bar}>{children}</Bar.Provider>
      </View>
    );
  }
  if (popup) {
    return (
      <GlassPopupAnchor
        role={role}
        aria-disabled={off || undefined}
        {...rest}
        popup={popup}
        color={paint}
        tint={tint}
        radius={radius ?? (vertical ? bodies[size].stacked : undefined)}
        optics={glass}
        backdrop={backdrop}
        disabled={off}
        fades
        style={[styles.hug, vertical ? styles.stack : styles.row, { padding: bodies[size].pad }, style]}>
        <Bar.Provider value={bar}>
          <GroupContext.Provider value={group}>{children}</GroupContext.Provider>
        </Bar.Provider>
      </GlassPopupAnchor>
    );
  }
  return (
    <GlassLayer
      role={role}
      aria-disabled={off || undefined}
      {...rest}
      material={material}
      color={material === 'tinted' ? (color ?? WHITE) : color}
      tint={tint}
      // A radius of your own replaces the group's corners.
      radius={radius ?? (vertical ? bodies[size].stacked : undefined)}
      optics={glass}
      backdrop={backdrop}
      interactive={!off}
      style={[styles.hug, vertical ? styles.stack : styles.row, { padding: bodies[size].pad }, style]}>
      <Bar.Provider value={bar}>
        <GroupContext.Provider value={group}>{children}</GroupContext.Provider>
      </Bar.Provider>
    </GlassLayer>
  );
}

/** One action of the group: a plain button that lies in the group's glass. */
export function GlassButtonGroupItem({ children, reveal, open: kept = false, disabled, style, textStyle, onPressIn, onPressOut, ...rest }: GlassButtonGroupItemProps) {
  const { size, ink: own } = useContext(GroupContext);
  const bar = useContext(Bar);
  const ink = useInk(own);
  const s = items[size];
  const off = !!disabled || !!bar?.disabled;
  // An icon whose word comes in beside it (`reveal`): square at rest, with its padding once open
  // (or wherever the page keeps the word shown, `open`). The body grows with it and the bodies
  // beside it are pushed along; their glass follows by itself.
  const [open, setOpen] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(closing.current), []);
  const opening = reveal !== undefined;
  const shown = open || kept;
  const [pad] = useState(() => new Animated.Value(shown ? 1 : 0));
  useEffect(() => {
    if (!opening) return;
    const run = Animated.timing(pad, { toValue: shown ? 1 : 0, ...GLASS_REVEAL, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [pad, shown, opening]);
  const turn = (next: boolean, after = 0) => {
    clearTimeout(closing.current);
    if (after) closing.current = setTimeout(() => setOpen(next), after);
    else setOpen(next);
  };
  const label: StyleProp<TextStyle> = [{ color: ink, fontSize: s.text, fontWeight: '600' }, textStyle];
  const content = typeof children === 'function' ? children(ink, s.icon) : children;
  // No fill of its own, under the finger either: the glass answers for the whole group.
  const box: ViewStyle = { height: s.height, minWidth: s.height, gap: s.gap };
  if (opening) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={reveal}
        accessibilityState={{ disabled: off }}
        disabled={off}
        {...rest}
        onPressIn={(event: GestureResponderEvent) => {
          onPressIn?.(event);
          turn(true);
        }}
        // (The finger has lifted: the word stays a moment, long enough to be read.)
        onPressOut={(event: GestureResponderEvent) => {
          onPressOut?.(event);
          turn(false, TOUCH_HOLD);
        }}
        style={[styles.item, box, off && styles.off, style]}>
        <Animated.View style={[styles.face, { paddingHorizontal: pad.interpolate({ inputRange: [0, 1], outputRange: [0, s.pad] }) }]}>
          <GlassReveal
            word={
              <Text numberOfLines={1} style={label}>
                {reveal}
              </Text>
            }
            shown={shown}
            keep
            gap={s.gap}>
            {content}
          </GlassReveal>
        </Animated.View>
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off }}
      disabled={off}
      {...rest}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[styles.item, box, { paddingHorizontal: s.pad }, off && styles.off, style]}>
      {/* A label or an icon that changes comes in anew, as in every glass button (GlassSwap). */}
      <GlassSwap style={label} tempo={bar?.tempo}>
        {content}
      </GlassSwap>
    </Pressable>
  );
}

/** A hairline between two items. It turns with the group. */
export function GlassButtonGroupSeparator({ color, style }: { color?: string; style?: StyleProp<ViewStyle> }) {
  const { size, vertical, ink: own } = useContext(GroupContext);
  const ink = useInk(color ?? own);
  return (
    <View
      role="separator"
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      style={[styles.rule, { backgroundColor: ink }, vertical ? styles.ruleAcross : { marginHorizontal: 2, height: rules[size], width: 1 }, style]}
    />
  );
}

/** Text that is not a button: a unit, a count, a label for the items next to it. */
export function GlassButtonGroupText({ children, style, textStyle, ...rest }: Omit<ViewProps, 'children' | 'style'> & { children?: ReactNode; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle> }) {
  const { size, ink: own } = useContext(GroupContext);
  const ink = useInk(own);
  const s = items[size];
  return (
    <View {...rest} style={[styles.item, styles.text, { height: s.height, minWidth: s.height, gap: s.gap, paddingHorizontal: s.pad }, style]}>
      {typeof children === 'string' || typeof children === 'number' ? (
        <Text numberOfLines={1} style={[{ color: ink, fontSize: s.text, fontWeight: '500' }, textStyle]}>
          {children}
        </Text>
      ) : (
        children
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hug: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center' },
  stack: { flexDirection: 'column', alignItems: 'stretch' },
  apart: { gap: 8 },
  item: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderRadius: 999 },
  face: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  off: { opacity: 0.4 },
  text: { opacity: 0.7 },
  rule: { flexShrink: 0, opacity: 0.2 },
  ruleAcross: { marginHorizontal: 10, marginVertical: 2, height: 1 },
});

export default GlassButtonGroup;
