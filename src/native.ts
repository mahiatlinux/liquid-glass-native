// The two native views (Android). Elsewhere they are plain views: see GlassView.tsx.
import { requireNativeModule, requireNativeView } from 'expo';
import type { ComponentType, Ref } from 'react';
import { Platform, type NativeSyntheticEvent, type ViewProps } from 'react-native';

import type { GlassFrame } from './engine';

export type NativeGlassRef = {
  /** One frame of the `frame` driver; null draws nothing. */
  setFrame: (frame: GlassFrame | null) => Promise<void>;
  /** The glass swells as if hovered and pressed for a moment (seconds), then lets go. */
  pulse: (hold?: number) => Promise<void>;
  /** A hover's swell alone, for a moment. */
  nod: () => Promise<void>;
  /** Lights the glass with no press behind it: at x, y from its centre (dp). */
  flash: (how?: { x?: number; y?: number; choice?: number; on?: number; press?: boolean; brief?: boolean }) => Promise<void>;
};

export type NativeGlassProps = ViewProps & {
  ref?: Ref<NativeGlassRef>;
  config: Record<string, unknown>;
  backdropTag?: number | null;
  /** The options of a segmented control (`lens` driver): centre x, centre y, width, height each, in order. */
  options?: number[] | null;
  selected?: number | null;
  frame?: GlassFrame | null;
  held?: boolean;
  disabled?: boolean;
  onLensSelect?: (event: NativeSyntheticEvent<{ index: number }>) => void;
  onGlassPress?: (event: NativeSyntheticEvent<{ down: boolean; x: number; y: number }>) => void;
};

/** What moves the whole page (GlassPageView): see glass-gather.ts and glass-sweep.ts. */
export type NativeGlassPageRef = {
  /** Sets up a lean that `lean` drives, or (`play`) runs a whole gather. Null: the page is let go at once. False: nothing can move. */
  setField: (field: Record<string, unknown> | null) => Promise<boolean>;
  lean: (gather: number, haze: number, along: number, ring: number) => Promise<void>;
  /** The page starts to lean in for a turn. False: nothing plays. */
  startTurn: (turn: Record<string, unknown>) => Promise<boolean>;
  /** The work is done: the blow. Resolves once it has landed and the old page is pictured (false: there is no picture). */
  strike: () => Promise<boolean>;
  /** The new page is there: the wave leaves. Resolves once it has crossed. */
  go: (keepOld: boolean) => Promise<void>;
  endTurn: () => Promise<void>;
};

const android = Platform.OS === 'android';

export const NativeGlassView: ComponentType<NativeGlassProps> | null = android ? requireNativeView('LiquidGlass', 'GlassView') : null;
export const NativeGlassBackdrop: ComponentType<ViewProps & { ref?: Ref<unknown> }> | null = android ? requireNativeView('LiquidGlass', 'GlassBackdropView') : null;

export const NativeGlassEdge: ComponentType<ViewProps & { radius: number; line: number; sheen: number; colors: number[] }> | null = android ? requireNativeView('LiquidGlass', 'GlassEdgeView') : null;

export const NativeGlassPage: ComponentType<ViewProps & { ref?: Ref<NativeGlassPageRef>; pageTag?: number | null }> | null = android ? requireNativeView('LiquidGlass', 'GlassPageView') : null;

/** True where the lens shader runs (Android 13 and up). Elsewhere glass is a flat tinted shape. */
export const hasLens: boolean = android ? !!(requireNativeModule('LiquidGlass') as { lens?: boolean }).lens : false;
