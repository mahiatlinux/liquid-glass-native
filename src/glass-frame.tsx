// GlassFrameView — glass whose shape JS decides, frame by frame.
//
// A GlassLayer's motion is the native view's own. The kit's richer pieces (a popup that swells
// out of its control on a neck, an accordion's tile, a toast) have motion of their own: springs
// stepped in JS, and one GlassFrame (the web kit's GlassLens) handed to the native view per frame:
//
//   const glass = useRef<GlassFrameRef>(null)
//   useEffect(() => drive((dt) => { const moving = step(dt); glass.current?.setFrame(lens()); return moving }), [])
//   <GlassFrameView ref={glass} style={…}>…content…</GlassFrameView>
//
// The frame's `left/top/width/height` are the box the glass is drawn in, from this view's
// top-left: it may be larger than the view (room for a shadow, a swell, a blob beside it), and
// costs what it covers. Under every frame the native view still does the engine's own work: the
// light under a press, the flash of a button, the pull, buttons melting together, the rim's mirror.
import { useEffect, useMemo, useRef, type Ref } from 'react';
import { View, type NativeSyntheticEvent, type ViewProps } from 'react-native';

import { useBackdropTag, useGlassTheme, type GlassBackdropHandle } from './backdrop';
import type { GlassFrame } from './engine';
import { NativeGlassView, type NativeGlassRef } from './native';
import { cleared } from './page';

export type GlassFrameRef = {
  /** Draw this frame; null draws nothing. */
  setFrame: (frame: GlassFrame | null) => void;
  /**
   * Lights the glass once with no press behind it, at `x`, `y` from the view's centre. A button
   * takes the light of a press; a surface the soft light of a choice (`choice`: the height of
   * what was chosen). `press`: a surface takes the button's light. `brief`: it peaks at once and fades fast.
   */
  light: (how?: { x?: number; y?: number; choice?: number; on?: number; press?: boolean; brief?: boolean }) => void;
};

export type GlassFrameViewProps = Omit<ViewProps, 'pointerEvents'> & {
  ref?: Ref<GlassFrameRef>;
  /** The frame to show until `setFrame` says otherwise (a resting shape). */
  frame?: GlassFrame | null;
  /** `true`: the glass is a button: a press lets light in where it lands, and near other buttons it melts into them. */
  button?: boolean;
  /** `true`: a finger that holds the glass pulls it after itself (the view is moved and stretched). */
  pull?: boolean;
  /** `true`: the glass answers touches (the light under a press). Default `false`. */
  interactive?: boolean;
  /** How many leading children lie beneath the glass instead of on it. A GlassBackdrop among them is what the glass bends. */
  under?: number;
  /** The backdrop this glass bends. Default: the nearest GlassScope's. `null`: none. */
  backdrop?: GlassBackdropHandle | null;
  /** A press held from outside the glass. */
  held?: boolean;
  disabled?: boolean;
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
  /** A touch came down on the glass (its body or a blob of it), or left it: where, from the view's top-left. */
  onGlassPress?: (down: boolean, x: number, y: number) => void;
};

/** A frame the native side could not read is a mistake in the glass that sent it. (One sent as the view goes away is not.) */
const refused = (error: unknown) => {
  if (__DEV__ && String(error).includes('Cannot convert')) console.warn('Liquid glass: a frame was refused.', error);
};

export function GlassFrameView({ ref, frame = null, button = false, pull = false, interactive = false, under = 0, backdrop, held, disabled, pointerEvents, onGlassPress, children, ...rest }: GlassFrameViewProps) {
  const tag = useBackdropTag(backdrop);
  const native = useRef<NativeGlassRef>(null);
  const { melt } = useGlassTheme();
  const config = useMemo(() => ({ driver: 'frame', button, melt, pull, interactive, under, pointerEvents }), [button, melt, pull, interactive, under, pointerEvents]);
  const shape = useMemo(() => cleared(frame), [frame]);
  const handle = useMemo<GlassFrameRef>(
    () => ({
      setFrame: (next) => void native.current?.setFrame(cleared(next))?.catch?.(refused),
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
  if (!NativeGlassView) {
    return (
      <View {...rest} pointerEvents={pointerEvents}>
        {children}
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
      frame={shape}
      held={held}
      disabled={disabled}
      onGlassPress={onGlassPress ? (e: NativeSyntheticEvent<{ down: boolean; x: number; y: number }>) => onGlassPress(e.nativeEvent.down, e.nativeEvent.x, e.nativeEvent.y) : undefined}>
      {children}
    </Native>
  );
}

export default GlassFrameView;
