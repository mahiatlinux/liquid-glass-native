// GlassDropdownMenu — a menu of actions that is one body of liquid glass with the control that
// opens it: the list swells out of the control, holds on by a neck that thins and snaps, and
// closes by the same motion played backwards (GlassPopup, `glass-popup.tsx`).
//
//   <GlassDropdownMenu>
//     <GlassDropdownMenuTrigger>Options</GlassDropdownMenuTrigger>
//     <GlassDropdownMenuContent>
//       <GlassDropdownMenuItem onSelect={rename}>Rename</GlassDropdownMenuItem>
//       <GlassDropdownMenuSeparator />
//       <GlassDropdownMenuItem destructive onSelect={remove}>Delete</GlassDropdownMenuItem>
//     </GlassDropdownMenuContent>
//   </GlassDropdownMenu>
//
// Out of a button group: wrap the group and the content, and put the trigger on one of its
// items with `asChild`. The whole group is then the anchor, and the list takes its colour.
//
//   <GlassDropdownMenu>
//     <GlassButtonGroup>
//       <GlassButtonGroupItem>Snooze</GlassButtonGroupItem>
//       <GlassDropdownMenuTrigger asChild>
//         <GlassButtonGroupItem accessibilityLabel="More">{(color, size) => <Ellipsis color={color} size={size} />}</GlassButtonGroupItem>
//       </GlassDropdownMenuTrigger>
//     </GlassButtonGroup>
//     <GlassDropdownMenuContent>…</GlassDropdownMenuContent>
//   </GlassDropdownMenu>
//
// The menu opens in the layer over the app: put a GlassRoot around the app. What is in it keeps
// the page's glass theme; any other context of yours it needs, hand down as props.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { Children, cloneElement, createContext, isValidElement, useContext, useMemo, type ReactElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent, type PressableProps, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import type { GlassBackdropHandle } from './backdrop';
import type { GlassTempo } from './engine';
import type { GlassOptics } from './glass-layer';
import {
  GlassPopupAnchor,
  GlassPopupContext,
  GlassPopupItem,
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

export type GlassDropdownMenuProps = {
  children?: ReactNode;
  /** Whether it is open, when you hold that yourself (with `onOpenChange`). */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: { reason: GlassPopupReason }) => void;
  /**
   * The control itself unfolds into the menu (Popover's opening). `center`: the menu lies around
   * it. `edge`: from the control's own edge, growing away from it. Left out, the list swells out
   * of the control on a neck.
   */
  over?: 'center' | 'edge';
  /**
   * With `over`: which way the menu comes into place. `top` (default): the control is thrown down
   * and the menu comes down from above. `bottom`: the other way up.
   */
  from?: 'top' | 'bottom';
  /** `quick`: it opens in 250 ms and shuts in 200 (Emil Kowalski's timings for a list that opens), the same motion played faster. Default: the page's tempo (`setGlassTempo`), else `default`, the time it was made with. */
  tempo?: GlassTempo;
};

/** This menu, for its parts: whether it is open, and where it lies over its control, if it does. */
type Menu = { open: boolean; change: (open: boolean, reason: GlassPopupReason) => void; over?: 'center' | 'edge' };
const MenuContext = createContext<Menu | null>(null);

export type GlassDropdownMenuTriggerProps = Omit<PressableProps, 'children' | 'style'> & {
  /** The label: text, icons, or a function given the label's colour and the icon's size. */
  children?: GlassPopupLabel;
  /** Put the trigger on the single child element (a GlassButtonGroupItem) instead of a glass button of its own. */
  asChild?: boolean;
  /** Paints the control, and the menu with it, in a colour of your own. Left out, both are clear glass. */
  color?: string;
  /** The label's colour. Default: what reads on the glass. */
  textColor?: string;
  tint?: number;
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  /** The control's own style: its height (40), its padding (20), its gap (8). */
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export type GlassDropdownMenuContentProps = {
  children?: ReactNode;
  /** Which side of its control it lies on (default `bottom`). It flips when there is no room. */
  side?: 'top' | 'bottom';
  /** How it lines up with its control. Default `center`. */
  align?: GlassPopupAlign;
  /** The gap between the two (default 12; with `over`, none). */
  sideOffset?: number;
  alignOffset?: number;
  /** Default 176. */
  minWidth?: number;
  maxWidth?: number;
  maxHeight?: number;
  /** Default 24. */
  radius?: number;
  tint?: number;
  blur?: number;
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

export type GlassDropdownMenuItemProps = Omit<PressableProps, 'children' | 'style' | 'onPress'> & {
  /** The label: text, icons, or a function given the label's colour and the icon's size. */
  children?: GlassPopupLabel;
  onSelect?: (event: GestureResponderEvent) => void;
  /** Paints it red: an action that cannot be undone. */
  destructive?: boolean;
  /** `false`: the menu stays open. */
  closeOnSelect?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export function GlassDropdownMenu({ children, over, from = 'top', tempo, open: openProp, defaultOpen = false, onOpenChange }: GlassDropdownMenuProps) {
  const popup = useGlassPopup({ opening: over ? 'morph' : 'stretch', from, tempo });
  const [open, change] = usePopupOpen(openProp, defaultOpen, onOpenChange);
  return (
    <MenuContext.Provider value={{ open, change, over }}>
      <GlassPopupContext.Provider value={popup}>{children}</GlassPopupContext.Provider>
    </MenuContext.Provider>
  );
}

/** The control that opens the menu: a glass button of its own, or with `asChild` your own element inside a GlassButtonGroup. */
export function GlassDropdownMenuTrigger({ children, asChild = false, color, textColor, tint, optics, backdrop, style, textStyle, disabled, onPress, ...rest }: GlassDropdownMenuTriggerProps) {
  const popup = useContext(GlassPopupContext);
  const menu = useContext(MenuContext);
  const read = useControlInk(color, tint, optics);
  const ink = textColor ?? read.ink;
  const press = (event: GestureResponderEvent) => {
    onPress?.(event);
    menu?.change(!menu.open, 'trigger-press');
  };
  if (asChild) {
    const child = Children.only(children) as ReactElement<PressableProps>;
    return cloneElement(child, {
      ...rest,
      'aria-expanded': menu?.open ?? false,
      onPress: (event: GestureResponderEvent) => {
        child.props.onPress?.(event);
        press(event);
      },
    });
  }
  if (!popup) return null;
  const type: StyleProp<TextStyle> = [styles.label, { color: ink }, textStyle];
  return (
    <Pressable accessibilityRole="button" {...rest} accessibilityState={{ disabled: !!disabled, expanded: menu?.open ?? false }} disabled={disabled} onPress={press} style={[styles.hug, disabled ? styles.off : null]}>
      <GlassPopupAnchor popup={popup} color={color} tint={tint} optics={optics} backdrop={backdrop} disabled={!!disabled} style={[styles.trigger, style]}>
        {/* The label sways with the glass when the neck pulls and snaps. With `over` it leaves, and its text comes back letter by letter. */}
        {menu?.over ? spellLabel(children, ink, ICON, type) : wordsOf(children, ink, ICON, type)}
      </GlassPopupAnchor>
    </Pressable>
  );
}

/** The list, centred on its control unless `align` says otherwise. Its children are items and separators; they arrive one after another (with `over`, together). */
export function GlassDropdownMenuContent({ children, side = 'bottom', align = 'center', sideOffset, minWidth = 176, ...rest }: GlassDropdownMenuContentProps) {
  const popup = useContext(GlassPopupContext);
  const menu = useContext(MenuContext);
  const all = Children.toArray(children);
  if (!popup || !menu) return null;
  // (A `sideOffset` of your own places it yourself, as on the web.)
  const over = sideOffset === undefined ? menu.over : undefined;
  return (
    <GlassPopupSurface
      role="menu"
      {...rest}
      popup={popup}
      open={menu.open}
      onClose={(reason) => menu.change(false, reason)}
      count={all.length}
      side={menu.over === 'center' ? 'bottom' : side}
      align={align}
      over={over}
      sideOffset={sideOffset ?? (menu.over ? 0 : 12)}
      minWidth={minWidth}>
      <MenuContext.Provider value={menu}>
        {/* Each child's place in the queue. */}
        {all.map((child, i) => (
          <GlassPopupItem key={isValidElement(child) && child.key !== null ? child.key : i} index={i}>
            {child}
          </GlassPopupItem>
        ))}
      </MenuContext.Provider>
    </GlassPopupSurface>
  );
}

/** An action. Pressing it runs `onSelect` and closes the menu. `destructive` paints it red. */
export function GlassDropdownMenuItem({ children, onSelect, destructive = false, closeOnSelect = true, disabled, style, textStyle, onPressIn, ...rest }: GlassDropdownMenuItemProps) {
  const menu = useContext(MenuContext);
  const { ink, soft, onDark } = useGlassPopupInk();
  const light = useGlassPopupPick();
  const color = destructive ? (onDark ? '#f87171' : '#dc2626') : ink;
  const type = useMemo<StyleProp<TextStyle>>(() => [styles.text, { color }, textStyle], [color, textStyle]);
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityState={{ disabled: !!disabled }}
      {...rest}
      disabled={disabled}
      onPressIn={(event) => {
        // A choice lights the surface where it lands, around the choice alone.
        light(event, ROW);
        onPressIn?.(event);
      }}
      onPress={(event) => {
        onSelect?.(event);
        if (closeOnSelect) menu?.change(false, 'item-press');
      }}
      style={({ pressed }) => [styles.item, pressed ? { backgroundColor: destructive ? (onDark ? 'rgba(248,113,113,0.1)' : 'rgba(220,38,38,0.1)') : soft(0.1) } : null, disabled ? styles.off : null, style]}>
      {wordsOf(children, color, ICON, type)}
    </Pressable>
  );
}

/** A hairline between items. */
export function GlassDropdownMenuSeparator({ style }: { style?: StyleProp<ViewStyle> }) {
  const { soft } = useGlassPopupInk();
  return <View role="separator" style={[styles.rule, { backgroundColor: soft(0.15) }, style]} />;
}

const ROW = 40;
const ICON = 16;

const styles = StyleSheet.create({
  hug: { alignSelf: 'flex-start' },
  off: { opacity: 0.4 },
  trigger: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  label: { fontSize: 14, fontWeight: '600' },
  item: { height: ROW, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, paddingHorizontal: 14 },
  text: { fontSize: 15, fontWeight: '500' },
  rule: { height: 1, marginHorizontal: 14, marginVertical: 4 },
});

export default GlassDropdownMenu;
