package expo.modules.liquidglass

import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sign
import kotlin.math.sin
import kotlin.math.sqrt

/** A damped spring's place and speed. Ported from Liquid Glass UI's engine (MIT). */
internal class Spring(var x: Float = 0f, var v: Float = 0f) {
  fun set(value: Float) {
    x = value
    v = 0f
  }

  fun step(target: Float, spring: FloatArray, dt: Float) = step(target, spring[0], spring[1], dt)

  /** Steps towards `target` (omega = speed, zeta = damping ratio; 1 = critical). True while it still moves. */
  fun step(target: Float, omega: Float, zeta: Float, dt: Float): Boolean {
    val d = x - target
    if (zeta > 0.9995f) {
      val b = v + omega * d
      val e = exp(-omega * dt)
      x = target + (d + b * dt) * e
      v = (v - omega * b * dt) * e
    } else {
      val wd = omega * sqrt(1f - zeta * zeta)
      val b = (v + zeta * omega * d) / wd
      val e = exp(-zeta * omega * dt)
      val c = cos(wd * dt)
      val s = sin(wd * dt)
      val nx = (d * c + b * s) * e
      x = target + nx
      v = e * wd * (b * c - d * s) - zeta * omega * nx
    }
    val settled = abs(x - target) < 5e-4f * max(1f, abs(target)) && abs(v) < 0.005f
    if (settled) {
      x = target
      v = 0f
    }
    return !settled
  }
}

/** Every spring the kit uses (engine.ts SPRINGS): omega, zeta. */
internal object Springs {
  val press = floatArrayOf(16f, 0.6f)
  val hoverX = floatArrayOf(17f, 0.42f)
  val hoverY = floatArrayOf(12f, 0.34f)
  val dropletOut = floatArrayOf(5f, 0.72f)
  val dropletIn = floatArrayOf(13f, 0.7f)
  val budBody = floatArrayOf(9f, 0.6f)
  val budOut = floatArrayOf(10.8f, 0.75f)
  val budIn = floatArrayOf(31.46f, 1f)
  val slide = floatArrayOf(14f, 0.75f)
  val drag = floatArrayOf(40f, 0.999f)
}

/** The size of the hover/press response, and the pulse (glass-layer.tsx). */
internal object Swell {
  const val PRESS_SCALE = 1.08f
  const val HOVER_SCALE = 1.04f
  const val HOVER_GROW = 0.08f
  const val MAX_GROW_PX = 6f
  const val DROPLET_GAP = 0.25f
  const val PULSE = 0.16f
  const val NOD_AT = 0.15f
  const val KICK_X = 24f
  const val KICK_Y = 20f
  const val BEND_AMOUNT = 0.5f
  const val BEND_IN = 30f
  const val BEND_OUT = 5f
  const val BEND_EVEN = 4f
  const val BEND_BACK = 12f
}

/** A row of droplets let out of a body's end as one chain (engine.ts BUD). */
internal object Bud {
  const val WAIT = 0.117f
  const val LEAD = 0.05f
  const val STAGGER = 0.02f
  const val FROM = 0.5f
  const val SEED = 0.35f
  const val GROWN = 0.55f
  const val GROWN_STEP = 0.05f
  const val OVERSHOOT = 0.06f
  const val SOFTNESS = 0.26f
}

/** The light every glass takes under a press (engine.ts LIGHT). */
internal object Light {
  const val STRENGTH = 0.3f
  const val STRENGTH_DARK = 0.16f
  const val SIZE = 0.9f
  const val SIZE_MIN = 36f
  const val SIZE_MAX = 180f
  const val RISE = 0.24f
  const val RISE_BOUNCE = 0.2f
  const val FADE = 0.42f
}

/** A press lets light into the glass where it lands (engine.ts GLOW, GLOW_SMALL, GLOW_BRIEF). */
internal class GlowTune(
  val amount: Float, val stack: Float, val select: Float, val selectReach: Float, val selectSpread: Float,
  val reach: Float, val spread: Float, val hold: Float, val riseSpeed: Float, val fadeSpeed: Float, val spreadSpeed: Float, val halo: Float,
)

internal object Glow {
  private val wide = GlowTune(3.55f, 3f, 0.45f, 1.6f, 1.2f, 1.65f, 3f, 0.2f, 60f, 5.5f, 5f, 0.35f)
  private val small = GlowTune(3.55f, 3f, 0.45f, 1.6f, 1.2f, 0.7f, 0.7f, 0.2f, 24f, 5.5f, 5f, 0.35f)

  /** The values for glass this small (0 = wide, 1 = a single icon), `brief` for a light that comes by itself. */
  fun tune(smallness: Float, brief: Boolean): GlowTune {
    val t = clamp01(smallness)
    val m = GlowTune(
      lerp(wide.amount, small.amount, t), lerp(wide.stack, small.stack, t), wide.select, wide.selectReach, wide.selectSpread,
      lerp(wide.reach, small.reach, t), lerp(wide.spread, small.spread, t), wide.hold, lerp(wide.riseSpeed, small.riseSpeed, t), wide.fadeSpeed, wide.spreadSpeed, wide.halo,
    )
    return if (!brief) m else GlowTune(m.amount, m.stack, m.select, m.selectReach, m.selectSpread, m.reach, m.spread, 0.05f, 90f, 11f, 10f, m.halo)
  }
}

/** What the rim mirrors of the page around the glass (engine.ts MIRROR). */
internal object Mirror {
  const val LINE = 1f
  const val BAND = 0.7f
  const val DEPTH = 0.58f
  const val FALL = 1f
  const val SOFT = 1f
  const val GAIN = 1.8f
  const val DIM = 0.65f
  const val UNDER = 0.08f
  const val UNDER_FULL = 0.24f
  const val REACH = 0.55f
  const val REACH_MIN = 24f
  const val REACH_MAX = 96f
  const val NEAR = 0.25f
  const val MID = 0.35f
  const val FAR = 0.4f
  const val BOUNCE = 0.6f
  const val TINT = 1f
  /** A picture of the surroundings is taken this often at most (ms). */
  const val EVERY = 400L
}

/** Glass that a held pointer pulls after itself (engine.ts PULL). */
internal object Pull {
  const val SMALL_UNTIL = 72f
  const val SMALL_REACH = 4f
  const val SMALL_REACH_PER_PX = 0.15f
  const val REACH = 3f
  const val REACH_PER_PX = 0.04f
  const val REACH_MAX = 10f
  const val RESISTANCE = 0.55f
  const val FOLLOW = 0.18f
  const val FOLLOW_PER_PX = 5e-4f
  const val RELEASE = 0.5f
  const val RELEASE_BOUNCE = 0.42f
  const val STRETCH = 0.5f
  const val STRETCH_PER_SPEED = 7e-5f
  const val STRETCH_PER_DRIFT = 5e-5f
  const val SMALL_STRETCH_MAX = 0.2f
  const val STRETCH_MAX = 0.12f
  const val DRIFT_IN = 12f
  const val DRIFT_OUT = 10f
}

/** Buttons that come near each other melt into one body (engine.ts COHESION). */
internal object Cohesion {
  const val REACH = 1.2f
  const val REACH_MIN = 2f
  const val REACH_MAX = 6f
  const val LIGHT = 0.07f
  const val LIGHT_FADE = 1f

  /** The bridge's softness between glass of this height (CSS px) and glass as tall or taller. */
  fun softness(height: Float) = min(max(REACH * height, REACH_MIN), max(REACH_MIN, REACH_MAX))
}

/** The travelling lens of a segmented control (glass-lens.tsx). */
internal object Travel {
  const val OPTION_UNITS = 80f
  const val OPTICS = (OPTION_UNITS * 1.35f) / 120f
  const val W = 0.12f
  const val H = 0.35f
}

internal fun rubberBand(offset: Float, limit: Float, resistance: Float = Pull.RESISTANCE): Float {
  if (limit <= 0f) return 0f
  return sign(offset) * limit * (1f - 1f / ((abs(offset) * resistance) / limit + 1f))
}

internal fun lerp(a: Float, b: Float, t: Float) = a + (b - a) * t
internal fun clamp01(v: Float) = max(0f, min(1f, v))
internal fun clampTo(v: Float, a: Float, b: Float) = max(a, min(b, v))
internal fun smooth(a: Float, b: Float, v: Float): Float {
  val t = clamp01((v - a) / (b - a))
  return t * t * (3f - 2f * t)
}
