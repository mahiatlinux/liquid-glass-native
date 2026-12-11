// GlassRoot — the app, and the layer of glass that opens over it.
//
// What opens over a page (a dialog, a menu's surface, a toast) is one body of glass with the
// page behind it. A Modal is a window of its own, and glass cannot look through one into
// another: such glass is drawn in a layer over the app, in the app's own window, and the whole
// app is its backdrop.
//
//   <GlassRoot>            // once, around the app
//     <App />
//   </GlassRoot>
//   <GlassPortal>…</GlassPortal>     // anywhere: drawn in the layer over the app
import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { GlassBackdrop, GlassProvider, GlassScope, useGlassBackdrop, useGlassTheme, type GlassProviderProps } from './backdrop';
import { NativeGlassPage, type NativeGlassPageRef } from './native';
import { setPage } from './page';

type Store = {
  set: (key: number, node: ReactNode) => void;
  remove: (key: number) => void;
  subscribe: (listener: () => void) => () => void;
  read: () => readonly [number, ReactNode][];
};

function createStore(): Store {
  let items: readonly [number, ReactNode][] = [];
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());
  return {
    set: (key, node) => {
      items = items.some(([k]) => k === key) ? items.map((item) => (item[0] === key ? ([key, node] as [number, ReactNode]) : item)) : [...items, [key, node]];
      tell();
    },
    remove: (key) => {
      items = items.filter(([k]) => k !== key);
      tell();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read: () => items,
  };
}

const PortalContext = createContext<Store | null>(null);
let keys = 0;

function Outlet({ store }: { store: Store }) {
  const items = useSyncExternalStore(store.subscribe, store.read, store.read);
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {items.map(([key, node]) => (
        <Fragment key={key}>{node}</Fragment>
      ))}
    </View>
  );
}

/** What leans the page and turns it (glass-gather, glass-sweep): over the app, under what opens over it. */
function Page({ tag }: { tag: number | null }) {
  const { dark, surface } = useGlassTheme();
  const native = useRef<NativeGlassPageRef>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!native.current) return;
    setPage({ native: native.current, dark, surface, ...size });
    return () => setPage(null);
  }, [dark, surface, size]);
  if (!NativeGlassPage) return null;
  const measure = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((was) => (was.width === width && was.height === height ? was : { width, height }));
  };
  return <NativeGlassPage ref={native} pageTag={tag} collapsable={false} pointerEvents="none" onLayout={measure} style={StyleSheet.absoluteFill} />;
}

/** Once, around the app: tells glass about the page (`dark`, `surface`) and holds the layer that opens over it. */
export function GlassRoot({ dark, surface, melt, swell, children }: GlassProviderProps) {
  const [store] = useState(createStore);
  const handle = useGlassBackdrop();
  return (
    <GlassProvider dark={dark} surface={surface} melt={melt} swell={swell}>
      <PortalContext.Provider value={store}>
        <View style={styles.fill}>
          <GlassBackdrop handle={handle} style={styles.fill}>
            {children}
          </GlassBackdrop>
          <Page tag={handle.tag} />
          <GlassScope backdrop={handle}>
            <Outlet store={store} />
          </GlassScope>
        </View>
      </PortalContext.Provider>
    </GlassProvider>
  );
}

/** Whether a GlassRoot is above: glass that opens over the page needs one. */
export const useHasGlassRoot = () => useContext(PortalContext) !== null;

/**
 * Draws its children in the layer over the app (GlassRoot), where the app is their backdrop.
 * They keep the page's glass theme; any other context of yours they need, hand down as props.
 * Without a GlassRoot above, they are drawn in place.
 */
export function GlassPortal({ children }: { children?: ReactNode }) {
  const store = useContext(PortalContext);
  const theme = useGlassTheme();
  const [key] = useState(() => ++keys);
  const node = useMemo(
    () => (
      <GlassProvider dark={theme.dark} surface={theme.surface} melt={theme.melt} swell={theme.swell}>
        {children}
      </GlassProvider>
    ),
    [children, theme.dark, theme.surface, theme.melt, theme.swell],
  );
  useEffect(() => {
    store?.set(key, node);
  }, [store, key, node]);
  useEffect(() => () => store?.remove(key), [store, key]);
  return store ? null : <>{children}</>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
