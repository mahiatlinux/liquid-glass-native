// GlassSearch — a search field that looks in several layers at once (apps, files, people: whatever
// you name) and opens into its results, one body of liquid glass throughout.
//
//   empty, waited on   [ Search          ] (A) (F) (P)   the layers bud off its end as droplets
//   typing             [ no|tes — Apps              ]    they melt back in; the best match completes the text
//   results            [ notes                      ]    the field grows down into the list, and the
//                      | Apps  Files  People        |    layers that answered line up as chips
//                      | Notes                      |
//
//   <GlassSearch
//     label="Search"
//     placeholder="Search"
//     layers={[
//       { value: 'apps', label: 'Apps', icon: (color, size) => <Grid … />, items: [{ value: 'notes', label: 'Notes' }] },
//       { value: 'files', label: 'Files', icon: (color, size) => <Folder … />, search: (query, signal) => findFiles(query, signal) },
//     ]}
//     onAction={(item, layer) => open(layer.value, item.value)}
//   />
//
// Typing looks in every layer and ranks what it finds; a layer with `search` answers when its
// promise settles, and its results join the list then. Press a droplet or a chip and the field
// looks in that layer alone (it shows in the field; a press on it there, or Backspace in the empty
// field, lets it go). A press on the completion takes it, the keyboard's search key runs the
// highlighted result (the first that can be run), Android's back empties the field.
// Once a chosen result's `onAction` has settled, the field empties.
// Left empty for `layersAfter` ms under focus, the field lets its layers out: up to four bud off
// as droplets, as many as leave the field room to type in (the rest show as chips once there are
// results). Each droplet's icon rides with it and comes into focus as it lands.
// A placeholder that does not fit the field (it is at its narrowest with the droplets out) flows
// through it without end, as a marquee does.
// `arrive` plays the field's arrival when it mounts (a little large, settling): for a field that
// is summoned, in a dialog or on a shortcut.
//
// Where it goes: it takes the room of the shut field and opens over what comes after it in the
// view it is in, so that view must be tall enough to hold the results (a page, not a row) and not
// cut them off. In a ScrollView set `keyboardShouldPersistTaps="handled"`, or the first press on
// a droplet or a result only puts the keyboard away. The list keeps clear of the keyboard.
//
// What differs from the web: there is no hover, no arrow keys, Tab or Escape (above: what does
// their work); the list's highlight follows the finger; the arrival is not blurred (the glass
// would have to be drawn into a picture of its own for it); and a flowing placeholder fades at its
// ends letter by letter, as there is no CSS mask (other than Latin, Greek and Cyrillic, whose
// letters may not be parted, it is simply cut). UI SDK's Command is written out here: the
// ranking was the kit's own already. A press lights the field where it lands, and a choice in it
// lights the glass around it. Below Android 13 it is a
// plain field with round buttons at its end.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { memo, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useGlassTheme, type GlassBackdropHandle } from './backdrop';
import { BUD, drive, SPRINGS, stepSpring, type GlassTempo, type Spring } from './engine';
import { faded, FlatDroplet, useKeyboardTop, useReducedMotion } from './glass-input';
import { GlassDrop, GlassLayer, glassLook, useGlassTempo, type GlassLayerRef, type GlassMaterial, type GlassOptics } from './glass-layer';

/** An icon: an element, or a function given the text's colour and the icon's size (it is shown at 14 and 20). */
export type GlassSearchIcon = ReactNode | ((color: string, size: number) => ReactNode);

export type GlassSearchItem = {
  /** Identifies the result inside its layer. */
  value: string;
  /** The text shown, and what typing is matched against. */
  label: string;
  /** A second, quieter line under the label. */
  description?: string;
  /** Default: its layer's icon. */
  icon?: GlassSearchIcon;
  /** More words typing matches. */
  keywords?: string[];
  disabled?: boolean;
};

export type GlassSearchLayer = {
  value: string;
  /** Names the layer: its droplet's and its chip's accessible name, and the chip's text. */
  label: string;
  icon: GlassSearchIcon;
  /** Results known up front. Typing ranks them. */
  items?: GlassSearchItem[];
  /**
   * Results that take a while: called with what was typed, and aborted when it changes. What it
   * resolves with joins the list when it arrives (it is not filtered again, only ranked).
   */
  search?: (query: string, signal: AbortSignal) => Promise<GlassSearchItem[]>;
};

export type GlassSearchRef = {
  focus: () => void;
  blur: () => void;
  /** Empties the field and lets its layer go. */
  clear: () => void;
};

export type GlassSearchProps = {
  ref?: Ref<GlassSearchRef>;
  layers: GlassSearchLayer[];
  /** The field's accessible name. */
  label: string;
  placeholder?: string;
  /** Runs when a result is chosen: the keyboard's search key on the highlighted one, or a press. Return a promise and the result stays pending until it settles; then the field empties. */
  onAction?: (item: GlassSearchItem, layer: GlassSearchLayer) => unknown;
  onQueryChange?: (query: string) => void;
  /** The layer the field looks in alone at first (its `value`). Default: every layer. */
  defaultLayer?: string | null;
  onLayerChange?: (layer: string | null) => void;
  /** How long the empty field waits, under focus, before its layers bud off, in ms. Default 2000. */
  layersAfter?: number;
  /** Play the field's arrival when it mounts: it comes in a little large. For a field that is summoned. Default `false`. */
  arrive?: boolean;
  /** Take the keyboard as it mounts. Default `false`. */
  autoFocus?: boolean;
  /** Shown when nothing matches. Write it in the page's language. Default `'No results'`. */
  empty?: ReactNode;
  /** What a screen reader says of how many results there are. Write it in the page's language. Default: `3 results`. */
  countLabel?: (count: number) => string;
  /** The most results listed at once. Default 50. */
  limit?: number;
  /** Glass look. Default `clear`: frosts and bends what is behind. `tinted` is painted in `color`. */
  material?: GlassMaterial;
  /** Tinted glass: its colour. */
  color?: string;
  /** The colour of the text and the icons. Default: what reads on the glass (dark on light glass, white on dark). */
  textColor?: string;
  /** On every text of the field and its results: your typeface. */
  textStyle?: StyleProp<TextStyle>;
  /** Clear glass: how much tint covers the backdrop (0–1, default 0.74). */
  tint?: number;
  /** Clear glass: how much the backdrop is frosted, like CSS `blur()` (default 3.5). */
  blur?: number;
  /** Fine-tuning of the glass (see GlassOptics). */
  optics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  /** `quick`: the field grows into its results in 250 ms and shuts in 200 (Emil Kowalski's timings), not about 640 ms and 1.6 s. Default: the page's tempo (`setGlassTempo`), else `default`. */
  tempo?: GlassTempo;
  /** Sizes and places the field: its width is yours (320 by default, never wider than what it is in). Its height is not. */
  style?: StyleProp<ViewStyle>;
};

// The field is 48 tall and so are its droplets. The engine draws four droplets at most.
const HEIGHT = 48;
const DROPLETS = 4;

/**
 * The quick tempo (`tempo="quick"`, GlassTempo in engine.ts): Emil Kowalski's time for a list that
 * opens. Critically damped, the field is within 2% of its results by 250 ms and shut by 200 (about
 * 640 ms and 1.6 s by default); the text's room follows the droplets over 250 ms and 200.
 */
export const SEARCH_QUICK = {
  opening: { mass: 1, stiffness: 545, damping: 47 },
  closing: { mass: 1, stiffness: 841, damping: 58 },
  rowMs: 250,
  rowBackMs: 200,
};

/**
 * The field's own timing and measures, read on every render (the droplets' motion itself is the
 * engine's: BUD and SPRINGS.bud* in engine.ts). These values are the look: do not tune them casually.
 */
export const SEARCH = {
  /** The gap between droplets, and between the field and the first one. */
  gap: 8,
  /** The field keeps at least this much of itself when its droplets are out: fewer come out of a narrow one. */
  bodyMin: 120,
  /**
   * The field growing into its results, and shutting over them: its height rides a spring with
   * some weight. More `mass` makes it slower to start and to stop (and, past what `damping`
   * holds, it swings past its place before it settles); more `stiffness` pulls it there harder;
   * more `damping` calms it. Shutting is the softer of the two, so an emptied field never snaps.
   */
  opening: { mass: 7, stiffness: 586, damping: 132 },
  closing: { mass: 4, stiffness: 307, damping: 132 },
  /** Typed in while its droplets are out, the field takes them back in first: it opens this much later (ms). */
  meltMs: 91,
  /** The text's own room follows the field's end: over this long as the droplets come out (ms), and this long as they go back in. */
  rowMs: 500,
  rowBackMs: 248,
  /**
   * A droplet's icon rides with its droplet and comes in as it lands: it begins to show once the
   * droplet is `iconFrom` of the way out (0–1) and is all there at `iconTo`. On the way it fades
   * up, grows from its own centre (from `iconScale` × its size) and clears out of `iconBlur`
   * of blur. Each droplet has its own way out, so the icons come in order.
   */
  iconFrom: 0.7,
  iconTo: 0.99,
  iconScale: 0.4,
  iconBlur: 7,
  /** A placeholder too long for the field flows through it at this speed (dp a second), its two copies this far apart. */
  flowSpeed: 44,
  flowGap: 40,
  /** With `arrive`: the field comes in over this long (ms), from this much larger (×). */
  arriveMs: 149,
  arriveScale: 1.1,
};

/** A flowing placeholder fades out over this much at both ends of its room instead of being cut. */
const FLOW_FADE = 14;
/** The list is at most this tall, and at most this share of the window; over the keyboard it keeps at least `least`. */
const LIST = { most: 320, share: 0.6, least: 132 };

// The field's own glass, under yours: Button's glass with a frosted face that takes only a
// quarter of the kit's light (inner shading, the reflection across the top, the caustic), a
// hairline of dark on its very edge, and vivid colour through it. Inside that hairline its rim is
// a button's: no line of its own, only the light. Its shadow is Card's: as soft, as deep and as
// faint, whatever the field's own height (Card casts its as a box shadow; here the glass casts
// it, so it follows the droplets too), and it begins right at the field's edge. The same values
// as OPTICS in glass-input.tsx, so a field and a search field side by side are one material.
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

/** The magnifier at the field's start: a ring and its handle (a circle of 7 at 11, 11 of 24 and a stroke from 16.5 to 20, 2 thick). */
function Magnifier({ color, size = 18 }: { color: string; size?: number }) {
  const u = size / 24;
  return (
    <View style={{ width: size, height: size, flexShrink: 0, opacity: 0.6 }}>
      <View style={{ position: 'absolute', left: 3 * u, top: 3 * u, width: 16 * u, height: 16 * u, borderRadius: 8 * u, borderWidth: 2 * u, borderColor: color }} />
      <View style={{ position: 'absolute', left: (18.25 - 3.475) * u, top: 17.25 * u, width: 6.95 * u, height: 2 * u, borderRadius: u, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
    </View>
  );
}

const iconOf = (icon: GlassSearchIcon, color: string, size: number) => (typeof icon === 'function' ? icon(color, size) : icon);

// Letters compare without case or accents (ç = c, İ = i), so "sik" finds "Şikâyet".
const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .toLowerCase();

/** How well a result answers what was typed: 0 = not at all. The start of the label counts most, then the start of a word, then anywhere, then a keyword. */
function rank(item: GlassSearchItem, typed: string) {
  if (!typed) return 1;
  const text = fold(item.label);
  if (text.startsWith(typed)) return 5;
  if (text.split(/[\s\-_./]+/).some((word) => word.startsWith(typed))) return 4;
  if (text.includes(typed)) return 3;
  if (item.keywords?.some((word) => fold(word).includes(typed))) return 2;
  return 0;
}

/** Spaces that keep their width at the end of a line, for text laid over the field's own. */
const solid = (text: string) => text.replace(/ /g, ' ');

type Row = { key: string; item: GlassSearchItem; layer: GlassSearchLayer; score: number };
/** What the layers that take a while were last asked, how many have yet to answer, and what each sent last. */
type Asked = { key: string | null; turn: number; left: number; sent: Record<string, GlassSearchItem[]> };
const NOTHING: Asked['sent'] = {};

/** One letter of a flowing placeholder: it fades within FLOW_FADE of either end of the room. */
const FlowLetter = memo(function FlowLetter({ char, from, x, wide, style }: { char: string; from: number; x: Animated.Value; wide: Animated.Value; style: StyleProp<TextStyle> }) {
  const [at, setAt] = useState<number | null>(null);
  const opacity = useMemo(() => {
    if (at === null) return 0;
    const place = Animated.add(x, from + at);
    const edge = { inputRange: [0, FLOW_FADE], outputRange: [0, 1], extrapolate: 'clamp' as const };
    return Animated.multiply(place.interpolate(edge), Animated.subtract(wide, place).interpolate(edge));
  }, [at, from, x, wide]);
  return (
    <Animated.Text style={[style, { opacity }]} onLayout={(e: LayoutChangeEvent) => setAt(e.nativeEvent.layout.x + e.nativeEvent.layout.width / 2)}>
      {char === ' ' ? ' ' : char}
    </Animated.Text>
  );
});

// Scripts whose letters stand by themselves: what else there is (joined letters, emoji) is not parted.
const PARTS = /^[ -ʯͰ-ԯḀ-῿‐-‧₠-₿]*$/;

/** A text that flows without end: two copies, sliding by one. */
function Flow({ text, wide, still, style }: { text: string; wide: Animated.Value; still: boolean; style: StyleProp<TextStyle> }) {
  const [x] = useState(() => new Animated.Value(0));
  const [span, setSpan] = useState(0);
  useEffect(() => {
    x.setValue(0);
    if (!span || still) return;
    const run = Animated.loop(Animated.timing(x, { toValue: -span, duration: (span / Math.max(1, SEARCH.flowSpeed)) * 1000, easing: Easing.linear, useNativeDriver: true }));
    run.start();
    return () => run.stop();
  }, [x, span, still]);
  const whole = text.normalize('NFC');
  const letters = PARTS.test(whole) ? Array.from(whole) : null;
  return (
    <Animated.View style={[styles.flow, { transform: [{ translateX: x }] }]}>
      {[0, 1].map((half) => (
        <View key={half} style={[styles.flow, { paddingRight: SEARCH.flowGap }]} onLayout={half === 0 ? (e) => setSpan(e.nativeEvent.layout.width) : undefined}>
          {letters ? letters.map((char, i) => <FlowLetter key={i} char={char} from={half * span} x={x} wide={wide} style={style} />) : <Text style={style}>{whole}</Text>}
        </View>
      ))}
    </Animated.View>
  );
}

/**
 * The placeholder, drawn by the field (not by its input), so one too long for it can flow through
 * it: measured against the room the text has, which narrows as the droplets come out. Still while
 * it fits.
 */
function Placeholder({ text, shown, still, style }: { text: string; shown: boolean; still: boolean; style: StyleProp<TextStyle> }) {
  const [wide] = useState(() => new Animated.Value(0));
  const sizes = useRef({ box: 0, text: 0 });
  const [flows, setFlows] = useState(false);
  const measure = (of: 'box' | 'text', e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width;
    sizes.current[of] = width;
    if (of === 'box') wide.setValue(width);
    setFlows(sizes.current.box > 0 && sizes.current.text > sizes.current.box + 0.5);
  };
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.over} onLayout={(e) => measure('box', e)}>
      <View style={styles.sizer}>
        <Text style={style} onLayout={(e) => measure('text', e)}>
          {text}
        </Text>
      </View>
      {!shown ? null : flows ? (
        <Flow key={text} text={text} wide={wide} still={still} style={style} />
      ) : (
        <Text numberOfLines={1} style={style}>
          {text}
        </Text>
      )}
    </View>
  );
}

/** A layer as a chip: in the field, the one it looks in (a press lets it go); over the results, one that answered (a press narrows the search to it). */
function Chip({ layer, on, ink, textStyle, onPress, onPressIn }: { layer: GlassSearchLayer; on: boolean; ink: string; textStyle?: StyleProp<TextStyle>; onPress: () => void; onPressIn?: (event: GestureResponderEvent) => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={layer.label}
      accessibilityState={{ selected: on }}
      hitSlop={{ top: 8, bottom: 8 }}
      onPressIn={onPressIn}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, { backgroundColor: faded(ink, pressed ? 0.15 : 0.1) }]}>
      {iconOf(layer.icon, ink, 14)}
      <Text numberOfLines={1} style={[styles.chipText, { color: ink }, textStyle]}>
        {layer.label}
      </Text>
    </Pressable>
  );
}

export function GlassSearch({
  ref,
  layers,
  label,
  placeholder,
  onAction,
  onQueryChange,
  defaultLayer = null,
  onLayerChange,
  layersAfter = 2000,
  arrive = false,
  autoFocus = false,
  empty = 'No results',
  countLabel = (count) => `${count} ${count === 1 ? 'result' : 'results'}`,
  limit = 50,
  material = 'clear',
  color,
  textColor,
  textStyle,
  tint = 0.74,
  blur = 3.5,
  optics,
  backdrop,
  tempo,
  style,
}: GlassSearchProps) {
  const { gap: GAP, bodyMin: BODY_MIN, meltMs: MELT_MS } = SEARCH;
  const theme = useGlassTheme();
  const reduced = useReducedMotion();
  const quick = useGlassTempo(tempo) === 'quick';
  const time = quick ? SEARCH_QUICK : SEARCH;
  // Yours over the field's own.
  const glass = useMemo<GlassOptics>(() => ({ ...OPTICS, ...optics, dark: { ...OPTICS.dark, ...optics?.dark } }), [optics]);
  // Text follows the glass's own tone, so it reads on any backdrop.
  const look = glassLook(material, theme.surface, color, tint, glass);
  const ink = textColor ?? (look.tone === 'light' ? '#171717' : '#ffffff');

  const input = useRef<TextInput>(null);
  const [query, setQuery] = useState('');
  const [layer, setLayer] = useState<string | null>(defaultLayer);
  const chosen = layers.find((l) => l.value === layer) ?? null;
  // Looking: something is typed, or one layer is chosen (it lists what it has).
  const active = query !== '' || chosen !== null;

  const narrow = (next: string | null) => {
    setLayer(next);
    onLayerChange?.(next);
  };
  const pick = (next: string | null) => {
    narrow(next);
    input.current?.focus();
  };
  const type = (next: string) => {
    setQuery(next);
    onQueryChange?.(next);
  };
  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    blur: () => input.current?.blur(),
    clear: () => {
      if (query) type('');
      if (layer !== null) narrow(null);
    },
  }));

  // Layers that answer later. What one sent last stays listed until its next answer arrives.
  // (The question is put during render, so the field knows it is waiting in the same paint.)
  const [asked, setAsked] = useState<Asked>({ key: null, turn: 0, left: 0, sent: NOTHING });
  const key = active ? JSON.stringify([layer, query]) : null;
  if (asked.key !== key) {
    setAsked({ key, turn: asked.turn + 1, left: active ? layers.filter((l) => l.search && (!chosen || l === chosen)).length : 0, sent: active ? asked.sent : NOTHING });
  }
  const layersRef = useRef(layers);
  useEffect(() => {
    layersRef.current = layers;
  });
  const { turn, sent } = asked;
  useEffect(() => {
    if (!active) return;
    const asking = layersRef.current.filter((l) => l.search && (!layer || l.value === layer));
    if (!asking.length) return;
    const abort = new AbortController();
    const settle = (from: string, items?: GlassSearchItem[]) => {
      if (abort.signal.aborted) return;
      setAsked((before) => (before.turn === turn ? { ...before, left: before.left - 1, sent: items ? { ...before.sent, [from]: items } : before.sent } : before));
    };
    for (const l of asking) {
      Promise.resolve()
        .then(() => l.search!(query, abort.signal))
        .then(
          (items) => settle(l.value, items),
          () => settle(l.value),
        );
    }
    return () => abort.abort();
  }, [turn, query, layer, active]);

  const { rows, answered } = useMemo<{ rows: Row[]; answered: Set<GlassSearchLayer> }>(() => {
    if (!active) return { rows: [], answered: new Set() };
    const typed = fold(query.trim());
    const seen = new Set<string>();
    const found: Row[] = [];
    for (const l of layers) {
      if (chosen && l !== chosen) continue;
      const own = (l.items ?? []).map((item) => ({ item, score: rank(item, typed) }));
      // A layer that searched for itself has matched already: its results are only ranked.
      const later = (sent[l.value] ?? []).map((item) => ({ item, score: Math.max(1, rank(item, typed)) }));
      for (const { item, score } of [...own, ...later]) {
        const id = `${l.value}:${item.value}`;
        if (score <= 0 || seen.has(id)) continue;
        seen.add(id);
        found.push({ key: id, item, layer: l, score });
      }
    }
    // The best first; equals keep the layers' order. Every layer that answered is named, also one whose results the limit left out.
    return { rows: found.sort((a, b) => b.score - a.score).slice(0, Math.max(1, limit)), answered: new Set(found.map((row) => row.layer)) };
  }, [active, query, layers, chosen, sent, limit]);

  // The layers that answered, as chips: a press narrows the search to one.
  const chips = useMemo(() => (chosen ? [] : layers.filter((l) => answered.has(l))), [chosen, layers, answered]);
  const top = rows.length ? rows[0] : undefined;
  // The best match completes what is typed, when it begins with it.
  const completion = top && query && query.length < 32 && top.item.label.length > query.length && fold(top.item.label.slice(0, query.length)) === fold(query) ? top.item.label.slice(query.length) : '';

  const loading = asked.left > 0;
  const open = active && (rows.length > 0 || !loading);
  // Closing, the results stay in the glass until it has shut over them: the edge cuts them, they do not fade.
  const [was, setWas] = useState(open);
  const [leaving, setLeaving] = useState(false);
  if (was !== open) {
    setWas(open);
    setLeaving(!open);
  }
  const live = useMemo(() => ({ rows, chips, root: !chosen }), [rows, chips, chosen]);
  const [kept, setKept] = useState(live);
  if (open && kept !== live) setKept(live);
  const shown = open ? live : kept;
  const filled = open || leaving;

  // The results' own height: the field grows by it. And the field's width: it decides how many droplets fit.
  const [bodyHeight, setBodyHeight] = useState(0);
  const [width, setWidth] = useState(0);

  // The layers bud off once the empty field has been waited on, under focus.
  const [focused, setFocused] = useState(false);
  const [rested, setRested] = useState(false);
  // As many droplets as leave the field room to type in; fewer than two are none (the chips still name every layer).
  const fit = Math.min(DROPLETS, Math.floor((width - BODY_MIN) / (HEIGHT + GAP)));
  const droplets = layers.length > 1 && fit > 1 ? layers.slice(0, fit) : [];
  const waitable = focused && !active && droplets.length > 0;
  if (!waitable && rested) setRested(false);
  useEffect(() => {
    if (!waitable) return;
    const id = setTimeout(() => setRested(true), Math.max(0, layersAfter));
    return () => clearTimeout(id);
  }, [waitable, layersAfter]);
  const apart = waitable && rested;
  // The droplets on their way back in: the body is still short of its end, so the field waits for it before it opens.
  const [wasApart, setWasApart] = useState(apart);
  const [melting, setMelting] = useState(false);
  if (wasApart !== apart) {
    setWasApart(apart);
    setMelting(!apart);
  }
  useEffect(() => {
    if (!melting) return;
    const id = setTimeout(() => setMelting(false), MELT_MS);
    return () => clearTimeout(id);
  }, [melting, MELT_MS]);

  // The text's own room closes as the body pulls back from the droplets.
  const room = apart ? droplets.length * (HEIGHT + GAP) + 8 : 14;
  const [end] = useState(() => new Animated.Value(14));
  useEffect(() => {
    const run = Animated.timing(end, { toValue: room, duration: reduced ? 0 : apart ? time.rowMs : time.rowBackMs, easing: EASE, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [end, room, apart, reduced, time]);

  // How far out each droplet is, for its icon. The native glass moves the droplets (and the
  // buttons in them) itself: these are the same springs, let go on the same beat.
  const [outs] = useState(() => Array.from({ length: DROPLETS }, () => new Animated.Value(0)));
  useEffect(() => {
    const { omega, zeta } = apart ? SPRINGS.budOut : SPRINGS.budIn;
    const run = Animated.parallel(
      outs.map((out, i) =>
        Animated.spring(out, {
          toValue: apart ? 1 : 0,
          stiffness: omega * omega,
          damping: 2 * zeta * omega,
          mass: 1,
          delay: apart ? 1000 * (BUD.wait + (i > 0 ? BUD.lead + (i - 1) * BUD.stagger : 0)) : 0,
          useNativeDriver: true,
        }),
      ),
    );
    run.start();
    return () => run.stop();
  }, [outs, apart]);

  // The field's height rides a spring (SEARCH.opening / SEARCH.closing): it grows into its
  // results once the droplets are back in, and shuts over them. The glass, and what cuts the
  // results, follow the field's size. Once shut, the results it kept are let go. Open, a new count
  // of results (typing) gives the field its new height at once: a key is pressed many times, and
  // the field would glide under every one of them.
  const [tall] = useState(() => new Animated.Value(HEIGHT));
  const spring = useRef<Spring>({ x: HEIGHT, v: 0 });
  const goal = HEIGHT + (open && !melting ? bodyHeight : 0);
  useEffect(() => {
    const s = spring.current;
    // Already open and at rest, or open and the results are gone: the new height at once.
    const growing = Math.abs(s.v) > 0.5;
    const atOnce = reduced || (open && !growing && s.x > HEIGHT + 0.5);
    const { mass, stiffness, damping } = open ? time.opening : time.closing;
    const m = Math.max(0.05, mass);
    const k = Math.max(1, stiffness);
    const how = { omega: Math.sqrt(k / m), zeta: Math.max(0.05, damping) / (2 * Math.sqrt(k * m)) };
    return drive((dt) => {
      if (!atOnce && stepSpring(s, goal, how, Math.min(dt, 1 / 30))) {
        // A swing past the shut field is held just short of it: the field never thins to a line.
        tall.setValue(Math.max(HEIGHT * 0.85, s.x));
        return true;
      }
      s.x = goal;
      s.v = 0;
      tall.setValue(goal);
      if (!open) setLeaving(false);
      return false;
    });
  }, [goal, open, time, reduced, tall]);

  // The list keeps clear of the keyboard: where the field is as it opens decides how tall it may be.
  const host = useRef<View>(null);
  const keyboard = useKeyboardTop();
  const { height: windowHeight } = useWindowDimensions();
  const [place, setPlace] = useState<number | null>(null);
  useEffect(() => {
    if (open) host.current?.measureInWindow((_x, y) => setPlace(y));
  }, [open, keyboard]);
  const most = Math.min(LIST.most, windowHeight * LIST.share);
  const free = keyboard !== null && place !== null ? keyboard - place - HEIGHT - 1 - (shown.chips.length > 1 ? 38 : 0) - 8 : most;
  const listHeight = Math.min(most, Math.max(LIST.least, free));
  // What was typed has changed: the best match is at the top.
  const list = useRef<ScrollView>(null);
  useEffect(() => {
    list.current?.scrollTo({ y: 0, animated: false });
  }, [query, layer]);

  // Android's back empties the field, as Escape does, then lets its layer go. (Only while the field
  // has the keyboard's focus: on another page, back is that page's.)
  const undo = useRef(() => {});
  useEffect(() => {
    undo.current = () => (query ? type('') : narrow(null));
  });
  const undoable = focused && (query !== '' || (chosen !== null && layer !== defaultLayer));
  useEffect(() => {
    if (!undoable) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      undo.current();
      return true;
    });
    return () => back.remove();
  }, [undoable]);

  // How many results there are is said once typing rests.
  const news = !open || loading ? '' : rows.length ? countLabel(rows.length) : typeof empty === 'string' ? empty : '';
  useEffect(() => {
    if (!news) return;
    const id = setTimeout(() => AccessibilityInfo.announceForAccessibility(news), 600);
    return () => clearTimeout(id);
  }, [news, query, layer]);

  // The field's arrival (`arrive`): once, as it mounts.
  const [came] = useState(() => new Animated.Value(arrive ? 0 : 1));
  useEffect(() => {
    const run = Animated.timing(came, { toValue: 1, duration: SEARCH.arriveMs, easing: Easing.bezier(0.2, 0.9, 0.3, 1.12), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [came]);

  const [pending, setPending] = useState<string | null>(null);
  const run = (row: Row) => {
    if (row.item.disabled || pending !== null) return;
    const result = onAction?.(row.item, row.layer);
    // The result is found: the field empties once its action has settled (a failed one keeps the text).
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      setPending(row.key);
      (result as Promise<unknown>).then(
        () => {
          setPending(null);
          type('');
        },
        () => setPending(null),
      );
    } else type('');
  };

  // The highlight is on what the search key runs, or under the finger.
  const [pressed, setPressed] = useState<string | null>(null);
  const first = rows.find((row) => !row.item.disabled);
  const highlighted = shown.rows.some((row) => row.key === pressed) ? pressed : (open ? first : shown.rows[0])?.key;

  // A choice (a result, a chip) lights the glass around it where it is pressed, measured in its own height.
  const layerGlass = useRef<GlassLayerRef>(null);
  const light = (event: GestureResponderEvent, height: number) => {
    const { pageX, pageY } = event.nativeEvent;
    host.current?.measureInWindow((x, y, w, h) => {
      const how = { x: pageX - (x + w / 2), y: pageY - (y + h / 2), choice: height };
      layerGlass.current?.light(how);
    });
  };

  const words: StyleProp<TextStyle> = [styles.words, { color: ink }, textStyle];
  const result = (row: Row) => {
    const { item } = row;
    return (
      <Pressable
        key={row.key}
        accessibilityRole="button"
        accessibilityLabel={[item.label, item.description, shown.root ? row.layer.label : null].filter(Boolean).join(', ')}
        accessibilityState={{ disabled: !!item.disabled, busy: pending === row.key, selected: highlighted === row.key }}
        disabled={item.disabled}
        onPressIn={(event) => {
          setPressed(row.key);
          light(event, item.description ? 48 : 44);
        }}
        onPressOut={() => setPressed(null)}
        onPress={() => run(row)}
        style={[styles.result, highlighted === row.key ? { backgroundColor: faded(ink, 0.1) } : null, item.disabled ? styles.off : pending === row.key ? styles.pending : null]}>
        <View style={styles.resultIcon}>{iconOf(item.icon ?? row.layer.icon, ink, 20)}</View>
        <View style={styles.resultText}>
          <Text numberOfLines={1} style={[styles.resultLabel, { color: ink }, textStyle]}>
            {item.label}
          </Text>
          {item.description ? (
            <Text numberOfLines={1} style={[styles.resultMore, { color: faded(ink, 0.6) }, textStyle]}>
              {item.description}
            </Text>
          ) : null}
        </View>
        {shown.root ? <Text style={[styles.resultLayer, { color: faded(ink, 0.5) }, textStyle]}>{row.layer.label}</Text> : null}
      </Pressable>
    );
  };

  // The field has the bounds of its results as it opens (a view that is pressed or scrolled past its
  // bounds is not heard), and gives the room back below it: what follows stays where it is.
  const flat = StyleSheet.flatten(style) ?? {};
  const given = flat.marginBottom ?? flat.marginVertical ?? flat.margin;
  const under = typeof given === 'number' ? given : 0;
  return (
    <Animated.View
      ref={host}
      collapsable={false}
      pointerEvents="box-none"
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.outer, filled ? styles.above : null, style, { height: tall, marginBottom: Animated.subtract(HEIGHT + under, tall) }]}>
      <Animated.View
        pointerEvents="box-none"
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: came.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
            transform: [{ scale: reduced ? 1 : came.interpolate({ inputRange: [0, 1], outputRange: [SEARCH.arriveScale, 1] }) }],
          },
        ]}>
        {/* It is shaded for the field's height, however far it has opened. */}
        <GlassLayer
          ref={layerGlass}
          material={material}
          color={color}
          tint={tint}
          blur={blur}
          swell={false}
          interactive
          radius={HEIGHT / 2}
          droplet={apart ? 'apart' : 'merged'}
          restHeight={HEIGHT}
          optics={glass}
          backdrop={backdrop}
          style={StyleSheet.absoluteFill}>
          {/* A press on the field's own glass (not on a button or a result) goes to the text. */}
          <Pressable accessible={false} importantForAccessibility="no" onPress={() => input.current?.focus()} style={StyleSheet.absoluteFill} />
          <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.clip]}>
            <Animated.View pointerEvents="box-none" style={[styles.field, { paddingRight: end }]}>
              <View pointerEvents="none">
                <Magnifier color={ink} />
              </View>
              {chosen ? <Chip layer={chosen} on ink={ink} textStyle={textStyle} onPress={() => pick(null)} /> : null}
              <View style={styles.text}>
                <TextInput
                  ref={input}
                  accessibilityRole="search"
                  accessibilityLabel={label}
                  accessibilityState={{ expanded: open }}
                  value={query}
                  onChangeText={type}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  onKeyPress={(event) => {
                    if (event.nativeEvent.key === 'Backspace' && !query && chosen) pick(null);
                  }}
                  onSubmitEditing={() => {
                    if (open && first) run(first);
                  }}
                  submitBehavior="submit"
                  returnKeyType="search"
                  autoFocus={autoFocus}
                  autoComplete="off"
                  autoCorrect={false}
                  spellCheck={false}
                  selectionColor={look.tone === 'light' ? '#0088ff' : '#0091ff'}
                  style={[words, styles.input]}
                />
                {placeholder ? <Placeholder text={placeholder} shown={!query} still={reduced} style={[styles.hint, { color: faded(ink, 0.5) }, textStyle]} /> : null}
                {completion && top ? (
                  <View pointerEvents="box-none" style={styles.over}>
                    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.typed}>
                      <Text style={words}>{solid(query)}</Text>
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={top.item.label} hitSlop={{ top: 12, bottom: 12 }} onPress={() => type(top.item.label)} style={styles.completion}>
                      <View style={{ borderRadius: 5, backgroundColor: faded(ink, 0.15) }}>
                        <Text numberOfLines={1} style={words}>
                          {solid(completion)}
                        </Text>
                      </View>
                      <Text numberOfLines={1} style={[styles.hint, styles.from, { color: faded(ink, 0.5) }, textStyle]}>
                        {` — ${top.layer.label}`}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
              {/* The best match's icon, at the field's end once the field has it back. */}
              {open && top && !melting ? (
                <View key={top.key} pointerEvents="none" style={styles.best}>
                  {iconOf(top.item.icon ?? top.layer.icon, ink, 20)}
                </View>
              ) : null}
            </Animated.View>
            {/* Shut over, the results are a picture: out of the finger's and the reader's way. */}
            <View
              pointerEvents={open ? 'box-none' : 'none'}
              accessibilityElementsHidden={!open}
              importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
              style={styles.body}
              onLayout={(e) => setBodyHeight(e.nativeEvent.layout.height)}>
              {filled ? <View style={[styles.divider, { backgroundColor: faded(ink, 0.1) }]} /> : null}
              {filled && shown.chips.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.still} contentContainerStyle={styles.chips}>
                  {shown.chips.map((l) => (
                    <Chip key={l.value} layer={l} on={false} ink={ink} textStyle={textStyle} onPress={() => pick(l.value)} onPressIn={(event) => light(event, 28)} />
                  ))}
                </ScrollView>
              ) : null}
              {filled && shown.rows.length > 0 ? (
                <ScrollView ref={list} nestedScrollEnabled overScrollMode="never" keyboardShouldPersistTaps="handled" style={[styles.still, { maxHeight: listHeight }]} contentContainerStyle={styles.results}>
                  {shown.rows.map(result)}
                </ScrollView>
              ) : null}
              {open && !loading && rows.length === 0 ? (
                <View pointerEvents="none" style={styles.empty}>
                  {typeof empty === 'string' || typeof empty === 'number' ? <Text style={[styles.emptyText, { color: faded(ink, 0.6) }, textStyle]}>{empty}</Text> : empty}
                </View>
              ) : null}
            </View>
          </View>
          {/* The layers, as droplets at the field's end. The glass draws them and moves each button
              with its droplet; its icon fades up, grows from its centre and clears as the droplet lands. */}
          {droplets.map((l, i) => {
            const focus = (from: number, to: number) => outs[i].interpolate({ inputRange: [SEARCH.iconFrom, Math.max(SEARCH.iconFrom + 0.01, SEARCH.iconTo)], outputRange: [from, to], extrapolate: 'clamp' });
            return (
              <GlassDrop key={l.value} pointerEvents={apart ? 'auto' : 'none'} style={[styles.drop, { right: (droplets.length - 1 - i) * (HEIGHT + GAP) }]}>
                <FlatDroplet look={look} shown={outs[i].interpolate({ inputRange: [0, 0.1], outputRange: [0, 1], extrapolate: 'clamp' })} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={l.label}
                  accessibilityElementsHidden={!apart}
                  importantForAccessibility={apart ? 'auto' : 'no-hide-descendants'}
                  disabled={!apart}
                  onPress={() => pick(l.value)}
                  style={styles.dropButton}>
                  <Animated.View style={{ opacity: focus(0, 1), transform: [{ scale: focus(SEARCH.iconScale, 1) }], filter: [{ blur: focus(SEARCH.iconBlur, 0) }] }}>{iconOf(l.icon, ink, 20)}</Animated.View>
                </Pressable>
              </GlassDrop>
            );
          })}
        </GlassLayer>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Your width, or 320.
  outer: { width: 320, maxWidth: '100%', flexShrink: 0, alignSelf: 'flex-start' },
  above: { zIndex: 20 },
  clip: { overflow: 'hidden', borderRadius: HEIGHT / 2 },
  field: { height: HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16 },
  text: { flex: 1, minWidth: 0, height: '100%' },
  words: { fontSize: 16, fontWeight: '500' },
  hint: { fontSize: 16, fontWeight: '400' },
  input: { height: '100%', width: '100%', padding: 0, margin: 0, backgroundColor: 'transparent' },
  over: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  // (As wide as any text: what is in it is as wide as its words, on one line.)
  sizer: { position: 'absolute', left: 0, width: 4000, opacity: 0, flexDirection: 'row' },
  flow: { flexDirection: 'row', flexShrink: 0 },
  typed: { flexShrink: 0, opacity: 0 },
  completion: { flexShrink: 1, flexDirection: 'row', alignItems: 'center' },
  from: { flexShrink: 1 },
  best: { width: 24, height: 24, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  body: { position: 'absolute', left: 0, right: 0, top: HEIGHT },
  divider: { height: 1, marginHorizontal: 16 },
  // (A ScrollView grows into the room it is in; these are as tall as what is in them.)
  still: { flexGrow: 0 },
  chips: { gap: 6, paddingHorizontal: 12, paddingTop: 10 },
  chip: { height: 28, flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8, paddingRight: 10, borderRadius: 14 },
  chipText: { fontSize: 13, fontWeight: '500' },
  results: { padding: 6 },
  result: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 },
  off: { opacity: 0.4 },
  pending: { opacity: 0.6 },
  resultIcon: { width: 28, height: 28, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  resultText: { flex: 1, minWidth: 0 },
  resultLabel: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  resultMore: { fontSize: 12, lineHeight: 16 },
  resultLayer: { flexShrink: 0, paddingRight: 4, fontSize: 12 },
  empty: { paddingHorizontal: 16, paddingVertical: 24, alignItems: 'center' },
  emptyText: { fontSize: 14, textAlign: 'center' },
  drop: { position: 'absolute', top: 0, width: HEIGHT, height: HEIGHT },
  dropButton: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: HEIGHT / 2 },
});

export default GlassSearch;
