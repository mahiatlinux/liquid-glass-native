// GlassEdge: the light on the edge of a still pane (a card lying on the page, with nothing behind it
// for a lens to bend). Put it last in the pane; it fills it, and takes no touches.
//
//   <View style={{ borderRadius: 24, backgroundColor: '#141417' }}>…<GlassEdge radius={24} /></View>
import { processColor, StyleSheet, View, type ColorValue } from 'react-native';

import { NativeGlassEdge } from './native';

export type GlassEdgeProps = {
  /** The pane's corner radius. */
  radius: number;
  /** The line's width (default 0.5). */
  width?: number;
  /** The line along the top, down the sides and along the bottom. */
  top?: ColorValue;
  side?: ColorValue;
  bottom?: ColorValue;
  /** Light in the pane itself, 0–1 (default 0: the edge alone). For small pieces, as a badge: put the edge first in it, beneath its label. */
  sheen?: number;
};

export function GlassEdge({ radius, width = 0.5, top = 'rgba(255,255,255,0.22)', side = 'rgba(255,255,255,0.08)', bottom = 'rgba(255,255,255,0.11)', sheen = 0 }: GlassEdgeProps) {
  if (!NativeGlassEdge) return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: width, borderColor: side }]} />;
  // (React Native asks its own views whether they take touches, not a module's: the plain view around it lets them through.)
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <NativeGlassEdge style={StyleSheet.absoluteFill} radius={radius} line={width} sheen={sheen} colors={[top, side, bottom].map((c) => processColor(c) as number)} />
    </View>
  );
}

export default GlassEdge;
