package expo.modules.liquidglass

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.round
import kotlin.math.sin
import kotlin.math.sqrt

// The timeline of the wave that a Sweep turns a page behind: where its front, its colour, its
// edges and its particles are at each moment.
//
// Ported from Distortion Waves 0.1.0 by Jakub Antalik (libraries.dev/waves,
// github.com/Jakubantalik/Libraries.dev, packages/distortion-waves/src/model.ts), as the web kit
// carries it (glass-wave-model.ts). Its style (the numbers) is worked out in JS, in src/glass-wave-model.ts.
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

/** The wave's numbers. Lengths are in its own points, times in seconds. */
internal class WaveStyle(map: Map<String, Any?>) {
  private val values = map
  private fun n(key: String, fallback: Double = 0.0) = (values[key] as? Number)?.toDouble() ?: fallback

  val ring = values["type"] == "center"
  val sideways = values["type"] == "horizontal"
  val anticipation = n("anticipation")
  val travel = n("travel", 1.0)
  val launchGap = n("launchGap")
  val linger = n("linger")
  val rimFade = n("rimFade")
  val ease = doubleArrayOf(n("easeX1", 0.22), n("easeY1", 1.0), n("easeX2", 0.36), n("easeY2", 1.0))
  val pull = n("pull")
  val inhale = n("inhale")
  val gatherGlow = n("gatherGlow")
  val gatherDots = n("gatherDots")
  val amplitude = n("amplitude")
  val lensWidth = n("lensWidth", 1.0)
  val aberration = n("aberration")
  val swell = n("swell")
  val blur = n("blur")
  val blurAhead = n("blurAhead", 1.0)
  val blurBehind = n("blurBehind", 1.0)
  val lead = n("lead", 1.0)
  val tail = n("tail", 1.0)
  val strength = n("strength")
  val rimWidth = n("rimWidth", 1.0)
  val rimUnevenness = n("rimUnevenness")
  val rimStrength = n("rimStrength")
  val rimSoftness = n("rimSoftness", 1.0)
  val rimPulse = n("rimPulse")
  val hairlineWidth = n("hairlineWidth")
  val hairlineOpacity = n("hairlineOpacity")
  val hairlineWhite = n("hairlineWhite")
  val hairlineLinger = n("hairlineLinger")
  val hairlineFade = n("hairlineFade", 1.0)
  val orientation = n("orientation")
  val particleCount = n("particleCount")
  val particleSize = n("particleSize")
  val particleReach = n("particleReach")
  val particleFlight = n("particleFlight")
  val particleGap = n("particleGap")
  val particleLife = n("particleLife")
  val particleSpread = n("particleSpread")

  /** Seconds for the whole of it, by when the swell has settled, the edges have cleared and the last dot has faded. */
  val duration = anticipation + max(max(travel * 0.6, linger + rimFade), max(linger + hairlineLinger + hairlineFade, particleLife))

  val frontEasing = bezierEase(ease[0].coerceIn(0.0, 1.0), ease[1], ease[2].coerceIn(0.0, 1.0), ease[3])
}

/** CSS cubic-bezier(), solved by halving. */
internal fun bezierEase(x1: Double, y1: Double, x2: Double, y2: Double): (Double) -> Double {
  fun b(s: Double, a: Double, c: Double): Double {
    val r = 1 - s
    return 3 * r * r * s * a + 3 * r * s * s * c + s * s * s
  }
  return { x ->
    if (x <= 0) 0.0
    else if (x >= 1) 1.0
    else {
      var lo = 0.0
      var hi = 1.0
      repeat(24) {
        val s = (lo + hi) / 2
        if (b(s, x1, x2) < x) lo = s else hi = s
      }
      b((lo + hi) / 2, y1, y2)
    }
  }
}

private val RIM_EASING = bezierEase(0.42, 0.0, 0.58, 1.0)

private fun step(a: Double, b: Double, x: Double): Double {
  val t = ((x - a) / (b - a)).coerceIn(0.0, 1.0)
  return t * t * (3 - 2 * t)
}

internal class WaveSource(val x: Double, val y: Double, val w: Double, val h: Double)

internal class Front {
  var ox = 0.0
  var oy = 0.0
  var tilt = 0.0
  var spine = 0.0
  var radius = 0.0
  var moved = 0.0
  var squash = 1.0
  var time = 0.0
  var energy = 0.0
  var swell = 0.0
  var gravity = 0.0
  var glow = 0.0
  var clearRadius = 0.0
  var hairClearRadius = 0.0
  var rim = 0.0
  var sparkle = 0.0
  var flying = 0.0
  var launched = false
  var hasCleared = false
  var hold = 0.0

  companion object {
    const val COVER_ZONE = 60.0
    private const val ARC_SQUASH = 1.4
    private const val RELEASE = 0.22
    private const val GATHERED_GLOW = 0.5
    private const val OVERSHOOT = 100.0
    private const val SETTLE_START = 0.2
    private const val SETTLE_END = 0.55
  }

  /** Where the wave is at `progress`, 0–1 of its duration. (A page that turns has no press to lean towards: the package's `focus` is not here.) */
  fun at(progress: Double, source: WaveSource, width: Double, height: Double, style: WaveStyle) {
    val t = progress.coerceIn(0.0, 1.0) * style.duration
    val sinceLaunch = t - style.anticipation
    val gathered = step(0.0, max(style.anticipation, 0.001), t)
    val x = (sinceLaunch / style.travel).coerceIn(0.0, 1.0)
    moved = style.frontEasing(x)
    val fullSquash = if (style.ring) 1.0 else ARC_SQUASH
    val midX = source.x + source.w / 2
    val midY = source.y + source.h / 2
    val startRadius = min(source.w, source.h) / 2
    val length = if (style.sideways) source.h else source.w
    val startSpine = if (style.ring) 0.0 else max(0.0, length / 2 - startRadius)
    val turned = if (style.sideways) PI / 2 else 0.0
    val opening = step(0.0, 0.45, moved)
    val cs = cos(turned)
    val sn = sin(turned)
    var reach = 0.0
    for (i in 0 until 4) {
      val dx = (if (i and 1 != 0) width else 0.0) - midX
      val dy = (if (i and 2 != 0) height else 0.0) - midY
      reach = max(reach, hypot((cs * dx + sn * dy) * fullSquash, -sn * dx + cs * dy))
    }
    val crossed = reach + (style.swell + COVER_ZONE) * fullSquash
    val settling = 1 - step(SETTLE_START, SETTLE_END, x)
    val launchRadius = startRadius + max(style.launchGap, 0.0)
    radius = if (sinceLaunch < 0) launchRadius + style.inhale * (1 - gathered) else launchRadius + (crossed + OVERSHOOT - launchRadius) * moved
    val gatheredGlow = min(GATHERED_GLOW * max(style.gatherGlow, 0.0), 1.0)
    val clearStart = startRadius - style.rimSoftness
    val clearEnd = reach + (style.rimSoftness + style.swell) * fullSquash
    ox = midX
    oy = midY
    tilt = turned
    spine = startSpine * (1 - opening)
    squash = 1 + (fullSquash - 1) * step(0.0, 0.5, moved)
    time = t
    energy = step(0.0, 0.05, x) * settling
    swell = style.swell * step(0.0, 0.3, moved)
    gravity = style.pull * gathered * (1 - step(0.0, RELEASE, sinceLaunch))
    glow = if (sinceLaunch < 0) gatheredGlow * gathered else (gatheredGlow + (1 - gatheredGlow) * step(0.0, 0.07, x)) * settling
    clearRadius = clearStart + (clearEnd - clearStart) * RIM_EASING((sinceLaunch - style.linger) / max(style.rimFade, 0.01))
    hairClearRadius = clearStart + (clearEnd - clearStart) * RIM_EASING((sinceLaunch - style.linger - style.hairlineLinger) / max(style.hairlineFade, 0.01))
    rim = style.rimStrength * step(0.0, 0.1, x) * (1 - step(0.9, 1.0, t / style.duration))
    sparkle = step(0.0, max(style.anticipation, 0.001) * 0.35, t)
    flying = max(sinceLaunch, 0.0)
    // (A turn's wave has no anticipation: it is on its way from its first frame.)
    launched = sinceLaunch >= 0
    hasCleared = radius > crossed
    hold = if (style.ring) startRadius else 0.0
  }
}

/** The lumps on the edges: centre, length and depth of each, worked out once a frame. */
internal const val LUMPS = 7

private fun lumpHash(i: Int, a: Double, b: Double): Double {
  val v = sin(i * a + b) * 43758.5453
  return v - floor(v)
}

internal fun rimLumps(time: Double, width: Double, height: Double, pulse: Double, out: FloatArray) {
  // (The screen's own corners are cut by the screen: the wave's area is square here, as on the web.)
  val perimeter = 4 * (width / 2 + height / 2)
  for (i in 0 until LUMPS) {
    val a = lumpHash(i, 12.9898, 1.3)
    val b = lumpHash(i, 78.233, 4.1)
    val c = lumpHash(i, 39.425, 2.7)
    val breath = (0.25 + 0.3 * pulse) * sin(time * (1.1 + 1.2 * a) * (1 + pulse) + i * 2.4)
    out[i * 3] = ((perimeter * (i + 0.35 * a)) / LUMPS + time * (-22 + 44 * b) * (1 + 2 * pulse)).toFloat()
    out[i * 3 + 1] = ((perimeter / LUMPS) * (0.2 + 0.25 * c)).toFloat()
    out[i * 3 + 2] = ((0.2 + 2.6 * b) * (1 + breath)).toFloat()
  }
}

private const val FAN = 0.22
private const val BOW = 0.3

private fun particleHash(i: Int, n: Int, salt: Int): Double {
  val v = sin(i * 12.9898 + n * 78.233 + salt * 37.719) * 43758.5453
  return v - floor(v)
}

internal class Particle(private val index: Int, style: WaveStyle) {
  private fun scatter(step: Double) = (index * step) % 1
  private val small = scatter(0.5497004779)
  private val column = (scatter(0.7548776662) * 2 - 1) * 0.92
  private val heading = scatter(0.7548776662) * 2 * PI
  private val pace = 0.35 + 0.72 * sqrt(scatter(0.8191725134))
  private val drift = 15 + 50 * scatter(0.6710436067)
  private val sway = 3 + 11 * scatter(0.4142135624)
  private val swayRate = 2.5 + 3.5 * scatter(0.7320508076)
  private val twinkleRate = 8 + 12 * scatter(0.2360679775)
  private val phase = scatter(0.6180339887) * 2 * PI
  private val life = style.particleLife * (0.4 + 0.6 * scatter(0.6457513111))
  val size = style.particleSize * (0.55 + 0.45 * small * small)
  private val brightness = 0.3 + 0.7 * scatter(0.6055512755)
  private val hop = 0.16 + 0.14 * scatter(0.1231056256)
  private val hopOffset = scatter(0.472135955)

  var x = 0.0
  var y = 0.0
  var a = 0.0

  /** Its place and opacity at this point of the wave. */
  fun at(front: Front, source: WaveSource, style: WaveStyle) {
    val twinkle = 0.5 + 0.5 * sin(front.time * twinkleRate + phase)
    val glint = brightness * (0.7 + 0.3 * twinkle)
    val spread = style.particleSpread.coerceIn(0.0, 1.0)
    val midX = source.x + source.w / 2
    val midY = source.y + source.h / 2
    if (!front.launched) {
      val hops = front.time / hop + hopOffset
      val count = floor(hops).toInt()
      val along = hops - count
      val hopping = step(0.0, 0.25, along) * (1 - step(0.55, 1.0, along))
      val ending = 1 - step(style.anticipation * 0.75, style.anticipation, front.time)
      a = front.sparkle * hopping * ending * glint * style.gatherDots
      if (style.ring) {
        val angle = particleHash(index, count, 1) * 2 * PI
        val nearest = min(source.w, source.h) / 2 + style.particleGap + style.particleFlight
        val away = nearest + max(style.particleReach - nearest, 0.0) * particleHash(index, count, 2)
        val d = away - style.particleFlight * along * along
        x = midX + cos(angle) * d
        y = midY + sin(angle) * d
        return
      }
      val half = (if (style.sideways) source.h else source.w) / 2
      val face = (if (style.sideways) source.w else source.h) / 2
      val across = (particleHash(index, count, 1) * 2 - 1) * (half + 24)
      val nearest = style.particleGap + style.particleFlight
      val away = nearest + max(style.particleReach - nearest, 0.0) * particleHash(index, count, 2)
      val corner = min(source.w, source.h) / 2
      val far = face + away
      val landing = min(max(across, -half + corner), half - corner)
      val startX = if (style.sideways) midX + far else midX + across
      val startY = if (style.sideways) midY + across else midY - far
      val dx = (if (style.sideways) midX + face else midX + landing) - startX
      val dy = (if (style.sideways) midY + landing else midY - face) - startY
      val len = max(hypot(dx, dy), 1.0)
      val travelled = style.particleFlight * along * along
      x = startX + (dx / len) * travelled
      y = startY + (dy / len) * travelled
      return
    }
    a = (1 - step(life * 0.55, life, front.flying)) * glint
    val swaying = sway * sin(swayRate * front.flying + phase) * min(front.flying / 0.25, 1.0)
    if (style.ring) {
      val edge = min(source.w, source.h) / 2
      val d = edge + ((front.radius - edge) * pace + drift * front.flying) * spread
      val dx = cos(heading)
      val dy = sin(heading)
      x = front.ox + dx * d - dy * swaying
      y = front.oy + dy * d + dx * swaying
      return
    }
    val start = min(source.w, source.h) / 2
    val widening = 1 + FAN * front.moved * pace * spread
    val xx = ((column * (if (style.sideways) source.h else source.w)) / 2) * widening + swaying
    val h = (start + (front.radius - start) * pace * spread) * (1 - BOW * column * column) + drift * front.flying * spread
    val cs = cos(front.tilt)
    val sn = sin(front.tilt)
    x = front.ox + cs * xx + sn * h
    y = front.oy + sn * xx - cs * h
  }

  companion object {
    fun make(style: WaveStyle) = Array(round(abs(style.particleCount)).toInt().coerceAtMost(400)) { Particle(it + 1, style) }
  }
}
