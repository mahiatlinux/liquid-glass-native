// GlassToast — news that arrives on the page. The page leans in towards the place the toast
// is about to stand, the toast comes up out of it, and a ripple runs out as the page lets go
// (glass-gather.ts). Toasts pile up behind the newest one. Press the pile and it opens into a
// list under a header of two glass buttons: one shows less (the list folds back into the pile),
// one clears it. Each toast is swiped away, closed from its corner, or leaves by itself.
//
//   <GlassToaster />                                   // once, under GlassRoot
//
//   toast('Event created')                             // from anywhere
//   toast.success('Changes saved', { description: 'Friday at 10:00' })
//   toast('Message archived', { action: { label: 'Undo', onAction: restore } })
//   toast.promise(save(), { loading: 'Saving…', success: 'Saved', error: 'Could not save' })
//
// A toast shows its type's icon, its title, its description, its action and a close button in
// its corner. For a toast of your own (an avatar, a second line), render it yourself:
//
//   <GlassToaster>
//     {(item) => (
//       <GlassToast icon={<Avatar user={item.data} />}>
//         <GlassToastTitle />
//         <GlassToastDescription />
//         <GlassToastAction />
//       </GlassToast>
//     )}
//   </GlassToaster>
//
// `side` and `align` place the stack (top end by default), `maxVisible` is how many show at once,
// `title` names the open list, `labels` puts its buttons' words in the app's language, `expanded`
// keeps it a list, and `gather={false}` leaves the page still as a toast arrives. `insets` is the
// room the system's bars take (hand down `useSafeAreaInsets()`). `createToaster()` makes a second
// queue for a second `<GlassToaster toaster={…}>`.
//
// What the platform changed:
// - On the web UI SDK owns the behaviour; here the queue, its timers, the stack's measures and the
//   swipe are this file's, with UI SDK's rules and numbers.
// - The stack stands in the layer over the app (GlassPortal), put there anew with the first toast,
//   so it lies over a dialog that was already open.
// - The timers wait while a finger is on a toast, while the pile is open as a list and while the
//   app is in the background (the web's hover and focus). Back, or a press outside, folds the list.
//   A user who has asked the system for more time to read gets it.
// - The clear button opens into its word while a finger is on it (the web: under the pointer).
// - The header's frost, a backdrop blur that grows from nothing through masks, is a soft patch of
//   the page's colour: there is no mask here for a blur to fade through (HAZE).
// - Dropped: F6, Escape and the keyboard's focus (`shortcut`), and `container`.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
// The queue, the timers and the swipe follow UI SDK's toast (@ui-sdk/core 0.1.0-beta.13).
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  BackHandler,
  Easing,
  I18nManager,
  Keyboard,
  Linking,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useGlassTheme, type GlassBackdropHandle } from './backdrop';
import { clamp, lerp, resolveColor } from './engine';
import { GATHER, canGather, gatherPage } from './glass-gather';
import { GLASS_REVEAL, GlassLayer, glassLook, type GlassLayerRef, type GlassOptics } from './glass-layer';
import { GlassPortal } from './portal';

// ── The queue (UI SDK's toaster) ──

/** What a toast is about. `error` is announced at once, and `loading` stays until updated. */
export type GlassToastType = 'default' | 'success' | 'error' | 'info' | 'warning' | 'loading';
/** Why a toast closed. */
export type GlassToastDismissReason = 'timeout' | 'close-press' | 'swipe' | 'action' | 'imperative';
/** What `onDismiss` receives. `cancel()` keeps the toast, like a swipe that snaps back. */
export type GlassToastDismissDetails = { reason: GlassToastDismissReason; cancel: () => void; readonly canceled: boolean };

/** A button in the toast that does something, like Undo. */
export type GlassToastActionOptions = {
  /** The button's text. */
  label: ReactNode;
  /** Runs when it is pressed. A returned Promise marks the action pending, then dismisses the toast once it resolves. A rejection keeps the toast. */
  onAction?: (event?: GestureResponderEvent) => unknown;
  /** Makes the action a link: the press opens it. */
  href?: string;
  /** Whether pressing it dismisses the toast (default `true`). */
  dismiss?: boolean;
};
/** A button that dismisses the toast, like Cancel. */
export type GlassToastCancelOptions = {
  label: ReactNode;
  /** Runs when it is pressed, before the toast closes. */
  onCancel?: (event?: GestureResponderEvent) => unknown;
};

/** Everything a toast can say and do. Every field is optional. */
export type GlassToastOptions = {
  /** Reuses a toast: a toast with this id that is still showing is updated instead of added again. */
  id?: string;
  /** The main message. */
  title?: ReactNode;
  /** More detail, under the title. */
  description?: ReactNode;
  /** What it is about: its icon, and how it is announced. Default `default`. */
  type?: GlassToastType;
  /** How long it shows, in ms, while nothing pauses it. `Infinity` keeps it until dismissed. Default: the toaster's (5000), and `Infinity` for `loading`. */
  duration?: number;
  /** How a screen reader announces it: `polite` waits for a pause, `assertive` interrupts. Default: `assertive` for errors. */
  priority?: 'polite' | 'assertive';
  /** A button that does something, like Undo. */
  action?: GlassToastActionOptions;
  /** A button that dismisses it, like Cancel. */
  cancel?: GlassToastCancelOptions;
  /** Whether the user can dismiss it, with a swipe or its corner button (default `true`). Timers and `dismiss()` still close it. */
  dismissible?: boolean;
  /** Anything else, for your own rendering, like an avatar. */
  data?: unknown;
  /** Runs when it closes, with why. Calling `details.cancel()` keeps it. */
  onDismiss?: (details: GlassToastDismissDetails) => void;
};

/** A toast in the queue, as the toaster renders it. */
export type GlassToastData = Omit<GlassToastOptions, 'id' | 'type' | 'duration' | 'priority'> & {
  id: string;
  type: GlassToastType;
  duration: number;
  priority: 'polite' | 'assertive';
  /** Increases with every update, so it is announced again and its timer starts again. */
  version: number;
  /** When it was added, relative to the others. Newer toasts have a higher order. */
  order: number;
};
/** A toast as the stack has it: its place (0 for the newest; one on its way out keeps the place it had), and whether it is leaving. */
export type GlassToastItem = { toast: GlassToastData; index: number; leaving: boolean };

type Message = ReactNode | GlassToastOptions;
type PromiseMessage<Value> = Message | ((value: Value) => Message);

/** A queue of toasts, from `createToaster()`. Call it to show one. */
export type GlassToastQueue = ((message: Message, options?: GlassToastOptions) => string) & {
  /** Each shows a toast of its type. Returns its id. */
  success: (message: Message, options?: GlassToastOptions) => string;
  error: (message: Message, options?: GlassToastOptions) => string;
  info: (message: Message, options?: GlassToastOptions) => string;
  warning: (message: Message, options?: GlassToastOptions) => string;
  /** Stays until you update or dismiss it. */
  loading: (message: Message, options?: GlassToastOptions) => string;
  /** Shows a loading toast for a Promise, then turns it into a success or an error when it settles (left out, the toast closes). One dismissed while loading stays closed. */
  promise: <Value>(
    promise: Promise<Value> | (() => Promise<Value>),
    messages: { loading: Message; success?: PromiseMessage<Value>; error?: PromiseMessage<unknown> },
    options?: GlassToastOptions,
  ) => string;
  /** Changes a toast that is showing. Returns whether there was one. */
  update: (id: string, options: Message) => boolean;
  /** Closes one toast by id, or every toast without one. */
  dismiss: (id?: string) => void;
  /** The toasts in the queue, newest first. The same array until something changes. */
  toasts: () => readonly GlassToastData[];
  /** Calls `listener` whenever a toast is added, updated or closed. Returns a function that stops it. */
  subscribe: (listener: () => void) => () => void;
};

let ids = 0;
let orders = 0;
const closers = new WeakMap<GlassToastQueue, (id: string, reason: GlassToastDismissReason) => boolean>();

/** Options, and not a message: a plain object that is no React element. */
function isOptions(value: Message): value is GlassToastOptions {
  if (!value || typeof value !== 'object') return false;
  if (Object.getPrototypeOf(value) !== Object.prototype) return false;
  return !('$$typeof' in value);
}

/** Makes a queue of toasts and the function that adds to it. Most apps use the shared `toast`; hand another to its own `<GlassToaster toaster={…}>`. */
export function createToaster({ duration: defaultDuration = 5000 }: { duration?: number } = {}): GlassToastQueue {
  let toasts: readonly GlassToastData[] = [];
  const listeners = new Set<() => void>();
  const notify = () => [...listeners].forEach((listener) => listener());
  const resolve = (input: Message, extra?: GlassToastOptions): GlassToastOptions => ({ ...(isOptions(input) ? input : { title: input }), ...extra });

  const complete = (options: GlassToastOptions, previous?: GlassToastData): GlassToastData => {
    const type = options.type ?? previous?.type ?? 'default';
    const typeChanged = !!previous && type !== previous.type;
    return {
      ...previous,
      ...options,
      id: options.id ?? previous?.id ?? `toast-${++ids}`,
      type,
      duration: options.duration ?? (typeChanged ? undefined : previous?.duration) ?? (type === 'loading' ? Infinity : defaultDuration),
      priority: options.priority ?? (typeChanged ? undefined : previous?.priority) ?? (type === 'error' ? 'assertive' : 'polite'),
      version: (previous?.version ?? 0) + 1,
      order: previous?.order ?? ++orders,
    };
  };
  const update = (id: string, options: Message) => {
    const index = toasts.findIndex((item) => item.id === id);
    if (index === -1) return false;
    const next = [...toasts];
    next[index] = complete({ ...resolve(options), id }, toasts[index]);
    toasts = next;
    notify();
    return true;
  };
  const add = (options: GlassToastOptions) => {
    const existing = options.id ? toasts.find((item) => item.id === options.id) : undefined;
    if (existing) {
      update(existing.id, options);
      return existing.id;
    }
    const added = complete(options);
    toasts = [added, ...toasts];
    notify();
    return added.id;
  };
  const close = (id: string, reason: GlassToastDismissReason) => {
    const found = toasts.find((item) => item.id === id);
    if (!found) return false;
    let canceled = false;
    found.onDismiss?.({
      reason,
      cancel: () => {
        canceled = true;
      },
      get canceled() {
        return canceled;
      },
    });
    if (canceled) return false;
    toasts = toasts.filter((item) => item.id !== id);
    notify();
    return true;
  };
  const typed = (type: GlassToastType) => (message: Message, options?: GlassToastOptions) => add({ ...resolve(message, options), type });

  const toaster: GlassToastQueue = Object.assign((message: Message, options?: GlassToastOptions) => add(resolve(message, options)), {
    success: typed('success'),
    error: typed('error'),
    info: typed('info'),
    warning: typed('warning'),
    loading: typed('loading'),
    promise: <Value,>(promise: Promise<Value> | (() => Promise<Value>), messages: { loading: Message; success?: PromiseMessage<Value>; error?: PromiseMessage<unknown> }, options?: GlassToastOptions) => {
      const id = add({ ...resolve(messages.loading, options), type: 'loading' });
      const settle = (type: GlassToastType, message: Message) => {
        if (message === undefined) close(id, 'imperative');
        else update(id, { ...resolve(message), type });
      };
      const running = typeof promise === 'function' ? promise() : promise;
      running.then(
        (value) => settle('success', typeof messages.success === 'function' ? messages.success(value) : messages.success),
        (error: unknown) => settle('error', typeof messages.error === 'function' ? messages.error(error) : messages.error),
      );
      return id;
    },
    update,
    dismiss: (id?: string) => {
      for (const item of id === undefined ? toasts : toasts.filter((t) => t.id === id)) close(item.id, 'imperative');
    },
    toasts: () => toasts,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  });
  closers.set(toaster, close);
  return toaster;
}

/** Shows a toast from anywhere: `toast('Saved')`, `toast.success(…)`, `toast.promise(save(), { loading, success, error })`. The GlassToaster you place shows it. */
export const toast: GlassToastQueue = createToaster();

const closeToast = (toaster: GlassToastQueue, id: string, reason: GlassToastDismissReason) => closers.get(toaster)?.(id, reason) ?? false;

// ── The timers (UI SDK's) ──

type Countdown = { version: number; duration: number; remaining: number; startedAt?: number; timer?: ReturnType<typeof setTimeout> };

/** The countdowns of the toasts on the screen. They stand still while anything pauses them, and one alone while it is held (its action is pending). */
function createTimers(expire: (id: string) => boolean) {
  const countdowns = new Map<string, Countdown>();
  const reasons = new Set<string>();
  const held = new Set<string>();
  let shown: readonly GlassToastData[] = [];
  let patience = 1;
  const stop = (countdown: Countdown) => {
    if (countdown.startedAt === undefined) return;
    clearTimeout(countdown.timer);
    countdown.remaining -= Date.now() - countdown.startedAt;
    countdown.startedAt = countdown.timer = undefined;
  };
  const start = (id: string, countdown: Countdown) => {
    if (countdown.startedAt !== undefined || !Number.isFinite(countdown.remaining)) return;
    countdown.startedAt = Date.now();
    countdown.timer = setTimeout(
      () => {
        countdown.startedAt = countdown.timer = undefined;
        countdown.remaining = 0;
        // (A toast whose `onDismiss` keeps it has its whole time again.)
        if (!expire(id) && countdowns.get(id) === countdown) {
          countdown.remaining = countdown.duration;
          apply();
        }
      },
      Math.max(0, countdown.remaining),
    );
  };
  const apply = () => {
    for (const [id, countdown] of countdowns) if (!shown.some((item) => item.id === id)) stop(countdown);
    for (const item of shown) {
      let countdown = countdowns.get(item.id);
      if (!countdown || countdown.version !== item.version) {
        if (countdown) stop(countdown);
        const duration = item.duration * patience;
        countdown = { version: item.version, duration, remaining: duration };
        countdowns.set(item.id, countdown);
      }
      if (reasons.size || held.has(item.id)) stop(countdown);
      else start(item.id, countdown);
    }
  };
  return {
    /** The toasts on the screen now, and the ids still in the queue. */
    update(next: readonly GlassToastData[], queued: ReadonlySet<string>) {
      shown = next;
      for (const [id, countdown] of countdowns) {
        if (queued.has(id)) continue;
        stop(countdown);
        countdowns.delete(id);
        held.delete(id);
      }
      apply();
    },
    pause(reason: string) {
      reasons.add(reason);
      apply();
    },
    resume(reason: string) {
      if (reasons.delete(reason)) apply();
    },
    hold(id: string, on: boolean) {
      if (on) held.add(id);
      else held.delete(id);
      apply();
    },
    /** How much longer than asked a toast shows (the system's setting for who needs more time). */
    stretch(by: number) {
      patience = Math.max(1, by);
    },
    destroy() {
      for (const countdown of countdowns.values()) stop(countdown);
      countdowns.clear();
    },
  };
}

// ── The swipe (UI SDK's) ──

type Direction = 'up' | 'down' | 'left' | 'right';
type Side = 'top' | 'bottom';
type Align = 'start' | 'center' | 'end';
/** How far a finger goes before it is a swipe, how far a swipe dismisses, and how fast a flick does (dp, dp/ms). */
const SWIPE = { slop: 8, threshold: 40, flick: 0.3 };

/** Towards the edge the stack stands on, and towards its side of the screen. */
function swipeDirections(side: Side, align: Align): Direction[] {
  const rtl = I18nManager.isRTL;
  const directions: Direction[] = [side === 'top' ? 'up' : 'down'];
  if (align === 'end') directions.push(rtl ? 'left' : 'right');
  if (align === 'start') directions.push(rtl ? 'right' : 'left');
  return directions;
}
const along = (direction: Direction, x: number, y: number) => (direction === 'up' ? -y : direction === 'down' ? y : direction === 'left' ? -x : x);
/** The way a toast does not go it gives a little, and less and less. */
const resist = (distance: number) => Math.sign(distance) * 4 * Math.log1p(Math.abs(distance) / 4);
/** Which way a finger has set off: undefined while it is too early to say, null where no toast goes. */
function swipeAxis(x: number, y: number, directions: Direction[]): 'x' | 'y' | null | undefined {
  if (Math.hypot(x, y) < SWIPE.slop) return undefined;
  const axis = Math.abs(x) > Math.abs(y) ? 'x' : 'y';
  const allowed = directions.some((d) => (axis === 'x' ? d === 'left' || d === 'right' : d === 'up' || d === 'down'));
  return allowed ? axis : null;
}
function swipeOffset(x: number, y: number, axis: 'x' | 'y', directions: Direction[]) {
  const free = (value: number, negative: Direction, positive: Direction) => ((value < 0 && directions.includes(negative)) || (value > 0 && directions.includes(positive)) ? value : resist(value));
  return axis === 'x' ? { x: free(x, 'left', 'right'), y: 0 } : { x: 0, y: free(y, 'up', 'down') };
}

// ── The look ──

/**
 * The toast's own glass: that of every surface that opens over the page (Dialog's pane,
 * GlassPopup's surfaces and the accordion have the same values). Card's saturation under a 60%
 * tint (white, or black on a dark page), a 10.25 px frost that lets 11% of the sharp page through
 * and is a little heavier at the rim, a bend that stays close to the edge, and a 0.3 px line:
 * black at 8% on light glass, white at 79% on dark. No light of its own: a toast is a surface.
 */
const TINT = 0.6;
const BLUR = 10.25;
const OPTICS: GlassOptics = {
  bendMode: 'radial',
  borderColor: '#000000',
  borderAlpha: 0.08,
  borderWidth: 0.3,
  frostMix: 0.89,
  frostEdge: 1.15,
  saturation: 1.5,
  refraction: 1,
  bendDepth: 0.7,
  bendCurve: 12,
  dispersion: 0,
  magnify: 0,
  light: 0,
  shadow: 0,
};
const DARK = { tintColor: '#000000', borderColor: '#ffffff', borderAlpha: 0.79 };
/** A toast's corners, and the width of the stack (never wider than the screen less the room at its sides). */
const ROUND = 22;
const WIDTH = 360;
/** The gap between the toasts of an open stack. Closed, each toast behind the newest shows PEEK past the one before it and is SHRINK smaller. */
const GAP = 10;
const PEEK = 10;
const SHRINK = 0.05;
/** The header of an open list: how tall its row is, and the room it takes with the gap under it. */
const ROW = 44;
const HEAD = ROW + 10;
/**
 * The header's row has no glass to show, and no edge: the list's name has to read over whatever the
 * list covers, and what makes it read has nowhere it begins. On the web that is a backdrop blur
 * that grows from nothing through masks; here it is a patch of the page's own colour, `cover` of
 * it, that fades out over `soft` at its edge, `spread` past the row on every side. It ends under
 * the first toast. Read as the header renders, so it can be tuned.
 */
export const HAZE = { cover: 0.72, spread: 24, soft: 24 };
/**
 * A toast comes up once the page has leant in half way: `wait` is that share of the lean's time
 * (GATHER.in). It then grows from `from` of its size on a spring, a little past its size and
 * settled, while it fades up; the page lets go under it as it lands. The spring is the one
 * Dialog's pane rises on: mass 1, stiffness 256, damping 19.2 (omega 16, zeta 0.6). The page
 * softens around the place it leans in towards in a ring of blur `haze` px wide, wider for a
 * toast than for anything else that leans the page (GATHER.haze in glass-gather.ts, which Sweep
 * keeps). Read as each toast arrives, so it can be tuned.
 */
export const ARRIVE = { wait: 0.5, from: 0.8, mass: 1, stiffness: 256, damping: 19.2, haze: 40 };
/**
 * A toast goes where it stands, as a notification does when its cross is pressed: within `time`
 * seconds what it says blurs away (to `blur` px, a fifth of that on the very first frame), and
 * the glass fades as it grows to `scale` of its size, so the page shows sharp through it before
 * it has gone. The cross in its corner is gone on that first frame. Closed from its corner or
 * with a button, left by itself or cleared with the list, every toast goes this way; one that is
 * swiped away does too, on its way off to the side. Read as each toast leaves, so it can be tuned.
 */
export const LEAVE = { time: 0.15, blur: 10, scale: 1.03 };
/** How long after a toast is shown the page begins to lean in for it (ms): by then a toast that was only passing through has gone. */
const LEAD = 48;

/** How long the arrival's spring is under way (s): until it is within a five-hundredth of its rest. */
function springTime({ mass, stiffness, damping }: { mass: number; stiffness: number; damping: number }) {
  const omega = Math.sqrt(Math.max(1, stiffness) / Math.max(0.05, mass));
  const zeta = Math.max(0.05, damping / (2 * Math.sqrt(Math.max(1, stiffness) * Math.max(0.05, mass))));
  return Math.min(3, Math.max(0.15, Math.log(500) / (Math.min(zeta, 1) * omega)));
}

/** The stack's own motion: a toast moving back, apart, or to its new height. */
const STACK = { duration: 450, easing: Easing.bezier(0.22, 1, 0.36, 1) };
/** One that has been swiped goes on its way on this. */
const SWIPED = { duration: 300, easing: Easing.bezier(0.32, 0.72, 0, 1) };
// CSS's `ease-out`.
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1);
/** What a toast says blurs away from a fifth of the way in: CSS's `linear(0.2, 0.55, 0.8, 0.93, 1)`. */
const BLURS = [0.2, 0.55, 0.8, 0.93, 1];
const blurEase = (t: number) => {
  const at = clamp(t) * (BLURS.length - 1);
  const i = Math.min(BLURS.length - 2, Math.floor(at));
  return lerp(BLURS[i], BLURS[i + 1], at - i);
};

const faded = (color: string, alpha: number) => {
  const c = resolveColor(color);
  return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${alpha})`;
};

/** The words in what a toast shows, for a screen reader. */
function wordsOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(wordsOf).join('');
  const props = node && typeof node === 'object' && 'props' in node ? (node.props as { children?: ReactNode } | null) : null;
  return props ? wordsOf(props.children) : '';
}

/** Text of yours in the toast's own type; anything else as it is. */
function Words({ children, style }: { children?: ReactNode; style: StyleProp<TextStyle> }) {
  const plain = typeof children === 'string' || typeof children === 'number' || (Array.isArray(children) && children.every((child) => typeof child === 'string' || typeof child === 'number'));
  return plain ? <Text style={style}>{children}</Text> : <>{children}</>;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => live && setReduced(value),
      () => {},
    );
    const watch = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      live = false;
      watch.remove();
    };
  }, []);
  return reduced;
}

// ── The stack ──

export type GlassToasterProps = {
  /** Renders each toast, with `GlassToast` and its parts. Left out, every toast is a `GlassToast` with its icon, title, description, cancel button and action. */
  children?: (toast: GlassToastData, item: GlassToastItem) => ReactNode;
  /** The queue it shows (default: the shared `toast`). */
  toaster?: GlassToastQueue;
  /** The edge of the screen it stands on (default `top`). A swipe towards it dismisses a toast. */
  side?: Side;
  /** Where along that edge (default `end`). A swipe towards that side dismisses a toast too. */
  align?: Align;
  /** How many toasts show at once (default 3). Older ones wait, with their timers stopped, until there is room. */
  maxVisible?: number;
  /** The stack is always a list (default `false`: a pile until it is pressed). */
  expanded?: boolean;
  /** The page leans in towards a toast as it arrives, and ripples as it lets go (default `true`). `false` leaves the page still. */
  gather?: boolean;
  /** How far the stack keeps from the edges of the screen (default 16), past `insets`. */
  offset?: number;
  /** The room the system's bars take, as `useSafeAreaInsets()` gives it. Default: the status bar, and 24 at the bottom. */
  insets?: { top?: number; bottom?: number; left?: number; right?: number };
  /** How wide the stack is (default 360), and never wider than the screen less its offsets. */
  width?: number;
  /** A name for the list, shown at the start of its header while the stack is open (Notifications, an app's name). Left out, the header is its two buttons alone. */
  title?: ReactNode;
  /** The words of the stack's own buttons, in the app's language (default `{ less: 'Show less', clear: 'Clear', more: 'Show all', close: 'Close' }`). `more` and `close` are a screen reader's. */
  labels?: { less?: string; clear?: string; more?: string; close?: string };
  /** What a screen reader hears once a toast's button has been pending for a second (default `Loading`). An empty string says nothing. */
  pendingAnnouncement?: string;
  /** The toasts' glass: how much tint covers the page (0–1, default 0.6: white on a light page, black on a dark one). */
  tint?: number;
  /** The toasts' glass: how much the page is frosted, like CSS `blur()` (default 10.25). */
  blur?: number;
  /** Fine-tuning of the toasts' glass, merged over their own. */
  optics?: GlassOptics;
  /** The text's colour. Default: what reads on the glass (dark on light glass, white on dark). */
  textColor?: string;
  /** The action's label, in a colour of yours (a brand's). Default: the text's. */
  actionColor?: string;
  /** Over the type of every toast's text (a font). */
  textStyle?: StyleProp<TextStyle>;
  /** The backdrop the glass bends. Default: the app (through GlassRoot). */
  backdrop?: GlassBackdropHandle | null;
};

type Glass = {
  tint: number;
  blur: number;
  optics: GlassOptics;
  ink: string;
  accent: string;
  tone: 'light' | 'dark';
  textStyle: StyleProp<TextStyle>;
  backdrop: GlassBackdropHandle | null | undefined;
  side: Side;
  directions: Direction[];
  gather: boolean;
  reduced: boolean;
  pendingAnnouncement: string;
  closeLabel: string;
  /** Whether a press on a toast opens the pile. */
  press: () => void;
  /** A finger is on a toast, or has left it. */
  touch: (on: boolean) => void;
  /** A toast's natural height, as it was laid out. */
  measure: (id: string, height: number) => void;
  /** The page leans in towards where the newest toast stands. */
  meet: (height: number) => void;
  /** A button of the toast is pending: its timer waits. */
  hold: (id: string, on: boolean) => void;
  close: (id: string, reason: GlassToastDismissReason) => boolean;
  /** The toast has gone. */
  done: (id: string) => void;
  /** A GlassToast shows this item; without one an item that leaves is gone at once. */
  seat: (id: string) => () => void;
};
const GlassContext = createContext<Glass | null>(null);

/** Where the stack has a toast: how far from its edge, at what size, how tall (undefined: not measured yet). */
type Place = { left: number; width: number; edge: number; y: number; scale: number; height: number | undefined; open: boolean };
type Seat = { item: GlassToastItem; place: Place };
const ToastContext = createContext<Seat | null>(null);

/**
 * One place on the screen has news at a time. Every toaster on the page stands here with its
 * queue and its place (`side` and `align`); when a toast arrives in one of them (a toast it has
 * not shown before, not one updated), those standing elsewhere with a queue of their own are
 * cleared, and their toasts leave as they always do (`dismiss()`, as the list's Clear button
 * has it). A stack in the same place, or one showing the same queue, is left alone.
 */
type Stand = { toaster: GlassToastQueue; place: string };
const stands = new Set<Stand>();
function useOneStand(toaster: GlassToastQueue, place: string) {
  useEffect(() => {
    const stand: Stand = { toaster, place };
    stands.add(stand);
    let seen = new Set(toaster.toasts().map((item) => item.id));
    const stop = toaster.subscribe(() => {
      const now = toaster.toasts().map((item) => item.id);
      const arrived = now.some((id) => !seen.has(id));
      seen = new Set(now);
      if (!arrived) return;
      for (const other of stands) {
        if (other.place !== place && other.toaster !== toaster && other.toaster.toasts().length) other.toaster.dismiss();
      }
    });
    return () => {
      stop();
      stands.delete(stand);
    };
  }, [toaster, place]);
}

/**
 * The stack of toasts. Place it once, under GlassRoot; `toast()` then shows a toast from
 * anywhere. It stands in the layer over the app, 16 from the edges of the screen: at the end of
 * the top edge (the top right corner; on a phone, across the top), or on the side and the end you give it.
 */
export function GlassToaster(props: GlassToasterProps) {
  const { toaster = toast, side = 'top', align = 'end' } = props;
  useOneStand(toaster, `${side} ${align}`);
  // The stack is in the layer over the app only while there are toasts: put there anew, it lies over whatever has opened since.
  const some = () => toaster.toasts().length > 0;
  const live = useSyncExternalStore(toaster.subscribe, some, some);
  const [up, setUp] = useState(live);
  if (live && !up) setUp(true);
  if (!up) return null;
  return (
    <GlassPortal>
      <Stack {...props} toaster={toaster} side={side} align={align} onEmpty={() => setUp(false)} />
    </GlassPortal>
  );
}

type Shown = { queue: readonly GlassToastData[]; maxVisible: number; items: readonly GlassToastItem[] };

/** The items for a queue as it is now: the newest `maxVisible`, and among them those on their way out, each with the place it had. */
function itemsOf(queue: readonly GlassToastData[], maxVisible: number, previous: readonly GlassToastItem[]) {
  const visible = queue.slice(0, Math.max(0, maxVisible));
  const leaving = previous.filter((item) => !visible.some((t) => t.id === item.toast.id)).map((item) => (item.leaving ? item : { ...item, leaving: true }));
  return [...visible.map((item, index) => ({ toast: item, index, leaving: false })), ...leaving].sort((a, b) => b.toast.order - a.toast.order);
}

function Stack({
  children,
  toaster,
  side,
  align,
  maxVisible = 3,
  expanded = false,
  gather = true,
  offset = 16,
  insets,
  width = WIDTH,
  title,
  labels,
  pendingAnnouncement = 'Loading',
  tint = TINT,
  blur = BLUR,
  optics,
  textColor,
  actionColor,
  textStyle,
  backdrop,
  onEmpty,
}: GlassToasterProps & { toaster: GlassToastQueue; side: Side; align: Align; onEmpty: () => void }) {
  const theme = useGlassTheme();
  const reduced = useReducedMotion();
  const queue = useSyncExternalStore(toaster.subscribe, toaster.toasts, toaster.toasts);
  const [shown, setShown] = useState<Shown>(() => ({ queue, maxVisible, items: itemsOf(queue, maxVisible, []) }));
  // (Derived during render. Several toasts dismissed at once are one change: each keeps the place it had, and none is first made the front one.)
  if (shown.queue !== queue || shown.maxVisible !== maxVisible) setShown({ queue, maxVisible, items: itemsOf(queue, maxVisible, shown.items) });
  const { items } = shown;
  const visible = items.filter((item) => !item.leaving);
  const [heights, setHeights] = useState<Readonly<Record<string, number>>>({});

  // How many toasts there are, those on their way out included, and how many of them are staying.
  const count = items.length;
  const staying = visible.length;
  // The stack is a pile until it is pressed, then a list until it is told to show less. A list of
  // one is a toast: it closes by itself. Not before the others have gone, though: a list that
  // folded while its toasts were leaving threw them at the edge as they faded.
  const [listed, setListed] = useState(false);
  if (listed && count < 2) setListed(false);
  const open = expanded || (listed && count > 1);
  const head = open && count > 1;
  const headed = head && staying > 1;
  // The header goes with the toasts it is about, and is kept for as long as it takes to fade.
  const [kept, setKept] = useState(count > 1);
  if (count > 1 && !kept) setKept(true);
  const fades = kept && count < 2;
  useEffect(() => {
    if (!fades) return;
    const timer = setTimeout(() => setKept(false), 320);
    return () => clearTimeout(timer);
  }, [fades]);
  const empty = count === 0 && !kept && queue.length === 0;
  const tellEmpty = useRef(onEmpty);
  useEffect(() => {
    tellEmpty.current = onEmpty;
  });
  useEffect(() => {
    if (empty) tellEmpty.current();
  }, [empty]);

  // Where the stack stands: the layer over the app, less the system's bars and the keyboard.
  const screen = useWindowDimensions();
  const layer = useRef<View>(null);
  const origin = useRef({ x: 0, y: 0 });
  const [size, setSize] = useState({ width: screen.width, height: screen.height });
  const [keyboard, setKeyboard] = useState<number | null>(null);
  useEffect(() => {
    const shows = Keyboard.addListener('keyboardDidShow', (e) => setKeyboard(e.endCoordinates.screenY));
    const hides = Keyboard.addListener('keyboardDidHide', () => setKeyboard(null));
    return () => {
      shows.remove();
      hides.remove();
    };
  }, []);
  const onLayer = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setSize((was) => (was.width === w && was.height === h ? was : { width: w, height: h }));
    layer.current?.measureInWindow((x, y) => {
      origin.current = { x, y };
    });
  };
  const gap = Math.max(0, offset);
  const before = gap + ((I18nManager.isRTL ? insets?.right : insets?.left) ?? 0);
  const after = gap + ((I18nManager.isRTL ? insets?.left : insets?.right) ?? 0);
  const wide = Math.max(0, Math.min(width, size.width - before - after));
  // (`left` is the start of the writing direction: React Native turns it round where that is the right.)
  const left = align === 'start' ? before : align === 'center' ? (size.width - wide) / 2 : size.width - after - wide;
  // (The keyboard covers the layer from here down; where the window makes room for it, the layer has ended above it.)
  const covered = keyboard === null ? 0 : Math.max(0, size.height - keyboard);
  const edge = gap + (side === 'top' ? (insets?.top ?? StatusBar.currentHeight ?? 0) : covered > 0 ? covered : (insets?.bottom ?? 24));

  // The stack's measures. Closed, the toasts behind the newest are as tall as it, a little smaller
  // each, and show 10 under it; open, each stands under the ones before it, below the list's
  // header. The stack looks the same on both sides of the screen, the newest on top and the rest
  // under it: at the top it hangs from its place, at the bottom it stands on it, so the newest is
  // lifted by whatever is under it. (A toast whose height is not known yet counts for nothing.)
  const tall = visible.reduce((sum, item) => sum + (heights[item.toast.id] ?? 0), 0);
  const front = visible.map((item) => heights[item.toast.id]).find((h) => h !== undefined);
  const stack = tall + Math.max(0, staying - 1) * GAP;
  const placeOf = (item: GlassToastItem): Place => {
    const own = heights[item.toast.id];
    const scale = open ? 1 : 1 - item.index * SHRINK;
    // Those in front of it.
    const over = visible.slice(0, item.index).reduce((sum, other) => sum + (heights[other.toast.id] ?? 0) + GAP, 0);
    const behind = Math.max(0, staying - 1 - item.index);
    const y = side === 'top' ? (open ? over + (head ? HEAD : 0) : item.index * PEEK) : open ? -(stack - over - (own ?? 0)) : -behind * PEEK;
    return { left, width: wide, edge, y, scale, height: open || item.index === 0 ? own : own === undefined ? undefined : (front ?? own), open };
  };
  // The header of a list at the bottom: above the list, a gap over its newest toast. It follows the
  // list as toasts come and go, and keeps the last place it had once there is no list to head:
  // what the stack measured while it had a header to show (two toasts or more that stay).
  const [held, setHeld] = useState(0);
  if (staying > 1 && tall > 0 && held !== stack) setHeld(stack);
  const lift = side === 'bottom' ? -(held + HEAD - ROW) : 0;

  // The timers: UI SDK's, for the toasts on the screen.
  const timers = useMemo(() => createTimers((id) => closeToast(toaster, id, 'timeout')), [toaster]);
  useEffect(() => {
    timers.update(
      items.filter((item) => !item.leaving).map((item) => item.toast),
      new Set(queue.map((item) => item.id)),
    );
  }, [timers, items, queue]);
  useEffect(() => () => timers.destroy(), [timers]);
  // An open list waits to be read, and nothing runs out while the app is away.
  const reading = listed && open && !expanded;
  useEffect(() => {
    if (!reading) return;
    timers.pause('list');
    return () => timers.resume('list');
  }, [timers, reading]);
  useEffect(() => {
    const look = (state: string) => (state === 'active' ? timers.resume('away') : timers.pause('away'));
    // (Who needs more time to read is asked about as the stack comes up.)
    AccessibilityInfo.getRecommendedTimeoutMillis(5000).then(
      (ms) => timers.stretch(ms / 5000),
      () => {},
    );
    const watch = AppState.addEventListener('change', look);
    return () => watch.remove();
  }, [timers]);

  // What is new is read out: all that came within a tenth of a second together, errors first.
  const announced = useRef(new Map<string, number>());
  const toAnnounce = useRef(new Map<string, GlassToastData>());
  const announcing = useRef<{ timer?: ReturnType<typeof setTimeout>; since?: number }>({});
  useEffect(() => {
    const now = items.filter((item) => !item.leaving).map((item) => item.toast);
    for (const item of now) {
      if (announced.current.get(item.id) === item.version) continue;
      announced.current.set(item.id, item.version);
      toAnnounce.current.set(item.id, item);
    }
    for (const id of announced.current.keys()) if (!queue.some((item) => item.id === id)) announced.current.delete(id);
    if (!toAnnounce.current.size) return;
    const wait = announcing.current;
    wait.since ??= Date.now();
    clearTimeout(wait.timer);
    wait.timer = setTimeout(
      () => {
        wait.since = undefined;
        const texts: Record<GlassToastData['priority'], string[]> = { assertive: [], polite: [] };
        for (const item of toAnnounce.current.values()) {
          if (!announced.current.has(item.id)) continue;
          const text = [item.title, item.description].map((node) => wordsOf(node).trim()).filter(Boolean).join('. ');
          if (text) texts[item.priority].push(text);
        }
        toAnnounce.current.clear();
        const all = [...texts.assertive, ...texts.polite];
        if (all.length) AccessibilityInfo.announceForAccessibility(all.join('. '));
      },
      Math.max(0, Math.min(100, wait.since + 400 - Date.now())),
    );
  }, [items, queue]);

  // Back folds the list into its pile.
  useEffect(() => {
    if (!reading) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setListed(false);
      return true;
    });
    return () => back.remove();
  }, [reading]);

  // A toast on its way out is gone once its motion is over; one that no GlassToast shows, at once.
  const seats = useRef(new Set<string>());
  const done = (id: string) => {
    timers.resume('touch');
    setShown((was) => (was.items.some((item) => item.leaving && item.toast.id === id) ? { ...was, items: was.items.filter((item) => !(item.leaving && item.toast.id === id)) } : was));
    setHeights((was) => {
      if (!(id in was) || toaster.toasts().some((item) => item.id === id)) return was;
      const { [id]: _gone, ...rest } = was;
      return rest;
    });
  };
  const finish = useRef(done);
  const latest = useRef({ left, wide, edge, size, staying, stack, open, side });
  useLayoutEffect(() => {
    finish.current = done;
    latest.current = { left, wide, edge, size, staying, stack, open, side };
  });
  useEffect(() => {
    const unseen = items.filter((item) => item.leaving && !seats.current.has(item.toast.id));
    if (!unseen.length) return;
    const timer = setTimeout(() => unseen.forEach((item) => finish.current(item.toast.id)), 0);
    return () => clearTimeout(timer);
  }, [items]);

  // Yours over the toast's own; a line colour or opacity of yours applies to dark glass too.
  const own = useMemo<GlassOptics>(
    () => ({ ...OPTICS, ...optics, dark: { ...DARK, ...(optics?.borderColor ? { borderColor: optics.borderColor } : null), ...(optics?.borderAlpha !== undefined ? { borderAlpha: optics.borderAlpha } : null), ...optics?.dark } }),
    [optics],
  );
  const tone = glassLook('clear', theme.surface, undefined, tint, own).tone;
  const ink = textColor ?? (tone === 'light' ? '#171717' : '#ffffff');
  const canOpen = !open && count > 1;
  const glass: Glass = {
    tint,
    blur,
    optics: own,
    ink,
    accent: actionColor ?? ink,
    tone,
    textStyle,
    backdrop,
    side,
    directions: swipeDirections(side, align),
    gather,
    reduced,
    pendingAnnouncement,
    closeLabel: labels?.close ?? 'Close',
    press: () => {
      if (canOpen) setListed(true);
    },
    touch: (on) => (on ? timers.pause('touch') : timers.resume('touch')),
    measure: (id, height) => setHeights((was) => (Math.abs((was[id] ?? -1) - height) < 0.01 ? was : { ...was, [id]: height })),
    meet: (height) => {
      const at = latest.current;
      // At the bottom the newest stands on the toasts behind it: under the header of a list, 10 over each in a pile.
      const y =
        at.side === 'top'
          ? at.edge + (at.open && at.staying > 1 ? HEAD : 0) + height / 2
          : at.size.height - at.edge - (at.open ? at.stack : height + Math.max(0, at.staying - 1) * PEEK) + height / 2;
      const x = at.left + at.wide / 2;
      gatherPage({ x: origin.current.x + (I18nManager.isRTL ? at.size.width - x : x), y: origin.current.y + y }, { haze: ARRIVE.haze });
    },
    hold: timers.hold,
    close: (id, reason) => closeToast(toaster, id, reason),
    done,
    seat: (id) => {
      seats.current.add(id);
      return () => void seats.current.delete(id);
    },
  };

  return (
    <GlassContext.Provider value={glass}>
      <View ref={layer} collapsable={false} pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={onLayer}>
        {/* A press outside an open list folds it. */}
        {reading ? <View accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => true} onResponderGrant={() => setListed(false)} /> : null}
        {items.map((item) => (
          <ToastContext.Provider key={item.toast.id} value={{ item, place: placeOf(item) }}>
            {children ? children(item.toast, item) : <PlainToast />}
          </ToastContext.Provider>
        ))}
        {/* For a screen reader the pile is opened by what shows of it under the newest toast. */}
        {canOpen && staying > 1 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={labels?.more ?? 'Show all'}
            accessibilityState={{ expanded: false }}
            onPress={() => setListed(true)}
            style={[styles.more, { left, width: wide, height: (staying - 1) * PEEK }, side === 'top' ? { top: edge + (front ?? 0) } : { bottom: edge }]}
          />
        ) : null}
        {count > 1 || kept ? (
          <ToastHead
            shown={headed}
            reduced={reduced}
            side={side}
            style={side === 'top' ? { left, width: wide, top: edge } : { left, width: wide, bottom: edge }}
            lift={lift}
            title={title}
            ink={ink}
            textStyle={textStyle}
            surface={theme.surface}
            backdrop={backdrop}
            less={expanded ? undefined : (labels?.less ?? 'Show less')}
            clear={labels?.clear ?? 'Clear'}
            onLess={() => setListed(false)}
            // (The list stays a list while its toasts go: it closes once they have.)
            onClear={() => toaster.dismiss()}
          />
        ) : null}
      </View>
    </GlassContext.Provider>
  );
}

/** A toast as the toaster renders it when you do not. */
function PlainToast() {
  const seat = useContext(ToastContext);
  const cancel = seat?.item.toast.cancel;
  return (
    <GlassToast>
      <View style={styles.text}>
        <GlassToastTitle />
        <GlassToastDescription />
      </View>
      {cancel ? <GlassToastClose action={cancel.onCancel}>{cancel.label}</GlassToastClose> : null}
      <GlassToastAction />
    </GlassToast>
  );
}

// ── The header of an open list ──

/**
 * The header of an open list, as a notification centre has it: the list's name, a button that
 * folds the list back into a pile, and one that clears it. The clear button is a cross until a
 * finger is on it; then it opens into its word, and the other folds into an arrow. Both are
 * button glass, small and solid (tint 1), so they read over whatever the list covers, and they
 * take the light of a press. The row they stand in is a soft patch of the page's colour with no
 * edge (HAZE), and is nothing else: the name reads on it, in the tone of the toasts' glass. It
 * stands over the list on both sides of the screen: at the top of the stack, or lifted from its
 * bottom by the list under it (`lift`).
 */
function ToastHead({
  shown,
  reduced,
  side,
  style,
  lift,
  title,
  ink,
  textStyle,
  surface,
  backdrop,
  less,
  clear,
  onLess,
  onClear,
}: {
  shown: boolean;
  reduced: boolean;
  side: Side;
  style: ViewStyle;
  lift: number;
  title: ReactNode;
  ink: string;
  textStyle: StyleProp<TextStyle>;
  surface: string;
  backdrop: GlassBackdropHandle | null | undefined;
  less?: string;
  clear: string;
  onLess: () => void;
  onClear: () => void;
}) {
  const [clearing, setClearing] = useState(false);
  if (clearing && !shown) setClearing(false);
  // Hidden, it waits 8 nearer the list.
  const at = lift + (shown ? 0 : 8);
  const [seen] = useState(() => new Animated.Value(0));
  const [y] = useState(() => new Animated.Value(at));
  useEffect(() => {
    const fade = Animated.timing(seen, { toValue: shown ? 1 : 0, duration: 300, easing: EASE_OUT, useNativeDriver: true });
    fade.start();
    return () => fade.stop();
  }, [seen, shown]);
  useEffect(() => {
    const move = Animated.timing(y, { toValue: at, duration: reduced ? 0 : 300, easing: EASE_OUT, useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [y, at, reduced]);
  const haze = faded(surface, HAZE.cover);
  return (
    <Animated.View
      pointerEvents={shown ? 'box-none' : 'none'}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
      style={[styles.head, style, { opacity: seen, transform: [{ translateY: y }] }]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: ROW / 2, backgroundColor: haze, boxShadow: `0 0 ${HAZE.soft}px ${HAZE.spread}px ${haze}` }]} />
      <View pointerEvents="none" style={styles.name}>
        {typeof title === 'string' || typeof title === 'number' ? (
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.nameText, { color: ink }, textStyle]}>
            {title}
          </Text>
        ) : (
          title
        )}
      </View>
      {less !== undefined ? (
        <HeadButton word={less} shown={!clearing} backdrop={backdrop} textStyle={textStyle} onPress={onLess}>
          {/* Towards the pile: the list folds up at the top of the screen, down at the bottom. */}
          {(color) => <Glyph color={color} size={12} width={1.25} lines={side === 'top' ? UP : DOWN} />}
        </HeadButton>
      ) : null}
      <HeadButton word={clear} shown={clearing} backdrop={backdrop} textStyle={textStyle} onPress={onClear} onReach={setClearing}>
        {(color) => <Glyph color={color} size={12} width={1.25} lines={CROSS} />}
      </HeadButton>
    </Animated.View>
  );
}

/**
 * A button of the header: its word or its icon, changing as GlassReveal has it. The word takes the
 * icon's place: the two lie one over the other at the button's leading edge and fade through each
 * other while the button, and the room at its sides (10 about the icon, 14 about the word), goes
 * from one's size to the other's. `onReach`: a finger is on it.
 */
function HeadButton({ word, shown, children, backdrop, textStyle, onPress, onReach }: { word: string; shown: boolean; children: (color: string) => ReactNode; backdrop: GlassBackdropHandle | null | undefined; textStyle: StyleProp<TextStyle>; onPress: () => void; onReach?: (on: boolean) => void }) {
  const theme = useGlassTheme();
  const ink = glassLook('clear', theme.surface, undefined, 1, undefined).tone === 'light' ? '#171717' : '#ffffff';
  const [wide, setWide] = useState(0);
  const [open] = useState(() => new Animated.Value(shown ? 1 : 0));
  useEffect(() => {
    const run = Animated.timing(open, { toValue: shown ? 1 : 0, ...GLASS_REVEAL, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [open, shown]);
  const pad = open.interpolate({ inputRange: [0, 1], outputRange: [10, 14] });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={word} hitSlop={6} onPress={onPress} onPressIn={() => onReach?.(true)} onPressOut={() => onReach?.(false)}>
      <GlassLayer tint={1} pull={false} backdrop={backdrop}>
        <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.headButton, { width: open.interpolate({ inputRange: [0, 1], outputRange: [32, wide + 28] }) }]}>
          {/* (The word lies in a room of its own: the button that cuts it never wraps it.) */}
          <Animated.View style={[styles.face, styles.room, { left: pad, opacity: open }]}>
            <Text numberOfLines={1} onLayout={(e) => setWide(e.nativeEvent.layout.width)} style={[styles.headWord, { color: ink }, textStyle]}>
              {word}
            </Text>
          </Animated.View>
          <Animated.View style={[styles.face, { left: pad, opacity: open.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>{children(ink)}</Animated.View>
        </Animated.View>
      </GlassLayer>
    </Pressable>
  );
}

// ── A toast ──

export type GlassToastProps = {
  /** The toast's content: its parts, and anything of yours. Left out: the title, the description and the action. */
  children?: ReactNode;
  /** What stands before the text, in place of the type's icon (an avatar, an app's mark): an element, or a function given the text's colour and the icon's size. `null`: nothing. */
  icon?: ReactNode | ((color: string, size: number) => ReactNode);
  /** Corner radius (default 22). */
  radius?: number;
  /** On the row the content stands in (its padding, its gap). */
  style?: StyleProp<ViewStyle>;
};

/** The toast, for the parts on it: a press on one of its buttons lights the glass around it. */
const PaneContext = createContext<(event: GestureResponderEvent, height: number) => void>(() => {});

type Gesture = { x: number; y: number; axis: 'x' | 'y' | null | undefined; samples: { x: number; y: number; t: number }[] };

/** One toast: a pane of glass in the stack. Inside a `GlassToaster` only. */
export function GlassToast({ children, icon, radius = ROUND, style }: GlassToastProps) {
  const glass = useContext(GlassContext);
  const seat = useContext(ToastContext);
  if (!glass || !seat) throw new Error('GlassToast must be used inside <GlassToaster>.');
  const { item, place } = seat;
  const { leaving, index } = item;
  const { id, dismissible = true } = item.toast;
  const { reduced } = glass;
  const isFront = index === 0;

  const [motion] = useState(() => ({
    opacity: new Animated.Value(0),
    /** The size its place gives it, on its way there. */
    scale: new Animated.Value(1),
    y: new Animated.Value(0),
    /** Where the finger has it. */
    dx: new Animated.Value(0),
    dy: new Animated.Value(0),
    height: new Animated.Value(0),
    /** What it says: whether it is to be seen, and how far it has blurred away. */
    says: new Animated.Value(1),
    gone: new Animated.Value(0),
  }));
  const pane = useRef<View>(null);
  const layer = useRef<GlassLayerRef>(null);
  const gesture = useRef<Gesture>({ x: 0, y: 0, axis: null, samples: [] });
  /** The way it was swiped off. */
  const swiped = useRef<Direction | null>(null);
  /** It has begun to arrive: until then it is put where it stands, from then on it goes there. The arrival's spring is under way until `until`, after `from`. */
  const arrival = useRef({ begun: false, from: 0, until: 0 });
  const left = useRef(false);
  const latest = useRef({ glass, place, leaving, isFront });
  useLayoutEffect(() => {
    latest.current = { glass, place, leaving, isFront };
  });
  const { seat: take } = glass;
  const seated = useRef(take);
  useEffect(() => seated.current(id), [id]);

  const own = place.height;
  const ready = own !== undefined;
  // The stack's transitions: place, size and height, each from where it is.
  useLayoutEffect(() => {
    if (leaving || own === undefined) return;
    if (!arrival.current.begun || reduced) return motion.height.setValue(own);
    const run = Animated.timing(motion.height, { toValue: own, ...STACK, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [motion, own, leaving, reduced]);
  useLayoutEffect(() => {
    if (leaving) return;
    if (!arrival.current.begun || reduced) motion.y.setValue(place.y);
    else Animated.timing(motion.y, { toValue: place.y, ...STACK, useNativeDriver: true }).start();
  }, [motion, place.y, leaving, reduced]);
  useLayoutEffect(() => {
    if (leaving) return;
    const { begun, from, until } = arrival.current;
    const now = Date.now();
    if (!begun || reduced) motion.scale.setValue(place.scale * (isFront && !begun && !reduced ? ARRIVE.from : 1));
    else if (now < until) Animated.spring(motion.scale, { toValue: place.scale, mass: ARRIVE.mass, stiffness: ARRIVE.stiffness, damping: ARRIVE.damping, delay: Math.max(0, from - now), useNativeDriver: true }).start();
    else Animated.timing(motion.scale, { toValue: place.scale, ...STACK, useNativeDriver: true }).start();
  }, [motion, place.scale, leaving, isFront, reduced]);
  // A toast behind the newest is as tall as the newest, and says nothing until the pile is opened
  // into a list. (It goes quiet a moment late: by then the newer toast has come up over it.)
  const speaks = isFront || place.open;
  useEffect(() => {
    if (leaving) return;
    Animated.timing(motion.says, { toValue: speaks ? 1 : 0, duration: 200, delay: speaks ? 0 : 300, easing: EASE_OUT, useNativeDriver: true }).start();
  }, [motion, speaks, leaving]);

  // It arrives, once its height is known. The newest toast is met by the page: it leans in towards
  // the middle of where the toast will stand (its place, whatever size it has while it grows).
  // Only a toast that has come to stay: when every toast is dismissed at once, those that were
  // waiting for room are shown and taken away again within a few milliseconds, and the page would
  // lean in and ripple for toasts nobody sees. So the lean begins LEAD ms after the toast is
  // shown, if it is still there, and the toast waits that much longer to come up.
  useEffect(() => {
    if (!ready || arrival.current.begun) return;
    const now = latest.current;
    const met = now.glass.gather && !now.glass.reduced && now.isFront && !now.leaving && canGather();
    if (met) {
      setTimeout(() => {
        const then = latest.current;
        if (!then.leaving) then.glass.meet(then.place.height ?? 0);
      }, LEAD);
    }
    // With the page leaning in, the toast waits for it; otherwise it comes at once.
    const wait = met ? LEAD + Math.round(GATHER.in * ARRIVE.wait) : 0;
    const from = Date.now() + wait;
    arrival.current = { begun: true, from, until: from + springTime(ARRIVE) * 1000 + 50 };
    if (now.leaving) return;
    Animated.timing(motion.opacity, { toValue: 1, duration: 200, delay: wait, easing: EASE_OUT, useNativeDriver: true }).start();
    if (now.isFront && !now.glass.reduced) {
      Animated.spring(motion.scale, { toValue: now.place.scale, mass: ARRIVE.mass, stiffness: ARRIVE.stiffness, damping: ARRIVE.damping, delay: wait, useNativeDriver: true }).start();
    }
  }, [motion, ready]);

  // It goes where it stands, or the way it was swiped.
  useEffect(() => {
    const { place: at, glass: now } = latest.current;
    if (!leaving) {
      if (!left.current) return;
      // It was on its way out and is wanted again (there is room for it once more).
      left.current = false;
      swiped.current = null;
      const back = [motion.gone, motion.dx, motion.dy].map((value) => Animated.timing(value, { toValue: 0, duration: 200, easing: EASE_OUT, useNativeDriver: true }));
      Animated.parallel([...back, Animated.timing(motion.opacity, { toValue: 1, duration: 250, easing: EASE_OUT, useNativeDriver: true })]).start();
      return;
    }
    left.current = true;
    const time = Math.max(0, LEAVE.time) * 1000;
    const ways = [Animated.timing(motion.opacity, { toValue: 0, duration: time, easing: EASE_OUT, useNativeDriver: true })];
    if (!now.reduced) {
      ways.push(Animated.timing(motion.scale, { toValue: at.scale * LEAVE.scale, duration: time, easing: EASE_OUT, useNativeDriver: true }));
      ways.push(Animated.timing(motion.gone, { toValue: 1, duration: time, easing: blurEase, useNativeDriver: true }));
      const to = swiped.current;
      if (to) {
        const x = to === 'left' ? -1.1 * at.width : to === 'right' ? 1.1 * at.width : 0;
        const y = to === 'up' ? -(at.height ?? 0) : to === 'down' ? (at.height ?? 0) : 0;
        ways.push(Animated.timing(motion.dx, { toValue: x, ...SWIPED, useNativeDriver: true }), Animated.timing(motion.dy, { toValue: y, ...SWIPED, useNativeDriver: true }));
      }
    }
    Animated.parallel(ways).start(({ finished }) => {
      if (finished) latest.current.glass.done(id);
    });
  }, [motion, leaving, id]);

  // The swipe, and the press that opens the pile. A press on one of its buttons is the button's,
  // until the finger sets off a way a toast can go.
  const point = (e: GestureResponderEvent) => ({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, t: e.nativeEvent.timestamp });
  const down = (e: GestureResponderEvent) => {
    glass.touch(true);
    if (e.nativeEvent.touches.length > 1) return;
    const at = point(e);
    gesture.current = { x: at.x, y: at.y, axis: dismissible && !leaving ? undefined : null, samples: [at] };
  };
  const steer = (e: GestureResponderEvent) => {
    const g = gesture.current;
    if (g.axis !== undefined) return !!g.axis;
    const at = point(e);
    g.axis = swipeAxis(at.x - g.x, at.y - g.y, glass.directions);
    return !!g.axis;
  };
  const drag = (e: GestureResponderEvent) => {
    const g = gesture.current;
    if (!steer(e) || !g.axis || leaving) return;
    const at = point(e);
    g.samples.push(at);
    if (g.samples.length > 2) g.samples.shift();
    const to = swipeOffset(at.x - g.x, at.y - g.y, g.axis, glass.directions);
    motion.dx.setValue(to.x);
    motion.dy.setValue(to.y);
  };
  const up = (e: GestureResponderEvent, canceled: boolean) => {
    const g = gesture.current;
    const at = point(e);
    const x = at.x - g.x;
    const y = at.y - g.y;
    if (!g.axis) {
      // A press on the pile opens it: on a toast, not on one of its buttons, and not at the end of a swipe.
      if (!canceled && !leaving && Math.hypot(x, y) <= 6) glass.press();
      return;
    }
    const { axis } = g;
    g.axis = null;
    if (leaving) return;
    const [from, to] = g.samples;
    const elapsed = to ? Math.max(1, to.t - from.t) : Infinity;
    const direction = canceled
      ? undefined
      : glass.directions.find((way) => {
          const distance = along(way, axis === 'x' ? x : 0, axis === 'y' ? y : 0);
          const speed = to ? along(way, (to.x - from.x) / elapsed, (to.y - from.y) / elapsed) : 0;
          return distance >= SWIPE.threshold || (distance > SWIPE.slop && speed >= SWIPE.flick);
        });
    swiped.current = direction ?? null;
    if (direction && glass.close(id, 'swipe')) return;
    swiped.current = null;
    const back = reduced ? { duration: 0 } : STACK;
    Animated.parallel([Animated.timing(motion.dx, { toValue: 0, ...back, useNativeDriver: true }), Animated.timing(motion.dy, { toValue: 0, ...back, useNativeDriver: true })]).start();
  };
  const lifted = (e: GestureResponderEvent) => {
    if (e.nativeEvent.touches.length === 0) glass.touch(false);
  };

  // A press on a button in the toast lights the glass around it, as a choice in a menu does.
  const light = (event: GestureResponderEvent, height: number) => {
    const { pageX, pageY } = event.nativeEvent;
    pane.current?.measure((_x, _y, w, h, x, y) => {
      if (!(w > 0 && h > 0)) return;
      // (The soft light of a choice: the native glass reads `choice`, the height of what was chosen.)
      const how = { x: pageX - (x + w / 2), y: pageY - (y + h / 2), choice: height };
      layer.current?.light(how);
    });
  };

  const hidden = leaving || !speaks;
  return (
    <Animated.View
      ref={pane}
      collapsable={false}
      pointerEvents={leaving ? 'none' : 'auto'}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      onTouchStart={down}
      onTouchEnd={lifted}
      onTouchCancel={lifted}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponderCapture={steer}
      onResponderMove={drag}
      onResponderRelease={(e) => up(e, false)}
      onResponderTerminate={(e) => up(e, true)}
      onResponderTerminationRequest={() => !gesture.current.axis}
      style={[
        styles.toast,
        glass.side === 'top' ? { top: place.edge } : { bottom: place.edge },
        {
          left: place.left,
          width: place.width,
          zIndex: 100 - index,
          opacity: motion.opacity,
          transform: [{ translateX: motion.dx }, { translateY: Animated.add(motion.y, motion.dy) }, { scale: motion.scale }],
        },
      ]}>
      <Animated.View style={ready ? { height: motion.height } : null}>
        <GlassLayer ref={layer} material="clear" tint={glass.tint} blur={glass.blur} swell={false} radius={radius} optics={glass.optics} backdrop={glass.backdrop} style={styles.fill}>
          {/* A soft shadow under the glass: the toast stands off the page. An outer box shadow never paints inside its own box. */}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.shadow, { borderRadius: radius }]} />
          {/* What the toast says, cut to the toast's height. As the toast goes it blurs away. */}
          <Animated.View style={[styles.clip, { borderRadius: radius, opacity: motion.says, filter: [{ blur: motion.gone.interpolate({ inputRange: [0, 1], outputRange: [0, LEAVE.blur] }) }] }]}>
            <View onLayout={(e: LayoutChangeEvent) => glass.measure(id, e.nativeEvent.layout.height)} style={[styles.row, style]}>
              <PaneContext.Provider value={light}>
                {icon === undefined ? <TypeIcon type={item.toast.type} color={glass.ink} still={reduced} /> : typeof icon === 'function' ? icon(glass.ink, 20) : icon}
                {children ?? (
                  <>
                    <View style={styles.text}>
                      <GlassToastTitle />
                      <GlassToastDescription />
                    </View>
                    <GlassToastAction />
                  </>
                )}
              </PaneContext.Provider>
            </View>
          </Animated.View>
        </GlassLayer>
        {dismissible && !leaving && speaks ? <ToastCorner /> : null}
      </Animated.View>
    </Animated.View>
  );
}

function useToast(part: string) {
  const glass = useContext(GlassContext);
  const seat = useContext(ToastContext);
  if (!glass || !seat) throw new Error(`${part} must be used inside <GlassToast>.`);
  return { glass, toast: seat.item.toast };
}

export type GlassToastTextProps = { children?: ReactNode; style?: StyleProp<TextStyle> };

/** The toast's title; its `title` when it has no children. Put it in a column with the description. */
export function GlassToastTitle({ children, style }: GlassToastTextProps) {
  const { glass, toast: own } = useToast('GlassToastTitle');
  const content = children ?? own.title;
  if (content === null || content === undefined) return null;
  return <Words style={[styles.title, { color: glass.ink }, glass.textStyle, style]}>{content}</Words>;
}

/** More detail under the title; the toast's `description` when it has no children. */
export function GlassToastDescription({ children, style }: GlassToastTextProps) {
  const { glass, toast: own } = useToast('GlassToastDescription');
  const content = children ?? own.description;
  if (content === null || content === undefined) return null;
  return <Words style={[styles.description, { color: faded(glass.ink, 0.7) }, glass.textStyle, style]}>{content}</Words>;
}

/** Runs a button of the toast: a Promise from its handler keeps the toast open and the button pending, and a rejection keeps the toast. */
function usePress(handler: ((event?: GestureResponderEvent) => unknown) | undefined, dismiss: boolean, reason: GlassToastDismissReason) {
  const { glass, toast: own } = useToast('GlassToastAction');
  const [pending, setPending] = useState(false);
  const { pendingAnnouncement } = glass;
  useEffect(() => {
    if (!pending || !pendingAnnouncement) return;
    const timer = setTimeout(() => AccessibilityInfo.announceForAccessibility(pendingAnnouncement), 1000);
    return () => clearTimeout(timer);
  }, [pending, pendingAnnouncement]);
  const { id } = own;
  const { hold, close } = glass;
  const press = (event: GestureResponderEvent) => {
    if (pending) return;
    const result = handler?.(event);
    if (!result || typeof (result as Promise<unknown>).then !== 'function') {
      if (dismiss) close(id, reason);
      return;
    }
    const settled = () => {
      setPending(false);
      hold(id, false);
    };
    setPending(true);
    hold(id, true);
    (result as Promise<unknown>).then(
      () => {
        settled();
        if (dismiss) close(id, reason);
      },
      settled,
    );
  };
  return { pending, press };
}

export type GlassToastButtonProps = { children?: ReactNode; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle>; accessibilityLabel?: string };
export type GlassToastActionProps = GlassToastButtonProps & {
  /** Runs when it is pressed, in place of the action's own. */
  onAction?: (event?: GestureResponderEvent) => unknown;
  /** Whether pressing it dismisses the toast. Default: the action's own, else `true`. */
  dismiss?: boolean;
};
export type GlassToastCloseProps = GlassToastButtonProps & {
  /** Runs first; a Promise from it keeps the toast open until it settles. */
  action?: (event?: GestureResponderEvent) => unknown;
};

/** The buttons on a toast: the action is a soft pill in the toast's own tone, the cancel plain text. */
function ToastButton({ children, style, textStyle, accessibilityLabel, plain, link, pending, onPress }: GlassToastButtonProps & { plain?: boolean; link?: boolean; pending: boolean; onPress: (event: GestureResponderEvent) => void }) {
  const { glass } = useToast('GlassToastAction');
  const light = useContext(PaneContext);
  return (
    <Pressable
      accessibilityRole={link ? 'link' : 'button'}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy: pending, disabled: pending }}
      hitSlop={8}
      onPressIn={(event) => light(event, 32)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        plain ? styles.cancel : { backgroundColor: faded(glass.accent, pressed ? 0.15 : 0.1) },
        { opacity: pending ? 0.6 : plain && !pressed ? 0.7 : 1 },
        pressed && !glass.reduced ? styles.pressed : null,
        style,
      ]}>
      <Words style={[styles.buttonText, { color: plain ? glass.ink : glass.accent }, glass.textStyle, textStyle]}>{children}</Words>
    </Pressable>
  );
}

/**
 * The toast's action, like Undo: a soft pill in the toast's own tone, a link when the action has
 * an `href`. Its label is the action's own unless you give it children. A Promise from its
 * handler keeps the toast open and the button pending. A press lights the toast where it lands.
 */
export function GlassToastAction({ children, onAction, dismiss, ...rest }: GlassToastActionProps) {
  const { toast: own } = useToast('GlassToastAction');
  const { action } = own;
  const href = action?.href;
  const run = onAction ?? action?.onAction;
  const { pending, press } = usePress(
    (event) => {
      if (href) Linking.openURL(href).catch(() => {});
      return run?.(event);
    },
    dismiss ?? action?.dismiss ?? true,
    'action',
  );
  if (!action && !onAction) return null;
  return (
    <ToastButton {...rest} link={!!href} pending={pending} onPress={press}>
      {children ?? action?.label}
    </ToastButton>
  );
}

/** A button that closes the toast, as plain text beside the action (Dismiss, Got it). Its `action` runs first; a Promise from it keeps the toast open until it settles. */
export function GlassToastClose({ children, action, ...rest }: GlassToastCloseProps) {
  const { pending, press } = usePress(action, true, 'close-press');
  return (
    <ToastButton {...rest} plain pending={pending} onPress={press}>
      {children}
    </ToastButton>
  );
}

/** The close button in the toast's corner, as a notification has it. It is gone the moment the toast begins to leave. */
function ToastCorner() {
  const { glass, toast: own } = useToast('GlassToast');
  const dark = glass.tone === 'dark';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={glass.closeLabel}
      hitSlop={10}
      onPress={() => glass.close(own.id, 'close-press')}
      style={({ pressed }) => [styles.corner, dark ? styles.cornerDark : styles.cornerLight, pressed && !glass.reduced ? styles.cornerPressed : null]}>
      <Glyph color={dark ? '#d4d4d4' : '#525252'} size={10} width={1.15} lines={CROSS} />
    </Pressable>
  );
}

// ── The glyphs (the web's inline SVGs on a 24-unit box, drawn with views) ──

type Point = [number, number];
type Line = [Point, Point];
const CROSS: Line[] = [
  [[6, 6], [18, 18]],
  [[18, 6], [6, 18]],
];
const UP: Line[] = [
  [[6, 15], [12, 9]],
  [[12, 9], [18, 15]],
];
const DOWN: Line[] = [
  [[6, 9], [12, 15]],
  [[12, 15], [18, 9]],
];
const TICK: Line[] = [
  [[8, 12.5], [10.75, 15.25]],
  [[10.75, 15.25], [16, 9.5]],
];
const TRIANGLE: Line[] = [
  [[12, 4.5], [20.5, 19]],
  [[20.5, 19], [3.5, 19]],
  [[3.5, 19], [12, 4.5]],
];
const ERROR: Line[] = [
  [[9, 9], [15, 15]],
  [[15, 9], [9, 15]],
];
const INFO: Line[] = [
  [[12, 11], [12, 16.5]],
  [[12, 7.75], [12, 7.76]],
];
const WARNING: Line[] = [
  [[12, 10.5], [12, 14.25]],
  [[12, 16.9], [12, 16.91]],
];

/** A stroke with round ends, in a box `size` wide. */
function strokeOf([from, to]: Line, size: number, width: number, color: string) {
  const unit = size / 24;
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) * unit + width;
  const style: ViewStyle = {
    position: 'absolute',
    left: ((from[0] + to[0]) / 2) * unit - length / 2,
    top: ((from[1] + to[1]) / 2) * unit - width / 2,
    width: length,
    height: width,
    borderRadius: width / 2,
    backgroundColor: color,
  };
  return { length, style, rotate: `${Math.atan2(to[1] - from[1], to[0] - from[0])}rad` };
}

function Glyph({ color, size, width, lines }: { color: string; size: number; width: number; lines: Line[] }) {
  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      {lines.map((line, i) => {
        const { style, rotate } = strokeOf(line, size, width, color);
        return <View key={i} style={[style, { transform: [{ rotate }] }]} />;
      })}
    </View>
  );
}

const ICON = 20;
const PEN = (2 * ICON) / 24;

/** A check that draws itself in: 0.42 s that begin 0.12 s after it shows. Reduced motion: it is there at once. */
function Tick({ color, still }: { color: string; still: boolean }) {
  const [drawn] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    const run = Animated.timing(drawn, { toValue: 1, duration: still ? 0 : 420, delay: still ? 0 : 120, easing: Easing.bezier(0.65, 0, 0.35, 1), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [drawn, still]);
  const strokes = TICK.map((line) => strokeOf(line, ICON, PEN, color));
  // The pen is at the corner once it has gone the short stroke's share of the whole way.
  const turn = strokes[0].length / (strokes[0].length + strokes[1].length);
  return (
    <>
      {strokes.map(({ style, rotate, length }, i) => {
        const span = i === 0 ? [0, turn] : [turn, 1];
        return (
          <Animated.View
            key={i}
            style={[
              style,
              {
                // (Nothing of a stroke shows before the pen reaches it: scaled to nothing it would still be a dot.)
                opacity: drawn.interpolate({ inputRange: [span[0], span[0] + 0.001], outputRange: [0, 1], extrapolate: 'clamp' }),
                // It grows from its own start: scaled about its middle, and moved back by what that takes off its near end.
                transform: [
                  { rotate },
                  { translateX: drawn.interpolate({ inputRange: span, outputRange: [-length / 2, 0], extrapolate: 'clamp' }) },
                  { scaleX: drawn.interpolate({ inputRange: span, outputRange: [0.001, 1], extrapolate: 'clamp' }) },
                ],
              },
            ]}
          />
        );
      })}
    </>
  );
}

/** A quarter of a ring that turns once in 0.8 s. Reduced motion: it breathes instead of turning. */
function Spinner({ color, still }: { color: string; still: boolean }) {
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    turn.setValue(0);
    const ease = Easing.inOut(Easing.ease);
    const run = Animated.loop(
      still
        ? Animated.sequence([Animated.timing(turn, { toValue: 1, duration: 800, easing: ease, useNativeDriver: true }), Animated.timing(turn, { toValue: 0, duration: 800, easing: ease, useNativeDriver: true })])
        : Animated.timing(turn, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true }),
    );
    run.start();
    return () => run.stop();
  }, [turn, still]);
  return (
    <Animated.View
      style={[
        styles.ring,
        { borderColor: 'transparent', borderTopColor: color },
        still
          ? { opacity: turn.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }), transform: [{ rotate: '45deg' }] }
          : { transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['45deg', '405deg'] }) }] },
      ]}
    />
  );
}

/** The icon of the toast's type. A plain toast has none. */
function TypeIcon({ type, color, still }: { type: GlassToastType; color: string; still: boolean }) {
  if (type === 'default') return null;
  const lines = type === 'info' ? INFO : type === 'warning' ? WARNING : type === 'error' ? ERROR : null;
  return (
    // (Keyed by its type: a toast that turns from loading into a success draws its check in.)
    <View key={type} pointerEvents="none" style={styles.icon}>
      {type === 'warning' ? (
        <View style={styles.faint}>
          <Glyph color={color} size={ICON} width={PEN} lines={TRIANGLE} />
        </View>
      ) : (
        <View style={[styles.ring, { borderColor: color, opacity: type === 'loading' ? 0.2 : 0.35 }]} />
      )}
      {type === 'loading' ? <Spinner color={color} still={still} /> : type === 'success' ? <Tick color={color} still={still} /> : lines ? <Glyph color={color} size={ICON} width={PEN} lines={lines} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1, flexShrink: 1 },
  // (The stack's scale is about the toast's bottom edge, so what shows under the newest is even.)
  toast: { position: 'absolute', transformOrigin: 'center bottom' },
  shadow: { boxShadow: '0 10px 30px rgba(0, 0, 0, 0.1)' },
  clip: { flexGrow: 1, flexShrink: 1, overflow: 'hidden', justifyContent: 'center' },
  row: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingRight: 12, paddingLeft: 16 },
  text: { flex: 1, minWidth: 0, gap: 2, paddingVertical: 2 },
  title: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
  description: { fontSize: 14, lineHeight: 19 },
  button: { height: 32, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 16, paddingHorizontal: 14 },
  buttonText: { fontSize: 13, fontWeight: '600' },
  cancel: { paddingHorizontal: 10, marginHorizontal: -6 },
  pressed: { transform: [{ scale: 0.97 }] },
  corner: { position: 'absolute', top: -6, left: -6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  cornerLight: { backgroundColor: '#ffffff', boxShadow: '0 0 0 0.5px rgba(0, 0, 0, 0.12), 0 2px 6px rgba(0, 0, 0, 0.12)' },
  cornerDark: { backgroundColor: '#262626', boxShadow: '0 0 0 0.5px rgba(255, 255, 255, 0.2), 0 2px 6px rgba(0, 0, 0, 0.3)' },
  cornerPressed: { transform: [{ scale: 0.92 }] },
  icon: { width: ICON, height: ICON, flexShrink: 0 },
  faint: { opacity: 0.35 },
  ring: { position: 'absolute', left: (2 * ICON) / 24, top: (2 * ICON) / 24, width: (20 * ICON) / 24, height: (20 * ICON) / 24, borderRadius: ICON, borderWidth: PEN },
  more: { position: 'absolute', zIndex: 1 },
  head: { position: 'absolute', zIndex: 2, height: ROW, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 6 },
  name: { flex: 1, minWidth: 0 },
  nameText: { fontSize: 15, fontWeight: '600' },
  headButton: { height: 32, overflow: 'hidden' },
  headWord: { fontSize: 13, fontWeight: '600' },
  face: { position: 'absolute', top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center' },
  room: { width: 400 },
});

export default GlassToaster;
