// GlassActionButton — a button for one async action, whose arrow is a separate glass droplet.
// Press it and the droplet melts into the body (the kit's one gooey effect) and stays merged
// while the action runs and after it succeeds:
//
//   idle      [ Deploy ]  ( → )      the arrow floats apart as a droplet
//   pending   [ Deploying     ◌ ]    merged; a spinner turns where the arrow was
//   success   [ Deployed      ✓ ]    still merged; a check draws itself in, and the glass
//                                    swells, stretching the label with it. It
//                                    stays swollen until the label is in, waits, then lets go
//
//   <GlassActionButton
//     material="tinted"
//     color="#171717"
//     pendingLabel="Deploying"
//     successLabel="Deployed"
//     onAction={deploy}            // return the promise: pending lasts until it settles
//   >
//     Deploy
//   </GlassActionButton>
//
// If the action throws, the droplet splits off again, `errorLabel` takes the label's place until the next press and `onActionError` is called.
// `resetAfter` (ms) splits it off again after a success; by default it stays merged.
// Change `resetKey` to split it off yourself ("Start over"): the button stays mounted, so
// the droplet springs out and the label morphs back instead of snapping.
// A label that is plain text changes letter by letter; any other label rises in as one piece.
//
// `sweep` is for the one action that turns the whole page (Publish, Pay, Sign in): the page leans
// in while the action runs, and when it succeeds a band of colour crosses the screen with the
// next page behind it (`sweepPage` of glass-sweep.ts):
//
//   <GlassActionButton
//     pendingLabel="Publishing"
//     successLabel="Published"
//     onAction={publish}                                   // what the page waits on
//     sweep={{ change: () => router.push('/published') }}  // what turns it; `from` and `colors` too
//   >
//     Publish
//   </GlassActionButton>
//
// Where no sweep can play (see glass-sweep.ts) the button behaves as it does without `sweep`, and
// `change` is still called.
// Where the lens does not run it is a plain button with a divider.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useGlassTheme, type GlassBackdropHandle } from './backdrop';
import { sweepFrom, sweepPage, type SWEEP, type SweepFrom } from './glass-sweep';
import { GlassDrop, GlassLayer, glassLook, type GlassMaterial, type GlassOptics } from './glass-layer';
import { hasLens } from './native';

export type GlassActionState = 'idle' | 'pending' | 'success';

/** The page's turn on a success: `sweepPage`'s own options, with the action as its work. */
export type GlassActionSweep = {
  /**
   * Turns the page as the band leaves: a navigation, or a state update. The new page has to be
   * there when it returns or resolves. Left out, the band crosses the page as it is, and the
   * button's success is what has changed.
   */
  change?: () => unknown;
  /** Where the band comes from: a side of the screen, or `center`, a ring out of the button. Default: the sweep's own. */
  from?: SweepFrom;
  /** Four colours of your own (hex), from the back of the band's wake to its front; `null` is the kit's palette. Default: the sweep's own. */
  colors?: readonly string[] | null;
  /** Numbers of the sweep (`SWEEP`) for this button's turn alone, as `sweepPage` takes them. `from` and `colors` win over it. */
  tune?: Partial<typeof SWEEP>;
};

export type GlassActionButtonProps = Omit<PressableProps, 'children' | 'style' | 'onPress' | 'disabled'> & {
  /** The idle label; also the button's accessible name. */
  children: ReactNode;
  /** Runs on press. Return a promise to stay pending until it settles. */
  onAction: () => unknown;
  /** Called when `onAction` throws or rejects; the button returns to idle. */
  onActionError?: (error: unknown) => void;
  /** Label while `onAction` runs. Default: the idle label. */
  pendingLabel?: ReactNode;
  /** Label after `onAction` succeeds. Default: the idle label. */
  successLabel?: ReactNode;
  /** Replaces the idle label after a failure, until the next press: say what went wrong and that a press tries again. Default: the idle label. */
  errorLabel?: ReactNode;
  /** Milliseconds after a success before the droplet splits off again. 0 (default) stays merged. */
  resetAfter?: number;
  /** Change it to return to idle: the droplet splits off again, and a running action's result is dropped. */
  resetKey?: unknown;
  /** The droplet's idle icon: an element, or a function given the label's colour and the icon's size. Default: an arrow. */
  icon?: ReactNode | ((color: string, size: number) => ReactNode);
  /**
   * Turn the page on a success: the page leans in towards the button while the action runs,
   * then a band of colour crosses the screen and the success lands behind it, with whatever
   * `change` did to the page. `true` is the band alone. It plays through `sweepPage`; where no
   * sweep can play the button behaves as it does without it, and `change` is still called.
   * One per app, not one per button.
   */
  sweep?: boolean | GlassActionSweep;
  material?: GlassMaterial;
  /** Tinted glass: its colour. */
  color?: string;
  /** The label's colour. Default: what reads on the glass (dark on light glass, white on dark). */
  textColor?: string;
  size?: 'sm' | 'md' | 'lg';
  /** Clear glass: how much tint covers the backdrop (0–1). */
  tint?: number;
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

// The droplet is as tall as the button. Apart, the body keeps 1.625 × that free at its end
// (droplet + gap); merged, just the icon's slot (below). The difference is a spacer that springs
// closed.
const sizes = {
  sm: { height: 32, pad: 16, text: 13, icon: 14, apart: 52, merged: 30 },
  md: { height: 40, pad: 20, text: 14, icon: 16, apart: 65, merged: 36 },
  lg: { height: 48, pad: 24, text: 15, icon: 18, apart: 78, merged: 42 },
};
// Merged, the icon is no longer a droplet of its own: it sits by the label as an icon in a
// button does. What is drawn of it ends 5/6 of the left padding from the edge (16 → 13,
// 20 → 17, 24 → 20: a round end needs less room beside an icon than beside text) and starts a
// third of the left padding after the label. `merged` is that slot, measured on the icon's box
// (what is drawn sits an eighth of it inside); the icon moves this far in from the droplet's centre.
const MERGED_SHIFT = 3;
/** Gap between the separated droplet and the body, as a share of the height (the layer's own DROPLET_GAP). */
const DROPLET_GAP = 0.25;

// Letter by letter: each letter takes 0.25s on a strong ease-out (Emil Kowalski's timing) and
// starts 0.01s after the one before it, whatever the page's tempo.
const LETTER = { duration: 0.25, gap: 0.01 };
// A label in one piece takes 0.25s (the quick tempo, always); the check has drawn itself 0.54s in.
const RISE = 0.25;
const CHECK = 0.54;
// On a success the glass stays swollen until the label and the check are in, and this much longer (seconds).
const SUCCESS_WAIT = 0.6;

/** The quick tempo's ease, and the one the label's width, the spacer and the icon's place move on (300 ms). */
const QUICK_EASE = Easing.bezier(0.23, 1, 0.32, 1);
const EASE = { duration: 300, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
/** Reduced motion keeps what is not movement: a swap fades. */
const FADE = { duration: 150, easing: Easing.bezier(0, 0, 0.58, 1) };
/** Room for any label at its own width: a row this wide never wraps or cuts what is in it. */
const ROOM = 2000;

/** Whether the system asks for less motion. */
function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (on) => {
        if (live) setReduced(on);
      },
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

// The glyphs, drawn on a 24-unit box with round strokes, as the web kit's SVGs are.
type Point = [number, number];
const stroke = (from: Point, to: Point, unit: number, width: number, color: string): { style: ViewStyle; length: number; angle: string } => {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy) * unit + width;
  return {
    length,
    angle: `${Math.atan2(dy, dx)}rad`,
    style: {
      position: 'absolute',
      left: ((from[0] + to[0]) / 2) * unit - length / 2,
      top: ((from[1] + to[1]) / 2) * unit - width / 2,
      width: length,
      height: width,
      borderRadius: width / 2,
      backgroundColor: color,
    },
  };
};

// Optically centred: the head carries the weight, so the arrow sits one unit left of the
// box centre and reads as centred in the droplet.
function Arrow({ color, size }: { color: string; size: number }) {
  const unit = size / 24;
  const lines: [Point, Point][] = [
    [[4, 12], [18, 12]],
    [[11, 5], [18, 12]],
    [[18, 12], [11, 19]],
  ];
  return (
    <View style={{ width: size, height: size }}>
      {lines.map(([from, to], i) => {
        const line = stroke(from, to, unit, 2 * unit, color);
        return <View key={i} style={[line.style, { transform: [{ rotate: line.angle }] }]} />;
      })}
    </View>
  );
}

/** A ring with a gap that turns once in 0.8 s. Reduced motion: it breathes instead of turning. */
function Spinner({ color, size, still }: { color: string; size: number; still: boolean }) {
  const unit = size / 24;
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    turn.setValue(0);
    const run = Animated.loop(
      still
        ? Animated.sequence([
            Animated.timing(turn, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
            Animated.timing(turn, { toValue: 0, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          ])
        : Animated.timing(turn, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true }),
    );
    run.start();
    return () => run.stop();
  }, [turn, still]);
  const ring: ViewStyle = { position: 'absolute', left: 1.75 * unit, top: 1.75 * unit, width: 20.5 * unit, height: 20.5 * unit, borderRadius: 10.25 * unit, borderWidth: 2.5 * unit, borderColor: color, borderTopColor: 'transparent' };
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View
        style={[
          ring,
          still
            ? { opacity: turn.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }), transform: [{ rotate: '45deg' }] }
            : { transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['45deg', '405deg'] }) }] },
        ]}
      />
    </View>
  );
}

/** A check that draws itself in: 0.42 s that begin 0.12 s after it shows. Reduced motion: it is there at once. */
function Check({ color, size, still }: { color: string; size: number; still: boolean }) {
  const unit = size / 24;
  const [drawn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) {
      drawn.setValue(1);
      return;
    }
    const run = Animated.timing(drawn, { toValue: 1, duration: 420, delay: 120, easing: Easing.bezier(0.65, 0, 0.35, 1), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [drawn, still]);
  const corner: Point = [10.5, 18.75];
  const short = stroke([4.5, 12.75], corner, unit, 2.5 * unit, color);
  const long = stroke(corner, [19.5, 5.25], unit, 2.5 * unit, color);
  // The pen is at the corner once it has gone the short stroke's share of the whole way.
  const turn = short.length / (short.length + long.length);
  const part = (line: typeof short, from: number, to: number) => (
    <Animated.View
      style={[
        line.style,
        {
          // (Nothing of a stroke shows before the pen reaches it: scaled to nothing it would still be a dot.)
          opacity: drawn.interpolate({ inputRange: [from, from + 0.001], outputRange: [0, 1], extrapolate: 'clamp' }),
          // It grows from its own start: scaled about its middle, and moved back by what that takes off its near end.
          transform: [
            { rotate: line.angle },
            { translateX: drawn.interpolate({ inputRange: [from, to], outputRange: [-line.length / 2, 0], extrapolate: 'clamp' }) },
            { scaleX: drawn.interpolate({ inputRange: [from, to], outputRange: [0.001, 1], extrapolate: 'clamp' }) },
          ],
        },
      ]}
    />
  );
  return (
    <View style={{ width: size, height: size }}>
      {part(short, 0, turn)}
      {part(long, turn, 1)}
    </View>
  );
}

/** One letter of a label that has changed: it fades in, a hundredth of a second after the one before it. (The web kit's letters also come out of a blur and the dark; text cannot be blurred here.) */
function Letter({ char, index, style, still }: { char: string; index: number; style?: StyleProp<TextStyle>; still: boolean }) {
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.timing(shown, still ? { toValue: 1, ...FADE, useNativeDriver: true } : { toValue: 1, duration: LETTER.duration * 1000, delay: index * LETTER.gap * 1000, easing: QUICK_EASE, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, index, still]);
  return <Animated.Text style={[style, { opacity: shown }]}>{char}</Animated.Text>;
}

/** A label or an icon in one piece that has changed: it rises a little as it fades in. */
function Rise({ children, still }: { children?: ReactNode; still: boolean }) {
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.timing(shown, still ? { toValue: 1, ...FADE, useNativeDriver: true } : { toValue: 1, duration: RISE * 1000, easing: QUICK_EASE, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, still]);
  return <Animated.View style={[styles.row, { opacity: shown, transform: [{ translateY: still ? 0 : shown.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }) }] }]}>{children}</Animated.View>;
}

export function GlassActionButton({
  children,
  onAction,
  onActionError,
  pendingLabel,
  successLabel,
  errorLabel,
  resetAfter = 0,
  resetKey,
  icon,
  sweep = false,
  material = 'clear',
  color,
  textColor,
  size = 'md',
  tint,
  optics,
  backdrop,
  disabled = false,
  style,
  textStyle,
  onPressIn,
  onPressOut,
  accessibilityLabel,
  ...rest
}: GlassActionButtonProps) {
  const s = sizes[size];
  const theme = useGlassTheme();
  const reduced = useReducedMotion();
  const [state, setState] = useState<GlassActionState>('idle');
  // The last action failed: the idle label gives way to `errorLabel` until the next press.
  const [failed, setFailed] = useState(false);
  // Swaps animate only after the first press, never on mount.
  const [touched, setTouched] = useState(false);
  const [labelWidth, setLabelWidth] = useState<number>();
  // Counts the successes: each one makes the glass swell once (GlassLayer's `pulse`).
  const [landed, setLanded] = useState(0);
  // A finger on the droplet while it is apart: the glass is held from here (see `pressIn`).
  const [held, setHeld] = useState(false);
  const host = useRef<View>(null);
  const alive = useRef(true);
  const down = useRef(false);
  const sized = useRef(false);
  const [wide] = useState(() => new Animated.Value(0));
  const [merged] = useState(() => new Animated.Value(0));

  const label = state === 'pending' ? (pendingLabel ?? children) : state === 'success' ? (successLabel ?? children) : failed ? (errorLabel ?? children) : children;

  // The label's width springs to fit the new text (the sizer holds it, unclipped).
  const measure = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    // (The first width is taken as it is: nothing to move from.)
    if (!sized.current) {
      sized.current = true;
      wide.setValue(width);
    }
    setLabelWidth(width);
  };
  useEffect(() => {
    if (labelWidth === undefined) return;
    if (reduced) {
      wide.setValue(labelWidth);
      return;
    }
    const run = Animated.timing(wide, { toValue: labelWidth, ...EASE, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [wide, labelWidth, reduced]);

  // The spacer springs closed as the droplet melts in, and the icon moves into its slot.
  const idle = state === 'idle';
  useEffect(() => {
    if (reduced) {
      merged.setValue(idle ? 0 : 1);
      return;
    }
    const run = Animated.timing(merged, { toValue: idle ? 0 : 1, ...EASE, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [merged, idle, reduced]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (state !== 'success' || !resetAfter) return;
    const id = setTimeout(() => setState('idle'), resetAfter);
    return () => clearTimeout(id);
  }, [state, resetAfter]);

  // A new `resetKey` returns to idle from wherever the button is. The action that was
  // running is not cancelled, but its result no longer reaches the button.
  const runId = useRef(0);
  const lastKey = useRef(resetKey);
  const [seenKey, setSeenKey] = useState(resetKey);
  // (Derived during render: the button is idle in the same paint as the new key.)
  if (!Object.is(seenKey, resetKey)) {
    setSeenKey(resetKey);
    setState('idle');
    setFailed(false);
  }
  useEffect(() => {
    if (Object.is(lastKey.current, resetKey)) return;
    lastKey.current = resetKey;
    runId.current++;
  }, [resetKey]);

  // What the web kit says in a status region: the label of what has just happened, read out.
  const said = state === 'pending' ? pendingLabel : state === 'success' ? successLabel : failed ? errorLabel : undefined;
  useEffect(() => {
    if (typeof said === 'string' && said) AccessibilityInfo.announceForAccessibility(said);
  }, [said, state]);

  const run = () => {
    if (state !== 'idle' || disabled) return;
    const id = ++runId.current;
    const current = () => alive.current && id === runId.current;
    setTouched(true);
    setFailed(false);
    setState('pending');
    // (An action that throws at once fails as one whose promise rejects does.)
    const work = new Promise<unknown>((done) => done(onAction()));
    const land = () => {
      if (!current()) return;
      setState('success');
      setLanded((n) => n + 1);
    };
    const fail = (error: unknown) => {
      if (current()) {
        setState('idle');
        setFailed(true);
      }
      onActionError?.(error);
    };
    const turn = sweep === true ? {} : sweep || null;
    if (!turn) return void work.then(land, fail);
    // The page turns on the success: it lands inside the sweep's change, with the caller's own,
    // so that it is behind the band and not ahead of it.
    // (The web kit flushes the updates there and then, for a view transition; there is none here.)
    const change = () => {
      land();
      return turn.change?.();
    };
    // A failed action lets the page go by itself (the sweep does that); the button is told here.
    const button = host.current;
    const from = button && { ...sweepFrom(button, turn.from), colors: turn.colors, tune: turn.tune };
    // (Clear glass shows the page: kept clear of a ring it would be a hole of the page's colour in it.)
    if (from && sweepPage({ ...from, ...(material === 'clear' ? { under: null } : {}), work, change })) work.catch(fail);
    else work.then(change, fail);
  };

  // The native glass takes a press on its body. Apart, the droplet lies off the body, and a
  // finger on it is a press on the button all the same: the glass is held from here, so the
  // droplet melts in under it.
  const pressIn = (event: GestureResponderEvent) => {
    onPressIn?.(event);
    if (state !== 'idle' || disabled) return;
    down.current = true;
    const at = event.nativeEvent.pageX;
    host.current?.measure((_x, _y, width, _height, left) => {
      if (down.current && at - left > width - s.height * (1 + DROPLET_GAP)) setHeld(true);
    });
  };
  const pressOut = (event: GestureResponderEvent) => {
    onPressOut?.(event);
    down.current = false;
    setHeld(false);
  };

  // Text follows the glass's own tone, so it reads on any backdrop.
  const tone = glassLook(material, theme.surface, color, tint ?? 0.6, optics).tone;
  const ink = textColor ?? (tone === 'light' ? '#171717' : '#ffffff');
  const type: StyleProp<TextStyle> = [{ color: ink, fontSize: s.text, fontWeight: '600' }, textStyle];
  // Plain text changes letter by letter: each letter is its own element, in a queue.
  const text = typeof label === 'string' || typeof label === 'number' ? String(label) : null;
  const spelled = text !== null;
  // How long the success swell holds: the label's own entrance (the check's, if longer), then the wait.
  const entrance = !touched ? 0 : spelled ? LETTER.duration + LETTER.gap * Math.max(0, Array.from(text).length - 1) : RISE;
  const swollen = Math.max(entrance, touched ? CHECK : 0) + SUCCESS_WAIT;
  // The label as it is shown (`live`: what has changed comes in), and as the sizer holds it.
  const face = (live: boolean) => {
    if (text === null) {
      return live && touched ? (
        <Rise key={state} still={reduced}>
          {label}
        </Rise>
      ) : (
        <View style={styles.row}>{label}</View>
      );
    }
    if (!touched) {
      return (
        <Text numberOfLines={1} style={type}>
          {text}
        </Text>
      );
    }
    return (
      <View key={live ? state : undefined} style={styles.row}>
        {Array.from(text, (char, i) =>
          live ? (
            <Letter key={i} char={char} index={i} style={type} still={reduced} />
          ) : (
            <Text key={i} style={type}>
              {char}
            </Text>
          ),
        )}
      </View>
    );
  };
  const glyph = state === 'pending' ? <Spinner color={ink} size={s.icon} still={reduced} /> : state === 'success' ? <Check color={ink} size={s.icon} still={reduced} /> : typeof icon === 'function' ? icon(ink, s.icon) : (icon ?? <Arrow color={ink} size={s.icon} />);
  // The idle label is the button's name, whatever it shows; what it shows is then not read again.
  const name = accessibilityLabel ?? (typeof children === 'string' || typeof children === 'number' ? String(children) : undefined);
  const measured = labelWidth !== undefined;
  return (
    <Pressable
      ref={host}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled: disabled || state !== 'idle', busy: state === 'pending' }}
      disabled={disabled}
      {...rest}
      onPress={run}
      onPressIn={pressIn}
      onPressOut={pressOut}
      style={[styles.outer, disabled && styles.off, style]}>
      <GlassLayer
        material={material}
        color={color}
        tint={tint}
        optics={optics}
        backdrop={backdrop}
        droplet={idle ? 'apart' : 'merged'}
        pulse={landed}
        pulseHold={swollen}
        interactive={!disabled}
        held={held}
        style={[styles.glass, { height: s.height, paddingLeft: s.pad, paddingRight: s.merged }]}>
        {/* The label's box is as wide as the text and cuts what is past it while its width springs.
            (The web kit's is 16px larger on every side and fades out at its edges, room for a
            letter's blur; nothing is blurred here.) When the action succeeds the glass swells once
            (GlassLayer's `pulse`), and the label and the icon stretch with it: the layer does that. */}
        <Animated.View accessibilityElementsHidden={name !== undefined} importantForAccessibility={name !== undefined ? 'no-hide-descendants' : 'auto'} style={[styles.label, measured ? { width: wide } : null]}>
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.sizer}>
            <View onLayout={measure}>{face(false)}</View>
          </View>
          <View style={measured ? styles.room : styles.row}>{face(true)}</View>
        </Animated.View>
        <Animated.View style={{ flexShrink: 0, width: merged.interpolate({ inputRange: [0, 1], outputRange: [s.apart - s.merged, 0] }) }} />
        {/* Divider for the plain look; the glass draws the droplet itself where the lens runs. */}
        {idle && !hasLens ? <View pointerEvents="none" style={[styles.divider, { right: s.height, backgroundColor: ink }]} /> : null}
        <GlassDrop pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.drop, { width: s.height, height: s.height }]}>
          <Animated.View style={{ transform: [{ translateX: merged.interpolate({ inputRange: [0, 1], outputRange: [0, -MERGED_SHIFT] }) }] }}>
            {touched ? (
              <Rise key={state} still={reduced}>
                {glyph}
              </Rise>
            ) : (
              <View style={styles.row}>{glyph}</View>
            )}
          </Animated.View>
        </GlassDrop>
      </GlassLayer>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  outer: { alignSelf: 'flex-start' },
  off: { opacity: 0.4 },
  glass: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  label: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center' },
  room: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, width: ROOM },
  sizer: { position: 'absolute', left: 0, top: 0, width: ROOM, flexDirection: 'row', opacity: 0 },
  divider: { position: 'absolute', top: 8, bottom: 8, width: 1, opacity: 0.2 },
  drop: { position: 'absolute', top: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
});

export default GlassActionButton;
