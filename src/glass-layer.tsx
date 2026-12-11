// GlassLayer — one body of liquid glass, the kit's building block. Everything simple is made of
// it: a button is a GlassLayer that swells, a card one that holds still.
//
//   <GlassLayer style={{ height: 48, paddingHorizontal: 24 }}>…</GlassLayer>          // clear glass
//   <GlassLayer material="tinted" color="#2563EB" …>…</GlassLayer>                     // its own colour
//   <GlassLayer droplet={busy ? 'merged' : 'apart'}> … <GlassDrop>→</GlassDrop></GlassLayer>
//
// On the web the layer is a canvas put inside a host element, and reads the host's CSS. Here the
// layer IS the host: a view that draws the glass beneath its children, with the look as props
// (`color`, `radius`, `optics`). The motion runs in the native view, on the UI thread: the swell
// under a press, the pull, a droplet splitting off, the pulse.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react';
import {
  Animated,
  Easing,
  findNodeHandle,
  processColor,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type TextStyle,
  type ViewProps,
  type ViewStyle,
} from 'react-native';

import { useBackdropTag, useGlassTheme, type GlassBackdropHandle } from './backdrop';
import { luminance, onGlassTempo, resolveColor, tempoOf, type GlassTempo } from './engine';
import { NativeGlassView, type NativeGlassRef } from './native';

export type GlassMaterial = 'clear' | 'tinted';
export type GlassDroplet = 'none' | 'apart' | 'merged';

/**
 * Fine-tuning of the glass. Changing a value redraws the glass without rebuilding it, so it can
 * follow a slider. Colours and frost apply to clear glass.
 */
export type GlassOptics = {
  /** Tint colour. Default: white on a light page, black on a dark one. */
  tintColor?: string;
  /** A line just inside the rim: its colour, opacity (0–1, default 0: none) and width (default 1). */
  borderColor?: string;
  borderAlpha?: number;
  borderWidth?: number;
  /** An outline on the very edge of clear glass, outside that line: its colour (default black), opacity (0–1, default 0: none) and width (default 1). */
  outlineColor?: string;
  outlineAlpha?: number;
  outlineWidth?: number;
  /** With `blur`: how much of the frost shows over the sharp bend (0–1, default 1). */
  frostMix?: number;
  /** With `blur`: × the frost at the rim, where the glass bends (default 1). */
  frostEdge?: number;
  /** Saturation of what shows through the glass (default 1; 1.5 = more vivid, 0 = grey). */
  saturation?: number;
  /** Without frost: blur of the clear glass in its middle and at its rim (default 0.35 and 2.2). */
  clearBlur?: number;
  clearBlurEdge?: number;
  /** The bend at the rim, × the kit's own (default 1). */
  refraction?: number;
  /**
   * How the rim bends. `edge` (default): along the rim, as deep as the bevel. `radial`: towards
   * the centre, by 6.5% of the screen × `refraction`, fading over half the glass (`bendCurve`
   * sets how fast, `bendDepth` how far), and the frost blurs the bent picture: a card's rim.
   * `bezel`: straight in from the rim, as light bends through a rounded bezel (Glisse's glass,
   * github.com/0kzh/glisse, MIT). `bendDepth` is then the bevel's width as a share of half the
   * glass's shorter side (0–1; 1 is a dome: a lens; left out: 0.3 of the shorter side, 36 at
   * most), `refraction` how far the rim bends as a share of that width (default 2), `dispersion`
   * how far the colours split (default 0.6) and `zoom` how much the middle magnifies.
   */
  bendMode?: 'edge' | 'radial' | 'bezel';
  /** × how far in from the rim the bend reaches (default 1). */
  bendDepth?: number;
  /** How sharply the bend falls off from the rim inwards, an exponent (default 1.6; higher = tighter to the rim). */
  bendCurve?: number;
  /** Colour split at the rim (default 0.12). */
  dispersion?: number;
  /** Magnification of the middle (default 0). */
  magnify?: number;
  /** With `bendMode: 'bezel'`: how many times larger the glass shows what is behind it (default 1). */
  zoom?: number;
  /** With `bendMode: 'bezel'`: the light on the rim, 0–1 (default 0). */
  rimShine?: number;
  /** Light on the glass, all of it (default 1). */
  light?: number;
  /** × the rim light (default 1) and × its line's thickness (default 1). */
  rim?: number;
  rimWidth?: number;
  /** × the width of the bevel that shades the rim (default 1). */
  bevel?: number;
  /** × the fresnel glow, inner shading, top reflection and warm caustic (each default 1). */
  fresnel?: number;
  inner?: number;
  reflection?: number;
  caustic?: number;
  /** Clear glass: × what the rim mirrors of the page around it (default 1, 0 = nothing). Tinted glass mirrors nothing. */
  mirror?: number;
  /** The drop shadow: × its strength, softness and offset (each default 1). */
  shadow?: number;
  shadowSoftness?: number;
  shadowOffset?: number;
  /** `true`: the drop shadow begins right at the glass's edge, as a card's does. */
  shadowFlush?: boolean;
  /** Dark glass (on a dark page): its own tint cover (in place of `tint`), tint colour and rim line. Unset values follow the rest. */
  dark?: { tint?: number; tintColor?: string; borderColor?: string; borderAlpha?: number; outlineColor?: string; outlineAlpha?: number };
};

export type GlassLayerProps = Omit<ViewProps, 'pointerEvents'> & {
  ref?: Ref<GlassLayerRef>;
  /**
   * `clear`: transparent glass that bends the page behind it (default).
   * `tinted`: glass painted in its own `color`, with light and shadow.
   */
  material?: GlassMaterial;
  /** Tinted glass: its colour. (Clear glass is tinted with `optics.tintColor`.) */
  color?: string;
  /** The colour of the page the glass sits on. Default: the GlassProvider's surface. */
  surface?: string;
  /** Corner radius. Left out, the glass is a pill. */
  radius?: number;
  /** A radius for each corner: top left, top right, bottom right, bottom left. */
  corners?: [number, number, number, number];
  /**
   * The layer's `<GlassDrop>` children as gooey droplets: `apart` (separated; they melt in
   * while pressed) or `merged` (one body). Changing it animates the split or the merge. Default `none`.
   */
  droplet?: GlassDroplet;
  /** Clear glass: how much of the tint covers the backdrop (0 = invisible, 1 = solid). Default 0.6. */
  tint?: number;
  /** Clear glass: frost the backdrop with a blur of this size, like CSS `blur()` (default 0: sharp). */
  blur?: number;
  /** The backdrop this glass bends. Default: the nearest GlassScope's. `null`: none. */
  backdrop?: GlassBackdropHandle | null;
  /** Clear glass: take the rim's picture of the page again while the page moves. */
  live?: boolean;
  /** Turn the glass off: a flat shape in its colour. */
  disabled?: boolean;
  /** Swell under a press (default). `false` keeps the glass still. */
  swell?: boolean;
  /** Change it (a counter) and the glass answers once: it swells as if pressed for a moment, and its content stretches with it. */
  pulse?: unknown;
  /** How long a pulse stays swollen before it lets go, in seconds (default 0.16: a nod). */
  pulseHold?: number;
  /**
   * Hold the glass and drag: it follows the finger a little way through a rubber band, stretches
   * along the pull and thins across it, and swings back like gel when let go. Default `true`;
   * glass that does not swell is never pulled.
   */
  pull?: boolean;
  /** Shade the glass as if it were this tall (default: its own height). */
  restHeight?: number;
  /** Fine-tuning: tint colour, a rim line, frost mix, bend, light and shadow (see GlassOptics). */
  optics?: GlassOptics;
  /** `true`: the glass is a button: a press lets light in where it lands. Default: whether it swells. */
  button?: boolean;
  /** `false`: the glass does not answer touches at all (they still reach what is under and inside it). Default `true`. */
  interactive?: boolean;
  /** A press held from outside the glass (a row that is the button): it answers as to a touch at its centre. */
  held?: boolean;
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
  /** A touch came down on the glass, or left it. */
  onGlassPress?: (down: boolean, x: number, y: number) => void;
};

export type GlassLayerRef = {
  /** The glass swells for a moment (seconds), then lets go. */
  pulse: (hold?: number) => void;
  /** Lights the glass once with no press behind it. */
  light: (how?: { x?: number; y?: number; brief?: boolean; press?: boolean }) => void;
};

type Drop = { key: number; x: number; y: number; w: number; h: number; tag: number | null };
type Drops = { set: (drop: Drop) => void; remove: (key: number) => void };
const DropContext = createContext<Drops | null>(null);

/** `light` or `dark`: the tone of the glass around this, for content that must read on it. */
const ToneContext = createContext<'light' | 'dark' | null>(null);
/** The tone of the glass this sits on (`light` glass wants dark text), or null outside glass. */
export const useGlassTone = () => useContext(ToneContext);

let dropKeys = 0;

/**
 * A droplet of its GlassLayer: the glass under this child splits off the body (`droplet="apart"`)
 * and melts back into it. One at the layer's end is the kit's action arrow; several are a row
 * let out one after another.
 */
export function GlassDrop({ children, style, ...rest }: ViewProps) {
  const drops = useContext(DropContext);
  const [key] = useState(() => ++dropKeys);
  const view = useRef<View>(null);
  useEffect(() => () => drops?.remove(key), [drops, key]);
  const onLayout = (e: LayoutChangeEvent) => {
    const { x, y, width, height } = e.nativeEvent.layout;
    drops?.set({ key, x, y, w: width, h: height, tag: view.current ? findNodeHandle(view.current) : null });
    rest.onLayout?.(e);
  };
  return (
    <View ref={view} collapsable={false} {...rest} style={style} onLayout={onLayout}>
      {children}
    </View>
  );
}

const colorNumber = (color: string) => {
  const n = processColor(color);
  return typeof n === 'number' ? n : 0;
};

/** The glass's own colours on this page: tint colour, tone and rim line (the web layer's reading of its host). */
export function glassLook(material: GlassMaterial, pageSurface: string, color: string | undefined, tint: number, optics: GlassOptics | undefined) {
  const light = luminance(resolveColor(pageSurface)) > 0.5;
  if (material === 'tinted') {
    const c = color ?? (light ? '#ffffff' : '#1c1c1e');
    const rgb = resolveColor(c);
    const tone: 'light' | 'dark' = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 0.5 ? 'light' : 'dark';
    return { color: c, tone, tint: 1, line: optics };
  }
  // Yours first; on a dark page, the dark glass's own colour before plain black.
  const c = optics?.tintColor || (light ? '' : (optics?.dark?.tintColor ?? '')) || (light ? '#ffffff' : '#000000');
  const rgb = resolveColor(c);
  const tone: 'light' | 'dark' = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 0.5 ? 'light' : 'dark';
  const dark = tone === 'dark';
  return { color: c, tone, tint: dark ? (optics?.dark?.tint ?? tint) : tint, line: dark ? { ...optics, ...optics?.dark } : optics };
}

/** The numbers of GlassOptics the native view reads (colours and the dark set go by themselves). */
export function nativeOptics(optics: GlassOptics | undefined) {
  if (!optics) return undefined;
  const { tintColor: _t, borderColor: _b, borderAlpha: _ba, borderWidth: _bw, outlineColor: _o, outlineAlpha: _oa, outlineWidth: _ow, dark: _d, ...numbers } = optics;
  return numbers;
}

export function GlassLayer({
  ref,
  material = 'clear',
  color,
  surface,
  radius,
  corners,
  droplet = 'none',
  tint = 0.6,
  blur = 0,
  backdrop,
  live = false,
  disabled = false,
  swell = true,
  pulse,
  pulseHold,
  pull = true,
  restHeight,
  optics,
  button,
  interactive = true,
  held,
  pointerEvents,
  onGlassPress,
  style,
  children,
  ...rest
}: GlassLayerProps) {
  const theme = useGlassTheme();
  const tag = useBackdropTag(backdrop);
  const native = useRef<NativeGlassRef>(null);
  const [drops, setDrops] = useState<Drop[]>([]);
  const registry = useMemo<Drops>(
    () => ({
      set: (drop) => setDrops((all) => {
        const was = all.find((d) => d.key === drop.key);
        if (was && was.x === drop.x && was.y === drop.y && was.w === drop.w && was.h === drop.h && was.tag === drop.tag) return all;
        return [...all.filter((d) => d.key !== drop.key), drop];
      }),
      remove: (key) => setDrops((all) => all.filter((d) => d.key !== key)),
    }),
    [],
  );
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const page = surface ?? theme.surface;
  const look = glassLook(material, page, color, tint, optics);
  const line = look.line;

  // More than one droplet is a row: each rests where its own element is laid out, the nearest first.
  const places = useMemo(() => {
    if (droplet === 'none' || !size) return undefined;
    return [...drops]
      .map((d) => ({ x: d.x + d.w / 2 - size.w / 2, y: d.y + d.h / 2 - size.h / 2, r: d.w / 2, tag: d.tag ?? -1 }))
      .sort((a, b) => a.x - b.x)
      .slice(0, 4);
  }, [drops, droplet, size]);

  const config = useMemo(
    () => ({
      driver: 'layer',
      material,
      color: colorNumber(look.color),
      surface: colorNumber(page),
      borderColor: line?.borderColor ? colorNumber(line.borderColor) : undefined,
      borderAlpha: line?.borderColor ? (line.borderAlpha ?? (material === 'tinted' ? 1 : 0)) * resolveColor(line.borderColor)[3] : 0,
      borderWidth: line?.borderWidth,
      outlineColor: (line?.outlineAlpha ?? 0) > 0 ? colorNumber(line?.outlineColor || '#000000') : undefined,
      outlineAlpha: line?.outlineAlpha ?? 0,
      outlineWidth: line?.outlineWidth,
      radius,
      corners,
      tint: look.tint,
      blur,
      live,
      swell,
      pull,
      button: button ?? swell,
      melt: theme.melt,
      swellBy: theme.swell,
      interactive,
      droplet: places && places.length ? droplet : 'none',
      drops: places,
      restHeight,
      optics: nativeOptics(optics),
      pointerEvents,
    }),
    [material, look.color, look.tint, page, line, radius, corners, blur, live, swell, pull, button, theme.melt, theme.swell, interactive, droplet, places, restHeight, optics, pointerEvents],
  );

  // A pulse plays when the value changes, never for the one the glass was mounted with.
  const lastPulse = useRef(pulse);
  const holdRef = useRef(pulseHold);
  useEffect(() => {
    holdRef.current = pulseHold;
  }, [pulseHold]);
  useEffect(() => {
    if (Object.is(lastPulse.current, pulse)) return;
    lastPulse.current = pulse;
    native.current?.pulse(holdRef.current)?.catch?.(() => {});
  }, [pulse]);
  // The droplet splitting off or melting in: the glass swells once, as under a hover.
  const lastDroplet = useRef(droplet);
  useEffect(() => {
    const from = lastDroplet.current;
    lastDroplet.current = droplet;
    if (from !== droplet && from !== 'none' && droplet !== 'none') native.current?.nod()?.catch?.(() => {});
  }, [droplet]);

  const handle = useMemo<GlassLayerRef>(
    () => ({
      pulse: (hold) => void native.current?.pulse(hold)?.catch?.(() => {}),
      light: (how) => void native.current?.flash(how)?.catch?.(() => {}),
    }),
    [],
  );
  useEffect(() => {
    if (!ref) return;
    if (typeof ref === 'function') {
      const done = ref(handle);
      return typeof done === 'function' ? done : () => void ref(null);
    }
    ref.current = handle;
    return () => {
      ref.current = null;
    };
  }, [ref, handle]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((was) => (was && was.w === width && was.h === height ? was : { w: width, h: height }));
    rest.onLayout?.(e);
  };

  const inside = (
    <ToneContext.Provider value={look.tone}>
      <DropContext.Provider value={registry}>{children}</DropContext.Provider>
    </ToneContext.Provider>
  );

  if (!NativeGlassView || disabled) {
    // The look without the glass: a flat shape in its colour.
    const rgb = resolveColor(look.color);
    const flat: ViewStyle = {
      backgroundColor: material === 'tinted' ? look.color : `rgba(${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)},${Math.max(look.tint, 0.72)})`,
      borderRadius: radius ?? 999,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: look.tone === 'light' ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.15)',
    };
    if (corners) Object.assign(flat, { borderTopLeftRadius: corners[0], borderTopRightRadius: corners[1], borderBottomRightRadius: corners[2], borderBottomLeftRadius: corners[3] });
    return (
      <View {...rest} pointerEvents={pointerEvents} style={[flat, style]} onLayout={onLayout}>
        {inside}
      </View>
    );
  }
  const Native = NativeGlassView;
  return (
    <Native
      {...rest}
      ref={native}
      collapsable={false}
      config={config}
      backdropTag={tag}
      held={held}
      style={style}
      onLayout={onLayout}
      onGlassPress={onGlassPress ? (e: NativeSyntheticEvent<{ down: boolean; x: number; y: number }>) => onGlassPress(e.nativeEvent.down, e.nativeEvent.x, e.nativeEvent.y) : undefined}>
      {inside}
    </Native>
  );
}

/** A component's tempo: its own, else the page's (`setGlassTempo`). */
export function useGlassTempo(own?: GlassTempo): GlassTempo {
  return useSyncExternalStore(onGlassTempo, () => tempoOf(own), () => own ?? 'default');
}

const sameLook = (a: ReactNode, b: ReactNode): boolean => {
  if (a === b) return true;
  if (typeof a === 'string' || typeof a === 'number' || typeof b === 'string' || typeof b === 'number') return false;
  const ea = a as { type?: unknown; key?: unknown } | null | undefined;
  const eb = b as { type?: unknown; key?: unknown } | null | undefined;
  // Two elements of one kind with one key are one look (an icon re-rendered); another kind or key is a change.
  return !!ea && !!eb && typeof ea === 'object' && typeof eb === 'object' && ea.type === eb.type && ea.key === eb.key;
};

function Letter({ char, index, style, time }: { char: string; index: number; style?: StyleProp<TextStyle>; time: number }) {
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.timing(shown, { toValue: 1, duration: time, delay: index * 10, easing: Easing.out(Easing.ease), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, index, time]);
  return <Animated.Text style={[style, { opacity: shown }]}>{char}</Animated.Text>;
}

function Rise({ children, time }: { children: ReactNode; time: number }) {
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.timing(shown, { toValue: 1, duration: time, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, time]);
  return <Animated.View style={{ opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }) }] }}>{children}</Animated.View>;
}

/**
 * A label or an icon that changes (Save → Saved) comes in anew: plain text letter by letter, one
 * a hundredth of a second after the other; anything else rises a little as it fades in. Nothing
 * plays for the look it was mounted with. `style` is the text's.
 * (The web kit's letters also come out of a blur; text cannot be blurred here, so they fade.)
 */
export function GlassSwap({ children, style, tempo }: { children?: ReactNode; style?: StyleProp<TextStyle>; tempo?: GlassTempo }) {
  const [shown, setShown] = useState({ look: children, turn: 0 });
  const quick = useGlassTempo(tempo) === 'quick';
  const many = Array.isArray(children);
  // (Derived during render: the new look is on the screen in the same paint as the change.)
  if (!many && !sameLook(shown.look, children)) setShown({ look: children, turn: shown.turn + 1 });
  if (many)
    return (
      <>
        {(children as ReactNode[]).map((child, i) => (
          <GlassSwap key={i} style={style} tempo={tempo}>
            {child}
          </GlassSwap>
        ))}
      </>
    );
  if (children === null || children === undefined || typeof children === 'boolean') return null;
  const text = typeof children === 'string' || typeof children === 'number' ? String(children) : null;
  if (shown.turn === 0) return text !== null ? <Text style={style}>{text}</Text> : <>{children}</>;
  if (text !== null) {
    return (
      <View key={shown.turn} accessible accessibilityLabel={text} style={styles.letters}>
        {Array.from(text, (char, i) => (
          <Letter key={i} char={char} index={i} style={style} time={quick ? 250 : 400} />
        ))}
      </View>
    );
  }
  return (
    <Rise key={shown.turn} time={quick ? 250 : 380}>
      {children}
    </Rise>
  );
}

/** How a button changes between its icon and its word (GlassReveal): 320 ms that begin as gently as they end. */
export const GLASS_REVEAL = { duration: 320, easing: Easing.bezier(0.4, 0, 0.6, 1) };

/**
 * An icon that opens into its word, and back: the other way something changes inside a glass
 * button (GlassSwap is the first). The button grows or shrinks to what it shows (the word is
 * measured) and its far edge cuts the word; nothing slides.
 * - `keep`: the icon stays where it is and the word comes in beside it, out of nothing.
 * - Otherwise the word takes the icon's place: the two lie one over the other at the button's
 *   leading edge and fade through each other.
 * `gap`: the space between the icon and the word (default 8), which opens with the word.
 */
export function GlassReveal({ word, shown, keep = false, gap = 8, children }: { word: ReactNode; shown: boolean; keep?: boolean; gap?: number; children?: ReactNode }) {
  const [wide, setWide] = useState<{ word: number; icon: number }>({ word: 0, icon: 0 });
  const [open] = useState(() => new Animated.Value(shown ? 1 : 0));
  useEffect(() => {
    const run = Animated.timing(open, { toValue: shown ? 1 : 0, ...GLASS_REVEAL, useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [open, shown]);
  const measureWord = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setWide((was) => (was.word === w ? was : { ...was, word: w }));
  };
  const measureIcon = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setWide((was) => (was.icon === w ? was : { ...was, icon: w }));
  };
  // The word is laid out at its own width (never wrapped by the box that cuts it), out of the flow.
  const wordBox = (
    <View style={styles.measure} onLayout={measureWord}>
      {word}
    </View>
  );
  if (keep) {
    return (
      <View style={styles.row}>
        {children}
        <Animated.View
          accessibilityElementsHidden={!shown}
          importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
          style={{ overflow: 'hidden', height: '100%', justifyContent: 'center', opacity: open, width: open.interpolate({ inputRange: [0, 1], outputRange: [0, wide.word ? wide.word + gap : 0] }) }}>
          <View style={[styles.measure, { paddingLeft: gap }]} onLayout={(e) => setWide((was) => (was.word === e.nativeEvent.layout.width - gap ? was : { ...was, word: e.nativeEvent.layout.width - gap }))}>
            {word}
          </View>
        </Animated.View>
      </View>
    );
  }
  return (
    <Animated.View style={{ overflow: 'hidden', justifyContent: 'center', alignSelf: 'stretch', width: wide.word && wide.icon ? open.interpolate({ inputRange: [0, 1], outputRange: [wide.icon, wide.word] }) : shown ? undefined : wide.icon || undefined }}>
      <Animated.View accessibilityElementsHidden={!shown} importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'} style={{ opacity: open }}>
        {wordBox}
      </Animated.View>
      <Animated.View accessibilityElementsHidden={shown} style={[styles.mark, { opacity: open.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
        <View onLayout={measureIcon}>{children}</View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  letters: { flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  measure: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center' },
  mark: { position: 'absolute', left: 0, top: 0, bottom: 0, justifyContent: 'center' },
});
