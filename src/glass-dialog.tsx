// GlassDialog — a pane of glass that rises over the whole page. The page dims and waits behind
// it; the pane comes up in the middle of the screen, a little past its size, then settled, in
// Card's glass frosted further, so what is on it reads over a page of text, and bends the page it
// covers. Closing lets it sink back, faster than it came.
// Inside, it is laid out as Apple's alerts are (Human Interface Guidelines, Alerts): the title and
// the message lead, further in from the edge than the buttons; the buttons are capsules, side by
// side and of one width, the main one trailing; three of them, or two that do not fit, stack,
// the main one on top and Cancel at the bottom; and the pane's corners are the buttons' corners
// grown by the space around them, so the two curves run together.
//
//   <GlassDialog>
//     <GlassDialogTrigger>Rename</GlassDialogTrigger>
//     <GlassDialogContent>
//       <GlassDialogTitle>Rename board</GlassDialogTitle>
//       <GlassDialogDescription>Everyone on the team will see the new name.</GlassDialogDescription>
//       <GlassDialogFooter>
//         <GlassDialogClose>Cancel</GlassDialogClose>
//         <GlassDialogClose variant="solid" onPress={save}>Save</GlassDialogClose>
//       </GlassDialogFooter>
//     </GlassDialogContent>
//   </GlassDialog>
//
// The trigger is a GlassButton (`asChild` puts it on your own pressable); without one, open it
// yourself with `open` / `onOpenChange` or a controller (`createDialogController`).
// `inline` on the content keeps the dialog and its dim inside the box around it (an app preview)
// instead of over the page.
// `alert` on GlassDialog makes it an alert dialog, for a question that must be answered
// ("Delete this board?"): a press outside does not close it and the pane is narrower.
// `createConfirm()` asks it from code: `if (await ask()) remove()`, with
// `controller={ask.controller}` on the dialog and `value="confirm"` on the Close part that agrees.
//
// The pane opens in the layer over the app (GlassPortal: put a GlassRoot around the app), so the
// whole app is what its glass bends; what is inside it keeps the page's glass theme, and any other
// context of yours it needs is handed down as props. Android's back closes it, as Escape does on
// the web, and so does a press outside. The pane stays above the keyboard, so it can hold a
// GlassInput; opening and closing put the keyboard away (unless a field in the pane takes it, with
// `autoFocus`). (The web kit stands on UI SDK's Dialog; its behaviour is
// written here. What only a keyboard does is left out: the focus trap, where focus starts and
// returns, Command-Period, and a `<form method="dialog">`: a Close part's `action` does its work.)
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { Children, cloneElement, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  Keyboard,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PressableProps,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewProps,
  type ViewStyle,
} from 'react-native';

import { useGlassTheme, type GlassBackdropHandle } from './backdrop';
import { GlassButton, type GlassButtonProps } from './glass-button';
import { cardOptics, CARD_SHADOW } from './glass-card';
import { useKeyboardTop, useReducedMotion } from './glass-input';
import { GlassLayer, useGlassTone, type GlassLayerRef, type GlassOptics } from './glass-layer';
import { GlassPortal } from './portal';

/** Why a dialog opened or closed, and what it closed with (the `value` of the Close part that closed it). */
export type GlassDialogChange = {
  reason: 'trigger-press' | 'close-press' | 'outside-press' | 'back-press' | 'controller';
  returnValue?: string;
};

/** A dialog's controller: opens it from anywhere. `open()` resolves when the dialog closes, with the reason and the `returnValue`. */
export type GlassDialogController = {
  open: () => Promise<GlassDialogChange>;
  close: (returnValue?: string) => void;
  isOpen: () => boolean;
};

type Seat = { show: () => void; hide: (returnValue?: string) => void; isOpen: () => boolean };
type Inner = { seat: Seat | null; wanted: boolean; waiting: ((result: GlassDialogChange) => void)[] };
const inners = new WeakMap<GlassDialogController, Inner>();

/** Makes a controller: give it to a GlassDialog (`controller`), then `open()` it from your own code. */
export function createDialogController(): GlassDialogController {
  const inner: Inner = { seat: null, wanted: false, waiting: [] };
  const controller: GlassDialogController = {
    open: () =>
      new Promise((resolve) => {
        inner.waiting.push(resolve);
        // (Asked before its dialog is on the page: it opens as the dialog arrives.)
        if (inner.seat) inner.seat.show();
        else inner.wanted = true;
      }),
    close: (returnValue) => {
      inner.wanted = false;
      inner.seat?.hide(returnValue);
    },
    isOpen: () => inner.seat?.isOpen() ?? false,
  };
  inners.set(controller, inner);
  return controller;
}

/** Whoever opened the dialog through its controller is told how it closed. */
function answer(controller: GlassDialogController, result: GlassDialogChange) {
  for (const resolve of inners.get(controller)?.waiting.splice(0) ?? []) resolve(result);
}

/** Seats a dialog at a controller: it is the one the controller opens. Returns what gives the seat up. */
function takeSeat(controller: GlassDialogController, seat: Seat) {
  const inner = inners.get(controller);
  if (!inner) return undefined;
  inner.seat = seat;
  if (inner.wanted) {
    inner.wanted = false;
    seat.show();
  }
  return () => {
    if (inner.seat === seat) inner.seat = null;
    // Gone from the page while it was open: nobody waits for an answer that cannot come.
    if (seat.isOpen()) answer(controller, { reason: 'controller' });
  };
}

/** The controller of an alert dialog (`alert` on GlassDialog). */
export const createAlertDialogController = createDialogController;

/**
 * A question asked from code: `const ask = createConfirm()`, `controller={ask.controller}` on an
 * alert GlassDialog and `value="confirm"` on the Close part that agrees. `await ask()` opens the
 * dialog and is `true` for that part, `false` for every other way out. Questions asked while one
 * is open wait their turn.
 */
export function createConfirm() {
  const controller = createAlertDialogController();
  let line: Promise<unknown> = Promise.resolve();
  const ask = () => {
    const answer = line.then(() => controller.open()).then((result) => result.returnValue === 'confirm');
    line = answer.catch(() => {});
    return answer;
  };
  return Object.assign(ask, { controller });
}

/**
 * The dialog is always a pane in the middle: a sheet is another component's motion.
 * `alert` makes it an alert dialog: always modal, a press outside does not close it, and its
 * controller is `createAlertDialogController()` or the `controller` of a `createConfirm()`.
 */
export type GlassDialogProps = {
  children?: ReactNode;
  /** Whether it is open, when you hold that yourself (with `onOpenChange`). */
  open?: boolean;
  /** Open at first, when the dialog holds it. Default `false`. */
  defaultOpen?: boolean;
  /** Called as it opens or closes, with the reason and, closing, the `returnValue`. */
  onOpenChange?: (open: boolean, details: GlassDialogChange) => void;
  /** Opens and closes it from anywhere (`createDialogController`). */
  controller?: GlassDialogController;
  /** An alert dialog: a question that must be answered. */
  alert?: boolean;
  /**
   * How the dialog shares the page. `true` (default): the page dims and waits. `false`: beside
   * it, nothing is dimmed and the page still takes presses (none of them closes the dialog).
   * (`'trap-focus'` is the web's: here it is `true`.)
   */
  modal?: boolean | 'trap-focus';
  /** `false`: a press outside the pane does not close it. Default `true` (an alert: never). */
  closeOnOutsidePress?: boolean;
};

type Dialog = {
  open: boolean;
  change: (open: boolean, details: GlassDialogChange) => void;
  alert: boolean;
  modal: boolean;
  closeOnOutsidePress: boolean;
};
const DialogContext = createContext<Dialog | null>(null);

/** The pane, for the parts on it: a press on a choice lights the glass around it. */
const PaneContext = createContext<{ light: (pageX: number, pageY: number, height: number) => void } | null>(null);

export function GlassDialog({ children, open, defaultOpen = false, onOpenChange, controller, alert = false, modal = true, closeOnOutsidePress = true }: GlassDialogProps) {
  const [own, setOwn] = useState(defaultOpen);
  const isOpen = open ?? own;
  // What it last closed with, for the controller's promise.
  const closedWith = useRef<GlassDialogChange | null>(null);
  const change = (next: boolean, details: GlassDialogChange) => {
    if (next === isOpen) return;
    closedWith.current = next ? null : details;
    if (open === undefined) setOwn(next);
    onOpenChange?.(next, details);
  };
  const latest = useRef({ change, isOpen });
  useEffect(() => {
    latest.current = { change, isOpen };
  });

  // (What the parts call: the same function always, so an answer that took its time closes the dialog as it is then.)
  const turn = useCallback((next: boolean, details: GlassDialogChange) => latest.current.change(next, details), []);

  // The controller's seat: this dialog is the one it opens.
  useEffect(() => {
    if (!controller) return;
    return takeSeat(controller, {
      show: () => turn(true, { reason: 'controller' }),
      hide: (returnValue) => turn(false, { reason: 'controller', returnValue }),
      isOpen: () => latest.current.isOpen,
    });
  }, [controller, turn]);
  // Closed (by any way out, also by your own `open`): whoever opened it through the controller is answered.
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    const closed = wasOpen.current && !isOpen;
    wasOpen.current = isOpen;
    if (closed && controller) answer(controller, closedWith.current ?? { reason: 'controller' });
  }, [isOpen, controller]);

  // The page behind it lets go of the keyboard as it opens, and the pane as it closes.
  const waits = alert || modal !== false;
  useEffect(() => {
    if (!isOpen || !waits) return;
    Keyboard.dismiss();
    return () => Keyboard.dismiss();
  }, [isOpen, waits]);

  // Android's back closes it, as Escape does (an alert too: it is Cancel).
  useEffect(() => {
    if (!isOpen) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      turn(false, { reason: 'back-press' });
      return true;
    });
    return () => back.remove();
  }, [isOpen, turn]);

  const dialog: Dialog = { open: isOpen, change: turn, alert, modal: waits, closeOnOutsidePress: !alert && closeOnOutsidePress };
  return <DialogContext.Provider value={dialog}>{children}</DialogContext.Provider>;
}

export type GlassDialogTriggerProps = Omit<GlassButtonProps, 'onPress'> & {
  /** Put the trigger on the single child element (your own pressable: anything that takes `onPress`) instead of a GlassButton. */
  asChild?: boolean;
  /** Outside the dialog: the controller of the dialog it opens. */
  controller?: GlassDialogController;
  /** Runs as it is pressed, before the dialog opens; `event.preventDefault()` keeps it shut. */
  onPress?: (event: GestureResponderEvent) => void;
};

/** The button that opens the dialog: a GlassButton, with its props. Outside the dialog, connect it with `controller`. */
export function GlassDialogTrigger({ children, asChild = false, controller, onPress, ...rest }: GlassDialogTriggerProps) {
  const dialog = useContext(DialogContext);
  const expanded = dialog?.open ?? false;
  const show = () => {
    if (controller) void controller.open();
    else dialog?.change(true, { reason: 'trigger-press' });
  };
  if (asChild) {
    const child = Children.only(children) as ReactElement<{ onPress?: (event: GestureResponderEvent) => void }>;
    return cloneElement(child, {
      onPress: (event: GestureResponderEvent) => {
        child.props.onPress?.(event);
        if (!event?.isDefaultPrevented?.()) show();
      },
    });
  }
  return (
    <GlassButton
      accessibilityState={{ expanded, disabled: !!rest.disabled }}
      {...rest}
      onPress={(event) => {
        onPress?.(event);
        if (!event.isDefaultPrevented?.()) show();
      }}>
      {children}
    </GlassButton>
  );
}

const DIM = 0.3;
/**
 * The pane's own glass, tuned over a page of text, and the glass of every surface that opens
 * over the page (GlassPopup's surfaces have the same values): Card's saturation with a 60% tint
 * (white, or black on a dark page), a 10.25 frost that lets 11% of the sharp page through
 * and is a little heavier at the rim, a bend that stays close to the edge, and a 0.3 line:
 * black at 8% on light glass, white at 79% on dark.
 */
const TINT = 0.6;
const BLUR = 10.25;
const PANE: GlassOptics = { borderColor: '#000000', borderAlpha: 0.08, borderWidth: 0.3, frostMix: 0.89, frostEdge: 1.15, bendDepth: 0.7, bendCurve: 12 };
const PANE_DARK = { tintColor: '#000000', borderColor: '#ffffff', borderAlpha: 0.79 };
/**
 * The pane's way in and out. It only fades and grows about its own middle, so the page the glass
 * bends behind it is the page behind it at every size. In: up from 92% on a spring
 * (omega 16, zeta 0.6), so it lands a little past its size and settles, while it fades up over
 * 200 ms. Out: it sinks to 97% and goes, in 150 ms. These values are the look: do not tune them casually.
 */
export const DIALOG_MOTION = {
  from: 0.92,
  spring: { omega: 16, zeta: 0.6 },
  fadeMs: 200,
  to: 0.97,
  outMs: 150,
  outEase: [0.23, 1, 0.32, 1] as const,
};
// CSS's `ease-out`.
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1);
/**
 * The pane's layout, measured on Apple's alert: the title and message 22 in from the edge,
 * the buttons 14, 48 tall capsules 10 apart, and corners of 14 + 24 = 38. An alert
 * is narrower than a dialog (320, a phone's alert), a dialog leaves room for a form (448).
 */
const RADIUS = 38;
/** The least room between the pane and the edges of the page. */
const MARGIN = 16;
const WIDTH = { dialog: 448, alert: 320 };
/** A deeper shadow than a card's, under it: the pane stands off the page. */
const PANE_SHADOW = '0 28px 70px rgba(0, 0, 0, 0.16)';
/** A button inside the pane: a capsule as tall as a finger needs, and its words' room each side. */
const ACTION = { height: 48, pad: 20, gap: 10 };

export type GlassDialogContentProps = {
  children?: ReactNode;
  /** On the pane. */
  style?: StyleProp<ViewStyle>;
  /** How dark the page goes behind the dialog, 0–1 (default 0.3). `0` leaves it as it is, and so does `modal={false}`. */
  dim?: number;
  /** The pane's glass: how much tint covers the page (0–1, default 0.6: white on a light page, black on a dark one). */
  tint?: number;
  /** The pane's glass: how much the page is frosted, like CSS `blur()` (default 10.25). */
  blur?: number;
  /** Fine-tuning of the pane's glass, over the pane's own (see GlassOptics). */
  optics?: GlassOptics;
  /** Keep the dialog and its dim inside the box around it instead of over the page. */
  inline?: boolean;
  /** The backdrop the pane bends. Default: the app (through GlassRoot), or with `inline` the nearest GlassScope's. */
  backdrop?: GlassBackdropHandle | null;
  /** Names the dialog for a screen reader, when its title does not. */
  accessibilityLabel?: string;
};

/**
 * The pane, in the middle of the page (of its box with `inline`), and the dim behind it.
 * 448 wide at most (320 for an alert); it is never a scroll box itself (the glass is drawn a
 * little past its edge), so long content scrolls in a ScrollView of its own inside (`flexShrink: 1`).
 */
export function GlassDialogContent({ children, style, dim = DIM, tint = TINT, blur = BLUR, optics, inline = false, backdrop, accessibilityLabel }: GlassDialogContentProps) {
  const dialog = useContext(DialogContext);
  const reduced = useReducedMotion();
  const keyboard = useKeyboardTop();
  const open = dialog?.open ?? false;
  // Closing, the pane stays until it has sunk back.
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  // Yours over the pane's own; a line colour or opacity of yours applies to dark glass too.
  const glass = useMemo<GlassOptics>(
    () =>
      cardOptics(
        { ...PANE, ...optics, dark: { ...PANE_DARK, ...(optics?.borderColor ? { borderColor: optics.borderColor } : null), ...(optics?.borderAlpha !== undefined ? { borderAlpha: optics.borderAlpha } : null), ...optics?.dark } },
        tint,
      ),
    [optics, tint],
  );

  // The pane is in the middle of what the keyboard leaves of its box, and follows the keyboard's
  // edge as it comes and goes. (Over the whole page it also keeps clear of the status bar.)
  const box = useRef<View>(null);
  const [floor, setFloor] = useState<number | null>(null);
  const margin = inline ? MARGIN : MARGIN + (StatusBar.currentHeight ?? 0);
  const below = Math.max(margin, keyboard !== null && floor !== null ? floor - keyboard + MARGIN : 0);
  const [room] = useState(() => new Animated.Value(below));

  const [fade] = useState(() => new Animated.Value(0));
  const [veil] = useState(() => new Animated.Value(0));
  const [scale] = useState(() => new Animated.Value(DIALOG_MOTION.from));
  // The pane is drawn one paint after it is asked for (GlassPortal): it comes in once it is there.
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    if (!present || !placed) return;
    const { from, spring, fadeMs, to, outMs, outEase } = DIALOG_MOTION;
    if (open) {
      const run = Animated.parallel([
        Animated.timing(fade, { toValue: 1, duration: fadeMs, easing: EASE_OUT, useNativeDriver: true }),
        Animated.timing(veil, { toValue: 1, duration: fadeMs, easing: EASE_OUT, useNativeDriver: true }),
        reduced
          ? Animated.timing(scale, { toValue: 1, duration: 0, useNativeDriver: true })
          : Animated.spring(scale, { toValue: 1, stiffness: spring.omega * spring.omega, damping: 2 * spring.zeta * spring.omega, mass: 1, useNativeDriver: true }),
      ]);
      run.start();
      return () => run.stop();
    }
    const sink = Easing.bezier(...outEase);
    const run = Animated.parallel([
      Animated.timing(fade, { toValue: 0, duration: outMs, easing: sink, useNativeDriver: true }),
      Animated.timing(veil, { toValue: 0, duration: outMs, easing: EASE_OUT, useNativeDriver: true }),
      Animated.timing(scale, { toValue: reduced ? 1 : to, duration: outMs, easing: sink, useNativeDriver: true }),
    ]);
    run.start(({ finished }) => {
      if (!finished) return;
      // Gone: the next time it comes, it comes from its start.
      scale.setValue(from);
      room.setValue(margin);
      setPlaced(false);
      setPresent(false);
    });
    return () => run.stop();
  }, [open, present, placed, reduced, fade, veil, scale, room, margin]);

  // (It follows the edge, rather than jump to it.)
  useEffect(() => {
    // (Closing, the pane sinks back where it is.)
    if (!open) return;
    const run = Animated.timing(room, { toValue: below, duration: reduced ? 0 : 200, easing: EASE_OUT, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [open, below, reduced, room]);

  // A press on a choice in the pane (a Close part) lights the glass around it, as a choice in a menu does.
  const pane = useRef<View>(null);
  const layer = useRef<GlassLayerRef>(null);
  const lit = useMemo(
    () => ({
      light: (pageX: number, pageY: number, height: number) => {
        pane.current?.measure((_x, _y, w, h, left, top) => {
          if (!(w > 0 && h > 0)) return;
          // (The soft light of a choice: the native glass reads `choice`, the height of what was chosen.)
          const how = { x: pageX - (left + w / 2), y: pageY - (top + h / 2), choice: height };
          layer.current?.light(how);
        });
      },
    }),
    [],
  );

  if (!dialog || !present) return null;
  // A width of yours is the place's, so the pane stays in the middle.
  const { width, maxWidth } = StyleSheet.flatten(style) ?? {};
  const veiled = dialog.modal && dim > 0;
  const node = (
    <DialogContext.Provider value={dialog}>
      <View
        ref={box}
        collapsable={false}
        pointerEvents={open ? 'box-none' : 'none'}
        onLayout={() => {
          setPlaced(true);
          box.current?.measureInWindow((_x, y, _w, h) => setFloor(y + h));
        }}
        style={[StyleSheet.absoluteFill, inline ? styles.inline : null]}>
        {dialog.modal ? (
          // The dim, and what takes a press outside the pane. (The glass bends the page as it is, not its dim: the dim lies in the layer over the page, with the pane.)
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: veil, backgroundColor: veiled ? `rgba(0,0,0,${Math.min(1, dim)})` : 'transparent' }]}>
            <Pressable
              accessible={false}
              importantForAccessibility="no"
              style={StyleSheet.absoluteFill}
              onPress={() => {
                if (dialog.closeOnOutsidePress) dialog.change(false, { reason: 'outside-press' });
              }}
            />
          </Animated.View>
        ) : null}
        <Animated.View pointerEvents="box-none" style={[styles.middle, { paddingTop: margin, paddingBottom: room }]}>
          <Animated.View
            ref={pane}
            collapsable={false}
            accessibilityViewIsModal={dialog.modal}
            accessibilityRole={dialog.alert ? 'alert' : undefined}
            accessibilityLabel={accessibilityLabel}
            style={[styles.place, { width: width ?? '100%', maxWidth: maxWidth ?? (width === undefined ? WIDTH[dialog.alert ? 'alert' : 'dialog'] : '100%'), opacity: fade, transform: [{ scale }] }]}>
            <GlassLayer ref={layer} material="clear" tint={tint} blur={blur} swell={false} radius={RADIUS} optics={glass} backdrop={backdrop} style={[styles.pane, style, styles.whole]}>
              {/* The drop shadows: Card's, and a deeper one under it. An outer box shadow never paints inside its own box, so they lie around the glass. */}
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: RADIUS, boxShadow: CARD_SHADOW }]} />
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: RADIUS, boxShadow: PANE_SHADOW }]} />
              <PaneContext.Provider value={lit}>{children}</PaneContext.Provider>
            </GlassLayer>
          </Animated.View>
        </Animated.View>
      </View>
    </DialogContext.Provider>
  );
  return inline ? node : <GlassPortal>{node}</GlassPortal>;
}

/** The pane's ink: what reads on its glass. */
const useInk = () => {
  const tone = useGlassTone();
  const { dark } = useGlassTheme();
  const onDark = tone ? tone === 'dark' : dark;
  return { onDark, ink: onDark ? '#ffffff' : '#171717', soft: (alpha: number) => (onDark ? `rgba(255,255,255,${alpha})` : `rgba(23,23,23,${alpha})`) };
};

/**
 * An icon over the title, at its leading edge, as a Mac shows the app's icon in an alert: your
 * app's mark, or a symbol of what the alert is about (an element, or a function given the pane's
 * ink and the icon's size). A caution sign is for the rare alert that may lose something
 * unexpectedly; used everywhere it stops meaning anything.
 */
export function GlassDialogIcon({ children, style, ...rest }: Omit<ViewProps, 'children'> & { children?: ReactNode | ((color: string, size: number) => ReactNode) }) {
  const { ink, soft } = useInk();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" {...rest} style={[styles.icon, { backgroundColor: soft(0.08) }, style]}>
      {typeof children === 'function' ? children(ink, 24) : children}
    </View>
  );
}

/**
 * Names the dialog (a header): what happened, in two lines at most. A whole sentence ends in its
 * mark ("Empty the trash?"); a fragment does not ("Rename board").
 */
export function GlassDialogTitle({ style, ...rest }: TextProps) {
  const { ink } = useInk();
  // Where the web moves the keyboard's focus, a screen reader's goes: to the pane's name.
  const name = useRef<Text>(null);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isScreenReaderEnabled().then(
      (on) => {
        if (live && on && name.current) AccessibilityInfo.sendAccessibilityEvent(name.current, 'focus');
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return <Text ref={name} accessibilityRole="header" {...rest} style={[styles.title, { color: ink }, style]} />;
}

/** Says what the title cannot: short, in whole sentences, and only when it adds something. */
export function GlassDialogDescription({ style, ...rest }: TextProps) {
  const { ink } = useInk();
  return <Text {...rest} style={[styles.description, { color: ink }, style]} />;
}

/** A button's place in a row of answers: told how wide its words are, it is never narrower. */
const CellContext = createContext<((width: number) => void) | null>(null);

function FooterCell({ children }: { children: ReactNode }) {
  const [least, setLeast] = useState(0);
  return (
    <View style={[styles.cell, { minWidth: least ? least + ACTION.gap : undefined }]}>
      <CellContext.Provider value={setLeast}>{children}</CellContext.Provider>
    </View>
  );
}

/**
 * The answers, at the end of the pane, no more than three. Write them in the order of a row:
 * Cancel first, the main action last. One or two sit side by side, one width each, the main one
 * trailing; two that do not fit, or three, stack, the main one on top and Cancel at the bottom.
 * `stack` stacks them always, `stack={false}` keeps three in a row.
 */
export function GlassDialogFooter({ stack, children, style, ...rest }: ViewProps & { stack?: boolean }) {
  const answers = Children.toArray(children);
  const stacked = stack ?? answers.length > 2;
  if (stacked) {
    return (
      <View {...rest} style={[styles.footer, styles.stacked, style]}>
        {children}
      </View>
    );
  }
  // A row that wraps backwards. Each button starts at half the row (less half the gap) and never
  // narrower than its words, so the two share it in one width until either needs more than half;
  // then they wrap, and the first (Cancel) goes to the bottom line. One alone fills the row.
  return (
    <View {...rest} style={[styles.footer, styles.row, style]}>
      {answers.map((answer, i) => (
        <FooterCell key={i}>{answer}</FooterCell>
      ))}
    </View>
  );
}

export type GlassDialogCloseProps = Omit<PressableProps, 'children' | 'style' | 'onPress'> & {
  children?: ReactNode;
  /**
   * `quiet`: a soft button in the pane's own tone (Cancel, and every other answer). `solid`: the
   * main action, in Apple's blue. `destructive`: Apple's red, in words on the soft button, for an
   * answer that destroys something the visitor did not set out to destroy ("Don't save"). When
   * they did choose it (Empty trash), the answer that confirms it is `solid`.
   */
  variant?: 'quiet' | 'solid' | 'destructive';
  /** Your colour in place of the variant's own: the fill of `solid`, the words of the others. */
  color?: string;
  /** The words' colour. */
  textColor?: string;
  /** Reported as the `returnValue` of `onOpenChange` and of the controller's promise. */
  value?: string;
  /** The answer's own work. Return a Promise and the dialog stays open, the button pending, until it settles (one that fails keeps the dialog open). */
  action?: () => unknown;
  /** Runs as the button is pressed, before the dialog closes; `event.preventDefault()` keeps it open (a form that is not valid yet). */
  onPress?: (event: GestureResponderEvent) => void;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

/**
 * A button that closes the dialog; `onPress` runs as it does. Its `value` is reported as the
 * `returnValue` of `onOpenChange`, and an `action` that returns a Promise keeps the dialog open until it settles.
 */
export function GlassDialogClose({ children, variant = 'quiet', color, textColor, value, action, onPress, disabled, style, textStyle, onPressIn, onPressOut, ...rest }: GlassDialogCloseProps) {
  const dialog = useContext(DialogContext);
  const pane = useContext(PaneContext);
  const cell = useContext(CellContext);
  const { onDark, ink, soft } = useInk();
  const [pending, setPending] = useState(false);
  const [sunk] = useState(() => new Animated.Value(0));
  const off = !!disabled || pending;
  /**
   * Apple's system colours (iOS 26): the main action in systemBlue, white words on it, and a
   * destructive answer in systemRed words on the soft button. Each has its dark-mode value.
   */
  const look = {
    quiet: { fill: soft(0.1), words: color ?? ink },
    solid: { fill: color ?? (onDark ? '#0091ff' : '#0088ff'), words: '#ffffff' },
    // The soft button's grey under red words: the pane's ink at 10%.
    destructive: { fill: soft(0.1), words: color ?? (onDark ? '#ff4245' : '#ff383c') },
  }[variant];

  const close = () => dialog?.change(false, { reason: 'close-press', returnValue: value });
  const press = (event: GestureResponderEvent) => {
    onPress?.(event);
    if (event.isDefaultPrevented?.()) return;
    const result = action?.();
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      setPending(true);
      (result as Promise<unknown>).then(
        () => {
          setPending(false);
          close();
        },
        () => setPending(false),
      );
      return;
    }
    close();
  };
  // Pressed, it sinks a little (to 97%, over 150 ms).
  const sink = (down: boolean) => Animated.timing(sunk, { toValue: down ? 1 : 0, duration: 150, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true }).start();
  const words =
    typeof children === 'string' || typeof children === 'number' ? (
      <Text numberOfLines={1} style={[styles.actionText, { color: textColor ?? look.words }, textStyle]}>
        {children}
      </Text>
    ) : (
      children
    );
  return (
    <Animated.View style={[{ transform: [{ scale: sunk.interpolate({ inputRange: [0, 1], outputRange: [1, 0.97] }) }] }, off ? { opacity: pending ? 0.6 : 0.4 } : null]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: off, busy: pending }}
        {...rest}
        disabled={off}
        onPressIn={(event) => {
          sink(true);
          // A press lights the pane where it lands, as a choice in a menu does.
          pane?.light(event.nativeEvent.pageX, event.nativeEvent.pageY, ACTION.height);
          onPressIn?.(event);
        }}
        onPressOut={(event) => {
          sink(false);
          onPressOut?.(event);
        }}
        onPress={press}
        style={[styles.action, { backgroundColor: look.fill }, style]}>
        {words}
        {/* How wide the words are by themselves, for the row they share (see GlassDialogFooter). */}
        {cell ? (
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.sizer} onLayout={(event: LayoutChangeEvent) => cell(Math.ceil(event.nativeEvent.layout.width) + 2 * ACTION.pad)}>
            {words}
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  inline: { zIndex: 50 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: MARGIN },
  place: { maxHeight: '100%' },
  whole: { width: '100%', maxWidth: '100%' },
  pane: { flexShrink: 1, gap: 16, paddingHorizontal: 22, paddingTop: 23, paddingBottom: 14 },
  icon: { width: 48, height: 48, borderRadius: 24, marginBottom: -4, flexShrink: 0, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  description: { marginTop: -10, fontSize: 15, lineHeight: 20, opacity: 0.7 },
  footer: { marginTop: 10 },
  stacked: { marginHorizontal: -8, flexDirection: 'column-reverse', gap: ACTION.gap },
  // (Half the gap is each cell's own, so two cells of half the row are one gap apart.)
  row: { marginHorizontal: -8 - ACTION.gap / 2, flexDirection: 'row', flexWrap: 'wrap-reverse', rowGap: ACTION.gap },
  cell: { flexGrow: 1, flexBasis: '50%', maxWidth: '100%', paddingHorizontal: ACTION.gap / 2 },
  action: { height: ACTION.height, paddingHorizontal: ACTION.pad, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, overflow: 'hidden' },
  actionText: { fontSize: 15, fontWeight: '600' },
  sizer: { position: 'absolute', left: 0, top: 0, opacity: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
});

export default GlassDialog;
