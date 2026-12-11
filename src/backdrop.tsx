// What glass looks through, and the page's theme.
//
// On the web the kit pictures the DOM behind each glass. Here a GlassBackdrop records its
// children as they are drawn, and glass elsewhere in the tree draws that recording again through
// its lens: live, with no copy. One rule follows from it: glass never sits INSIDE the backdrop
// it reads (the picture would contain itself). Glass floats over a backdrop, as a sibling:
//
//   <GlassStage behind={<ScrollView>…</ScrollView>}>     // the page
//     <GlassButton style={{ position: 'absolute', bottom: 24 }}>Start</GlassButton>   // glass over it
//   </GlassStage>
//
// Glass inside a backdrop it would read is still glass (its light, rim, shadow and motion), over
// the surface colour instead of a picture: on a flat page the two look alike.
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { findNodeHandle, StyleSheet, useColorScheme, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { NativeGlassBackdrop } from './native';

/** A backdrop some glass reads: hand it to a GlassBackdrop and to the glass (or a GlassScope around it). */
export type GlassBackdropHandle = { readonly tag: number | null; set: (tag: number | null) => void };

const BackdropContext = createContext<number | null>(null);

/** Makes a backdrop handle: `<GlassBackdrop handle={h}>` records, `<GlassScope backdrop={h}>` reads. */
export function useGlassBackdrop(): GlassBackdropHandle {
  const [tag, set] = useState<number | null>(null);
  return useMemo(() => ({ tag, set }), [tag]);
}

/** The backdrop tag glass here reads: its own `backdrop`, else the nearest GlassScope's. */
export function useBackdropTag(own?: GlassBackdropHandle | null): number | null {
  const scope = useContext(BackdropContext);
  return own === null ? null : own ? own.tag : scope;
}

export type GlassBackdropProps = ViewProps & { handle: GlassBackdropHandle };

/** Records its children for glass to look through. A plain view where there is no native glass. */
export function GlassBackdrop({ handle, children, ...rest }: GlassBackdropProps) {
  if (!NativeGlassBackdrop) return <View {...rest}>{children}</View>;
  const Native = NativeGlassBackdrop;
  return (
    <Native
      {...rest}
      // (collapsable: the view must exist natively, with its children under it.)
      collapsable={false}
      ref={(view: unknown) => {
        const tag = view ? findNodeHandle(view as never) : null;
        if (tag !== handle.tag) handle.set(tag);
      }}>
      {/* What the backdrop holds reads the backdrop behind it, not itself. */}
      {children}
    </Native>
  );
}

/** Glass under it reads this backdrop (unless it names one itself). `null`: none, the surface colour alone. */
export function GlassScope({ backdrop, children }: { backdrop: GlassBackdropHandle | null; children?: ReactNode }) {
  return <BackdropContext.Provider value={backdrop ? backdrop.tag : null}>{children}</BackdropContext.Provider>;
}

/**
 * A page and the glass over it: `behind` is recorded, `children` float over it and bend it.
 * `behind` keeps the backdrop it had (glass inside it reads the stage's own backdrop, if any).
 */
export function GlassStage({ behind, children, style, behindStyle }: { behind: ReactNode; children?: ReactNode; style?: StyleProp<ViewStyle>; behindStyle?: StyleProp<ViewStyle> }) {
  const handle = useGlassBackdrop();
  return (
    <View style={style}>
      <GlassBackdrop handle={handle} style={behindStyle ?? StyleSheet.absoluteFill}>
        {behind}
      </GlassBackdrop>
      <GlassScope backdrop={handle}>{children}</GlassScope>
    </View>
  );
}

/** The page glass sits on: whether it is dark, and its colour (what glass shows where nothing is behind it). */
export type GlassTheme = { dark: boolean; surface: string; melt: boolean; swell: number };
const ThemeContext = createContext<GlassTheme | null>(null);

export type GlassProviderProps = {
  dark?: boolean;
  surface?: string;
  melt?: boolean;
  swell?: number;
  children?: ReactNode;
};

/** Tells the glass under it about the page: `<GlassProvider dark surface="#0B0B0F">`. Default: the system's scheme, white or black. */
export function GlassProvider({ dark, surface, melt, swell, children }: GlassProviderProps) {
  const scheme = useColorScheme();
  const outer = useContext(ThemeContext);
  const isDark = dark ?? outer?.dark ?? scheme === 'dark';
  const page = surface ?? outer?.surface ?? (isDark ? '#000000' : '#ffffff');
  const melts = melt ?? outer?.melt ?? true;
  const swells = swell ?? outer?.swell ?? 1;
  const value = useMemo(() => ({ dark: isDark, surface: page, melt: melts, swell: swells }), [isDark, page, melts, swells]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useGlassTheme(): GlassTheme {
  const scheme = useColorScheme();
  const theme = useContext(ThemeContext);
  return theme ?? { dark: scheme === 'dark', surface: scheme === 'dark' ? '#000000' : '#ffffff', melt: true, swell: 1 };
}
