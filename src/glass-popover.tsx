// GlassPopover — a small surface its button unfolds into, right where the button is. The popover
// grows around the button (`over="edge"`: from its edge), thrown a little way by its own weight
// and coming up into place from below (`from="top"`: down from above),
// then settled. The button lets go of its label, its glass gives way to the card and the
// content fades up and comes into focus inside, moving with the glass. The light the press let in grows with it, and its shadow goes
// along. Closing is a calmer motion of its own: the content fades first, the surface slides back
// into the button, slowing as it lands, and the button's label comes back letter by letter
// (GlassPopup with `opening: 'morph'`, `glass-popup.tsx`).
//
//   <GlassPopover>
//     <GlassPopoverTrigger>Remind me</GlassPopoverTrigger>
//     <GlassPopoverContent>
//       <GlassPopoverTitle>Remind me</GlassPopoverTitle>
//       <GlassPopoverClose onPress={() => remind('1h')}>In an hour</GlassPopoverClose>
//       <GlassPopoverClose onPress={() => remind('tomorrow')}>Tomorrow morning</GlassPopoverClose>
//     </GlassPopoverContent>
//   </GlassPopover>
//
// The popover opens in the layer over the app: put a GlassRoot around the app. What is in it keeps
// the page's glass theme; any other context of yours it needs, hand down as props. Content of
// your own takes the surface's ink from `useGlassPopupInk()`.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, type GestureResponderEvent, type PressableProps, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';

import type { GlassBackdropHandle } from './backdrop';
import { reducedMotion } from './controls/shared';
import type { GlassTempo } from './engine';
import type { GlassOptics } from './glass-layer';
import {
  GlassPopupAnchor,
  GlassPopupContext,
  GlassPopupSurface,
  spellLabel,
  useControlInk,
  useGlassPopup,
  useGlassPopupInk,
  useGlassPopupPick,
  usePopupOpen,
  wordsOf,
  type GlassPopupAlign,
  type GlassPopupLabel,
  type GlassPopupReason,
} from './glass-popup';

export type GlassPopoverProps = {
  children?: ReactNode;
  /** Whether it is open, when you hold that yourself (with `onOpenChange`). */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: { reason: GlassPopupReason }) => void;
  /**
   * Which way the popover comes into place. `bottom` (default): the button is thrown up and the
   * popover comes up from below. `top`: the button is thrown down and it comes down from above.
   */
  from?: 'top' | 'bottom';
  /** `quick`: it opens in 250 ms and shuts in 200 (Emil Kowalski's timings for a list that opens), the same motion played faster. Default: the page's tempo (`setGlassTempo`), else `default`, the time it was made with. */
  tempo?: GlassTempo;
};

export type GlassPopoverTriggerProps = Omit<PressableProps, 'children' | 'style'> & {
  /** The label: text, icons, or a function given the label's colour and the icon's size. */
  children?: GlassPopupLabel;
  /** Paints the button, and the popover with it, in a colour of your own. Left out, both are clear glass. */
  color?: string;
  /** The label's colour. Default: what reads on the glass. */
  textColor?: string;
  tint?: number;
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  /** The button's own style: its height (48), its padding (20), its gap (8). */
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export type GlassPopoverContentProps = {
  children?: ReactNode;
  /**
   * Where the popover lies over its button. `center` (default): around it, the button in its
   * middle. `edge`: from the button's own edge, growing away from it (see `side`).
   */
  over?: 'center' | 'edge';
  /** With `over="edge"`: which way the popover grows from its button, down (`bottom`) or up (`top`). It flips when there is no room. */
  side?: 'top' | 'bottom';
  /** How it lines up with its button. Default `center`. */
  align?: GlassPopupAlign;
  /** Places it yourself: this far off its button, instead of over it. */
  sideOffset?: number;
  alignOffset?: number;
  /** Default 288, and never wider than the screen. */
  width?: number;
  maxHeight?: number;
  /** Default 26. */
  radius?: number;
  /** The room around its content (default 16). */
  pad?: number;
  /** `false`: your content scrolls itself. */
  scroll?: boolean;
  tint?: number;
  blur?: number;
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  accessibilityLabel?: string;
  /** The content's own style (a column with a gap of 12). */
  style?: StyleProp<ViewStyle>;
};

export type GlassPopoverCloseProps = Omit<PressableProps, 'children' | 'style'> & {
  /** The label: text, icons, or a function given the label's colour and the icon's size. */
  children?: GlassPopupLabel;
  /** `quiet`: a soft button in the popover's own tone. `solid`: the main action. */
  variant?: 'quiet' | 'solid';
  /** A fill of your own, and the label's colour on it. */
  color?: string;
  textColor?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

type Popover = { open: boolean; change: (open: boolean, reason: GlassPopupReason) => void };
const PopoverContext = createContext<Popover | null>(null);

export function GlassPopover({ children, from = 'bottom', tempo, open: openProp, defaultOpen = false, onOpenChange }: GlassPopoverProps) {
  const popup = useGlassPopup({ opening: 'morph', from, tempo });
  const [open, change] = usePopupOpen(openProp, defaultOpen, onOpenChange);
  return (
    <PopoverContext.Provider value={{ open, change }}>
      <GlassPopupContext.Provider value={popup}>{children}</GlassPopupContext.Provider>
    </PopoverContext.Provider>
  );
}

/** The button that unfolds into the popover: Select's button, in Button's glass with its light and shadow. */
export function GlassPopoverTrigger({ children, color, textColor, tint, optics, backdrop, style, textStyle, disabled, onPress, ...rest }: GlassPopoverTriggerProps) {
  const popup = useContext(GlassPopupContext);
  const popover = useContext(PopoverContext);
  const read = useControlInk(color, tint, optics);
  const ink = textColor ?? read.ink;
  if (!popup) return null;
  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      accessibilityState={{ disabled: !!disabled, expanded: popover?.open ?? false }}
      disabled={disabled}
      onPress={(event) => {
        onPress?.(event);
        popover?.change(!popover.open, 'trigger-press');
      }}
      style={[styles.hug, disabled ? styles.off : null]}>
      <GlassPopupAnchor popup={popup} color={color} tint={tint} optics={optics} backdrop={backdrop} disabled={!!disabled} style={[styles.trigger, style]}>
        {/* The label goes as the glass leaves, and its text comes back letter by letter. */}
        {spellLabel(children, ink, ICON, [styles.label, { color: ink }, textStyle])}
      </GlassPopupAnchor>
    </Pressable>
  );
}

/** The popover, around its button (`over="edge"`: from its edge) and centred on it unless `align` says otherwise. Its children are yours. Pass `sideOffset` to place it yourself. */
export function GlassPopoverContent({ children, over = 'center', side = 'bottom', align = 'center', sideOffset, width = 288, radius = 26, pad = 16, style, ...rest }: GlassPopoverContentProps) {
  const popup = useContext(GlassPopupContext);
  const popover = useContext(PopoverContext);
  if (!popup || !popover) return null;
  return (
    <GlassPopupSurface
      {...rest}
      popup={popup}
      open={popover.open}
      onClose={(reason) => popover.change(false, reason)}
      side={over === 'center' ? 'bottom' : side}
      align={align}
      over={sideOffset === undefined ? over : undefined}
      sideOffset={sideOffset ?? 0}
      width={width}
      radius={radius}
      pad={pad}
      style={[styles.content, style]}>
      <PopoverContext.Provider value={popover}>{children}</PopoverContext.Provider>
    </GlassPopupSurface>
  );
}

/** Names the popover (a header). */
export function GlassPopoverTitle({ style, ...rest }: TextProps) {
  const { ink } = useGlassPopupInk();
  return <Text accessibilityRole="header" {...rest} style={[styles.title, { color: ink }, style]} />;
}

/** Says what the popover is for. */
export function GlassPopoverDescription({ style, ...rest }: TextProps) {
  const { ink } = useGlassPopupInk();
  return <Text {...rest} style={[styles.description, { color: ink }, style]} />;
}

/** A button that closes the popover; `onPress` runs as it does. */
export function GlassPopoverClose({ children, variant = 'quiet', color, textColor, disabled, style, textStyle, onPress, onPressIn, onPressOut, ...rest }: GlassPopoverCloseProps) {
  const popover = useContext(PopoverContext);
  const { ink, soft, onDark } = useGlassPopupInk();
  const light = useGlassPopupPick();
  const [sunk] = useState(() => new Animated.Value(0));
  const solid = variant === 'solid';
  const words = textColor ?? (solid && !color ? (onDark ? '#171717' : '#ffffff') : ink);
  // Pressed, it sinks a little (to 97%, over 150 ms).
  const sink = (down: boolean) => {
    if (down && reducedMotion()) return;
    Animated.timing(sunk, { toValue: down ? 1 : 0, duration: 150, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true }).start();
  };
  return (
    <Animated.View style={[{ transform: [{ scale: sunk.interpolate({ inputRange: [0, 1], outputRange: [1, 0.97] }) }] }, disabled ? styles.off : null]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
        {...rest}
        disabled={disabled}
        onPressIn={(event: GestureResponderEvent) => {
          sink(true);
          // A press lights the surface where it lands, as a choice in a menu does.
          light(event, HEIGHT);
          onPressIn?.(event);
        }}
        onPressOut={(event: GestureResponderEvent) => {
          sink(false);
          onPressOut?.(event);
        }}
        onPress={(event: GestureResponderEvent) => {
          onPress?.(event);
          popover?.change(false, 'close-press');
        }}
        style={({ pressed }) => [
          styles.close,
          { backgroundColor: color ?? (solid ? (onDark ? (pressed ? '#e5e5e5' : '#ffffff') : pressed ? '#262626' : '#171717') : soft(pressed ? 0.15 : 0.1)) },
          style,
        ]}>
        {wordsOf(children, words, ICON, [styles.action, { color: words }, textStyle])}
      </Pressable>
    </Animated.View>
  );
}

const ICON = 16;
const HEIGHT = 40;

const styles = StyleSheet.create({
  hug: { alignSelf: 'flex-start' },
  off: { opacity: 0.4 },
  trigger: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  label: { fontSize: 15, fontWeight: '500' },
  content: { gap: 12 },
  title: { paddingHorizontal: 4, fontSize: 16, fontWeight: '600', letterSpacing: -0.4 },
  description: { marginTop: -8, paddingHorizontal: 4, fontSize: 14, lineHeight: 23, opacity: 0.7 },
  close: { height: HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 999, paddingHorizontal: 20 },
  action: { fontSize: 14, fontWeight: '600' },
});

export default GlassPopover;
