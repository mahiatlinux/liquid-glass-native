package expo.modules.liquidglass

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Choreographer
import android.view.MotionEvent
import android.view.PixelCopy
import androidx.annotation.RequiresApi
import com.facebook.react.uimanager.PointerEvents
import com.facebook.react.uimanager.ReactPointerEventsView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sqrt

private fun Map<String, Any?>.num(key: String, fallback: Float = 0f) = (this[key] as? Number)?.toFloat() ?: fallback

@Suppress("UNCHECKED_CAST")
private fun Map<String, Any?>.map(key: String) = this[key] as? Map<String, Any?> ?: emptyMap()

private fun Map<String, Any?>.floats(key: String): FloatArray? = (this[key] as? List<*>)?.let { l -> FloatArray(l.size) { (l[it] as? Number)?.toFloat() ?: 0f } }

private fun ease(t: Float): Float = t * t * (3 - 2 * t)
/** A blow: fastest as it starts, slowing as it lands. */
private fun land(t: Float): Float = 1 - (1 - t).pow(3)

/**
 * What moves the whole page (the native half of src/glass-gather.ts and src/glass-sweep.ts): the
 * page leans in towards a point and a ripple runs out of it, and it turns into another page behind
 * a wave of colour.
 *
 * It lies over the page (a GlassBackdropView, GlassRoot's) and takes no touch. The lean and the
 * wave's lens are effects on the page's own view, so what they bend is live. For a turn the page
 * as it was is pictured once; this view draws that picture ahead of the wave, with the wave's
 * colour, and behind the front the new page itself shows, live and pressable.
 *
 * All of it runs on the UI thread's frames: JS says when the work is done and when the new page
 * is there, and a JS thread that is busy putting that page up does not hold the wave back.
 */
@SuppressLint("ViewConstructor")
class GlassPageView(context: Context, appContext: AppContext) : ExpoView(context, appContext), Choreographer.FrameCallback, ReactPointerEventsView {
  private val density = resources.displayMetrics.density
  private val capable = Build.VERSION.SDK_INT >= 33

  override val pointerEvents: PointerEvents
    get() = PointerEvents.NONE

  init {
    setWillNotDraw(false)
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {}

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  // ================================================================== the page

  private var pageTag: Int? = null
  private var page: GlassBackdropView? = null

  fun setPageTag(tag: Int?) {
    if (tag == pageTag) return
    clearPage()
    pageTag = tag
    page = null
  }

  private fun pageOf(): GlassBackdropView? {
    page?.let { if (it.isAttachedToWindow) return it }
    page = pageTag?.let {
      try {
        appContext.findView<GlassBackdropView>(it)
      } catch (_: Throwable) {
        null
      }
    }
    return page
  }

  private fun clearPage() {
    if (Build.VERSION.SDK_INT >= 31) page?.setRenderEffect(null)
  }

  // ================================================================== the lean

  /** A field of the page that leans: where, how far it reaches and how hard it moves. dp, from this view's corner. */
  private class Field(map: Map<String, Any?>, left: Float, top: Float) {
    val x = map.num("x") - left
    val y = map.num("y") - top
    val span = max(120f, map.num("span", 420f))
    val reach = span * map.num("reach", 1.15f)
    val scale = (span / 600f).coerceIn(0.25f, 1f)
    val width = 0.5f * reach / sqrt(map.num("tight", 28f))
    val pull = map.num("pull", 0.16f)
    val falloff = map.num("falloff", 0.45f)
    val haze = map.num("haze", 16f)
    val crest = map.num("crest", 22f)
    val trough = map.num("trough", 8f)
    val wake = map.num("wake", 14f)
    val split = map.num("split", 2f)
    val above = map.num("above").let { if (it > 0) it - top else -1f }
    val sink = map.num("sink")
    /** Centre, half size and corner of what is left as it is. */
    val keep = map.floats("keep")?.takeIf { it.size >= 5 && it[2] > 0 }?.let { floatArrayOf(it[0] + it[2] / 2 - left, it[1] + it[3] / 2 - top, it[2] / 2, it[3] / 2, min(it[4], min(it[2], it[3]) / 2)) }
    // A gather's own times, ms.
    val comes = map.num("in", 360f)
    val release = map.num("release", 220f)
    val run = map.num("run", 1100f)
    val ramp = map.num("ramp", 140f)
    val ringIn = map.num("ringIn", 120f)
    val peek = map.num("peek", 0.08f)
  }

  private enum class Phase { REST, LEANED, GATHER, WAITING, SNAP, HELD, RUN }

  private var phase = Phase.REST
  private var field: Field? = null
  private var gather = 0f
  private var haze = 0f
  /** The ripple: where its crest is (a share of the field) and how strong. */
  private var along = 0f
  private var ring = 0f
  private var began = 0L
  private var gatherFrom = 0f
  private var hazeFrom = 0f
  private var gatherTop = 1f

  private val leanSharp: RuntimeShader? by lazy { if (Build.VERSION.SDK_INT >= 33) compile(LEAN_AGSL) else null }
  private val leanSoft: RuntimeShader? by lazy { if (Build.VERSION.SDK_INT >= 33) compile(LEAN_AGSL) else null }
  private val waveSharp: RuntimeShader? by lazy { if (Build.VERSION.SDK_INT >= 33) compile(WAVE_PAGE_AGSL) else null }
  private val waveSoft: RuntimeShader? by lazy { if (Build.VERSION.SDK_INT >= 33) compile(WAVE_PAGE_AGSL) else null }
  private val waveTop: RuntimeShader? by lazy { if (Build.VERSION.SDK_INT >= 33) compile(WAVE_TOP_AGSL) else null }
  private val bandTop: RuntimeShader? by lazy { if (Build.VERSION.SDK_INT >= 33) compile(BAND_TOP_AGSL) else null }

  @RequiresApi(33)
  private fun compile(source: String): RuntimeShader? = try {
    RuntimeShader(source)
  } catch (error: Throwable) {
    Log.e("LiquidGlass", "a page shader failed to compile", error)
    null
  }

  private fun fieldOf(map: Map<String, Any?>): Field {
    val at = IntArray(2)
    getLocationInWindow(at)
    return Field(map, at[0] / density, at[1] / density)
  }

  /** Sets up a lean JS drives (`lean`), or lets a gather run (`play`): in, let go, and the ripple out. False: nothing can move here. */
  fun setField(map: Map<String, Any?>?): Boolean {
    if (map == null) {
      if (phase == Phase.LEANED || phase == Phase.GATHER) rest()
      return true
    }
    if (!capable || pageOf() == null || width == 0 || turning()) return false
    field = fieldOf(map)
    gatherFrom = gather
    hazeFrom = haze
    ring = 0f
    if (map["play"] == true) {
      phase = Phase.GATHER
      began = SystemClock.uptimeMillis()
      gatherTop = 1f
      frame()
    } else {
      phase = Phase.LEANED
    }
    return true
  }

  /** A frame of a lean JS drives. `gather` 1 is as far as a gather takes the page, 2 the furthest. */
  fun lean(toGather: Float, toHaze: Float, toAlong: Float, toRing: Float) {
    if (phase != Phase.LEANED) return
    gather = toGather.coerceIn(0f, 2f)
    haze = toHaze.coerceIn(0f, 1f)
    along = toAlong.coerceIn(0f, 1f)
    ring = toRing.coerceIn(0f, 2f)
    applyLean()
  }

  private fun turning() = phase == Phase.WAITING || phase == Phase.SNAP || phase == Phase.HELD || phase == Phase.RUN

  private fun rest() {
    phase = Phase.REST
    gather = 0f
    haze = 0f
    along = 0f
    ring = 0f
    field = null
    turn = null
    dropOld()
    clearPage()
    invalidate()
  }

  @RequiresApi(33)
  private fun leanUniforms(shader: RuntimeShader, f: Field) {
    shader.setFloatUniform("uDpr", density)
    shader.setFloatUniform("uO", f.x, f.y)
    shader.setFloatUniform("uSpan", f.span)
    shader.setFloatUniform("uReach", f.reach)
    shader.setFloatUniform("uScale", f.scale)
    shader.setFloatUniform("uWidth", f.width)
    shader.setFloatUniform("uLean", f.pull, f.falloff)
    shader.setFloatUniform("uWave", f.haze, f.crest, f.trough, f.wake)
  }

  /** Puts the lean on the page as it is now. */
  private fun applyLean() {
    if (Build.VERSION.SDK_INT < 33) return
    val page = pageOf() ?: return
    val f = field
    // What the page is moved and softened by at most: under a fifth of a dp nothing shows, and nothing is drawn for it.
    val most = if (f == null) 0f else gather * f.pull * f.falloff * f.span / Math.E.toFloat() + haze * f.haze * f.scale * exp(-96f / (f.falloff * f.span)) + ring * f.crest * f.scale
    if (f == null || most < 0.19f) {
      page.setRenderEffect(null)
      return
    }
    val sharp = leanSharp ?: return
    val softest = max(haze * f.haze, ring * f.wake) * f.scale
    fun set(shader: RuntimeShader, soft: Boolean) {
      leanUniforms(shader, f)
      shader.setFloatUniform("uSize", page.width.toFloat(), page.height.toFloat())
      shader.setFloatUniform("uSoft", if (soft) 1f else 0f)
      shader.setFloatUniform("uMost", max(softest, 0.01f))
      shader.setFloatUniform("uGather", gather)
      shader.setFloatUniform("uHaze", haze)
      shader.setFloatUniform("uFront", along * f.reach)
      shader.setFloatUniform("uRing", ring)
      shader.setFloatUniform("uSplit", f.split)
      shader.setFloatUniform("uAbove", f.above)
      val k = f.keep
      shader.setFloatUniform("uKeep", k?.get(0) ?: 0f, k?.get(1) ?: 0f, k?.get(2) ?: 0f, k?.get(3) ?: 0f)
      shader.setFloatUniform("uKeepR", k?.get(4) ?: 0f)
      shader.setFloatUniform("uSink", f.sink * f.pull * max(0f, gather - gatherFrom))
    }
    set(sharp, false)
    var effect = RenderEffect.createRuntimeShaderEffect(sharp, "content")
    val soft = if (softest > 0.4f) leanSoft else null
    if (soft != null) {
      set(soft, true)
      // (The web reads a disc this wide: a blur of half its radius.)
      effect = layered(effect, soft, softest * 0.5f * density)
    }
    page.setRenderEffect(effect)
  }

  /** The page blurred by `sigma` px and shown through `soft`, over the page drawn sharp. */
  @RequiresApi(33)
  private fun layered(sharp: RenderEffect, soft: RuntimeShader, sigma: Float): RenderEffect {
    val radius = max(0.5f, (sigma - 0.5f) / 0.57735f)
    val blurred = RenderEffect.createChainEffect(RenderEffect.createRuntimeShaderEffect(soft, "content"), RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP))
    return RenderEffect.createBlendModeEffect(sharp, blurred, BlendMode.SRC_OVER)
  }

  // ================================================================== the turn

  /** One turn of the page (SWEEP's numbers, and the wave or the band worked out for this screen in glass-sweep.ts). */
  private inner class Turn(map: Map<String, Any?>) {
    val gatherMs = map.num("gather", 1500f)
    val beat = map.num("beat")
    val hold = map.num("hold", 1.35f)
    val strike = map.num("strike", 1.8f)
    val snap = map.num("snap", 700f)
    val letGo = map.num("letGo", 240f)
    val waves = map["look"] != "band"
    /** What a ring comes out from under: box and corner, dp in the window. */
    val under = map.floats("under")?.takeIf { it.size >= 5 && it[2] > 0 }

    // The wave.
    val wave = map.map("wave")
    val k = wave.num("k", 1f)
    val flipX = wave.num("flipX")
    val flipY = wave.num("flipY")
    val style = WaveStyle(wave.map("style"))
    val source = (wave.floats("source") ?: FloatArray(4)).let { WaveSource(it[0].toDouble(), it[1].toDouble(), it[2].toDouble(), it[3].toDouble()) }
    val palette = FloatArray(27).also { p -> wave.floats("palette")?.copyInto(p, 0, 0, min(27, wave.floats("palette")!!.size)) }
    val colours = wave.num("colours", 1f)
    val ahead = wave.floats("ahead") ?: FloatArray(3)
    val behind = wave.floats("behind") ?: FloatArray(3)
    val front = Front()
    val particles = if (waves) Particle.make(style) else emptyArray()
    val lumps = FloatArray(LUMPS * 3)
    val numbers = FloatArray(19)

    // The band.
    val band = map.map("band")
    val whole = hold >= strike

    var readyAt = 0L
    var snapFrom = 0f
    var runAt = 0L
    var breakFrom = 1f
    var rampFrom = 1f
    /** How far in the page was when it was pictured. */
    var taken = 0f
    /** Both pages are in the wave: the old one ahead of the front, the new one behind it. */
    var two = false
    var progress = 0f
    var strength = 0f
    val born = SystemClock.uptimeMillis()
    var struck: ((Boolean) -> Unit)? = null
    var done: (() -> Unit)? = null
  }

  private var turn: Turn? = null
  private var old: Bitmap? = null
  private var old0: BitmapShader? = null
  private var old1: BitmapShader? = null
  private var old2: BitmapShader? = null
  private val blank by lazy { BitmapShader(Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888), Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) }

  /** The page begins to lean in for a turn, and goes on for as long as the work takes. False: nothing plays. */
  fun startTurn(map: Map<String, Any?>): Boolean {
    if (!capable || pageOf() == null || width == 0 || turning()) return false
    val t = Turn(map)
    if ((if (t.waves) waveTop else bandTop) == null) return false
    if (phase == Phase.REST) {
      gather = 0f
      haze = 0f
    }
    field = fieldOf(map.map("field"))
    gatherFrom = gather
    hazeFrom = haze
    ring = 0f
    turn = t
    began = SystemClock.uptimeMillis()
    phase = Phase.WAITING
    frame()
    return true
  }

  /** The work is done: the blow. `then` is told once it has landed and the page is pictured (false: it could not be, and nothing stands in front of the page). */
  fun strike(then: (Boolean) -> Unit) {
    val t = turn
    if (t == null || phase != Phase.WAITING) return then(false)
    t.struck = then
    t.readyAt = SystemClock.uptimeMillis()
    t.snapFrom = gather
    phase = Phase.SNAP
  }

  /** The new page is there: the wave leaves. `keepOld` false: the old page's picture is put down first, and the wave crosses the page that is there. */
  fun go(keepOld: Boolean, then: () -> Unit) {
    val t = turn
    if (t == null || phase != Phase.HELD) return then()
    t.done = then
    if (!keepOld) dropOld()
    t.two = old != null
    t.runAt = SystemClock.uptimeMillis()
    t.breakFrom = gather
    t.rampFrom = t.strength
    phase = Phase.RUN
    frame()
  }

  /** The turn is over at once, wherever it was. */
  fun endTurn() {
    if (!turning()) return
    val t = turn
    rest()
    t?.struck?.invoke(false)
    t?.done?.invoke()
  }

  private fun dropOld() {
    turn?.two = false
    old0 = null
    old1 = null
    old2 = null
    // (Not recycled here: the last frame drawn may still hold it.)
    old = null
  }

  /** The page as it is on the screen now, with its near and far blurred copies, taken off the UI thread. */
  @RequiresApi(33)
  private fun picture(t: Turn) {
    val window = appContext.currentActivity?.window
    val at = IntArray(2)
    getLocationInWindow(at)
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    fun held(ok: Boolean) {
      if (turn !== t || phase != Phase.HELD) return
      if (ok) {
        t.two = true
        t.taken = gather
        // From here on the picture is what is seen; the page under it lies flat.
        clearPage()
      }
      invalidate()
      t.struck?.invoke(ok)
      t.struck = null
    }
    if (window == null) return held(false)
    try {
      PixelCopy.request(window, Rect(at[0], at[1], at[0] + width, at[1] + height), bitmap, { result ->
        val ok = result == PixelCopy.SUCCESS
        val shaders = if (ok) {
          val px = (if (t.waves) t.k else 1f) * density
          listOf(shaderOf(bitmap, 1f, 1f)) + if (t.waves) listOf(blurred(bitmap, NEAR * px), blurred(bitmap, max(t.style.blur.toFloat(), NEAR) * px)) else emptyList()
        } else emptyList()
        main.post {
          if (ok && turn === t) {
            old = bitmap
            old0 = shaders[0]
            old1 = shaders.getOrNull(1)
            old2 = shaders.getOrNull(2)
          }
          held(ok)
        }
      }, Handler(worker.looper))
    } catch (error: Throwable) {
      Log.w("LiquidGlass", "the page could not be pictured", error)
      held(false)
    }
  }

  @RequiresApi(33)
  private fun shaderOf(bitmap: Bitmap, sx: Float, sy: Float) = BitmapShader(bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
    filterMode = BitmapShader.FILTER_MODE_LINEAR
    if (sx != 1f || sy != 1f) setLocalMatrix(Matrix().apply { setScale(sx, sy) })
  }

  /** A copy of the picture blurred by `sigma` px: made small first, so that the kernel stays short. */
  @RequiresApi(33)
  private fun blurred(bitmap: Bitmap, sigma: Float): BitmapShader {
    var small = bitmap
    var factor = 1f
    while (sigma / factor > 4f && small.width > 8 && small.height > 8) {
      small = Bitmap.createScaledBitmap(small, max(1, small.width / 2), max(1, small.height / 2), true)
      factor *= 2
    }
    val w = small.width
    val h = small.height
    val s = max(sigma / factor, 0.3f)
    val r = min(24, (s * 2.6f).roundToInt().coerceAtLeast(1))
    val kernel = FloatArray(2 * r + 1) { val d = (it - r) / s; exp(-0.5f * d * d) }
    val sum = kernel.sum()
    for (i in kernel.indices) kernel[i] /= sum
    var from = IntArray(w * h)
    small.getPixels(from, 0, w, 0, 0, w, h)
    var to = IntArray(w * h)
    for (pass in 0..1) {
      val length = if (pass == 0) w else h
      val lines = if (pass == 0) h else w
      val stride = if (pass == 0) 1 else w
      val skip = if (pass == 0) w else 1
      for (line in 0 until lines) {
        val start = line * skip
        for (i in 0 until length) {
          var red = 0f
          var green = 0f
          var blue = 0f
          for (j in -r..r) {
            val c = from[start + (i + j).coerceIn(0, length - 1) * stride]
            val weight = kernel[j + r]
            red += (c shr 16 and 255) * weight
            green += (c shr 8 and 255) * weight
            blue += (c and 255) * weight
          }
          to[start + i * stride] = -0x1000000 or (red.roundToInt().coerceIn(0, 255) shl 16) or (green.roundToInt().coerceIn(0, 255) shl 8) or blue.roundToInt().coerceIn(0, 255)
        }
      }
      val swap = from
      from = to
      to = swap
    }
    val out = Bitmap.createBitmap(from, w, h, Bitmap.Config.ARGB_8888)
    return shaderOf(out, bitmap.width.toFloat() / w, bitmap.height.toFloat() / h)
  }

  // ================================================================== frames

  private var posted = false

  private fun frame() {
    if (posted || !isAttachedToWindow) return
    posted = true
    Choreographer.getInstance().postFrameCallback(this)
  }

  override fun doFrame(frameTimeNanos: Long) {
    posted = false
    if (!isAttachedToWindow || Build.VERSION.SDK_INT < 33) return
    val now = SystemClock.uptimeMillis()
    val f = field
    when (phase) {
      Phase.GATHER -> {
        if (f == null || !gathered(f, (now - began).toFloat())) return rest()
        applyLean()
        frame()
      }
      Phase.WAITING, Phase.SNAP -> {
        waiting(turn ?: return rest(), now)
        frame()
      }
      // (The page is pictured and held: nothing moves until the new one is there.)
      Phase.HELD -> {}
      Phase.RUN -> {
        val t = turn ?: return rest()
        if (if (t.waves) wave(t, now) else band(t, now)) {
          invalidate()
          frame()
        } else {
          rest()
          t.done?.invoke()
        }
      }
      else -> {}
    }
  }

  /** One frame of a gather: in, let go, and the crest out of it. False when it has finished. */
  private fun gathered(f: Field, t: Float): Boolean {
    if (t < f.comes) {
      val pull = t / f.comes
      gatherTop = gatherFrom + (1 - gatherFrom) * ease(pull) * pull
      gather = gatherTop
      haze = gatherTop
      along = 0f
      ring = 0f
      return true
    }
    val since = t - f.comes
    val k = (since / f.run).coerceIn(0f, 1f)
    if (k >= 1f) return false
    gather = gatherTop * max(0f, 1 - since / f.release).pow(2)
    haze = gather
    along = f.peek + (1 - f.peek) * (1 - (1 - k).pow(2.4f))
    ring = (1 - k).pow(1.2f) * ease((since / f.ramp).coerceIn(0f, 1f)) * ease((since / f.ringIn).coerceIn(0f, 1f))
    return true
  }

  /** The page waits, leaning further in, and takes the blow once the work is done. */
  @RequiresApi(33)
  private fun waiting(t: Turn, now: Long) {
    val pull = ((now - began) / (t.gatherMs + t.beat)).coerceIn(0f, 1f)
    gather = gatherFrom + max(0f, t.hold - gatherFrom) * ease(pull) * pull
    val banded = !t.waves
    haze = if (banded && t.whole) max(hazeFrom, min(1f, gather)) else hazeFrom
    t.strength = (if (t.whole) 1f else 0.55f) * ease(pull)
    t.progress = t.band.num("peek", 0.08f) * ease(pull)
    if (phase == Phase.SNAP) {
      val top = max(t.strike, t.snapFrom)
      val length = if (top > 0) t.snap * (1 - t.snapFrom / top) else 0f
      val blow = if (length > 0) ((now - t.readyAt) / length).coerceIn(0f, 1f) else 1f
      gather = t.snapFrom + (top - t.snapFrom) * land(blow)
      haze = hazeFrom + (1 - hazeFrom) * ease(blow)
      t.strength = max(t.strength, ease(blow))
      if (blow >= 1f) {
        applyLean()
        phase = Phase.HELD
        // (After this frame is on the screen: the picture is of what is seen.)
        if (banded) invalidate()
        post { if (turn === t && phase == Phase.HELD) picture(t) }
        return
      }
    }
    applyLean()
    if (banded) invalidate()
  }

  @RequiresApi(33)
  private fun wave(t: Turn, now: Long): Boolean {
    val total = t.style.duration
    val since = (now - t.runAt).toFloat()
    val p = since / (total * 1000)
    if (p >= 1) return false
    // The wave leaves and the page is let go: what the blow drew in springs back as the front opens.
    val go = max(0f, 1 - since / max(1f, t.letGo)).pow(2)
    gather = t.breakFrom * go
    haze = min(1f, t.breakFrom) * go
    val vw = width / density / t.k
    val vh = height / density / t.k
    t.front.at(p, t.source, vw.toDouble(), vh.toDouble(), t.style)
    rimLumps(p * total, vw.toDouble(), vh.toDouble(), t.style.rimPulse, t.lumps)
    if (t.two && t.front.hasCleared) dropOld()
    val page = pageOf() ?: return false
    if (t.front.energy > 0 || t.front.gravity > 0) {
      val sharp = waveSharp
      val soft = waveSoft
      if (sharp != null && soft != null) {
        waveUniforms(sharp, t)
        sharp.setFloatUniform("uSoft", 0f)
        waveUniforms(soft, t)
        soft.setFloatUniform("uSoft", 1f)
        page.setRenderEffect(layered(RenderEffect.createRuntimeShaderEffect(sharp, "content"), soft, max(t.style.blur.toFloat(), NEAR) * t.k * density))
      }
    } else page.setRenderEffect(null)
    return true
  }

  @RequiresApi(33)
  private fun waveUniforms(shader: RuntimeShader, t: Turn) {
    val f = t.front
    val n = t.numbers
    n[0] = f.ox.toFloat()
    n[1] = f.oy.toFloat()
    n[2] = f.spine.toFloat()
    n[3] = f.radius.toFloat()
    n[4] = f.squash.toFloat()
    n[5] = f.time.toFloat()
    n[6] = f.energy.toFloat()
    n[7] = f.swell.toFloat()
    n[8] = width / density / t.k
    n[9] = height / density / t.k
    n[10] = f.gravity.toFloat()
    n[11] = f.glow.toFloat()
    n[12] = f.clearRadius.toFloat()
    n[13] = f.rim.toFloat()
    n[14] = f.tilt.toFloat()
    n[15] = if (t.style.ring) 1f else 0f
    n[16] = f.hold.toFloat()
    n[17] = if (f.launched) 1f else 0f
    n[18] = f.hairClearRadius.toFloat()
    shader.setFloatUniform("uF", n)
    shader.setFloatUniform("uSize", n[8], n[9])
    shader.setFloatUniform("uPx", width.toFloat(), height.toFloat())
    shader.setFloatUniform("uFlip", t.flipX, t.flipY)
    shader.setFloatUniform("uAmplitude", t.style.amplitude.toFloat())
    shader.setFloatUniform("uLensWidth", t.style.lensWidth.toFloat())
    shader.setFloatUniform("uAberration", t.style.aberration.toFloat())
    shader.setFloatUniform("uBlur", if (f.energy > 0) max(t.style.blur.toFloat(), NEAR) else 0f)
    shader.setFloatUniform("uBlurAhead", t.style.blurAhead.toFloat())
    shader.setFloatUniform("uBlurBehind", t.style.blurBehind.toFloat())
  }

  /** One frame of the band's run. False when it has crossed. */
  private fun band(t: Turn, now: Long): Boolean {
    val b = t.band
    val since = (now - t.runAt).toFloat()
    val k = since / b.num("run", 1700f)
    if (k >= 1) return false
    val go = max(0f, 1 - since / b.num("release", 1200f)).pow(2)
    gather = t.breakFrom * go
    haze = min(1f, t.breakFrom) * go
    val rippleRun = b.num("rippleRun", 900f)
    val r = if (rippleRun > 0) (since / rippleRun).coerceIn(0f, 1f) else 1f
    val ramp = ease((since / b.num("ramp", 140f)).coerceIn(0f, 1f))
    val start = field?.peek ?: 0.08f
    along = start + (1 - start) * (1 - (1 - r).pow(2.4f))
    ring = b.num("ripple", 1f) * (1 - r).pow(1.2f) * ramp
    val peek = b.num("peek", 0.08f)
    t.progress = peek + (1 - peek) * (1 - (1 - k).pow(2.4f))
    // A crest fades all the way along; a front with a wake stays whole while it crosses, and goes at the end.
    t.strength = (if (b.num("waked") > 0) 1 - ease(((k - 0.7f) / 0.3f).coerceIn(0f, 1f)) else (1 - k).pow(1.2f)) * (t.rampFrom + (1 - t.rampFrom) * ramp)
    // Nothing of the old page is left on the screen.
    if (t.two && t.progress >= b.num("gone", 1f)) dropOld()
    return true
  }

  // ================================================================== drawing

  private val paint = Paint()
  private val dot = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = -1 }

  override fun onDraw(canvas: Canvas) {
    val t = turn ?: return
    if (Build.VERSION.SDK_INT < 33) return
    if (t.waves) {
      if (phase == Phase.RUN) drawWave(canvas, t)
      else if (phase == Phase.HELD && old != null) canvas.drawBitmap(old!!, 0f, 0f, null)
    } else drawBand(canvas, t)
  }

  @RequiresApi(33)
  private fun oldUniforms(shader: RuntimeShader, t: Turn, underA: Float) {
    val f = field ?: return
    leanUniforms(shader, f)
    shader.setInputShader("old0", old0 ?: blank)
    shader.setInputShader("old1", old1 ?: blank)
    shader.setInputShader("old2", old2 ?: blank)
    shader.setFloatUniform("uPage", width.toFloat(), height.toFloat())
    shader.setFloatUniform("uTaken", if (t.two) t.taken else 0f)
    shader.setFloatUniform("uGather", if (t.two) gather else 0f)
    shader.setFloatUniform("uFront", along * f.reach)
    shader.setFloatUniform("uRing", if (t.two && phase == Phase.RUN) ring else 0f)
    shader.setFloatUniform("uOld", if (t.two) 1f else 0f)
    val u = t.under
    if (u != null) {
      val at = IntArray(2)
      getLocationInWindow(at)
      shader.setFloatUniform("uUnder", (u[0] + u[2] / 2) * density - at[0], (u[1] + u[3] / 2) * density - at[1], u[2] / 2 * density, u[3] / 2 * density)
      shader.setFloatUniform("uUnderR", min(u[4], min(u[2], u[3]) / 2) * density)
    } else {
      shader.setFloatUniform("uUnder", 0f, 0f, 0f, 0f)
      shader.setFloatUniform("uUnderR", 0f)
    }
    shader.setFloatUniform("uUnderA", underA)
  }

  @RequiresApi(33)
  private fun drawWave(canvas: Canvas, t: Turn) {
    val shader = waveTop ?: return
    val px = t.k * density
    // What the ring came out from under goes once the ring has left it behind.
    val under = t.under
    val farthest = if (under == null) 0f else hypot(under[2], under[3]) / 2
    val kept = if (under == null || !t.two) 0f else 1 - ease((((t.front.radius * t.k).toFloat() - farthest - 24) / (0.3f * height / density)).coerceIn(0f, 1f))
    oldUniforms(shader, t, kept)
    waveUniforms(shader, t)
    val s = t.style
    shader.setFloatUniform("uNear", NEAR)
    shader.setFloatUniform("uPal", t.palette)
    shader.setFloatUniform("uPalCount", t.colours)
    shader.setFloatUniform("uAheadC", t.ahead)
    shader.setFloatUniform("uBehindC", t.behind)
    shader.setFloatUniform("uLead", s.lead.toFloat())
    shader.setFloatUniform("uTail", s.tail.toFloat())
    shader.setFloatUniform("uStrength", s.strength.toFloat())
    shader.setFloatUniform("uRimWidth", s.rimWidth.toFloat())
    shader.setFloatUniform("uRimSoftness", s.rimSoftness.toFloat())
    shader.setFloatUniform("uUneven", s.rimUnevenness.toFloat())
    shader.setFloatUniform("uPulse", s.rimPulse.toFloat())
    shader.setFloatUniform("uHairW", s.hairlineWidth.toFloat())
    shader.setFloatUniform("uHairO", s.hairlineOpacity.toFloat())
    shader.setFloatUniform("uHairWhite", s.hairlineWhite.toFloat())
    shader.setFloatUniform("uLumps", t.lumps)
    paint.shader = shader
    canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
    for (particle in t.particles) {
      particle.at(t.front, t.source, s)
      if (particle.a <= 0.002) continue
      dot.alpha = (particle.a * 255).roundToInt().coerceIn(0, 255)
      val x = (particle.x * px).toFloat()
      val y = (particle.y * px).toFloat()
      canvas.drawCircle(if (t.flipX > 0.5f) width - x else x, if (t.flipY > 0.5f) height - y else y, (particle.size * px * 0.5).toFloat(), dot)
    }
  }

  @RequiresApi(33)
  private fun drawBand(canvas: Canvas, t: Turn) {
    val shader = bandTop ?: return
    val b = t.band
    val passed = b.floats("passed") ?: floatArrayOf(1f, 1f)
    val kept = if (t.under == null) 0f else if (phase == Phase.RUN) 1 - ease(((t.progress - passed[0]) / max(0.001f, passed[1] - passed[0])).coerceIn(0f, 1f)) else 1f
    oldUniforms(shader, t, kept)
    shader.setFloatUniform("uSoftZone", b.num("zone") * density)
    shader.setFloatUniform("uTime", (SystemClock.uptimeMillis() - t.born) / 1000f)
    shader.setFloatUniform("uProgress", t.progress)
    shader.setFloatUniform("uAlpha", (t.strength * b.num("alpha", 1f)).coerceIn(0f, 1.5f))
    shader.setFloatUniform("uTight", b.num("tight", 15f))
    val travel = b.floats("travel") ?: floatArrayOf(-0.2f, 1.6f)
    shader.setFloatUniform("uTravel", travel[0], travel[1])
    shader.setFloatUniform("uFrom", b.num("from"))
    shader.setFloatUniform("uEdge", b.num("edge") * density)
    shader.setFloatUniform("uWake", b.num("wake") * density)
    shader.setFloatUniform("uLine", max(0.5f, b.num("line")) * density)
    shader.setFloatUniform("uDots", b.num("dots"))
    shader.setFloatUniform("uLinger", max(0.2f, b.num("linger")))
    shader.setFloatUniform("uDusk", b.num("dusk").coerceIn(0f, 1f) * gather.coerceIn(0f, 1f))
    shader.setFloatUniform("uTones", b.num("tones"))
    val colours = b.floats("colors")
    shader.setFloatUniform("uStops", if (colours != null && colours.size >= 12) 1f else 0f)
    for (i in 0 until 4) {
      val at = i * 3
      if (colours != null && colours.size >= 12) shader.setFloatUniform("uC$i", colours[at], colours[at + 1], colours[at + 2]) else shader.setFloatUniform("uC$i", 0f, 0f, 0f)
    }
    shader.setFloatUniform("uHue", b.num("hue"))
    shader.setFloatUniform("uBrightness", b.num("brightness", 1f))
    shader.setFloatUniform("uSwell", b.num("swell"))
    shader.setFloatUniform("uCurve", b.num("curve"))
    shader.setFloatUniform("uCenter", b.num("center", 0.5f))
    for (key in listOf("A", "B", "C", "D")) {
      val p = b.floats("pal$key") ?: FloatArray(3)
      shader.setFloatUniform("uPal$key", p[0], p[1], p[2])
    }
    paint.shader = shader
    canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
  }

  /** A press while the wave crosses: the page under it is wanted, so the old one goes at once. The press itself goes on to the page. */
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_DOWN && phase == Phase.RUN && old != null) {
      dropOld()
      invalidate()
    }
    return false
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    val t = turn
    rest()
    t?.struck?.invoke(false)
    t?.done?.invoke()
  }

  companion object {
    /** The near copy's blur, in the wave's points. */
    private const val NEAR = 7f
    private val main = Handler(Looper.getMainLooper())
    private val worker by lazy { HandlerThread("LiquidGlassPage").apply { start() } }
  }
}
