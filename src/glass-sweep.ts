// glass-sweep — a page turns behind a wave of colour.
//
// For the one moment a page is asked for something and becomes another (a slide that opens the
// next step, a button that signs in): the page leans in towards where the wave will come from
// while the work runs and is struck further in when it is done, a wave of colour crosses the
// screen, bending and blurring the page as it passes, and the new page is there behind it. It is
// a moment, not a habit: one place in an app, not every link.
//
//   sweepPage({ ...sweepFrom(buttonRef.current), work, change })   // false: nothing plays, turn the page yourself
//   sweepPage({ ...sweepFrom(button), work, change, from: 'left', colors: ['#18c8ff', '#2f6bff', '#5b3dff', '#19e0c4'] })
//   const pull = pullPage(track)                        // a slide: the page leans in as it is pulled
//   pull.to(along)                                      // …with how far along it is, 0 to 1
//
// `work` is what the page waits on (a request) and `change` what turns it (a navigation, a state
// update). `from` is where the wave comes from and `colors` four colours of your own (deep, vivid,
// light, pale); both default to `SWEEP`'s. `tune` is any of `SWEEP`'s numbers, for that call alone.
// A navigation that turns a page should have no animation of its own (`animation: 'none'`).
//
// It needs a GlassRoot around the app and Android 13; nothing plays under reduced motion. What is
// different from the web kit, and why (the native half is GlassPageView.kt, WaveModel.kt and
// PageShaders.kt):
//   · on the web both pages are pictures the browser or the kit took. Here only the old page is
//     one, taken as the blow lands; the new page is the page itself, live behind the front and bent
//     by the wave as it passes, and the page that waits leans live. A press while the wave crosses
//     puts the old page down and goes on to what is under it, as on the web;
//   · the whole run is on the UI thread: mounting the new page does not hold the wave back;
//   · the old page is pictured leaning, and springs back from there as the wave leaves;
//   · what was pressed is kept as it is while a ring comes from under it (`center`). For a wave from
//     a side the page is live, so it leans with the page. Its corner radius cannot be read from a
//     view: hand it to `sweepFrom` when it is not a pill;
//   · `band`, glimm's band, is on the web what plays without WebGL2; here it plays when asked for
//     (`tune: { look: 'band' }`), as glimm's theme switch does;
//     Its curve is flatter on a tall screen, as steep as glimm's is on a wide one;
//   · `warm` is gone: the shaders are native. `data-sweep-above` is `above`, a line you give.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
// The wave is Distortion Waves by Jakub Antalik (MIT, libraries.dev/waves), the band and the lean
// are glimm's by Noman Ijaz (MIT, glimm.dev).
import { clamp, rgbOf } from './engine';
import { GATHER, fieldOf, leanPage, takeLean, type PageLean } from './glass-gather';
import { defaultStyle, oklab, type Palette, type RGB, type WaveStyle, type WaveType } from './glass-wave-model';
import { given, pageNow, tell, type GlassPage } from './page';

export type SweepFrom = 'top' | 'bottom' | 'left' | 'right' | 'center';
const FROM: SweepFrom[] = ['top', 'bottom', 'left', 'right', 'center'];
/** What crosses the screen once the page has been struck: the wave, or glimm's band. */
export type SweepLook = 'wave' | 'band';
/** Any of the wave's own numbers (`glass-wave-model.ts`), over the defaults of its type. Lengths are in points: they grow with the screen. */
export type SweepWave = Partial<Omit<WaveStyle, 'type' | 'palette' | 'cornerRadius'>>;

/**
 * The turn. Times in ms: `gather` is how long the page takes to lean in while the work runs (and
 * the least the work is given), `snap` how long the rest of the way takes once it is done, `letGo`
 * how long the page takes to let go of its lean as the wave leaves. `hold` is how far in the page
 * leans while it waits and `strike` how far in the blow takes it once the work is done (1 is as far
 * as a slide pulls the page at most; up to 2 is further in), `sink` how far what was pressed goes in
 * with the page (0: it is left as it is), `beat` how long the blow waits once the work is done.
 * While a slide is pulled (`pullPage`): `drag` is how far in the page has leaned by the end of the
 * track, `dragCurve` how the lean follows the thumb (1: with it, higher: late) and `dragHaze` how
 * soft the ring around the point is by then.
 * `wave` is the wave's own numbers. The rest are the band's: `release` how long the page takes to
 * let go, `run` how long the band travels, `ramp` how long it takes to come up to strength, `peek`
 * how far along its travel it waits, `ripple` and `rippleRun` the crest that runs out through the
 * old page as it leaves, `tight` how narrow it is, `curve` how far its ends trail its middle (a share
 * of the screen's height), `alpha` its strength, `brightness` its colour on a light page and `dim`
 * on a dark one, `swell` the highlights on the crest, `palette` a + b × cos(2π(c × t + d)), `edge`
 * how far in from the edges it leaves its colour (dp), `tones` how far the colours run across and
 * along it, `soft` how wide the old page runs into the new one under it, `dusk` how much the page
 * darkens while it leans, `wake` how long the wake of a band with `colors` is (dp; 0: it is a crest),
 * `line` how thick the line at its front, `dots` how many specks it carries and `linger` how long its
 * colour stays on an edge.
 */
export const SWEEP = {
  look: 'wave' as SweepLook,
  wave: {} as SweepWave,
  letGo: 240,
  from: 'top' as SweepFrom,
  colors: null as readonly string[] | null,
  edge: 0,
  tones: 1,
  soft: 0,
  dusk: 0,
  wake: 600,
  line: 30,
  dots: 0.5,
  linger: 0.5,
  drag: 0.2,
  dragCurve: 3,
  dragHaze: 1,
  gather: 1500,
  hold: 1.35,
  strike: 1.8,
  sink: 0,
  beat: 0,
  snap: 700,
  ripple: 1,
  rippleRun: 900,
  release: 1200,
  run: 1700,
  ramp: 140,
  peek: 0.08,
  tight: 15,
  curve: 0.4,
  alpha: 1.1,
  brightness: 1.8,
  dim: 1.8,
  swell: 0.3,
  palette: {
    a: [0.3868, 0.4775, 0.9051],
    b: [0.3987, 0.2431, 0.0931],
    c: [0.5, 0.5, 0.5],
    d: [0.4333, 0.0268, 0.7671],
  },
};

/** How long the new page may take to be there behind the old one's picture (ms). */
const FREEZE = 200;
/** The screen the wave was tuned on: a point is as many dp as this screen is larger. */
const PHONE = 393 * 852;
/** The wave leaves at once: the page has leaned in and been struck already. */
const AT_ONCE: SweepWave = { anticipation: 0, pull: 0, inhale: 0, gatherGlow: 0, gatherDots: 0 };

export type SweepBox = { x: number; y: number; width: number; height: number; radius?: number };

export type SweepOptions = {
  /** What the page leans in towards: a point of the window, dp. */
  at: { x: number; y: number };
  /** The box that was pressed: for a ring, it is left as it is while the page leans in around it. */
  keep?: SweepBox;
  /**
   * What a ring (`from: 'center'`) comes out from under: it stays in front until the ring has left
   * it behind. Default: `keep`. `null`: nothing does, and the ring crosses what was pressed as it
   * crosses the page. That is for glass the page shows through.
   */
  under?: SweepBox | null;
  /** How far the lean reaches (dp; default: the shorter side of the screen). */
  span?: number;
  /** A line of the window the lean does not reach above (dp from its top). */
  above?: number;
  /** Where the wave comes from: a side of the screen, or `center`, a ring that opens from `at`. Default: `SWEEP.from`. */
  from?: SweepFrom;
  /** Four colours of your own, from the back of the wake to the front (deep, vivid, light, pale); `null` is the kit's palette. Default: `SWEEP.colors`. */
  colors?: readonly string[] | null;
  /** Numbers of `SWEEP` for this turn alone. `from` and `colors` above win over it. */
  tune?: Partial<typeof SWEEP>;
  /** What the page waits on. It leans in for as long as this takes (`SWEEP.gather` ms at the least), and the wave leaves when it settles. */
  work: Promise<unknown>;
  /** Turns the page, behind the old one's picture. What it returns is waited for (200 ms at most). */
  change: () => unknown;
};

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

const rgb255 = (color: string): RGB => rgbOf(color).map((v) => v * 255) as RGB;
const blend = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * The wave's colours. Four of your own are read as the band reads them (deep, vivid, light, pale):
 * the wave runs through them, the pale one rides ahead of the front and the deep one trails it.
 * Without them, the kit's palette, read at seven places.
 */
function paletteOf(colors: readonly string[] | null, pal: (typeof SWEEP)['palette']): Palette {
  if (colors) {
    const [deep, vivid, light, pale] = [0, 1, 2, 3].map((i) => rgb255(colors[i % colors.length]));
    return { colors: [vivid, light, deep, pale, vivid, blend(light, pale, 0.5), blend(vivid, deep, 0.5)], ahead: pale, behind: deep };
  }
  const at = (t: number): RGB => [0, 1, 2].map((i) => clamp(pal.a[i] + pal.b[i] * Math.cos(2 * Math.PI * (pal.c[i] * t + pal.d[i]))) * 255) as RGB;
  return { colors: [0, 1, 2, 3, 4, 5, 6].map((i) => at(i / 7)), ahead: blend(at(0.2), [255, 255, 255], 0.45), behind: blend(at(0.7), [0, 0, 0], 0.3) };
}

const boxList = (box: SweepBox | null | undefined) => (box ? [box.x, box.y, box.width, box.height, box.radius ?? Math.min(box.width, box.height) / 2] : undefined);

/** The wave of one turn, worked out for this screen: its style, its colours and where it leaves from. */
function waveFor(page: GlassPage, S: typeof SWEEP, from: SweepFrom, point: { x: number; y: number }, over: SweepBox | null, colors: readonly string[] | null) {
  // The wave goes up from the bottom or across from the left: from the top or the right it is that one in a mirror.
  const ring = from === 'center';
  const type: WaveType = ring ? 'center' : from === 'left' || from === 'right' ? 'horizontal' : 'vertical';
  const flipX = from === 'right';
  const flipY = from === 'top';
  const { width: W, height: H } = page;
  const k = clamp(Math.sqrt((W * H) / PHONE), 0.6, 2.2);
  const { palette: _palette, ...style } = { ...defaultStyle(type), ...AT_ONCE, ...S.wave };
  const palette = paletteOf(colors, S.palette);
  // The hairline and the particles grow with the square root of the scale: a screen twice the size wants a firmer line, not one twice as thick.
  style.hairlineWidth /= Math.sqrt(k);
  style.particleSize /= Math.sqrt(k);
  // Where it leaves from, in the wave's own (mirrored) screen: a ring from under what was pressed,
  // a front from the edge of the screen, in line with the point the page leaned towards.
  const px = flipX ? W - point.x : point.x;
  const py = flipY ? H - point.y : point.y;
  let source: number[];
  if (ring) source = over ? [over.x, over.y, over.width, over.height] : [px - 29 * k, py - 29 * k, 58 * k, 58 * k];
  else if (type === 'horizontal') {
    const long = Math.min(H * 0.5, 240 * k);
    source = [-20 * k, py - long / 2, 40 * k, long];
  } else {
    const long = Math.min(W - 48 * k, 345 * k);
    source = [px - long / 2, H - 20 * k, long, 40 * k];
  }
  return {
    k,
    flipX: flipX ? 1 : 0,
    flipY: flipY ? 1 : 0,
    style: given(style),
    source: source.map((v) => v / k),
    palette: palette.colors.slice(0, 9).flatMap(oklab),
    colours: Math.min(palette.colors.length, 9),
    ahead: oklab(palette.ahead),
    behind: oklab(palette.behind),
  };
}

/** The band of one turn, worked out for this screen. */
function bandFor(page: GlassPage, S: typeof SWEEP, from: SweepFrom, point: { x: number; y: number }, over: SweepBox | null, colors: readonly string[] | null) {
  const { width: W, height: H } = page;
  const ring = from === 'center';
  const sideways = from === 'left' || from === 'right';
  // (The curve was drawn for a wide screen: across a tall one it would stand almost upright.)
  const curve = S.curve * Math.min(1, sideways ? H / W : W / H);
  const waked = S.wake > 0 && !!colors;
  // (With a wake it goes on until the colour on the last edge has gone: that colour ages by how far behind the front it is.)
  const linger = Math.max(0.2, S.linger);
  const tail = waked ? linger : Math.max(0.2, Math.sqrt(4.6 / S.tight));
  /** The farthest corner of the screen from the point, in screen heights. */
  const reach = Math.hypot(Math.max(point.x, W - point.x), Math.max(point.y, H - point.y)) / H;
  // The crest's travel: a band starts off the screen and goes on past the other side, its trailing
  // ends with it; a ring opens from nothing and goes on past the farthest corner.
  const travel = ring ? [0, reach + tail] : [-0.2, 1 + tail + curve];
  const along = sideways ? W : H;
  // The old page runs into the new one under the band (`soft`): this far either side of the crest.
  // A band from a side only: a ring cuts.
  const zone = ring ? 0 : (Math.max(0, S.soft) * 0.5 * along) / Math.sqrt(S.tight);
  const farthest = over ? Math.max(...[over.x, over.x + over.width].flatMap((x) => [over.y, over.y + over.height].map((y) => Math.hypot(x - point.x, y - point.y)))) : 0;
  const passed = (farthest + 24) / (travel[1] * H);
  return given({
    from: FROM.indexOf(from),
    travel,
    zone,
    /** The band's front has left the screen from here on. */
    gone: ((ring ? reach : 1 + curve + zone / along) - travel[0]) / (travel[1] - travel[0]),
    passed: [passed, passed + 0.3 / travel[1]].map((v) => clamp(v, 0, 0.98)),
    center: clamp(sideways ? point.y / H : point.x / W),
    waked: waked ? 1 : 0,
    colors: colors ? [0, 1, 2, 3].flatMap((i) => rgbOf(colors[i % colors.length])) : undefined,
    hue: Math.random(),
    brightness: page.dark ? S.dim : S.brightness,
    palA: S.palette.a,
    palB: S.palette.b,
    palC: S.palette.c,
    palD: S.palette.d,
    linger,
    wake: waked ? S.wake : 0,
    ...{ run: S.run, release: S.release, rippleRun: S.rippleRun, ripple: S.ripple, ramp: S.ramp, peek: S.peek, tight: S.tight, curve, alpha: S.alpha, swell: S.swell },
    ...{ edge: S.edge, tones: S.tones, dusk: S.dusk, line: S.line, dots: S.dots },
  });
}

let playing = false;

/** Whether a sweep can play here and now: with a GlassRoot up, on Android 13 or later, not under reduced motion and not during another. */
export const canSweep = () => !playing && pageNow() !== null;

/** The lean a slide has the page in before its sweep. `sweepPage` takes it from there. */
let pulled: PageLean | null = null;

/**
 * Turns the page behind a wave. `false` when nothing plays (no GlassRoot, an Android before 13,
 * reduced motion, or a sweep already on the screen): `change` is not called then.
 */
export function sweepPage({ at: point, keep, under = keep, span, above, tune, work, change, ...own }: SweepOptions): boolean {
  /** The numbers of this turn: `SWEEP`'s, with what this call brings of its own. */
  const S = { ...SWEEP, ...tune };
  const from = own.from ?? S.from;
  const own4 = own.colors !== undefined ? own.colors : S.colors;
  const colors = own4?.length ? own4 : null;
  const taken = pulled;
  pulled = null;
  const page = playing ? null : pageNow();
  if (!page) {
    taken?.end();
    return false;
  }
  playing = true;
  takeLean();
  const ring = from === 'center';
  const over = ring ? (under ?? null) : null;
  const { native } = page;
  const started = tell(
    native.startTurn(given({
      look: S.look,
      gather: S.gather,
      beat: S.beat,
      hold: S.hold,
      strike: S.strike,
      snap: S.snap,
      letGo: S.letGo,
      under: boxList(over),
      field: fieldOf(point, { span: span ?? Math.min(page.width, page.height), keep: ring ? keep : undefined, above, sink: S.sink }),
      wave: S.look === 'wave' ? waveFor(page, S, from, point, over, colors) : undefined,
      band: S.look === 'band' ? bandFor(page, S, from, point, over, colors) : undefined,
    })),
  );
  const turn = async () => {
    try {
      // (The page is given the time it takes to lean in, however soon the work is done.)
      const [plays] = await Promise.all([started, work, wait(S.gather)]);
      if (S.beat > 0) await wait(S.beat);
      const pictured = plays ? await tell(native.strike()) : false;
      // The old page's picture is on the screen: the page is turned behind it, and is live from its first frame.
      const changed = Promise.resolve().then(change);
      const there = await Promise.race([changed.then(() => true, () => true), wait(FREEZE).then(() => false)]);
      // A page that took too long is not waited for behind a still picture: the wave crosses it once it is there.
      if (!there) await changed.catch(() => {});
      await frame();
      await frame();
      if (plays) await tell(native.go(!!pictured && there));
    } catch {
      // The work failed: the page is let go and nothing turns.
      await tell(native.endTurn());
    } finally {
      playing = false;
    }
  };
  void turn();
  return true;
}

/** A view that can say where it is, at once (any React Native host view's ref). */
export type SweepControl = { getBoundingClientRect: () => { x: number; y: number; width: number; height: number } };

/** What a sweep from a box of the window is given (see `sweepFrom`). `ended`: the box is a slide's track, and the slide is at its end. */
export function sweepFromBox(box: SweepBox, from: SweepFrom = SWEEP.from, { above = 0, ended = false }: { above?: number; ended?: boolean } = {}): Pick<SweepOptions, 'at' | 'keep' | 'under' | 'span' | 'above' | 'from'> {
  const page = pageNow();
  const W = page?.width ?? 0;
  const H = page?.height ?? 0;
  const ring = from === 'center';
  const middle = { x: ended && ring ? box.x + box.width - box.height / 2 : box.x + box.width / 2, y: box.y + box.height / 2 };
  const over = above < middle.y ? above : 0;
  const at = from === 'top' ? { x: middle.x, y: over } : from === 'bottom' ? { x: middle.x, y: H } : from === 'left' ? { x: 0, y: middle.y } : from === 'right' ? { x: W, y: middle.y } : middle;
  // (A ring's lean ends short of that line. A side's is as wide as the screen is short, and is cut at the line.)
  const reach = ring && over > 0 ? (middle.y - over) / GATHER.reach : Infinity;
  // A ring comes out from under a slide's thumb: its track has drawn in around the thumb by then.
  const under = ended && ring ? { x: box.x + box.width - box.height, y: box.y, width: box.height, height: box.height } : box;
  return { at, keep: box, under, span: Math.min(W || Infinity, H || Infinity, reach), above: over, from };
}

/**
 * What a sweep from a control is given: the point the page leans in towards, what is left as it
 * is, and how far the lean reaches. The page leans in towards where the wave comes from, so that
 * the bend and the light are one thing: for a wave from a side, the place on that side of the
 * screen in line with the control; for a ring, the control's middle, or the far end of a slide's
 * track (`ended`), where the slide ended. `radius` is the control's own corner radius (default: a
 * pill), `above` a line the lean stays under.
 */
export function sweepFrom(control: SweepControl, from: SweepFrom = SWEEP.from, { radius, ...options }: { radius?: number; above?: number; ended?: boolean } = {}) {
  const { x, y, width, height } = control.getBoundingClientRect();
  return sweepFromBox({ x, y, width, height, radius }, from, options);
}

export type PagePull = {
  /** How far along the slide is, 0 to 1. */
  to: (along: number) => void;
  /** The page is let go (the slide was let go early and is back, or is leaving the screen). */
  end: () => void;
};

/**
 * The page leans in as a slide is pulled, before its sweep: `SWEEP.drag` of the way by the end of
 * the track, back with the thumb when it is let go early. The `sweepPage` that the slide's confirm
 * calls takes the lean from where the slide left it. `slider` is the slide's track. (The web reads
 * how far along it is from its `aria-valuenow`; here the slide says so, with `to`.)
 */
export function pullPage(slider: SweepControl, from: SweepFrom = SWEEP.from): PagePull {
  let mine: PageLean | null = null;
  const end = () => {
    if (mine && pulled === mine) {
      pulled = null;
      mine.end();
    }
    mine = null;
  };
  return {
    to: (value) => {
      const along = clamp(value);
      // The sweep has taken the lean, or another one has: it is no longer this one's to move.
      if (mine && (pulled !== mine || !mine.live())) mine = null;
      if (along <= 0) return end();
      if (!mine) {
        if (SWEEP.drag <= 0 || pulled || !canSweep()) return;
        const { at, keep, span, above } = sweepFrom(slider, from, { ended: true });
        mine = pulled = leanPage(at, { span, above, keep: from === 'center' ? keep : undefined });
        if (!mine) return;
      }
      const k = along ** Math.max(0.05, SWEEP.dragCurve);
      mine.lean(SWEEP.drag * k, SWEEP.dragHaze * k);
    },
    end,
  };
}
