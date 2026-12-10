// GlassLens — the travelling lens, as a building block. The selection of a segmented control
// rests as a flat highlight; when it changes, the highlight lifts off as a lens of clear glass,
// travels to the new option bending and magnifying what it passes over, and settles there. Held
// on another option, glass grows out of the press; dragged, the lens follows the finger and the
// option it is let go over is chosen.
//
//   <GlassLens options={boxes} selected={index} onSelect={setIndex} color="#fff"
//     under={<Track>…labels at rest…</Track>}>            // what the lens passes over
//     {…the same labels in the selected colour…}          // shown inside the lens
//   </GlassLens>
//
// `options` are the options' boxes inside the lens's own view: centre x, centre y, width, height.
// `under` is laid out in the flow and gives the view its size; the children lie over it, cut to
// the lens. GlassTabs is built on it. The motion runs in the native view.
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useMemo, type ReactNode } from 'react';
import { processColor, StyleSheet, View, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';

import { useBackdropTag, useGlassTheme, type GlassBackdropHandle } from './backdrop';
import { NativeGlassBackdrop, NativeGlassView } from './native';

export type GlassLensBox = { x: number; y: number; w: number; h: number };

export type GlassLensProps = {
  /** Each option's box in this view: its centre and size. */
  options: readonly GlassLensBox[];
  /** The selected option's index, or -1. */
  selected: number;
  /** An option was chosen by dragging the lens onto it. (A tap is the option's own press.) */
  onSelect?: (index: number) => void;
  /** Side by side (default) or stacked. */
  orientation?: 'horizontal' | 'vertical';
  /** The colour of the selected highlight: the lens at rest. */
  color: string;
  /** The page's colour. Default: the GlassProvider's surface. */
  surface?: string;
  /** The highlight's corner radius. Left out, it is a pill. */
  radius?: number;
  disabled?: boolean;
  /** The page behind the control, which shows through where `under` is clear. Default: the nearest GlassScope's. `null`: none. */
  backdrop?: GlassBackdropHandle | null;
  /** What the lens rests on and travels over: the track and the options as they look unselected. */
  under: ReactNode;
  /** What shows inside the lens: the options as they look selected, laid out exactly as `under`. */
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

const colorNumber = (color: string) => {
  const n = processColor(color);
  return typeof n === 'number' ? n : 0;
};

export function GlassLens({ options, selected, onSelect, orientation = 'horizontal', color, surface, radius, disabled, backdrop, under, children, style }: GlassLensProps) {
  const theme = useGlassTheme();
  const tag = useBackdropTag(backdrop);
  const page = surface ?? theme.surface;
  const vertical = orientation === 'vertical';
  const boxes = useMemo(() => options.flatMap((o) => [o.x, o.y, o.w, o.h]), [options]);
  const config = useMemo(() => ({ driver: 'lens', color: colorNumber(color), surface: colorNumber(page), radius, vertical, under: 1, clipFront: true }), [color, page, radius, vertical]);
  if (!NativeGlassView || !NativeGlassBackdrop) {
    // Without the native glass: the flat highlight, moved at once.
    const box = options[selected];
    return (
      <View style={style}>
        {under}
        {box ? <View pointerEvents="none" style={{ position: 'absolute', left: box.x - box.w / 2, top: box.y - box.h / 2, width: box.w, height: box.h, borderRadius: radius ?? box.h / 2, backgroundColor: color }} /> : null}
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, box ? undefined : { opacity: 0 }]}>
          {children}
        </View>
      </View>
    );
  }
  const Glass = NativeGlassView;
  const Backdrop = NativeGlassBackdrop;
  return (
    <Glass
      collapsable={false}
      config={config}
      backdropTag={tag}
      options={boxes}
      selected={selected}
      disabled={disabled}
      onLensSelect={(e: NativeSyntheticEvent<{ index: number }>) => onSelect?.(e.nativeEvent.index)}
      style={style}>
      <Backdrop collapsable={false}>{under}</Backdrop>
      <View pointerEvents="none" collapsable={false} style={StyleSheet.absoluteFill}>
        {children}
      </View>
    </Glass>
  );
}

export default GlassLens;
