// The page as a whole: what glass-gather leans and glass-sweep turns. GlassRoot puts it here once
// it is on the screen; there is one at a time (an app has one window).
import { reducedMotion } from './controls/shared';
import { hasLens, type NativeGlassPageRef } from './native';

export type GlassPage = { native: NativeGlassPageRef; dark: boolean; surface: string; width: number; height: number };

let page: GlassPage | null = null;

export function setPage(next: GlassPage | null) {
  page = next;
}

/** The page, where it can be moved now: not under reduced motion, not below Android 13, and with a GlassRoot up. */
export function pageNow(): GlassPage | null {
  // (Asked first, so that the answer is there by the time anything wants to move.)
  const still = reducedMotion();
  return page && hasLens && !still && page.width > 0 ? page : null;
}

/** Calls the page's native view. A failure goes no further than the log: the view may be on its way out. */
export function tell<T>(call: Promise<T> | undefined): Promise<T | undefined> {
  return Promise.resolve(call).catch((error: unknown) => {
    console.warn('[liquid-glass] the page did not answer:', error);
    return undefined;
  });
}

/**
 * A frame as the native glass takes it. Its values may be left out, and a value that is `undefined` is one left out:
 * the bridge refuses a map that holds one, with the whole frame.
 */
export const cleared = <T,>(value: T): T => {
  if (Array.isArray(value) || value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const key in value) {
    const held = (value as Record<string, unknown>)[key];
    if (held !== undefined) out[key] = cleared(held);
  }
  return out as T;
};

/** A map for the native side, which takes no `undefined` in it. */
export const given = (map: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(map).filter(([, value]) => value !== undefined));
