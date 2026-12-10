// GlassDateReel — a date and time picker of wheels that turn through one band across them.
//
//        Sep   24   2026    8   55   AM
//      ( Oct   25   2027    9   00   PM )      ← the band: one quiet fill across every reel
//        Nov   26   2028   10   05
//
//   <GlassDateReel accessibilityLabel="Send at" defaultValue="2026-12-10T09:00" />
//   <GlassDateReel mode="date" min="2026-01-01" max="2027-12-31" />
//   <GlassDateReel mode="time" minuteStep={5} hourCycle={24} />
//
// The value is an ISO string ("2026-12-10T09:00", "2026-12-10" or "09:00"), and `onValueChange`
// runs once a reel has come to rest. Flick a reel and it glides on and lands on an entry; drag it
// past its first or last entry and it stretches and comes back; a tap above or below the band
// turns that entry in. The month, the day, the hour and the minute go round; the year and AM/PM end.
//
// The band is not glass: a flat fill, no picture of the page. Above it, a sharp copy of the reels
// shows what the band holds.
//
// The motion was measured frame by frame on Arc UI's Date reel (uiarc.dev/components/date-reel):
// its drum (20° a row, a radius of 3.36 rows, a perspective four radii away, opacity cos^1.5), its
// drag (one row per row of arc under the finger), its flick (friction of e^-3t that lands on an
// entry), its settle (a spring of ω 17.5, ζ 1.04), its stretch (`rubberBand`, 3 rows, 0.5) and its
// way in (each reel 70 ms after the last). Only what a recording of its page shows was taken; the
// code is the kit's own (DATE_REEL).
//
// What the platform changed:
// - On the web every reel is a segment of UI SDK's Date Input, which owns the value, the keyboard
//   and the ARIA. Here the value is this file's, by UI SDK's rules; each reel is an adjustable for
//   a screen reader (swipe up or down steps it), and a typed value, the mouse wheel and a form
//   (`name`, `form`, `required`) are dropped.
// - A reel's position is one number, handed to the native side on every frame; where its rows lie
//   on the drum is worked out there from it. JS only writes the name of a row as it turns in.
// - A reel still turning keeps its way when another comes to rest (on the web it is sent back).
// - One reel is turned at a time: the responder system knows one finger.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
// The value's rules follow UI SDK's date input (@ui-sdk/core 0.1.0-beta.13).
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Dimensions, Easing, StyleSheet, Text, View, type AccessibilityActionEvent, type GestureResponderEvent, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { useGlassTheme } from './backdrop';
import { drive, rubberBand, stepSpring, type Spring } from './engine';

export type GlassDateReelMode = 'datetime' | 'date' | 'time';
/** A reel's kind. */
export type GlassDateReelPart = 'year' | 'month' | 'day' | 'hour' | 'minute' | 'dayPeriod';

/** Why the value changed: a reel was turned, a screen reader stepped it, or a controller set it. */
export type GlassDateReelChangeReason = 'reel' | 'step' | 'imperative';
/** What `onValueChange` receives beside the value: why, and `cancel()` to stop the change (the reel turns back). */
export type GlassDateReelChangeDetails = { reason: GlassDateReelChangeReason; cancel: () => void; readonly canceled: boolean };

/** Dates that can't be chosen: an ISO date, a span, weekdays (0 is Sunday), all before or after a date, or a test of your own. */
export type GlassDateMatcher = string | { from: string; to: string } | { weekday: readonly number[] } | { before: string } | { after: string } | ((date: string) => boolean);

/** Sets the value from elsewhere: the reels turn to it. Make one with `createDateReelController()`. */
export type GlassDateReelController = {
  /** The value: an ISO date, date and time, or time, or `null` while there is none. */
  getValue: () => string | null;
  /** Sets the value. Returns false when it is not one the picker can show, or when canceled. */
  setValue: (value: string | null) => boolean;
};

export type GlassDateReelProps = {
  /** Which reels: date and time (default), the date alone, or the time alone. */
  mode?: GlassDateReelMode;
  /** The value: `"2026-12-10T09:00"`, `"2026-12-10"` or `"09:00"`. Pass it to control the picker. */
  value?: string | null;
  /** The value it starts with when uncontrolled. Left out, the reels start at now. */
  defaultValue?: string | null;
  /** Runs once a reel has come to rest on a new entry, and on every other change. */
  onValueChange?: (value: string | null, details: GlassDateReelChangeDetails) => void;
  /** The earliest value (ISO). Also where the year reel begins (default: 100 years back). A value before it shows in red. */
  min?: string;
  /** The latest value (ISO). Also where the year reel ends (default: 20 years ahead). A value after it shows in red. */
  max?: string;
  /** A 12 or 24 hour clock. Defaults to the locale's. */
  hourCycle?: 12 | 24;
  /** The language for the reels' order, month names and AM/PM. Defaults to the device's. */
  locale?: string;
  /** Dates that can't be chosen: they show in red. Date modes only. */
  unavailable?: GlassDateMatcher | readonly GlassDateMatcher[];
  /** Minutes between two entries of the minute reel: 1 (default), 5, 10, 15 or 30. */
  minuteStep?: 1 | 5 | 10 | 15 | 30;
  /** The reels turn in, one after another, the first time the picker is seen. Default `true`. */
  intro?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  /** Sets the value from elsewhere (`createDateReelController()`): the reels turn to it. */
  controller?: GlassDateReelController;
  accessibilityLabel?: string;
  /** The reels' names for a screen reader, in the app's language (default: English, or the system's where it has them). */
  labels?: Partial<Record<GlassDateReelPart, string>>;
  /** The band's fill. Default: black at 5% on a light page, white at 10% on a dark one. */
  color?: string;
  /** The colour of what the band holds. Default: near black on a light page, white on a dark one. */
  textColor?: string;
  /** The colour of the rows around it. Default: a mid grey. */
  dimColor?: string;
  /** Over the type of every row (a font, a size that fits a 36 row). */
  textStyle?: StyleProp<TextStyle>;
  /** On the picker: its width (it is as wide as its reels by default). */
  style?: StyleProp<ViewStyle>;
};

/**
 * The reels' geometry and motion, in rows (one row = `row` px). Measured on Arc UI's Date reel:
 * do not tune casually.
 *   angle   — a row turns the drum this far (radians: 20°)
 *   radius  — the drum's radius, in rows
 *   depth   — how far the eye is, in radii (the perspective that narrows a row as it turns away)
 *   fade    — a row's opacity is cos(angle)^fade
 *   drag    — px the finger moves for one row (about a row of the drum's arc at the band)
 *   friction — a flick glides on with velocity × e^(−friction·t), and lands on the entry it reaches
 *   spring  — a reel let go or stepped settles on this spring
 *   set     — a value set from outside (the controller) turns the reels on this softer one
 *   stretch — past its first or last entry a reel follows the finger through rubberBand(d, limit, resistance)
 *   stagger — seconds between two reels setting off together (the way in, a value set from outside)
 *   intro   — rows each reel turns on its way in (one more for each reel after the first)
 *   reveal  — the reels' fade on their way in: its length, its curve, and how long after its start the reel turns
 */
export const DATE_REEL = {
  row: 36,
  angle: (20 * Math.PI) / 180,
  radius: 3.36,
  depth: 4,
  fade: 1.5,
  drag: 42,
  friction: 3,
  spring: { omega: 17.5, zeta: 1.04 },
  set: { omega: 12.75, zeta: 1.04 },
  stretch: { limit: 3, resistance: 0.5 },
  stagger: 0.07,
  intro: 6,
  reveal: { duration: 0.36, ease: [0.22, 1, 0.36, 1] as const, turn: 0.12 },
};

// Rows drawn on each side of the band: past 4, a row has turned away (its angle passes 90°).
const SIDE = 5;
const NODES = SIDE * 2 + 1;
const HEIGHT = 2 * DATE_REEL.radius * DATE_REEL.row;

const mod = (a: number, n: number) => ((a % n) + n) % n;
const pad = (value: number, length = 2) => String(value).padStart(length, '0');
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

// ── The value (UI SDK's date input) ──

type Part = GlassDateReelPart;
type Fields = Record<Part, number | null>;
type Format = { mode: GlassDateReelMode; hourCycle: 12 | 24 };

const EMPTY: Fields = { year: null, month: null, day: null, hour: null, minute: null, dayPeriod: null };

const partsFor = ({ mode, hourCycle }: Format): Part[] => [...(mode === 'time' ? [] : (['year', 'month', 'day'] as const)), ...(mode === 'date' ? [] : (['hour', 'minute'] as const)), ...(mode !== 'date' && hourCycle === 12 ? (['dayPeriod'] as const) : [])];

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
type Read = { date?: { year: number; month: number; day: number }; time?: { hour: number; minute: number } };
/** What an ISO value says, or undefined when it is not one. */
function read(value: string): Read | undefined {
  const [datePart, timePart] = value.includes('T') ? value.split('T') : TIME.test(value) ? ['', value] : [value, ''];
  const out: Read = {};
  if (datePart) {
    const match = DATE.exec(datePart);
    if (!match) return undefined;
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return undefined;
    out.date = { year, month, day };
  }
  if (timePart) {
    const match = TIME.exec(timePart);
    if (!match) return undefined;
    const [hour, minute] = [Number(match[1]), Number(match[2])];
    if (hour > 23 || minute > 59 || Number(match[3] ?? 0) > 59) return undefined;
    out.time = { hour, minute };
  }
  return out.date || out.time ? out : undefined;
}

/** The reels' entries for a value: empty where it says nothing of them. */
function fieldsOf(value: string | null, format: Format): Fields {
  const found = value === null ? undefined : read(value);
  if (!found) return EMPTY;
  if (format.mode !== 'time' && !found.date) return EMPTY;
  if (format.mode === 'time' && !found.time) return EMPTY;
  // (A date alone is its midnight.)
  const { hour, minute } = found.time ?? { hour: 0, minute: 0 };
  return {
    ...EMPTY,
    ...(format.mode === 'time' ? null : found.date),
    ...(format.mode === 'date' ? null : { hour: format.hourCycle === 12 ? hour % 12 || 12 : hour, minute, dayPeriod: format.hourCycle === 12 ? (hour >= 12 ? 1 : 0) : null }),
  };
}

/** The ISO value for these entries (empty ones take now). */
function compose(fields: Fields, format: Format) {
  const now = new Date();
  const hours = now.getHours();
  const hour24 = format.hourCycle === 12 ? ((fields.hour ?? (hours % 12 || 12)) % 12) + ((fields.dayPeriod ?? (hours >= 12 ? 1 : 0)) === 1 ? 12 : 0) : (fields.hour ?? hours);
  const time = `${pad(hour24)}:${pad(fields.minute ?? 0)}`;
  if (format.mode === 'time') return time;
  const year = fields.year ?? now.getFullYear();
  const month = fields.month ?? now.getMonth() + 1;
  const day = Math.min(fields.day ?? now.getDate(), daysIn(year, month));
  const date = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
  return format.mode === 'date' ? date : `${date}T${time}`;
}

/** The value as this mode writes it, or null when it can't. */
function normalize(value: string | null | undefined, format: Format) {
  const fields = fieldsOf(value ?? null, format);
  return partsFor(format).some((part) => fields[part] === null) ? null : compose(fields, format);
}

/** Now, as the value of this mode, on the minute step. */
function nowValue(mode: GlassDateReelMode, step: number) {
  const d = new Date();
  d.setMinutes(Math.round(d.getMinutes() / step) * step, 0, 0);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const date = `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return mode === 'time' ? time : mode === 'date' ? date : `${date}T${time}`;
}

function matches(date: string, matcher: GlassDateMatcher): boolean {
  if (typeof matcher === 'string') return date === matcher;
  if (typeof matcher === 'function') return matcher(date);
  if ('from' in matcher) return date >= matcher.from && date <= matcher.to;
  if ('weekday' in matcher) return matcher.weekday.includes(new Date(`${date}T00:00:00Z`).getUTCDay());
  if ('before' in matcher) return date < matcher.before;
  return date > matcher.after;
}

/** Where a value lies to a bound: by the date alone when either says no time. */
function against(value: string, bound: string) {
  const a = read(value);
  const b = read(bound);
  if (!a || !b) return 0;
  const key = ({ date, time }: Read, timed: boolean) => `${date ? `${pad(date.year, 4)}${pad(date.month)}${pad(date.day)}` : ''}${timed && time ? `${pad(time.hour)}${pad(time.minute)}` : ''}`;
  const timed = !!a.time && !!b.time;
  const [left, right] = [key(a, timed), key(b, timed)];
  return left < right ? -1 : left > right ? 1 : 0;
}

/** The value can't be chosen: before `min`, after `max`, or one of the `unavailable` dates. */
function isInvalid(value: string | null, mode: GlassDateReelMode, min: string | undefined, max: string | undefined, unavailable: GlassDateReelProps['unavailable']) {
  if (value === null) return false;
  if (min && against(value, min) < 0) return true;
  if (max && against(value, max) > 0) return true;
  if (mode === 'time' || !unavailable) return false;
  const all: readonly GlassDateMatcher[] = Array.isArray(unavailable) ? unavailable : [unavailable as GlassDateMatcher];
  return all.some((matcher) => matches(value.slice(0, 10), matcher));
}

// ── The language ──

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NAMES: Record<Part, string> = { year: 'year', month: 'month', day: 'day', hour: 'hour', minute: 'minute', dayPeriod: 'AM/PM' };
/** (Every reading of Intl has a plain answer to fall back on: what an engine knows of it differs.) */
function attempt<T>(run: () => T, otherwise: T): T {
  try {
    return run();
  } catch {
    return otherwise;
  }
}

function deviceLocale() {
  return attempt(() => new Intl.DateTimeFormat().resolvedOptions().locale, 'en-US');
}
function hourCycleOf(locale: string): 12 | 24 {
  return attempt(() => (new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone: 'UTC' }).formatToParts(new Date(Date.UTC(2001, 0, 1, 21))).some((part) => part.type === 'dayPeriod') ? 12 : 24), 12);
}
/** The reels in the order the language writes them. */
function orderOf(format: Format, locale: string): Part[] {
  const parts = partsFor(format);
  const usual: Part[] = ['month', 'day', 'year', 'hour', 'minute', 'dayPeriod'];
  return attempt(
    () => {
      const formatter = new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        calendar: 'gregory',
        numberingSystem: 'latn',
        ...(format.mode !== 'time' ? { year: 'numeric', month: '2-digit', day: '2-digit' } : null),
        ...(format.mode !== 'date' ? { hour: '2-digit', minute: '2-digit', hour12: format.hourCycle === 12 } : null),
      } as Intl.DateTimeFormatOptions);
      const found = formatter
        .formatToParts(new Date(Date.UTC(2001, 1, 3, 16, 5, 6)))
        .map((part) => part.type as Part)
        .filter((type, i, all) => parts.includes(type) && all.indexOf(type) === i);
      return found.length === parts.length ? found : null;
    },
    null,
  ) ?? usual.filter((part) => parts.includes(part));
}

/** What a reel shows: its entries (min + i × step, i < count), whether it goes round, and their names. `widest`: the names its width is taken from. */
type Spec = { part: Part; min: number; count: number; step: number; cyclic: boolean; label: (value: number) => string; widest: string[] };

/** The names of a reel's entries in this locale. */
function specOf(part: Part, format: Format, locale: string, step: number, firstYear: number, lastYear: number, days: number): Spec {
  if (part === 'month') {
    const names = attempt(() => {
      const formatter = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
      return MONTHS.map((_, m) => formatter.format(new Date(Date.UTC(2001, m, 1))));
    }, MONTHS);
    return { part, min: 1, count: 12, step: 1, cyclic: true, label: (v) => names[v - 1] ?? '', widest: names };
  }
  if (part === 'year') return { part, min: firstYear, count: Math.max(1, lastYear - firstYear + 1), step: 1, cyclic: false, label: String, widest: [String(lastYear)] };
  if (part === 'dayPeriod') {
    const name = (hour: number, otherwise: string) =>
      attempt(() => new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true, timeZone: 'UTC' }).formatToParts(new Date(Date.UTC(2001, 0, 1, hour))).find((p) => p.type === 'dayPeriod')?.value, undefined) ?? otherwise;
    const names = [name(9, 'AM'), name(21, 'PM')];
    return { part, min: 0, count: 2, step: 1, cyclic: false, label: (v) => names[v] ?? '', widest: names };
  }
  const [min, max] = part === 'day' ? [1, days] : part === 'hour' ? (format.hourCycle === 12 ? [1, 12] : [0, 23]) : [0, 59];
  const s = part === 'minute' ? step : 1;
  const twoDigits = part === 'minute' || (part === 'hour' && min === 0);
  return { part, min, count: Math.floor((max - min) / s) + 1, step: s, cyclic: true, label: (v) => (twoDigits ? pad(v) : String(v)), widest: ['00'] };
}

const index = (spec: Spec, value: number) => Math.round((value - spec.min) / spec.step);
const valueAt = (spec: Spec, i: number) => spec.min + (spec.cyclic ? mod(i, spec.count) : Math.max(0, Math.min(spec.count - 1, i))) * spec.step;
/** The entry for a value, held at the end of a reel that ends (a year outside its wheel). */
const entryOf = (spec: Spec, value: number) => (spec.cyclic ? index(spec, value) : Math.max(0, Math.min(spec.count - 1, index(spec, value))));

// ── The motion ──

type Pace = { omega: number; zeta: number };
type Reel = {
  spec: Spec;
  /** Position in entries (fractional while it turns; a cyclic reel's may leave 0…count, its names go round). */
  pos: number;
  /** The entry the reel was last sent to (an index), and the value held for it. */
  target: number;
  value: number | null;
  motion: 'rest' | 'drag' | 'glide' | 'spring';
  spring: Spring;
  /** The spring it settles on (DATE_REEL.spring, or DATE_REEL.set for a value set from outside). */
  pace: Pace;
  /** Glide: the rate the remaining distance falls at (per second). */
  rate: number;
  /** Seconds before its motion starts (a stagger). */
  wait: number;
  /** The motion is the user's: commit the entry it lands on. */
  commit: boolean;
  drag: { id: string; y0: number; pos0: number; samples: { t: number; y: number }[]; moved: number } | null;
  /** The position on the native side, and the row nearest the band, told to the rows' names as it changes. */
  shown: Animated.Value;
  base: number;
  tell: (base: number) => void;
};

/** All the reels of one picker, and the one loop that turns them. */
class Reels {
  private reels = new Map<Part, Reel>();
  private release: (() => void) | null = null;
  private reduced = false;
  /** The last change was a screen reader's step: the reel goes there on the spring a release lands on. */
  private stepped = false;
  private commit: (part: Part, value: number) => void = () => {};

  bind(commit: (part: Part, value: number) => void) {
    this.commit = commit;
  }
  calm(reduced: boolean) {
    this.reduced = reduced;
  }
  step() {
    this.stepped = true;
  }
  stop() {
    this.release?.();
    this.release = null;
  }
  private wake() {
    this.release = drive(this.frame);
  }

  private frame = (dt: number) => {
    let moving = false;
    for (const reel of this.reels.values()) {
      if (reel.motion === 'rest' || reel.motion === 'drag') continue;
      if (this.advance(reel, dt)) moving = true;
      this.draw(reel);
    }
    return moving;
  };

  /** A reel's model: made once, its entries kept up to date (a month changes the days). */
  seat(spec: Spec, value: number | null, shown: Animated.Value, tell: (base: number) => void) {
    const at = value === null ? 0 : entryOf(spec, value);
    let reel = this.reels.get(spec.part);
    if (!reel) {
      reel = { spec, pos: at, target: at, value, motion: 'rest', spring: { x: at, v: 0 }, pace: DATE_REEL.spring, rate: DATE_REEL.friction, wait: 0, commit: false, drag: null, shown, base: NaN, tell };
      this.reels.set(spec.part, reel);
    } else if (reel.spec !== spec) {
      const resting = reel.motion === 'rest';
      reel.spec = spec;
      if (resting) reel.pos = reel.target = reel.spring.x = at;
    }
    reel.shown = shown;
    reel.tell = tell;
    reel.base = NaN;
    this.draw(reel);
  }
  unseat(part: Part) {
    this.reels.delete(part);
  }

  /**
   * The values as they are now. One that changed from outside the reels (the controller, a screen
   * reader's step, a month that shortens the day) turns its reel to it on the spring, the shorter
   * way round, one after another. A step turns it on the spring a release lands on; the rest, on a softer one.
   */
  follow(parts: readonly Part[], fields: Fields) {
    const pace = this.stepped ? DATE_REEL.spring : DATE_REEL.set;
    this.stepped = false;
    let order = 0;
    for (const part of parts) {
      const reel = this.reels.get(part);
      const value = fields[part];
      if (!reel || value === null) continue;
      const { spec } = reel;
      // (A reel the user has set going, whose value nobody has changed since, is left to land.)
      const own = reel.commit && reel.motion !== 'rest' && value === reel.value;
      reel.value = value;
      const want = entryOf(spec, value);
      const current = spec.cyclic ? mod(reel.target, spec.count) : reel.target;
      if (own || want === current || reel.motion === 'drag') continue;
      let to = want;
      if (spec.cyclic) {
        let d = mod(want - current, spec.count);
        if (d > spec.count / 2) d -= spec.count;
        to = reel.target + d;
      }
      this.settle(reel, to, { wait: order * DATE_REEL.stagger, pace });
      order++;
    }
  }

  /** The way in: each reel turns in from DATE_REEL.intro rows back (a reel that ends comes from its other end), one after another. */
  enter(parts: readonly Part[]) {
    let order = 0;
    for (const part of parts) {
      const reel = this.reels.get(part);
      if (!reel) continue;
      const { spec } = reel;
      const to = reel.target;
      let from = to - DATE_REEL.intro - order;
      if (!spec.cyclic && from < 0) from = to + DATE_REEL.intro + order < spec.count ? to + DATE_REEL.intro + order : to === 0 ? Math.min(spec.count - 1, 1) : 0;
      reel.pos = from;
      reel.motion = 'glide';
      reel.rate = DATE_REEL.friction;
      reel.wait = this.reduced ? 0 : order * DATE_REEL.stagger + DATE_REEL.reveal.turn;
      reel.commit = false;
      this.draw(reel);
      order++;
    }
    this.wake();
  }

  /** Sends a reel to an entry on the spring, from where it is and as fast as it goes. */
  private settle(reel: Reel, target: number, { commit = false, wait = 0, pace = DATE_REEL.spring as Pace } = {}) {
    reel.target = target;
    reel.pace = pace;
    reel.commit = commit;
    reel.wait = this.reduced ? 0 : wait;
    reel.motion = 'spring';
    reel.spring.x = reel.pos;
    this.wake();
  }

  /** The entry a reel would land on from a position (clamped when it ends). */
  private land(reel: Reel, at: number) {
    const i = Math.round(at);
    return reel.spec.cyclic ? i : Math.max(0, Math.min(reel.spec.count - 1, i));
  }

  private advance(reel: Reel, dt: number): boolean {
    if (reel.wait > 0) {
      reel.wait -= dt;
      return true;
    }
    if (this.reduced) {
      reel.pos = reel.target;
      return this.rest(reel);
    }
    if (reel.motion === 'glide') {
      const left = (reel.target - reel.pos) * Math.exp(-reel.rate * dt);
      reel.pos = reel.target - left;
      reel.spring.v = reel.rate * left;
      if (Math.abs(left) < 0.002) {
        reel.pos = reel.target;
        return this.rest(reel);
      }
      return true;
    }
    const moving = stepSpring(reel.spring, reel.target, reel.pace, dt);
    reel.pos = reel.spring.x;
    return moving || this.rest(reel);
  }

  /** The reel has landed: keep its position small, and hand on the entry if the user turned it there. */
  private rest(reel: Reel) {
    const { spec } = reel;
    reel.motion = 'rest';
    reel.spring.v = 0;
    if (spec.cyclic) {
      const wrapped = mod(reel.target, spec.count);
      reel.pos += wrapped - reel.target;
      reel.target = wrapped;
    }
    reel.spring.x = reel.pos;
    if (reel.commit) {
      reel.commit = false;
      const value = valueAt(spec, reel.target);
      if (value !== reel.value) {
        reel.value = value;
        this.commit(spec.part, value);
      }
    }
    return false;
  }

  /** Hands the reel's position to the native side, where its rows follow it, and tells the rows' names when the nearest one is another. */
  private draw(reel: Reel) {
    reel.shown.setValue(reel.pos);
    const base = Math.round(reel.pos);
    if (base === reel.base) return;
    reel.base = base;
    reel.tell(base);
  }

  /** A finger has come down: a reel caught while it turns stops where it is. */
  grab(part: Part, id: string, y: number, t: number) {
    const reel = this.reels.get(part);
    if (!reel) return;
    reel.motion = 'drag';
    reel.wait = 0;
    reel.drag = { id, y0: y, pos0: reel.pos, samples: [{ t, y }], moved: 0 };
  }
  /** The finger that turns this reel, if one does. */
  finger(part: Part) {
    return this.reels.get(part)?.drag?.id ?? null;
  }
  drag(part: Part, y: number, t: number) {
    const reel = this.reels.get(part);
    const drag = reel?.drag;
    if (!reel || !drag) return;
    drag.moved = Math.max(drag.moved, Math.abs(y - drag.y0));
    drag.samples.push({ t, y });
    if (drag.samples.length > 8) drag.samples.shift();
    // One row per row of arc at the band: the drum's face moves with the finger.
    const raw = drag.pos0 - (y - drag.y0) / DATE_REEL.drag;
    const { limit, resistance } = DATE_REEL.stretch;
    const last = reel.spec.count - 1;
    reel.pos = reel.spec.cyclic ? raw : raw < 0 ? -rubberBand(-raw, limit, resistance) : raw > last ? last + rubberBand(raw - last, limit, resistance) : raw;
    this.draw(reel);
  }
  /** The finger has gone, `at` from the band's middle (px; null: taken away, not let go). */
  let(part: Part, at: number | null, now: number) {
    const reel = this.reels.get(part);
    const drag = reel?.drag;
    if (!reel || !drag) return;
    reel.drag = null;
    const { spec } = reel;
    // A tap off the band turns the entry that was tapped in.
    if (drag.moved < 4 && at !== null) {
      const y = Math.max(-1, Math.min(1, at / (DATE_REEL.radius * DATE_REEL.row)));
      const rows = Math.asin(y) / DATE_REEL.angle;
      reel.spring.v = 0;
      this.settle(reel, this.land(reel, reel.pos + rows), { commit: true });
      return;
    }
    // The finger's speed over its last moves (60 ms), in entries a second: none if it had stopped.
    const recent = drag.samples.filter((s) => now - s.t < 60);
    const first = recent[0];
    const end = recent[recent.length - 1];
    const span = first && end ? (end.t - first.t) / 1000 : 0;
    const v = span > 0.004 ? -((end.y - first.y) / DATE_REEL.drag) / span : 0;
    reel.spring.v = v;
    const past = !spec.cyclic && (reel.pos < 0 || reel.pos > spec.count - 1);
    if (!past && Math.abs(v) > 0.5) {
      // A flick glides on and slows by friction; it lands on the entry it reaches, and the glide is
      // reshaped a little so that it ends there exactly.
      const target = this.land(reel, reel.pos + v / DATE_REEL.friction);
      const rate = v / (target - reel.pos);
      if (rate > 1 && rate < 8) {
        reel.target = target;
        reel.rate = rate;
        reel.motion = 'glide';
        reel.commit = true;
        reel.wait = 0;
        this.wake();
        return;
      }
      this.settle(reel, target, { commit: true });
      return;
    }
    this.settle(reel, this.land(reel, reel.pos), { commit: true });
  }
}

/**
 * Where a row lies on the drum, from how far it is off the band: up and down a circle, narrowed by
 * perspective, faded as it turns away. (A table, every quarter of a row, for the native side to
 * read between; past its ends a row has turned away and is not drawn.)
 */
const DRUM = (() => {
  const { row, angle, radius, depth, fade } = DATE_REEL;
  const R = radius * row;
  const D = depth * R;
  const edge = Math.PI / 2 / angle;
  const steps = Math.round(edge * 8);
  const off = Array.from({ length: steps + 1 }, (_, i) => -edge + (2 * edge * i) / steps);
  const cos = off.map((o) => Math.max(0, Math.cos(o * angle)));
  const near = cos.map((c) => D / (D + R * (1 - c)));
  return {
    // (Measured from the far end of the rows, as `modulo` hands it over.)
    at: off.map((o) => o + NODES / 2),
    y: off.map((o) => R * Math.sin(o * angle)),
    wide: near,
    tall: near.map((p, i) => Math.max(1e-3, p * cos[i])),
    opacity: cos.map((c) => Math.pow(c, fade)),
  };
})();

/** The rows of one reel, as its position moves them: row `slot` shows the entry i ≡ slot (mod NODES) nearest the band. */
function rowsOf(pos: Animated.Value) {
  return Array.from({ length: NODES }, (_, slot) => {
    const at = Animated.modulo(Animated.subtract(slot + NODES / 2, pos), NODES);
    const along = (outputRange: number[]) => at.interpolate({ inputRange: DRUM.at, outputRange, extrapolate: 'clamp' });
    return { opacity: along(DRUM.opacity), transform: [{ translateY: along(DRUM.y) }, { scaleX: along(DRUM.wide) }, { scaleY: along(DRUM.tall) }] };
  });
}
type Row = ReturnType<typeof rowsOf>[number];

// ── The parts ──

const attachers = new WeakMap<GlassDateReelController, (inner: GlassDateReelController | null) => void>();
/** Makes a controller: pass it to a `<GlassDateReel controller={…}>`, then set its value from anywhere. Before the picker is there, it does nothing. */
export function createDateReelController(): GlassDateReelController {
  let inner: GlassDateReelController | null = null;
  const controller: GlassDateReelController = {
    getValue: () => inner?.getValue() ?? null,
    setValue: (value) => inner?.setValue(value) ?? false,
  };
  attachers.set(controller, (next) => {
    inner = next;
  });
  return controller;
}

export function GlassDateReel({
  mode = 'datetime',
  value,
  defaultValue,
  onValueChange,
  min,
  max,
  hourCycle,
  locale,
  unavailable,
  minuteStep = 1,
  intro = true,
  disabled = false,
  readOnly = false,
  controller,
  accessibilityLabel,
  labels,
  color,
  textColor,
  dimColor,
  textStyle,
  style,
}: GlassDateReelProps) {
  const { dark } = useGlassTheme();
  const [device] = useState(deviceLocale);
  const language = locale ?? device;
  const cycle = hourCycle ?? hourCycleOf(language);
  const format = useMemo<Format>(() => ({ mode, hourCycle: cycle }), [mode, cycle]);
  const parts = useMemo(() => orderOf(format, language), [format, language]);

  const [own, setOwn] = useState<string | null>(() => (defaultValue === undefined ? nowValue(mode, minuteStep) : defaultValue));
  const now = normalize(value === undefined ? own : value, format);
  const fields = fieldsOf(now, format);
  const invalid = isInvalid(now, mode, min, max, unavailable);
  // Counts the changes asked for: the reels are held against the value after each, also one that was not taken.
  const [, setAsked] = useState(0);

  const [reels] = useState(() => new Reels());
  const latest = useRef({ now, format, onValueChange, controlled: value !== undefined });
  const [inner] = useState<{ set: (value: string | null, reason: GlassDateReelChangeReason) => boolean } & GlassDateReelController>(() => {
    const set = (next: string | null, reason: GlassDateReelChangeReason) => {
      const at = latest.current;
      const to = next === null ? null : normalize(next, at.format);
      if (next !== null && to === null) return false;
      if (to === at.now) return true;
      let canceled = false;
      at.onValueChange?.(to, {
        reason,
        cancel: () => {
          canceled = true;
        },
        get canceled() {
          return canceled;
        },
      });
      setAsked((n) => n + 1);
      if (canceled) return false;
      if (!at.controlled) {
        latest.current = { ...latest.current, now: to };
        setOwn(to);
      }
      return true;
    };
    return { set, setValue: (next) => set(next, 'imperative'), getValue: () => latest.current.now };
  });
  useLayoutEffect(() => {
    latest.current = { now, format, onValueChange, controlled: value !== undefined };
  });
  useEffect(() => {
    reels.bind((part, v) => {
      const at = latest.current;
      inner.set(compose({ ...fieldsOf(at.now, at.format), [part]: v }, at.format), 'reel');
    });
  }, [reels, inner]);
  useEffect(() => {
    const attach = controller && attachers.get(controller);
    attach?.(inner);
    return () => attach?.(null);
  }, [controller, inner]);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (on) => live && reels.calm(on),
      () => {},
    );
    const watch = AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => reels.calm(on));
    return () => {
      live = false;
      watch.remove();
      reels.stop();
    };
  }, [reels]);
  // (On every render, as the columns have seated their reels: a value that is where its reel is asks nothing.)
  useLayoutEffect(() => {
    reels.follow(parts, fields);
  });

  // The way in: the first time half of it is on screen, the reels turn in as they fade in.
  const root = useRef<View>(null);
  const [introState, setIntro] = useState<'wait' | 'play' | 'done'>(intro ? 'wait' : 'done');
  useEffect(() => {
    if (introState !== 'wait') return;
    const look = () =>
      root.current?.measureInWindow((x, y, width, height) => {
        const screen = Dimensions.get('window');
        const wide = Math.min(screen.width, x + width) - Math.max(0, x);
        const tall = Math.min(screen.height, y + height) - Math.max(0, y);
        if (!(width > 0 && height > 0) || wide <= 0 || tall <= 0 || wide * tall < (width * height) / 2) return;
        clearInterval(timer);
        setIntro((was) => (was === 'wait' ? 'play' : was));
      });
    // (There is nothing here to be told as it comes on screen: it is looked at now and again until then.)
    const timer = setInterval(look, 100);
    return () => clearInterval(timer);
  }, [introState]);
  const entered = useRef(false);
  useLayoutEffect(() => {
    if (introState !== 'play' || entered.current) return;
    entered.current = true;
    reels.enter(parts);
  }, [introState, reels, parts]);

  const year = new Date().getFullYear();
  const firstYear = (min && mode !== 'time' ? Number(min.slice(0, 4)) : 0) || year - 100;
  const lastYear = (max && mode !== 'time' ? Number(max.slice(0, 4)) : 0) || year + 20;
  const days = fields.month === null ? 31 : daysIn(fields.year ?? 2000, fields.month);
  const ink = invalid ? (dark ? '#FF453A' : '#FF3B30') : (textColor ?? (dark ? '#ffffff' : '#171717'));
  return (
    <View ref={root} collapsable={false} style={[styles.picker, style]}>
      {/* The band: one flat fill across every reel, behind the entry each one holds. */}
      <View pointerEvents="none" style={[styles.band, { backgroundColor: color ?? (dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)') }]} />
      {parts.map((part, order) => (
        <ReelColumn
          key={part}
          part={part}
          value={fields[part]}
          format={format}
          locale={language}
          step={minuteStep}
          firstYear={firstYear}
          lastYear={lastYear}
          days={part === 'day' ? days : 31}
          order={order}
          reels={reels}
          seen={introState}
          disabled={disabled}
          readOnly={readOnly}
          name={[accessibilityLabel, labels?.[part] ?? NAMES[part]].filter(Boolean).join(', ')}
          ink={ink}
          dim={dimColor ?? (dark ? '#a3a3a3' : '#737373')}
          textStyle={textStyle}
          onStep={(next) => {
            reels.step();
            inner.set(compose({ ...fields, [part]: next }, format), 'step');
          }}
        />
      ))}
    </View>
  );
}

function ReelColumn({
  part,
  value,
  format,
  locale,
  step,
  firstYear,
  lastYear,
  days,
  order,
  reels,
  seen,
  disabled,
  readOnly,
  name,
  ink,
  dim,
  textStyle,
  onStep,
}: {
  part: Part;
  value: number | null;
  format: Format;
  locale: string;
  step: number;
  firstYear: number;
  lastYear: number;
  days: number;
  order: number;
  reels: Reels;
  seen: 'wait' | 'play' | 'done';
  disabled: boolean;
  readOnly: boolean;
  name: string;
  ink: string;
  dim: string;
  textStyle: StyleProp<TextStyle>;
  onStep: (value: number) => void;
}) {
  const spec = useMemo(() => specOf(part, format, locale, step, firstYear, lastYear, days), [part, format, locale, step, firstYear, lastYear, days]);
  const at = value === null ? 0 : entryOf(spec, value);
  const [base, setBase] = useState(at);
  const [pos] = useState(() => new Animated.Value(at));
  const [rows] = useState(() => rowsOf(pos));

  // The reel's model. (Its value is the one it has as it is seated; `follow` keeps it to the rest.)
  const first = useRef(value);
  useLayoutEffect(() => {
    first.current = value;
  });
  useLayoutEffect(() => reels.seat(spec, first.current, pos, setBase), [reels, spec, pos]);
  useEffect(() => () => reels.unseat(part), [reels, part]);
  // From the start the position lives on the native side, with the rows that follow it: a motion that goes nowhere takes it there.
  useEffect(() => {
    let there = 0;
    const listener = pos.addListener(({ value: v }) => {
      there = v;
    });
    Animated.timing(pos, { toValue: there || at, duration: 0, useNativeDriver: true }).start();
    return () => pos.removeListener(listener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos]);

  // It fades in on its way in, after the reels before it.
  const [shown] = useState(() => new Animated.Value(seen === 'wait' ? 0 : 1));
  useEffect(() => {
    if (seen === 'wait') return;
    const { duration, ease } = DATE_REEL.reveal;
    const run = Animated.timing(shown, { toValue: 1, duration: duration * 1000, delay: seen === 'play' ? order * DATE_REEL.stagger * 1000 : 0, easing: Easing.bezier(...ease), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, seen, order]);

  const locked = disabled || readOnly;
  const finger = (e: GestureResponderEvent) => {
    const id = reels.finger(part);
    const { touches, changedTouches } = e.nativeEvent;
    return [...touches, ...changedTouches].find((touch) => String(touch.identifier) === id);
  };
  const grant = (e: GestureResponderEvent) => {
    reels.grab(part, String(e.nativeEvent.identifier), e.nativeEvent.pageY, e.nativeEvent.timestamp);
    // (True: the list the picker is in does not take the finger to scroll.)
    return true;
  };
  const move = (e: GestureResponderEvent) => {
    const touch = finger(e);
    if (touch) reels.drag(part, touch.pageY, e.nativeEvent.timestamp);
  };

  const stepBy = (event: AccessibilityActionEvent) => {
    if (locked) return;
    const by = event.nativeEvent.actionName === 'increment' ? 1 : event.nativeEvent.actionName === 'decrement' ? -1 : 0;
    if (by) onStep(valueAt(spec, at + by));
  };

  // Row `slot` shows the entry i ≡ slot (mod NODES) of those around the band.
  const nameOf = (slot: number) => {
    const i = base - SIDE + mod(slot - (base - SIDE), NODES);
    return spec.cyclic || (i >= 0 && i < spec.count) ? spec.label(valueAt(spec, i)) : '';
  };
  const type = StyleSheet.flatten([styles.text, textStyle]);
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={name}
      accessibilityValue={{ text: value === null ? '' : spec.label(value) }}
      accessibilityState={{ disabled: locked }}
      accessibilityActions={locked ? [] : [{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={stepBy}
      onStartShouldSetResponder={() => !locked}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderTerminationRequest={() => false}
      onResponderRelease={(e) => reels.let(part, e.nativeEvent.locationY - HEIGHT / 2, e.nativeEvent.timestamp)}
      onResponderTerminate={(e) => reels.let(part, null, e.nativeEvent.timestamp)}
      style={[styles.reel, disabled ? styles.off : null]}>
      {/* As wide as its widest entry. */}
      <View pointerEvents="none" style={styles.sizer}>
        {spec.widest.map((word, i) => (
          <Text key={i} numberOfLines={1} maxFontSizeMultiplier={1.2} style={[type, styles.held, styles.unseen]}>
            {word}
          </Text>
        ))}
      </View>
      {/* The drum: every row, faint. */}
      <Animated.View pointerEvents="none" style={[styles.drum, { opacity: shown }]}>
        {rows.map((row, slot) => (
          <ReelRow key={slot} row={row} word={nameOf(slot)} color={dim} type={type} />
        ))}
      </Animated.View>
      {/* What the band holds, sharp, over it. */}
      <Animated.View pointerEvents="none" style={[styles.lens, { opacity: shown }]}>
        {rows.map((row, slot) => (
          <ReelRow key={slot} row={row} word={nameOf(slot)} color={ink} type={type} sharp />
        ))}
      </Animated.View>
    </View>
  );
}

/** One row of a drum. Its place is the native side's; it is drawn again only when it shows another entry. */
const ReelRow = memo(function ReelRow({ row, word, color, type, sharp = false }: { row: Row; word: string; color: string; type: TextStyle; sharp?: boolean }) {
  return (
    <Animated.View style={[styles.row, sharp ? { transform: row.transform } : [styles.middle, row]]}>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[type, sharp ? styles.held : null, { color }]}>
        {word}
      </Text>
    </Animated.View>
  );
});

const BAND = HEIGHT / 2 - DATE_REEL.row / 2;
const styles = StyleSheet.create({
  picker: { flexDirection: 'row', alignSelf: 'flex-start', justifyContent: 'center' },
  band: { position: 'absolute', left: 0, right: 0, top: BAND, height: DATE_REEL.row, borderRadius: 12 },
  reel: { height: HEIGHT, paddingHorizontal: 8 },
  off: { opacity: 0.5 },
  // (Its words lie one under the other with no height: the box is as wide as the widest.)
  sizer: { opacity: 0 },
  unseen: { height: 0 },
  drum: { position: 'absolute', left: 8, right: 8, top: 0, bottom: 0 },
  lens: { position: 'absolute', left: 8, right: 8, top: BAND, height: DATE_REEL.row, overflow: 'hidden' },
  row: { position: 'absolute', left: 0, right: 0, top: 0, height: DATE_REEL.row, alignItems: 'center', justifyContent: 'center' },
  middle: { top: BAND },
  text: { fontSize: 18, lineHeight: DATE_REEL.row, textAlign: 'center', fontVariant: ['tabular-nums'], includeFontPadding: false },
  held: { fontWeight: '500' },
});

export default GlassDateReel;
