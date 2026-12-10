// glass-wave-model — the numbers of the wave that Sweep turns a page behind: its style, its colours, how long it lasts.
//
// Where its front, its edges and its particles are at each moment is worked out on the UI thread,
// in WaveModel.kt, which is the rest of this model.
//
// Not ours: from Distortion Waves 0.1.0 by Jakub Antalik (libraries.dev/waves),
// github.com/Jakubantalik/Libraries.dev, packages/distortion-waves/src/model.ts, as Liquid Glass UI carries it.
//
// MIT License. Copyright (c) 2026 Jakub Antalik.
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
// associated documentation files (the "Software"), to deal in the Software without restriction,
// including without limitation the rights to use, copy, modify, merge, publish, distribute,
// sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions: The above copyright notice and this
// permission notice shall be included in all copies or substantial portions of the Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
// NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
// NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

export type WaveType = 'vertical' | 'horizontal' | 'center'
export type RGB = [number, number, number]

export interface Palette {
  colors: RGB[]
  /** The fringe riding ahead of the front. */
  ahead: RGB
  /** The fringe trailing behind it. */
  behind: RGB
}

export type PaletteName = 'colorful' | 'green' | 'ocean' | 'sunset' | 'mono'

export const PALETTES: Record<PaletteName, Palette> = {
  colorful: {
    colors: [
      [255, 201, 21],
      [126, 196, 255],
      [180, 40, 230],
      [235, 100, 160],
      [255, 176, 122],
      [154, 160, 255],
      [127, 217, 238],
    ],
    ahead: [255, 122, 182],
    behind: [90, 190, 255],
  },
  green: {
    colors: [
      [53, 186, 0],
      [140, 235, 90],
      [0, 196, 110],
      [190, 250, 130],
      [40, 160, 60],
      [110, 225, 160],
      [90, 210, 40],
    ],
    ahead: [196, 255, 120],
    behind: [0, 150, 70],
  },
  ocean: {
    colors: [
      [40, 120, 255],
      [90, 200, 255],
      [20, 80, 200],
      [120, 230, 240],
      [60, 150, 255],
      [150, 180, 255],
      [0, 180, 220],
    ],
    ahead: [150, 230, 255],
    behind: [30, 70, 220],
  },
  sunset: {
    colors: [
      [255, 140, 60],
      [255, 90, 120],
      [255, 200, 80],
      [240, 70, 90],
      [255, 170, 120],
      [220, 90, 200],
      [255, 120, 80],
    ],
    ahead: [255, 220, 120],
    behind: [200, 60, 160],
  },
  mono: {
    colors: [
      [240, 240, 245],
      [200, 205, 215],
      [255, 255, 255],
      [170, 175, 190],
      [225, 228, 235],
      [190, 195, 205],
      [245, 245, 250],
    ],
    ahead: [255, 255, 255],
    behind: [160, 165, 180],
  },
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** One colour, lighter ahead of the front and deeper behind it (DistortionWavePalette.single). */
export function singlePalette(c: RGB): Palette {
  return {
    colors: [c, mix(c, [255, 255, 255], 0.25), c, mix(c, [0, 0, 0], 0.15)],
    ahead: mix(c, [255, 255, 255], 0.45),
    behind: mix(c, [0, 0, 0], 0.3),
  }
}

export function hexToRgb(hex: string): RGB {
  const v = parseInt(hex.replace('#', ''), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

export function rgbToHex(c: RGB): string {
  return (
    '#' +
    c
      .map((v) => Math.round(v).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  )
}

export interface WaveStyle {
  type: WaveType
  // Timing
  anticipation: number
  travel: number
  launchGap: number
  linger: number
  rimFade: number
  returnSpeed: number
  /** The front's travel curve, as CSS cubic-bezier(easeX1, easeY1, easeX2,
      easeY2). Left out, it is (0.22, 1, 0.36, 1). */
  easeX1?: number
  easeY1?: number
  easeX2?: number
  easeY2?: number
  // Gravity
  pull: number
  inhale: number
  gatherGlow: number
  gatherDots: number
  // Swell
  amplitude: number
  lensWidth: number
  aberration: number
  swell: number
  // Progressive blur
  blur: number
  blurAhead: number
  blurBehind: number
  // Colour on the front
  lead: number
  tail: number
  strength: number
  // Colour on the edges
  rimWidth: number
  rimUnevenness: number
  rimStrength: number
  rimSoftness: number
  cornerRadius: number
  rimPulse: number
  hairlineWidth: number
  hairlineOpacity: number
  hairlineWhite: number
  hairlineLinger: number
  hairlineFade: number
  // Touch
  orientation: number
  // Particles
  particleCount: number
  particleSize: number
  particleReach: number
  particleFlight: number
  particleGap: number
  particleLife: number
  particleSpread: number
  // Colour
  palette: Palette
}

/** The tuned defaults for a type, as DistortionWaveStyle(type:). */
export function defaultStyle(type: WaveType): WaveStyle {
  const base: WaveStyle = {
    type,
    anticipation: 0.5,
    travel: 2.28,
    launchGap: 0,
    linger: -0.35,
    rimFade: 3.03,
    returnSpeed: 1.45,
    pull: 24,
    inhale: 56,
    gatherGlow: 0.33,
    gatherDots: 1,
    amplitude: 34,
    lensWidth: 150,
    aberration: 0.78,
    swell: 22,
    blur: 18,
    blurAhead: 90,
    blurBehind: 240,
    lead: 130,
    tail: 300,
    strength: 0.92,
    rimWidth: 14,
    rimUnevenness: 1,
    rimStrength: 0.82,
    rimSoftness: 343,
    cornerRadius: 62,
    rimPulse: 0.6,
    hairlineWidth: 1.5,
    hairlineOpacity: 0.9,
    hairlineWhite: 0.95,
    hairlineLinger: 0.47,
    hairlineFade: 3,
    orientation: 0.5,
    particleCount: 64,
    particleSize: 1.8,
    particleReach: 150,
    particleFlight: 30,
    particleGap: 24,
    particleLife: 2.19,
    particleSpread: 1,
    palette: PALETTES.colorful,
  }
  if (type !== 'center') return base
  return {
    ...base,
    anticipation: 0.25,
    travel: 3.43,
    rimFade: 2.51,
    hairlineLinger: 0.96,
    strength: 0.6,
    rimStrength: 0.6,
    aberration: 0,
    gatherGlow: 0,
    gatherDots: 0,
    particleCount: 89,
    particleLife: 3.93,
    particleSpread: 0.64,
    palette: PALETTES.green,
    cornerRadius: 48,
    pull: 14.4,
    inhale: 33.6,
    amplitude: 20.4,
    lensWidth: 90,
    swell: 13.2,
    blur: 10.8,
    blurAhead: 54,
    blurBehind: 144,
    lead: 78,
    tail: 180,
    rimSoftness: 205.8,
    particleReach: 90,
    particleFlight: 18,
    particleGap: 11,
  }
}

/** Seconds for the whole of it, by when the swell has settled, the edges have
    cleared and the last dot has faded. */
export function duration(s: WaveStyle): number {
  return s.anticipation + Math.max(s.travel * 0.6, s.linger + s.rimFade, s.linger + s.hairlineLinger + s.hairlineFade, s.particleLife)
}

export function oklab(c: RGB): [number, number, number] {
  const lin = (v: number) => {
    const x = v / 255
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)
  }
  const [r, g, b] = [lin(c[0]), lin(c[1]), lin(c[2])]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
