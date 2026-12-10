// What the glass controls share besides the glass: the theme a control follows, a prop mirrored
// into state, a view's measured size, and whether the system asks for less motion.
//
//   const [on, setOn] = useSyncedState(checked, onChange)
//   const [onLayout, { width }] = useElementSize()
//   const { name, tokens, surface } = useControlTheme(theme, surfaceProp)
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useCallback, useState, useSyncExternalStore } from 'react'
import { AccessibilityInfo, type GestureResponderEvent, type LayoutChangeEvent, type NativeTouchEvent } from 'react-native'

import { useGlassTheme } from '../backdrop'
import { glassTokens, type GlassThemeName, type GlassTokens } from './tokens'

/** Per-component theme override; omit it to follow the page (the GlassProvider's `dark`). */
export type Theme = 'light' | 'dark'

// Mirrors a prop into local state so a component stays interactive on the
// glass without a handler, yet still follows the prop when it changes.
export function useSyncedState<T>(value: T, onChange?: (value: T) => void) {
  const [state, setState] = useState(value)
  // (Derived during render where the web kit sets it in an effect: the new value is on the screen in the same paint.)
  const [seen, setSeen] = useState(value)
  if (!Object.is(seen, value)) {
    setSeen(value)
    setState(value)
  }
  const update = (next: T) => {
    setState(next)
    onChange?.(next)
  }
  return [state, update] as const
}

// (The web kit's `focusRing` is a keyboard focus outline: there is none on a phone.)

// Tracks a view's size (0 × 0 until laid out): hand the first value to the view's `onLayout`.
export function useElementSize() {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    setSize((was) => (was.width === width && was.height === height ? was : { width, height }))
  }, [])
  return [onLayout, size] as const
}

/**
 * The theme a control draws in: its own `theme`, else the page's. The surface is what its glass
 * shows where nothing of the control lies beneath it (the web kit's `--glass-surface`): yours,
 * else the page's own, else the theme's token when the control's theme is not the page's.
 */
export function useControlTheme(theme?: Theme, surface?: string): { name: GlassThemeName; tokens: GlassTokens; surface: string } {
  const page = useGlassTheme()
  const name: GlassThemeName = theme ?? (page.dark ? 'dark' : 'light')
  const tokens = glassTokens[name]
  const follows = theme === undefined || (theme === 'dark') === page.dark
  return { name, tokens, surface: surface ?? (follows ? page.surface : tokens.surface) }
}

/**
 * The finger with this identifier in a touch event, as a pointer id singles out one pointer on the
 * web: among the fingers that are down, or (`changed`) among those the event is about.
 */
export function touchOf(e: GestureResponderEvent, id: string, changed = false): NativeTouchEvent | undefined {
  const n = e.nativeEvent
  const list = changed ? n.changedTouches : n.touches
  const found = list?.find((t) => String(t.identifier) === id)
  return found ?? (changed && String(n.identifier) === id ? n : undefined)
}

// Reduced motion (the web kit's `prefers-reduced-motion`): asked once, then kept up to date.
let reduced = false
let watching = false
const listeners = new Set<() => void>()
/** Whether the system asks for less motion: springs then land at once. */
export function reducedMotion() {
  if (!watching) {
    watching = true
    const set = (on: boolean) => {
      reduced = on
      listeners.forEach((tell) => tell())
    }
    AccessibilityInfo.isReduceMotionEnabled().then(set, () => {})
    AccessibilityInfo.addEventListener('reduceMotionChanged', set)
  }
  return reduced
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
/** The same for what React renders: it follows the setting. */
export const useReducedMotion = () => useSyncExternalStore(subscribe, reducedMotion, reducedMotion)
