// GlassMenu — a menu its button grows into. The button's glass is the menu: pressed, its outline
// pours towards where the menu lies (below, above or beside it), the label goes, and the items
// show as the glass opens over them. Closing runs the same path back, and a close turned round
// half way carries on from where it is (GlassPopup with `opening: 'grow'`, `glass-popup.tsx`).
//
//   <GlassMenu>
//     <GlassMenuTrigger accessibilityLabel="More" style={{ width: 48, paddingHorizontal: 0 }}>{(color, size) => <Ellipsis color={color} size={size} />}</GlassMenuTrigger>
//     <GlassMenuContent align="end">
//       <GlassMenuItem onSelect={save}>Save to library</GlassMenuItem>
//       <GlassMenuCheckboxItem checked={pinned} onCheckedChange={setPinned}>Pinned</GlassMenuCheckboxItem>
//       <GlassMenuSeparator />
//       <GlassMenuSub>
//         <GlassMenuSubTrigger>Move to</GlassMenuSubTrigger>
//         <GlassMenuSubContent>
//           <GlassMenuItem>Archive</GlassMenuItem>
//         </GlassMenuSubContent>
//       </GlassMenuSub>
//       <GlassMenuItem destructive onSelect={remove}>Delete</GlassMenuItem>
//     </GlassMenuContent>
//   </GlassMenu>
//
// Out of a button group: wrap the group and the content, and put the trigger on one of its items
// with `asChild`. The whole group's glass then grows into the menu.
//
//   <GlassMenu>
//     <GlassButtonGroup>
//       <GlassMenuTrigger asChild>
//         <GlassButtonGroupItem accessibilityLabel="More">…</GlassButtonGroupItem>
//       </GlassMenuTrigger>
//     </GlassButtonGroup>
//     <GlassMenuContent align="end">…</GlassMenuContent>
//   </GlassMenu>
//
// `side` and `align` on the content say where the menu lies; the glass finds its own way there.
// Groups with a label, checkbox and radio items, shortcuts and submenus are parts of it.
// The menu opens in the layer over the app: put a GlassRoot around the app. What is in it keeps
// the page's glass theme; any other context of yours it needs, hand down as props.
//
// What is different from the web kit: a submenu opens on a press of its row (there is no hover)
// and lies over its menu where the screen has no room beside it; a press on another row closes
// it. An item's `shortcut` (the keys that run it) is left out, GlassMenuShortcut shows the text
// you give it. A check keeps its room while it is off, so the menu does not change width under the finger.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { Children, cloneElement, createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode, type RefObject } from 'react';
import {
  Animated,
  Easing,
  I18nManager,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type PressableProps,
  type Role,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewProps,
  type ViewStyle,
} from 'react-native';

import type { GlassBackdropHandle } from './backdrop';
import { reducedMotion } from './controls/shared';
import type { GlassTempo } from './engine';
import { CARD_SHADOW, cardOptics } from './glass-card';
import { GlassLayer, type GlassLayerRef, type GlassOptics } from './glass-layer';
import {
  areaOf,
  GlassChevron,
  GlassPopupAnchor,
  GlassPopupContext,
  GlassPopupInside,
  GlassPopupSurface,
  measureIn,
  placePopup,
  SURFACE_CARD,
  useBackClose,
  useControlInk,
  useGlassPopup,
  useGlassPopupInk,
  useGlassPopupPick,
  usePopupInsets,
  usePopupOpen,
  wordsOf,
  type GlassPopupAlign,
  type GlassPopupField,
  type GlassPopupLabel,
  type GlassPopupReason,
  type GlassPopupSide,
} from './glass-popup';
import { GlassPortal } from './portal';

export type GlassMenuProps = {
  children?: ReactNode;
  /** Whether it is open, when you hold that yourself (with `onOpenChange`). */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: { reason: GlassPopupReason }) => void;
  /** `quick`: it opens in 250 ms and shuts in 200 (Emil Kowalski's timings for a list that opens), the same motion played faster. Default: the page's tempo (`setGlassTempo`), else `default`, the time it was made with. */
  tempo?: GlassTempo;
};

export type GlassMenuTriggerProps = Omit<PressableProps, 'children' | 'style'> & {
  /** The label: text, icons, or a function given the label's colour and the icon's size. */
  children?: GlassPopupLabel;
  /** Put the trigger on the single child element: a GlassButtonGroupItem, whose group's glass then grows into the menu. */
  asChild?: boolean;
  /** Paints the button, and the menu with it, in a colour of your own. Left out, both are clear glass. */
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

export type GlassMenuContentProps = {
  children?: ReactNode;
  /** Which side of its button the menu lies on (default `bottom`). It flips when there is no room. */
  side?: GlassPopupSide;
  /** How it lines up with its button (default `start`). */
  align?: GlassPopupAlign;
  /** The gap between the two (default 8). */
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

type RowProps = Omit<PressableProps, 'children' | 'style' | 'onPress'> & {
  /** The label: text, icons, or a function given the label's colour and the icon's size. */
  children?: GlassPopupLabel;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export type GlassMenuItemProps = RowProps & {
  onSelect?: (event: GestureResponderEvent) => void;
  /** Paints it red: an action that cannot be undone. */
  destructive?: boolean;
  /** `false`: the menu stays open. */
  closeOnSelect?: boolean;
};

export type GlassMenuCheckboxItemProps = RowProps & {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** `true`: the menu closes as it is pressed. Default `false`. */
  closeOnSelect?: boolean;
};

export type GlassMenuRadioGroupProps = ViewProps & {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
};

export type GlassMenuRadioItemProps = RowProps & {
  value: string;
  /** `true`: the menu closes as it is pressed. Default `false`. */
  closeOnSelect?: boolean;
};

export type GlassMenuSubProps = {
  children?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export type GlassMenuSubTriggerProps = RowProps;

export type GlassMenuSubContentProps = Omit<GlassMenuContentProps, 'tint' | 'blur'>;

/** A row's height, its icon's size, and the room around the rows. */
const ROW = 40;
const ICON = 16;
const PAD = 6;

type Menu = { open: boolean; change: (open: boolean, reason: GlassPopupReason) => void; insets: ReturnType<typeof usePopupInsets> };
const MenuContext = createContext<Menu | null>(null);
/** One surface of rows, the menu or a submenu: which submenu is open beside it. */
type Level = { sub: string | null; setSub: (id: string | null) => void };
const LevelContext = createContext<Level | null>(null);
type Sub = { open: boolean; setOpen: (open: boolean) => void; row: RefObject<View | null> };
const SubContext = createContext<Sub | null>(null);
const RadioContext = createContext<{ value: string | undefined; pick: (value: string) => void } | null>(null);

export function GlassMenu({ children, tempo, open: openProp, defaultOpen = false, onOpenChange }: GlassMenuProps) {
  const popup = useGlassPopup({ opening: 'grow', tempo });
  const [open, change] = usePopupOpen(openProp, defaultOpen, onOpenChange);
  const insets = usePopupInsets();
  return (
    <MenuContext.Provider value={{ open, change, insets }}>
      <GlassPopupContext.Provider value={popup}>{children}</GlassPopupContext.Provider>
    </MenuContext.Provider>
  );
}

/**
 * The button whose glass becomes the menu. Round it for a single icon (`style={{ width: 48, paddingHorizontal: 0 }}`, with an `accessibilityLabel`).
 * With `asChild`, an item of a GlassButtonGroup inside the GlassMenu: the group's glass is the one that grows.
 */
export function GlassMenuTrigger({ children, asChild = false, color, textColor, tint, optics, backdrop, style, textStyle, disabled, onPress, ...rest }: GlassMenuTriggerProps) {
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
  return (
    <Pressable accessibilityRole="button" {...rest} accessibilityState={{ disabled: !!disabled, expanded: menu?.open ?? false }} disabled={disabled} onPress={press} style={[styles.hug, disabled ? styles.off : null]}>
      <GlassPopupAnchor popup={popup} color={color} tint={tint} optics={optics} backdrop={backdrop} disabled={!!disabled} style={[styles.trigger, style]}>
        {/* The label softens and goes as the glass leaves it, and is back as the glass lands. */}
        {wordsOf(children, ink, ICON, [styles.text, { color: ink }, textStyle])}
      </GlassPopupAnchor>
    </Pressable>
  );
}

/** The rows of one surface, and the submenu open beside them. Shut, none is. */
function Rows({ open, children }: { open: boolean; children?: ReactNode }) {
  const [sub, setSub] = useState<string | null>(null);
  const [was, setWas] = useState(open);
  if (was !== open) {
    setWas(open);
    setSub(null);
  }
  const level = useMemo(() => ({ sub, setSub }), [sub]);
  return <LevelContext.Provider value={level}>{children}</LevelContext.Provider>;
}

/** The menu. `side` (default `bottom`) and `align` (default `start`) say where it lies against its button; it flips when there is no room. */
export function GlassMenuContent({ children, side = 'bottom', align = 'start', sideOffset = 8, minWidth = 176, ...rest }: GlassMenuContentProps) {
  const popup = useContext(GlassPopupContext);
  const menu = useContext(MenuContext);
  if (!popup || !menu) return null;
  return (
    <GlassPopupSurface role="menu" {...rest} popup={popup} open={menu.open} onClose={(reason) => menu.change(false, reason)} side={side} align={align} sideOffset={sideOffset} minWidth={minWidth} pad={PAD}>
      <MenuContext.Provider value={menu}>
        <Rows open={menu.open}>{children}</Rows>
      </MenuContext.Provider>
    </GlassPopupSurface>
  );
}

/** One row of the menu: an action, a checkbox, a radio or the trigger of a submenu. */
function Row({
  ref,
  role,
  state,
  lit = false,
  destructive = false,
  end,
  keepsSub = false,
  children,
  disabled,
  style,
  textStyle,
  onPressIn,
  press,
  ...rest
}: RowProps & {
  ref?: RefObject<View | null>;
  role: Role;
  state?: { checked?: boolean; expanded?: boolean };
  /** Its fill stays on (the row of an open submenu). */
  lit?: boolean;
  destructive?: boolean;
  /** What stands at its end. */
  end?: ReactNode;
  keepsSub?: boolean;
  press: (event: GestureResponderEvent) => void;
}) {
  const level = useContext(LevelContext);
  const { ink, soft, onDark } = useGlassPopupInk();
  const light = useGlassPopupPick();
  const color = destructive ? (onDark ? '#f87171' : '#dc2626') : ink;
  const fill = destructive ? (onDark ? 'rgba(248,113,113,0.1)' : 'rgba(220,38,38,0.1)') : soft(0.1);
  return (
    <Pressable
      ref={ref}
      role={role}
      accessibilityState={{ disabled: !!disabled, ...state }}
      {...rest}
      disabled={disabled}
      onPressIn={(event) => {
        // A choice lights the surface where it lands, around the choice alone.
        light(event, ROW);
        onPressIn?.(event);
      }}
      onPress={(event) => {
        if (!keepsSub) level?.setSub(null);
        press(event);
      }}
      style={({ pressed }) => [styles.row, pressed || lit ? { backgroundColor: fill } : null, disabled ? styles.off : null, style]}>
      {wordsOf(children, color, ICON, [styles.text, { color }, textStyle])}
      {end ? <View style={styles.end}>{end}</View> : null}
    </Pressable>
  );
}

/** An action. Pressing it runs `onSelect` and closes the menu. `destructive` paints it red. */
export function GlassMenuItem({ onSelect, closeOnSelect = true, ...rest }: GlassMenuItemProps) {
  const menu = useContext(MenuContext);
  return (
    <Row
      {...rest}
      role="menuitem"
      press={(event) => {
        onSelect?.(event);
        if (closeOnSelect) menu?.change(false, 'item-press');
      }}
    />
  );
}

/** A check, as the kit's icons draw it: two round strokes on a 24-unit box. */
function Check({ color, size }: { color: string; size: number }) {
  const unit = size / 24;
  const width = 2.4 * unit;
  const stroke = (x0: number, y0: number, x1: number, y1: number): ViewStyle => {
    const length = Math.hypot(x1 - x0, y1 - y0) * unit + width;
    return {
      position: 'absolute',
      left: ((x0 + x1) / 2) * unit - length / 2,
      top: ((y0 + y1) / 2) * unit - width / 2,
      width: length,
      height: width,
      borderRadius: width / 2,
      backgroundColor: color,
      transform: [{ rotate: `${Math.atan2(y1 - y0, x1 - x0)}rad` }],
    };
  };
  return (
    <View style={{ width: size, height: size }}>
      <View style={stroke(5, 12.5, 9.5, 17)} />
      <View style={stroke(9.5, 17, 19, 7.5)} />
    </View>
  );
}

/** An option that is on or off: `checked` / `defaultChecked` / `onCheckedChange`. The menu stays open unless `closeOnSelect`. */
export function GlassMenuCheckboxItem({ checked, defaultChecked = false, onCheckedChange, closeOnSelect = false, ...rest }: GlassMenuCheckboxItemProps) {
  const menu = useContext(MenuContext);
  const { ink } = useGlassPopupInk();
  const [own, setOwn] = useState(defaultChecked);
  const on = checked ?? own;
  return (
    <Row
      {...rest}
      role="checkbox"
      state={{ checked: on }}
      end={
        <View style={on ? null : styles.gone}>
          <Check color={ink} size={ICON} />
        </View>
      }
      press={() => {
        if (checked === undefined) setOwn(!on);
        onCheckedChange?.(!on);
        if (closeOnSelect) menu?.change(false, 'item-press');
      }}
    />
  );
}

/** Radio items that share one value: `value` / `defaultValue` / `onValueChange`. */
export function GlassMenuRadioGroup({ value, defaultValue, onValueChange, children, ...rest }: GlassMenuRadioGroupProps) {
  const [own, setOwn] = useState(defaultValue);
  const now = value ?? own;
  const pick = (next: string) => {
    if (next === now) return;
    if (value === undefined) setOwn(next);
    onValueChange?.(next);
  };
  return (
    <View role="radiogroup" {...rest}>
      <RadioContext.Provider value={{ value: now, pick }}>{children}</RadioContext.Provider>
    </View>
  );
}

/** One choice in a GlassMenuRadioGroup. */
export function GlassMenuRadioItem({ value, closeOnSelect = false, ...rest }: GlassMenuRadioItemProps) {
  const menu = useContext(MenuContext);
  const group = useContext(RadioContext);
  const { ink } = useGlassPopupInk();
  const on = group?.value === value;
  return (
    <Row
      {...rest}
      role="radio"
      state={{ checked: on }}
      end={<View style={[styles.dot, { backgroundColor: ink }, on ? null : styles.gone]} />}
      press={() => {
        group?.pick(value);
        if (closeOnSelect) menu?.change(false, 'item-press');
      }}
    />
  );
}

/** Items that belong together, named by a GlassMenuLabel inside. */
export function GlassMenuGroup(props: ViewProps) {
  return <View role="group" {...props} />;
}

/** The quiet heading of a group. */
export function GlassMenuLabel({ style, ...rest }: TextProps) {
  const { ink } = useGlassPopupInk();
  return <Text accessibilityRole="header" {...rest} style={[styles.heading, { color: ink }, style]} />;
}

/** The keys of an item's shortcut, at its end: `⌘S`. */
export function GlassMenuShortcut({ style, ...rest }: TextProps) {
  const { ink } = useGlassPopupInk();
  return <Text numberOfLines={1} {...rest} style={[styles.shortcut, { color: ink }, style]} />;
}

/** A hairline between items. */
export function GlassMenuSeparator({ style }: { style?: StyleProp<ViewStyle> }) {
  const { soft } = useGlassPopupInk();
  return <View role="separator" style={[styles.rule, { backgroundColor: soft(0.15) }, style]} />;
}

/** A submenu: a GlassMenuSubTrigger and a GlassMenuSubContent, inside a menu's content. */
export function GlassMenuSub({ children, open: openProp, onOpenChange }: GlassMenuSubProps) {
  const id = useId();
  const menu = useContext(MenuContext);
  const level = useContext(LevelContext);
  const row = useRef<View>(null);
  // (One submenu at a time beside a surface, and none beside one that is closing.)
  const open = !!menu?.open && (openProp ?? level?.sub === id);
  const setOpen = (next: boolean) => {
    if (next === open) return;
    level?.setSub(next ? id : null);
    onOpenChange?.(next);
  };
  return <SubContext.Provider value={{ open, setOpen, row }}>{children}</SubContext.Provider>;
}

/** The row that opens its submenu, on a press; another press closes it. */
export function GlassMenuSubTrigger(props: GlassMenuSubTriggerProps) {
  const sub = useContext(SubContext);
  const { ink } = useGlassPopupInk();
  return <Row {...props} ref={sub?.row} role="menuitem" state={{ expanded: !!sub?.open }} lit={!!sub?.open} keepsSub end={<GlassChevron to="right" color={ink} size={ICON} opacity={0.5} />} press={() => sub?.setOpen(!sub.open)} />;
}

/** A submenu comes in over 150 ms from 97% of its size, and goes over 100. */
const SUB = { in: 150, out: 100, from: 0.97, ease: Easing.bezier(0.23, 1, 0.32, 1) };

/** The submenu: a card of the same glass beside its row. It fades in where it lies, and out again. */
export function GlassMenuSubContent({ children, ...rest }: GlassMenuSubContentProps) {
  const menu = useContext(MenuContext);
  const sub = useContext(SubContext);
  const open = !!sub?.open;
  // Closing, it stays until it has faded out.
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  useBackClose(open, () => sub?.setOpen(false));
  if (!menu || !sub || !present) return null;
  return (
    <GlassPortal>
      <MenuContext.Provider value={menu}>
        <SubCard {...rest} open={open} row={sub.row} insets={menu.insets} onGone={() => setPresent(false)}>
          <Rows open={open}>{children}</Rows>
        </SubCard>
      </MenuContext.Provider>
    </GlassPortal>
  );
}

function SubCard({
  open,
  row,
  insets,
  onGone,
  children,
  // Measured from the row, which lies 6px inside its menu: 8px clear of the menu's edge, the first rows level.
  side = I18nManager.isRTL ? 'left' : 'right',
  align = 'start',
  sideOffset = 14,
  alignOffset = -6,
  minWidth = 176,
  maxWidth = Infinity,
  maxHeight = Infinity,
  radius = 24,
  optics,
  backdrop,
  accessibilityLabel,
  style,
}: Omit<GlassMenuSubContentProps, 'children'> & { open: boolean; row: RefObject<View | null>; insets: ReturnType<typeof usePopupInsets>; onGone: () => void; children: ReactNode }) {
  const root = useRef<View>(null);
  const layer = useRef<GlassLayerRef>(null);
  const card = useRef<View>(null);
  const [field, setField] = useState<GlassPopupField | null>(null);
  const [wide, setWide] = useState(0);
  const [tall, setTall] = useState(0);
  const [shown] = useState(() => new Animated.Value(0));
  // The glass of the menu it lies beside, not a card's own.
  const glass = useMemo(() => cardOptics({ ...SURFACE_CARD.optics, ...optics, dark: { ...SURFACE_CARD.optics.dark, ...optics?.dark } }), [optics]);
  const ink = useControlInk(undefined, SURFACE_CARD.tint, glass);

  const locate = () => measureIn(root.current, row.current, setField);
  const area = useMemo(() => (field ? areaOf(field, insets) : null), [field, insets]);
  const spot = useMemo(
    () => (field && area && wide > 1 && tall > 1 ? placePopup({ anchor: field.anchor, size: { width: wide, height: Math.min(tall + 2 * PAD, maxHeight) }, area, side, align, sideOffset, alignOffset }) : null),
    [field, area, wide, tall, maxHeight, side, align, sideOffset, alignOffset],
  );
  const placed = !!spot;
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  useEffect(() => {
    if (open && !placed) return;
    const run = Animated.timing(shown, { toValue: open ? 1 : 0, duration: open ? SUB.in : SUB.out, easing: SUB.ease, useNativeDriver: true });
    run.start(({ finished }) => {
      if (finished && !open) gone.current();
    });
    return () => run.stop();
  }, [open, placed, shown]);

  const light = useCallback((event: GestureResponderEvent, height: number) => {
    const { pageX, pageY } = event.nativeEvent;
    card.current?.measure((_x, _y, w, h, left, top) => {
      // (The soft light of a choice: the native glass reads `choice`, the height of what was chosen.)
      const how = { x: pageX - (left + w / 2), y: pageY - (top + h / 2), choice: height };
      layer.current?.light(how);
    });
  }, []);

  const most = area ? Math.min(maxWidth, area.width) : undefined;
  // It grows from the edge that faces its row, level with the row.
  const origin = spot && field ? [spot.side === 'left' ? spot.width : spot.side === 'right' ? 0 : spot.width / 2, Math.max(0, Math.min(spot.height, field.anchor.top + field.anchor.height / 2 - spot.top)), 0] : undefined;
  return (
    <View ref={root} collapsable={false} pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={locate}>
      <Animated.View
        pointerEvents={open ? 'box-none' : 'none'}
        style={[
          styles.card,
          { left: spot?.left ?? 0, top: spot?.top ?? 0, transformOrigin: origin, opacity: shown, transform: [{ scale: reducedMotion() ? 1 : shown.interpolate({ inputRange: [0, 1], outputRange: [SUB.from, 1] }) }] },
        ]}>
        <View
          ref={card}
          collapsable={false}
          role="menu"
          accessibilityLabel={accessibilityLabel}
          onLayout={(event) => {
            const next = event.nativeEvent.layout.width;
            setWide((was) => (Math.abs(was - next) < 0.5 ? was : next));
          }}
          style={{ minWidth, maxWidth: most, maxHeight: spot?.height ?? (area ? Math.min(maxHeight, area.height) : undefined) }}>
          <GlassLayer ref={layer} tint={SURFACE_CARD.tint} blur={SURFACE_CARD.blur} swell={false} radius={radius} optics={glass} backdrop={backdrop} style={styles.sub}>
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, boxShadow: CARD_SHADOW }]} />
            <ScrollView
              overScrollMode="never"
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
              scrollEnabled={tall > (spot ? spot.height - 2 * PAD : tall) + 0.5}
              onContentSizeChange={(_width, height) => setTall((was) => (Math.abs(was - height) < 0.5 ? was : height))}
              style={[styles.list, { borderRadius: Math.max(0, radius - PAD) }]}
              contentContainerStyle={style}>
              <GlassPopupInside ink={ink} pick={light}>
                {children}
              </GlassPopupInside>
            </ScrollView>
          </GlassLayer>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  hug: { alignSelf: 'flex-start' },
  off: { opacity: 0.4 },
  gone: { opacity: 0 },
  trigger: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  row: { height: ROW, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, paddingHorizontal: 14 },
  text: { fontSize: 15, fontWeight: '500' },
  end: { marginLeft: 'auto', paddingLeft: 16, flexShrink: 0 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  heading: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 4, fontSize: 12, fontWeight: '500', opacity: 0.55 },
  shortcut: { marginLeft: 'auto', paddingLeft: 24, flexShrink: 0, fontSize: 13, letterSpacing: 0.3, opacity: 0.5 },
  rule: { height: 1, marginHorizontal: 14, marginVertical: 4 },
  card: { position: 'absolute' },
  sub: { padding: PAD, flexShrink: 1 },
  list: { flexGrow: 0, flexShrink: 1 },
});

export default GlassMenu;
