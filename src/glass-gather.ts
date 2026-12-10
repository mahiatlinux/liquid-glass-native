// glass-gather — the page leans in towards a point, lets go, and a ripple runs out of it.
//
// What arrives on a page nobody pressed (a toast) is met by the page itself: for a third of a
// second the page around the place it lands is drawn in towards that place, softening in a ring
// around it; then it lets go, and one crest runs outwards and leaves the page flat again.
//
//   const stop = gatherPage({ x, y })   // a point of the window, dp
//   stop?.()                            // the page is let go at once
//
// A page that is waiting on something it was asked for (a route that is loading) leans in for as
// long as that takes, and its caller keeps the time: `leanPage` is the lean alone, and the ripple
// only when its caller runs one.
//
// The web kit moves a picture of the page, painted again every 120 ms while something in it
// moves. Here the page itself is moved, by an effect on its own view (GlassRoot's; the native half
// is GlassPageView.kt): a list goes on scrolling and a spinner turning while it leans, so there
// is no picture to take, to `skip` elements of, to hold `still` or to end on a scroll. Glass that
// opened over the page (GlassPortal) is not part of it, and stays where it is.
// The haze cannot be read from mip levels here: the page is drawn once sharp and once blurred,
// and the second shows through by as much as a place is soft.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass),
// whose gather comes from GlimmScope, the page effect of glimm (glimm.dev, MIT, Noman Ijaz).
import { clamp } from './engine';
import { given, pageNow, tell, type GlassPage } from './page';

/**
 * The lean and the ripple. `span` is the length the field is measured by, in dp: the lean is
 * strongest 0.45 × span from the point and the field ends `reach` × span from it, where the page
 * is no longer moved. `in` is how long the page leans in, `release` how long it takes to let go,
 * `run` how long the crest takes to reach the end of the field (all ms). `peek` is where the
 * crest starts, as a share of the reach, and `tight` how narrow it is (its half-width is half the
 * reach over the root of it). How hard the page moves: `pull` is the share of its distance from
 * the point a place is read further out by, at the point itself, and `falloff` the share of the
 * span over which that fades to 1/e; `haze` is the blur of the ring around the point, `crest` and
 * `trough` how far the ripple pushes the page on and pulls it back, `wake` the blur behind the
 * crest and `split` how far apart the colours are read at it (all dp on a span of 600 or more,
 * less on a shorter one). Read as each gather begins.
 */
export const GATHER = {
  span: 420,
  reach: 1.15,
  in: 360,
  release: 220,
  run: 1100,
  ramp: 140,
  ringIn: 120,
  peek: 0.08,
  tight: 28,
  pull: 0.16,
  falloff: 0.45,
  haze: 16,
  crest: 22,
  trough: 8,
  wake: 14,
  split: 2,
};

export type GatherOptions = {
  /** The length the field is measured by, in dp (default 420): the page leans most 0.45 × this from the point, and is left alone past 1.15 × this. */
  span?: number;
  /** A box of the window left as it is, with the page leaning in around it: what was pressed. Its corner, size and corner radius, dp. */
  keep?: { x: number; y: number; width: number; height: number; radius?: number };
  /** How far what is kept goes in with the page (0, the default: it is left as it is; 1: it shrinks towards the point as the page beside it does). */
  sink?: number;
  /** A line of the window the field does not reach above (dp from its top). */
  above?: number;
  /** The blur of the ring around the point, in dp (default `GATHER.haze`): a toast asks for a wider one. */
  haze?: number;
};

/** The lean's numbers as the native view takes them. */
export function fieldOf(point: { x: number; y: number }, options: GatherOptions = {}): Record<string, unknown> {
  const { keep, span, haze, above, sink } = options;
  return given({
    ...GATHER,
    x: point.x,
    y: point.y,
    span: span ?? GATHER.span,
    haze: haze ?? GATHER.haze,
    above: above ?? 0,
    sink: sink ?? 0,
    keep: keep ? [keep.x, keep.y, keep.width, keep.height, keep.radius ?? Math.min(keep.width, keep.height) / 2] : undefined,
  });
}

/** Whether the page can be gathered here and now: with a GlassRoot up, on Android 13 or later, and not under reduced motion. */
export const canGather = () => pageNow() !== null;

/** Each lean takes over from the one before it, and only its own caller ends it. */
let leans = 0;

/**
 * Gathers the page towards a point of the window (dp), then lets it go. One gather at a time: a
 * second one takes over from the first where the first had the page. Returns what ends it at once,
 * or `null` when nothing was started.
 */
export function gatherPage(point: { x: number; y: number }, options: GatherOptions = {}): (() => void) | null {
  const page = pageNow();
  if (!page) return null;
  const own = ++leans;
  void tell(page.native.setField({ ...fieldOf(point, options), play: true }));
  return () => {
    if (own === leans) void tell(page.native.setField(null));
  };
}

/**
 * On the web: makes what a lean needs ahead of its first use. The native view makes its shaders as
 * they are first used, in a frame; this does it while nothing moves, with a lean too small to see.
 */
export function warmLean(point: { x: number; y: number }, options: GatherOptions = {}): void {
  const lean = leanPage(point, options);
  lean?.lean(0.001, 0);
  lean?.end();
}

/** The furthest a lean goes: twice the gather's own. Past 1 the page is drawn in harder than a gather draws it (a blow, before it is let go). */
const DEEPEST = 2;

export type PageLean = {
  /**
   * How far in the page is, and how soft the ring around the point is (0 to 1; as far as the page
   * is in, when left out). 1 is as far as a gather takes the page; up to 2 is further in still.
   */
  lean: (gather: number, haze?: number) => void;
  /**
   * The crest of the ripple, on its caller's clock: how far out of the point it is, as a share of
   * the field (0 to 1), and how strong (0: none; 1: a gather's own).
   */
  ripple: (along: number, strength: number) => void;
  /** Whether this lean still has the page: another one, or a turn, may have taken it over. */
  live: () => boolean;
  /** The page is let go at once. */
  end: () => void;
};

/**
 * The lean alone, for as long as its caller says and as far: for a page that waits on something
 * it was asked for, where the caller keeps the time (in a `drive` step, say). No ripple follows it
 * unless its caller runs one (`ripple`). It starts flat.
 */
export function leanPage(point: { x: number; y: number }, options: GatherOptions = {}): PageLean | null {
  const page: GlassPage | null = pageNow();
  if (!page) return null;
  const own = ++leans;
  let gather = 0;
  let haze = 0;
  let along = 0;
  let ring = 0;
  const live = () => own === leans;
  const send = () => {
    if (live()) void tell(page.native.lean(gather, haze, along, ring));
  };
  void tell(page.native.setField(fieldOf(point, options)));
  return {
    lean: (to, soft = to) => {
      gather = clamp(to, 0, DEEPEST);
      haze = clamp(soft);
      send();
    },
    ripple: (to, strength) => {
      along = clamp(to);
      ring = clamp(strength, 0, DEEPEST);
      send();
    },
    live,
    end: () => {
      if (live()) void tell(page.native.setField(null));
    },
  };
}

/** The page's lean is handed to a turn (glass-sweep): whoever had it no longer moves it. */
export const takeLean = () => void ++leans;
