// GlassInput — a text field of liquid glass whose clear button is a droplet of it.
//
//   empty     [ Email                      ]        one body
//   typed     [ hollis@exam|        ]  ( × )        the clear button pinches off the field's end
//   cleared   [ Email                      ]        it melts back in as the text goes
//
//   <GlassInput placeholder="Email" keyboardType="email-address" clearLabel="Clear email" />
//   <GlassInput start="https://" defaultValue="example.com" accessibilityLabel="Website" />
//
// `start` and `end` sit inside the glass beside the text (an icon, `https://`, `.com`): pressing
// them focuses the field. Every TextInput prop goes to the input itself (keyboardType,
// autoComplete, maxLength…), and so do `value`, `defaultValue` and `onChangeText`;
// `onValueChange` also says why the value changed. A `ref` gives the field's own hands: focus,
// blur, clear, getValue and fail.
//
// The glass is Search's field glass, frosted, so a field and a search field side by side are one
// material. The field is a surface, the droplet included: placing the caret melts nothing. The
// droplet melts in only when the text is gone.
//
// A value that fails its check shakes the field from side to side (`shake`; inside a
// GlassInputField, the whole field: its label and its message with it): when your code marks it
// invalid (`invalid`, here or on the GlassInputField) and when a submit fails with it
// (`ref.fail()`, also when it comes again for the same value). GlassInputError, below it in the
// field, is the message: a pill that rises in under the field, goes up and out of a blur two seconds later
// (`hideAfter`), and comes in anew on every failed submit. Both are Lué Studio's contact form
// (lue.studio/contact): the shake is motion's
// `animate(card, { x: [0, -2, 2, -2, 2, 0] }, { duration: 0.2, ease: 'easeIn' })` (easeIn on each
// of the five steps), and the pill's motion is its `initial`, `animate`, `exit` and spring
// (INPUT_SHAKE, INPUT_ERROR).
//
//   <GlassInputField invalid={error !== null}>
//     <Text>Email</Text>
//     <GlassInput ref={field} keyboardType="email-address" value={email} onChangeText={setEmail} />
//     <GlassInputError match={error === 'missing'}>Enter your email.</GlassInputError>
//     <GlassInputError match={error === 'format'}>That is not an email address.</GlassInputError>
//   </GlassInputField>
//
// (The web kit stands on UI SDK's Input and Field: the native form, its validity and its
// `invalid` event. There is no form on a phone: GlassInputField is the Field, `invalid` and
// `match` are your own check, and `ref.fail()` is the failed submit. The pill's `backdrop-blur` is
// left out: a plain view cannot frost what is behind it.)
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { createContext, useCallback, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewProps,
  type ViewStyle,
} from 'react-native';

import { useGlassTheme, type GlassBackdropHandle } from './backdrop';
import { resolveColor } from './engine';
import { GlassDrop, GlassLayer, glassLook, type GlassMaterial, type GlassOptics } from './glass-layer';
import { hasLens } from './native';

export type GlassInputSize = 'sm' | 'md' | 'lg';

/** Why a GlassInput's value changed: it was typed, or the clear button was pressed. */
export type GlassInputChange = { reason: 'input' | 'clear-press' };

export type GlassInputRef = {
  focus: () => void;
  blur: () => void;
  /** Empties the field, as its clear button does (without taking the caret there). */
  clear: () => void;
  /** What the field holds. */
  getValue: () => string;
  /** A submit failed with this value: the field shakes (inside a GlassInputField, the whole field) and its message comes in anew. */
  fail: () => void;
};

export type GlassInputProps = Omit<TextInputProps, 'style' | 'editable'> & {
  ref?: Ref<GlassInputRef>;
  /** 32, 40 or 48 tall. Default `md`. */
  size?: GlassInputSize;
  /** Inside the glass, before the text: an icon (an element, or a function given the text's colour and the icon's size), or text such as `https://`. Not part of the value. */
  start?: ReactNode | ((color: string, size: number) => ReactNode);
  /** Inside the glass, after the text (before the droplet): an icon, or text such as `.com`. */
  end?: ReactNode | ((color: string, size: number) => ReactNode);
  /** A clear button that pinches off the field's end as a droplet while there is text. Default `true`. */
  clearable?: boolean;
  /** The clear button's accessible name. Write it in the page's language. Default `'Clear'`. */
  clearLabel?: string;
  /** Shake from side to side when the value fails its check (`invalid` turning true, or `ref.fail()`); inside a GlassInputField the whole field shakes, its label and message too. Default `true`. */
  shake?: boolean;
  /** The value fails its check. Default: the GlassInputField's `invalid`. */
  invalid?: boolean;
  /** The field takes no text and no presses, and dims. */
  disabled?: boolean;
  /** Called with the new value and why it changed, after `onChangeText`. */
  onValueChange?: (value: string, details: GlassInputChange) => void;
  /** Glass look. Default `clear`: frosts and bends what is behind. `tinted` is painted in `color`. */
  material?: GlassMaterial;
  /** Tinted glass: its colour. */
  color?: string;
  /** The text's colour, and its icons'. Default: what reads on the glass (dark on light glass, white on dark). */
  textColor?: string;
  /** Clear glass: how much tint covers the backdrop (0–1, default 0.74, as Search's). */
  tint?: number;
  /** Clear glass: how much the backdrop is frosted, like CSS `blur()` (default 3.5, as Search's). */
  blur?: number;
  /** Fine-tuning of the glass (see GlassOptics). */
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  /** On the glass: its width (288 by default, never wider than what it is in). */
  style?: StyleProp<ViewStyle>;
  /** On the input inside. */
  inputStyle?: StyleProp<TextStyle>;
};

// (On the web the text is 16 px on a phone at every size, or iOS zooms the page in on focus.
// Nothing zooms here: the sizes are the kit's own.)
const sizes: Record<GlassInputSize, { h: number; pad: number; text: number; icon: number }> = {
  sm: { h: 32, pad: 12, text: 13, icon: 14 },
  md: { h: 40, pad: 16, text: 14, icon: 16 },
  lg: { h: 48, pad: 18, text: 16, icon: 18 },
};

// Apart, the body ends this far from the host's end (× its height): the droplet, as tall as the
// field, and the engine's gap (DROPLET_GAP of the layer, 0.25). The text's room closes by it.
const APART = 1.25;

// Search's field glass: Button's glass with a frosted face that takes a quarter of the kit's
// light, a hairline of dark on its very edge, vivid colour through it and Card's shadow. The same
// values as OPTICS in glass-search.tsx, so a field and a search field side by side are one material.
const OPTICS: GlassOptics = {
  outlineColor: '#000000',
  outlineAlpha: 0.13,
  outlineWidth: 0.85,
  inner: 0.25,
  reflection: 0.25,
  caustic: 0.25,
  rim: 0.75,
  mirror: 0.25,
  saturation: 2,
  shadow: 1.74,
  shadowSoftness: 4.17,
  shadowOffset: 1.82,
  shadowFlush: true,
};

const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

/**
 * The shake of a value that fails its check: these steps of `translateX` in this long (ms),
 * each step on this curve (a cubic bezier: motion's easeIn). Lué Studio's numbers: do not tune them casually.
 */
export const INPUT_SHAKE = { x: [0, -2, 2, -2, 2, 0], ms: 200, ease: [0.42, 0, 1, 1] as const };

/**
 * GlassInputError's pill. It comes in from `from` on a spring (motion's `bounce` and
 * `visualDuration`), stays `hideAfter` ms, and goes to `leave` in `leave.ms` on `leave.ease`
 * (a cubic bezier: motion's easeOut). Lué Studio's numbers: do not tune them casually.
 * (The blurs need Android 12; below it the pill only fades.)
 */
export const INPUT_ERROR = {
  from: { y: 20, scale: 0.9, blur: 4 },
  spring: { bounce: 0.2, visualDuration: 0.2 },
  hideAfter: 2000,
  leave: { y: -20, scale: 1.4, blur: 12, ms: 300, ease: [0, 0, 0.58, 1] as const },
};

/**
 * motion's spring for `bounce` and `visualDuration`, as Animated takes it. Stiffness
 * (2π / (1.2 × visualDuration))², damping 2 × (1 − bounce) × √stiffness, mass 1: motion's own
 * conversion. It overshoots (scale past 1, the pill a little above its place), as motion's does.
 */
function springOf({ bounce, visualDuration }: { bounce: number; visualDuration: number }) {
  const omega = (2 * Math.PI) / (visualDuration * 1.2);
  const zeta = Math.min(1, Math.max(0.05, 1 - bounce));
  return { stiffness: omega * omega, damping: 2 * zeta * omega, mass: 1 };
}

/** Whether the system asks for less motion (the web's `prefers-reduced-motion`). */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (on) => live && setReduced(on),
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

/** Where the keyboard's top edge lies in the window (dp from its top) while it is up, else null. */
export function useKeyboardTop(): number | null {
  const [top, setTop] = useState<number | null>(() => Keyboard.metrics()?.screenY ?? null);
  useEffect(() => {
    const watches = [Keyboard.addListener('keyboardDidShow', (e) => setTop(e.endCoordinates.screenY)), Keyboard.addListener('keyboardDidHide', () => setTop(null))];
    return () => watches.forEach((watch) => watch.remove());
  }, []);
  return top;
}

/** A droplet's own face where the lens does not draw one (below Android 13): the flat look of the body, round. */
export function FlatDroplet({ look, shown }: { look: { color: string; tint: number; tone: 'light' | 'dark' }; shown: Animated.Value | Animated.AnimatedInterpolation<number> }) {
  if (hasLens) return null;
  const [r, g, b] = resolveColor(look.color).map((v) => Math.round(v * 255));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          opacity: shown,
          borderRadius: 999,
          backgroundColor: `rgba(${r},${g},${b},${Math.max(look.tint, 0.72)})`,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: look.tone === 'light' ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.15)',
        },
      ]}
    />
  );
}

/** A colour at this opacity (CSS's `text-current/50`). */
export const faded = (color: string, alpha: number) => {
  const [r, g, b, a] = resolveColor(color);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${+(a * alpha).toFixed(3)})`;
};

/** The shake (INPUT_SHAKE): what moves, and the function that plays it. */
function useShake(on: boolean) {
  const [x] = useState(() => new Animated.Value(0));
  const reduced = useReducedMotion();
  const motion = useRef<{ at: number; run: Animated.CompositeAnimation | null }>({ at: -Infinity, run: null });
  const play = useCallback(() => {
    if (!on || reduced) return;
    const m = motion.current;
    const now = performance.now();
    // Asked for twice at once (marked invalid, and a failed submit): the second is let go if the shake has only just begun.
    if (m.run && now - m.at < 60) return;
    m.run?.stop();
    x.setValue(0);
    const steps = INPUT_SHAKE.x.length - 1;
    const run = Animated.sequence(
      INPUT_SHAKE.x.slice(1).map((to) => Animated.timing(x, { toValue: to, duration: INPUT_SHAKE.ms / steps, easing: Easing.bezier(...INPUT_SHAKE.ease), useNativeDriver: true })),
    );
    m.at = now;
    m.run = run;
    run.start(() => {
      if (m.run === run) m.run = null;
    });
  }, [on, reduced, x]);
  useEffect(() => {
    const m = motion.current;
    return () => m.run?.stop();
  }, []);
  return { x, play };
}

type Field = {
  invalid: boolean;
  /** Shakes the whole field. */
  play: () => void;
  /** A submit failed: the field's messages are told. */
  tell: () => void;
  onFail: (listener: () => void) => () => void;
};
const FieldContext = createContext<Field | null>(null);

export type GlassInputFieldRef = {
  /** A submit failed with the field's value: it shakes, and its message comes in anew. */
  fail: () => void;
};

export type GlassInputFieldProps = ViewProps & {
  ref?: Ref<GlassInputFieldRef>;
  /** The value fails its check: the GlassInput inside is marked invalid (the field shakes as it turns true) and a GlassInputError with no `match` shows. */
  invalid?: boolean;
  /** `false`: the field holds still. Default `true`. */
  shake?: boolean;
};

/**
 * A field: a GlassInput with what belongs to it, a label above and its messages below. It is what
 * shakes when the value fails its check, as the card around Lué's field does, and what tells a
 * GlassInputError when to show. (On the web this is UI SDK's Field.)
 */
export function GlassInputField({ ref, invalid = false, shake = true, children, style, ...rest }: GlassInputFieldProps) {
  const { x, play } = useShake(shake);
  const listeners = useRef<Set<() => void> | null>(null);
  const field = useMemo<Field>(
    () => ({
      invalid,
      play,
      tell: () => listeners.current?.forEach((listener) => listener()),
      onFail: (listener) => {
        const all = (listeners.current ??= new Set());
        all.add(listener);
        return () => void all.delete(listener);
      },
    }),
    [invalid, play],
  );
  useImperativeHandle(
    ref,
    () => ({
      fail: () => {
        field.play();
        field.tell();
      },
    }),
    [field],
  );
  return (
    <FieldContext.Provider value={field}>
      <Animated.View {...rest} style={[style, { transform: [{ translateX: x }] }]}>
        {children}
      </Animated.View>
    </FieldContext.Provider>
  );
}

/** The clear button's cross: two strokes, as the web's (7 → 17 of 24, 2.25 thick, round ends). */
function Cross({ color, size }: { color: string; size: number }) {
  const long = (size * 10 * Math.SQRT2) / 24;
  const thick = (size * 2.25) / 24;
  const stroke: ViewStyle = { position: 'absolute', width: long, height: thick, borderRadius: thick / 2, backgroundColor: color };
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={[stroke, { transform: [{ rotate: '45deg' }] }]} />
      <View style={[stroke, { transform: [{ rotate: '-45deg' }] }]} />
    </View>
  );
}

export function GlassInput({
  ref,
  size = 'md',
  start,
  end,
  clearable = true,
  clearLabel = 'Clear',
  shake = true,
  invalid,
  material = 'clear',
  color,
  textColor,
  tint = 0.74,
  blur = 3.5,
  optics,
  backdrop,
  style,
  inputStyle,
  value,
  defaultValue,
  onChangeText,
  onValueChange,
  disabled = false,
  readOnly,
  ...rest
}: GlassInputProps) {
  const s = sizes[size];
  const theme = useGlassTheme();
  const reduced = useReducedMotion();
  // Yours over the field's own.
  const glass = useMemo<GlassOptics>(() => ({ ...OPTICS, ...optics, dark: { ...OPTICS.dark, ...optics?.dark } }), [optics]);
  // Text follows the glass's own tone, so it reads on any backdrop.
  const look = glassLook(material, theme.surface, color, tint, glass);
  const ink = textColor ?? (look.tone === 'light' ? '#171717' : '#ffffff');

  const input = useRef<TextInput>(null);
  // Whether there is text: the value when it is yours, else what the field holds after each change.
  const held = useRef(defaultValue ?? '');
  const [typed, setTyped] = useState(() => (defaultValue ?? '') !== '');
  const filled = value !== undefined ? value !== '' : typed;
  const out = clearable && filled && !disabled && !readOnly;

  // What was typed over a value of yours, shown until that value answers. Glass that opens over the
  // page is drawn one paint after the component it belongs to (GlassPortal): a field in a dialog
  // would be given its old text back for that paint, and the keyboard would lose the word it is on.
  // A value that does not follow (you refused the change) has its way a frame later.
  const [draft, setDraft] = useState<{ text: string; over: string } | null>(null);
  const shown = value !== undefined && draft?.over === value ? draft.text : value;
  useEffect(() => {
    if (!draft) return;
    const id = requestAnimationFrame(() => setDraft(null));
    return () => cancelAnimationFrame(id);
  }, [draft]);

  const change = (next: string) => {
    held.current = next;
    setTyped(next !== '');
    if (value !== undefined) setDraft({ text: next, over: value });
    onChangeText?.(next);
    onValueChange?.(next, { reason: 'input' });
  };
  const empty = () => {
    if (value === undefined) input.current?.clear();
    else setDraft({ text: '', over: value });
    held.current = '';
    setTyped(false);
    onChangeText?.('');
    // The change says why.
    onValueChange?.('', { reason: 'clear-press' });
  };
  const clear = () => {
    empty();
    // The caret goes back to the field.
    input.current?.focus();
  };

  // A value that fails its check shakes the field (INPUT_SHAKE): when it is marked invalid, and
  // on a failed submit (`fail`, also when it comes again for the same value). The two come
  // together on a first submit: the second is let go if the shake has only just begun.
  // Inside a GlassInputField the whole field shakes, its label and its message with the glass,
  // as the card around Lué's field does; alone, the glass.
  const field = useContext(FieldContext);
  const own = useShake(shake);
  const play = shake ? (field?.play ?? own.play) : undefined;
  const wrong = invalid ?? field?.invalid ?? false;
  const was = useRef(wrong);
  useEffect(() => {
    if (wrong && !was.current) play?.();
    was.current = wrong;
  }, [wrong, play]);

  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    blur: () => input.current?.blur(),
    clear: empty,
    getValue: () => value ?? held.current,
    fail: () => {
      play?.();
      // (A field that holds still tells its messages all the same.)
      field?.tell();
    },
  }));

  // The text's room closes as the body pulls back from the droplet, and the cross comes in once
  // the droplet has pinched off.
  const [room] = useState(() => new Animated.Value(out ? 1 : 0));
  const [cross] = useState(() => new Animated.Value(out ? 1 : 0));
  useEffect(() => {
    const closing = Animated.timing(room, { toValue: out ? 1 : 0, duration: reduced ? 0 : 300, easing: EASE, useNativeDriver: false });
    const mark = Animated.timing(cross, { toValue: out ? 1 : 0, duration: out ? 300 : 150, delay: out && !reduced ? 150 : 0, easing: EASE, useNativeDriver: true });
    closing.start();
    mark.start();
    return () => {
      closing.stop();
      mark.stop();
    };
  }, [out, reduced, room, cross]);

  const beside = (part: GlassInputProps['start']) => {
    if (part === undefined || part === null || part === false || part === '') return null;
    const node = typeof part === 'function' ? part(ink, s.icon) : part;
    return (
      <View pointerEvents="none" style={styles.beside}>
        {typeof node === 'string' || typeof node === 'number' ? (
          <Text numberOfLines={1} style={{ color: ink, fontSize: s.text }}>
            {node}
          </Text>
        ) : (
          node
        )}
      </View>
    );
  };

  return (
    <Animated.View style={[styles.outer, disabled && styles.off, style, { transform: [{ translateX: own.x }] }]}>
      <GlassLayer
        material={material}
        color={color}
        tint={tint}
        blur={blur}
        // Still under the finger, as a field is.
        swell={false}
        interactive
        droplet={clearable ? (out ? 'apart' : 'merged') : 'none'}
        optics={glass}
        backdrop={backdrop}
        style={[styles.glass, { height: s.h, paddingHorizontal: s.pad }]}>
        {/* A press on the field's own glass (also on `start` and `end`) goes to the text. */}
        <Pressable accessible={false} importantForAccessibility="no" disabled={disabled} onPress={() => input.current?.focus()} style={StyleSheet.absoluteFill} />
        {beside(start)}
        <TextInput
          placeholderTextColor={faded(ink, 0.5)}
          selectionColor={look.tone === 'light' ? '#0088ff' : '#0091ff'}
          {...rest}
          ref={input}
          value={shown}
          defaultValue={defaultValue}
          editable={!disabled}
          readOnly={readOnly}
          onChangeText={change}
          // (The web's placeholder is of normal weight; a TextInput has one weight for both.)
          style={[styles.input, { color: ink, fontSize: s.text }, inputStyle]}
        />
        {beside(end)}
        {clearable ? (
          <>
            {/* The text's room closes as the body pulls back from the droplet. */}
            <Animated.View pointerEvents="none" style={{ marginLeft: -8, flexShrink: 0, width: room.interpolate({ inputRange: [0, 1], outputRange: [0, s.h * APART - s.pad / 2] }) }} />
            {/* The droplet: the glass draws it at the host's end while there is text. The button
                rides in it, and its cross comes in out of a blur once the droplet has pinched off. */}
            <GlassDrop pointerEvents={out ? 'auto' : 'none'} style={[styles.drop, { width: s.h, height: s.h }]}>
              <FlatDroplet look={look} shown={cross} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={clearLabel}
                accessibilityElementsHidden={!out}
                importantForAccessibility={out ? 'auto' : 'no-hide-descendants'}
                disabled={!out}
                hitSlop={4}
                onPress={clear}
                style={styles.clear}>
                <Animated.View
                  style={{
                    opacity: cross.interpolate({ inputRange: [0, 1], outputRange: [0, 0.7] }),
                    transform: [{ scale: reduced ? 1 : cross.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
                    filter: reduced ? undefined : [{ blur: cross.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
                  }}>
                  <Cross color={ink} size={s.icon} />
                </Animated.View>
              </Pressable>
            </GlassDrop>
          </>
        ) : null}
      </GlassLayer>
    </Animated.View>
  );
}

export type GlassInputErrorProps = {
  /** The message. Write it in the page's language. */
  children: ReactNode;
  /** When it shows: `true` or `false`, from your own check of the value. Left out: whenever the GlassInputField is invalid. */
  match?: boolean;
  /** How long the pill stays before it goes up and out, in ms; `0` keeps it while the value is wrong. The message stays for screen readers either way. Default 2000. */
  hideAfter?: number;
  /** Called with `true` as a pill comes in and `false` as the last one starts to go, on the same frame: the pill takes no room, so this is how what is below it makes room (a button under the field moves down). */
  onShownChange?: (shown: boolean) => void;
  /** On the pill: its colour, say. */
  style?: StyleProp<ViewStyle>;
  /** On the pill's words. */
  textStyle?: StyleProp<TextStyle>;
};

type Pill = { key: number; content: ReactNode; leaving: boolean };
type Pills = { count: number; shown: boolean; list: Pill[] };

/** Every pill showing goes, and, with `content`, a new one comes in its place. */
const replace = (before: Pills, shown: boolean, content?: ReactNode): Pills => ({
  count: before.count + (content !== undefined ? 1 : 0),
  shown,
  list: [...before.list.map((p) => (p.leaving ? p : { ...p, leaving: true })), ...(content !== undefined ? [{ key: before.count + 1, content, leaving: false }] : [])],
});

/**
 * The message of a GlassInput that failed its check, as a pill under the field. Put it right
 * after the GlassInput inside a GlassInputField: it takes no room of its own (the pill floats over
 * what is below, as a tooltip does), and the field (or `match`) decides when it shows.
 */
export function GlassInputError({ children, match, hideAfter = INPUT_ERROR.hideAfter, onShownChange, style, textStyle }: GlassInputErrorProps) {
  const field = useContext(FieldContext);
  const { dark } = useGlassTheme();
  const reduced = useReducedMotion();
  // Whether the message holds: it is what describes the input to a screen reader. The pill is a
  // picture of it that comes and goes on its own time (it can go before the error does).
  const wrong = match ?? field?.invalid ?? false;
  const [pills, setPills] = useState<Pills>({ count: 0, shown: false, list: [] });
  // The error showing brings the pill in; the error let go (the value is right) takes it away.
  // (Derived during render: the pill is there in the same paint as the error.)
  if (pills.shown !== wrong) setPills(replace(pills, wrong, wrong ? children : undefined));

  // A failed submit (the field's `fail`) brings the pill in anew, on the same frame as the
  // field's shake, when this message is the one for what is wrong; also when the pill had gone.
  const born = useRef(-Infinity);
  const latest = useRef({ wrong, children });
  useEffect(() => {
    latest.current = { wrong, children };
  });
  useEffect(() => {
    if (!field) return;
    return field.onFail(() => {
      const now = latest.current;
      // (A submit that has only just marked the value wrong brought the pill in already.)
      if (now.wrong && performance.now() - born.current > 100) setPills((before) => replace(before, true, now.children));
    });
  }, [field]);
  const onBorn = useCallback(() => {
    born.current = performance.now();
  }, []);
  const onGone = useCallback((key: number) => setPills((before) => ({ ...before, list: before.list.filter((p) => p.key !== key) })), []);

  // The newest pill goes `hideAfter` ms after it came.
  const newest = [...pills.list].reverse().find((p) => !p.leaving)?.key;
  useEffect(() => {
    if (newest === undefined || !hideAfter) return;
    const id = setTimeout(() => setPills((before) => ({ ...before, list: before.list.map((p) => (p.key === newest ? { ...p, leaving: true } : p)) })), hideAfter);
    return () => clearTimeout(id);
  }, [newest, hideAfter]);

  // Whether a pill is showing (one that is not on its way out), told as it changes, before paint.
  const shown = newest !== undefined;
  const tell = useRef(onShownChange);
  const told = useRef(false);
  useLayoutEffect(() => {
    tell.current = onShownChange;
  });
  useLayoutEffect(() => {
    if (shown === told.current) return;
    told.current = shown;
    tell.current?.(shown);
  }, [shown]);

  return (
    <View
      // The message itself, out of sight: read out as it comes, and for as long as the value is wrong.
      accessible={wrong}
      accessibilityRole={wrong ? 'alert' : undefined}
      accessibilityLiveRegion={wrong ? 'polite' : 'none'}
      accessibilityLabel={wrong && (typeof children === 'string' || typeof children === 'number') ? String(children) : undefined}
      style={styles.anchor}>
      {/* One cell: a pill that leaves and the one that takes its place lie one over the other. */}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.cell}>
        {pills.list.map((p) => (
          <ErrorPill key={p.key} id={p.key} content={p.content} leaving={p.leaving} dark={dark} reduced={reduced} style={style} textStyle={textStyle} onBorn={onBorn} onGone={onGone} />
        ))}
      </View>
    </View>
  );
}

function ErrorPill({
  id,
  content,
  leaving,
  dark,
  reduced,
  style,
  textStyle,
  onBorn,
  onGone,
}: {
  id: number;
  content: ReactNode;
  leaving: boolean;
  dark: boolean;
  reduced: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  onBorn: () => void;
  onGone: (key: number) => void;
}) {
  // How far in it is (0 → 1, past 1 as the spring swings), and how far out (0 → 1).
  const [arrived] = useState(() => new Animated.Value(0));
  const [left] = useState(() => new Animated.Value(0));

  // In: from below, a little small and blurred, on the spring (INPUT_ERROR).
  useEffect(() => {
    onBorn();
    const run = reduced
      ? Animated.timing(arrived, { toValue: 1, duration: 150, easing: Easing.out(Easing.ease), useNativeDriver: true })
      : Animated.spring(arrived, { toValue: 1, ...springOf(INPUT_ERROR.spring), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [arrived, reduced, onBorn]);

  // Out: up, larger and into a blur, from wherever it is (also halfway in).
  useEffect(() => {
    if (!leaving) return;
    arrived.stopAnimation();
    const { leave } = INPUT_ERROR;
    const run = Animated.timing(left, { toValue: 1, duration: reduced ? 150 : leave.ms, easing: reduced ? Easing.out(Easing.ease) : Easing.bezier(...leave.ease), useNativeDriver: true });
    run.start(({ finished }) => {
      if (finished) onGone(id);
    });
    return () => run.stop();
  }, [leaving, arrived, left, reduced, id, onGone]);

  const { from, leave } = INPUT_ERROR;
  const stay = left.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const opacity = Animated.multiply(arrived.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }), stay);
  const y = Animated.add(Animated.multiply(arrived.interpolate({ inputRange: [0, 1], outputRange: [from.y, 0] }), stay), Animated.multiply(left, leave.y));
  const scale = Animated.add(Animated.multiply(arrived.interpolate({ inputRange: [0, 1], outputRange: [from.scale, 1] }), stay), Animated.multiply(left, leave.scale));
  const blur = Animated.add(Animated.multiply(arrived.interpolate({ inputRange: [0, 1], outputRange: [from.blur, 0], extrapolate: 'clamp' }), stay), Animated.multiply(left, leave.blur));
  return (
    <Animated.View style={[styles.pillPlace, { opacity }, reduced ? null : { transform: [{ translateY: y }, { scale }], filter: [{ blur }] }]}>
      <View style={[styles.pill, { backgroundColor: dark ? '#FF5C6C29' : '#CE2C3C1F' }, style]}>
        {typeof content === 'string' || typeof content === 'number' ? (
          <Text numberOfLines={1} style={[styles.pillText, { color: dark ? '#FFA3AC' : '#A12D39' }, textStyle]}>
            {content}
          </Text>
        ) : (
          content
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Your width, or 288.
  outer: { width: 288, maxWidth: '100%', flexShrink: 0, alignSelf: 'flex-start' },
  off: { opacity: 0.4 },
  glass: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch' },
  beside: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', opacity: 0.6 },
  input: { flex: 1, minWidth: 0, height: '100%', padding: 0, margin: 0, fontWeight: '500', backgroundColor: 'transparent' },
  drop: { position: 'absolute', top: 0, right: 0 },
  clear: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  anchor: { height: 0, zIndex: 10 },
  cell: { position: 'absolute', left: 0, right: 0, top: 4, alignItems: 'center' },
  pillPlace: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
  pill: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  pillText: { fontSize: 14, lineHeight: 20, letterSpacing: 0.28 },
});

export default GlassInput;
