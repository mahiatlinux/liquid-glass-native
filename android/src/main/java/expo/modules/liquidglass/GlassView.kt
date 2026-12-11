package expo.modules.liquidglass

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Rect
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.os.SystemClock
import android.view.Choreographer
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewParent
import android.view.ViewTreeObserver
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import androidx.annotation.RequiresApi
import com.facebook.react.uimanager.PointerEvents
import com.facebook.react.uimanager.ReactPointerEventsView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/** Fine-tuning of a layer's glass: GlassOptics (glass-layer.tsx), the numbers of it. */
internal class Tune {
  var frostMix: Float? = null
  var frostEdge: Float? = null
  var saturation: Float? = null
  var clearBlur: Float? = null
  var clearBlurEdge: Float? = null
  var refraction: Float? = null
  var bendMode = "edge"
  var bendDepth: Float? = null
  var bendCurve: Float? = null
  var dispersion: Float? = null
  var magnify: Float? = null
  var zoom: Float? = null
  var rimShine: Float? = null
  var light: Float? = null
  var rim: Float? = null
  var rimWidth: Float? = null
  var bevel: Float? = null
  var fresnel: Float? = null
  var inner: Float? = null
  var reflection: Float? = null
  var caustic: Float? = null
  var mirror: Float? = null
  var shadow: Float? = null
  var shadowSoftness: Float? = null
  var shadowOffset: Float? = null
  var shadowFlush = false

  fun read(map: Map<String, Any?>?) {
    fun f(key: String) = (map?.get(key) as? Number)?.toFloat()
    frostMix = f("frostMix"); frostEdge = f("frostEdge"); saturation = f("saturation")
    clearBlur = f("clearBlur"); clearBlurEdge = f("clearBlurEdge"); refraction = f("refraction")
    bendMode = map?.get("bendMode") as? String ?: "edge"
    bendDepth = f("bendDepth"); bendCurve = f("bendCurve"); dispersion = f("dispersion"); magnify = f("magnify")
    zoom = f("zoom"); rimShine = f("rimShine"); light = f("light"); rim = f("rim"); rimWidth = f("rimWidth")
    bevel = f("bevel"); fresnel = f("fresnel"); inner = f("inner"); reflection = f("reflection"); caustic = f("caustic")
    mirror = f("mirror"); shadow = f("shadow"); shadowSoftness = f("shadowSoftness"); shadowOffset = f("shadowOffset")
    shadowFlush = map?.get("shadowFlush") == true
  }
}

/** A glass button on screen, as its neighbours take it when they melt into it (engine.ts Melt). */
internal class Melt {
  var valid = false
  var g = 1f
  var sx = 0f
  var sy = 0f
  var x = 0f
  var y = 0f
  var hx = 0f
  var hy = 0f
  var r = 0f
  var fr = 0f
  var rest = 0f
  var du = 1f
  // What its neighbours share of its look.
  val color = FloatArray(3)
  var frost = 0f
  val line = FloatArray(3)
  var lineAlpha = 0f
  var lineWidth = 0f
  var refract = 0f
  var textured = false
  var bevel = 50.4f
  var shadow = 0f
  var shadowSoft = 0f
  var shadowOffset = 0f
  var mirrorDeep = 0f
  var mirrorReach = 0f
  var mirrorSoft = 0f
  var mirror = 0f
  val glow = floatArrayOf(0f, 0f, 1f, 0f)
  val light = floatArrayOf(0f, 0f, 1f, 0f)
}

/**
 * One body of liquid glass.
 *
 * It draws the backdrop it is given (a GlassBackdropView elsewhere in the tree, or one among its
 * own leading children) through the lens shader, live, and runs the kit's motion on the UI
 * thread. Three drivers decide the shape of a frame:
 *  - `layer`: GlassLayer (glass-layer.tsx). Glass the size of the view: it swells under a press,
 *    lets droplets off its end, answers a pulse.
 *  - `lens`: GlassLens (glass-lens.tsx). A lens that rests on the selected option of a
 *    segmented control and travels to the next one as clear glass.
 *  - `frame`: JS sends the engine's GlassLens frame by frame (`setFrame`), for the components
 *    whose motion lives there (a popup's blob, an accordion's tile, a toast).
 * Under every driver the engine's own work happens here: the light of a press (LIGHT), the flash
 * on a button (GLOW), the pull that stretches a held button (PULL), buttons melting into each
 * other (COHESION) and the rim's mirror of the page (MIRROR).
 *
 * Rendering and motion are ported from Liquid Glass UI (MIT, https://github.com/bilalgursen/liquid-glass).
 * The lens needs Android 13 (RuntimeShader). Below that the glass is a flat tinted shape with a
 * line on its rim; the motion is the same.
 */
@SuppressLint("ViewConstructor")
class GlassView(context: Context, appContext: AppContext) : ExpoView(context, appContext),
  ViewTreeObserver.OnPreDrawListener, Choreographer.FrameCallback, ReactPointerEventsView {

  private val density = resources.displayMetrics.density
  private val onLensSelect by EventDispatcher()
  private val onGlassPress by EventDispatcher()

  // ---------------------------------------------------------------- what JS asked for
  private var driver = LAYER
  private var clear = true
  private var colorInt = Color.WHITE
  private var surfaceInt = Color.WHITE
  private var borderInt: Int? = null
  private var borderAlpha = 0f
  private var borderWidth: Float? = null
  private var outlineInt: Int? = null
  private var outlineAlpha = 0f
  private var outlineWidth = 1f
  /** dp; null = a pill. */
  private var cornerRadius: Float? = null
  private var cornerEach: FloatArray? = null
  private var tint = 0.6f
  private var blur = 0f
  private var live = false
  private var swell = true
  private var touchSwell = true
  private var pullable = true
  private var button = true
  private var melts = true
  private var swellBy = 1f
  private var interactive = true
  private var bendContent = true
  private var dropletMode = 0
  /** Droplets' resting places from the host's centre and their radius (dp), and the React tags of their elements. */
  private var dropPlaces = FloatArray(0)
  private var dropTags = IntArray(0)
  private var restHeight: Float? = null
  private val tune = Tune()
  private var vertical = false
  private var options = FloatArray(0)
  private var selected = -1
  private var under = 0
  private var clipFront = false
  private var pointer = PointerEvents.AUTO
  private var disabled = false
  private var pressedProp = false

  override val pointerEvents: PointerEvents
    get() = pointer

  // ---------------------------------------------------------------- the backdrop
  private var backdropTag: Int? = null
  private var backdrop: GlassBackdropView? = null
  private var seenRecordings = -1
  private val toBackdrop = Matrix()
  /** With a backdrop of its own (what lies in the glass's own view): the page's backdrop, drawn beneath it. */
  private val toScope = Matrix()
  private val lastToScope = FloatArray(9)
  private var scopeSampling = false
  private var seenScope = -1
  private var seenChanges = -1
  private var seenScopeChanges = -1
  private val lastToBackdrop = FloatArray(9)
  private val scratch = FloatArray(9)
  private val mine = Matrix()
  private val theirs = Matrix()
  private val inverse = Matrix()
  private var sampling = false

  // ---------------------------------------------------------------- drawing
  private val lens = Lens()
  private var hasLens = false
  private var frame: Map<String, Any?>? = null
  private val node: RenderNode? = if (Build.VERSION.SDK_INT >= 29) RenderNode("LiquidGlass") else null
  /**
   * The finished glass as a texture, for glass with no live picture in it (painted glass, or none behind it). Android runs
   * a node's effect again whenever the node has moved on the screen, so on a page that scrolls every button's shader
   * would run on every frame; the texture is only moved. It is painted again when the glass itself changes.
   */
  private val still: RenderNode? = if (Build.VERSION.SDK_INT >= 29) RenderNode("LiquidGlassStill").apply { setUseCompositingLayer(true, null) } else null
  private val shader: RuntimeShader? = createShader()
  private var flip = false
  private val flatPaint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val flatLine = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val lensPath = Path()
  private val lensBounds = RectF()
  private val highlightPaint = Paint(Paint.ANTI_ALIAS_FLAG)
  private var glassDrawn = false
  private var drawingFront = false

  // ---------------------------------------------------------------- motion: the layer
  private val press = Spring()
  private val growX = Spring()
  private val growY = Spring()
  private val scale = Spring(1f)
  private val drop = Spring()
  private val budSprings = Array(4) { Spring() }
  private var budClock = 0f
  private var budPull = 0f
  private var closing = 0f
  private var settleLeft = 0f
  private var nod = 0f
  private var nodDue = false
  private var bend = 0f
  private var bendFrom = 0f
  private var bendX = 1f
  private var bendY = 1f
  private val colorNow = floatArrayOf(1f, 1f, 1f)
  private val colorFrom = floatArrayOf(1f, 1f, 1f)
  private val colorTo = floatArrayOf(1f, 1f, 1f)
  private var colorT = 1f
  private var colorSampled = false
  private var pulseHold: Float? = null

  // ---------------------------------------------------------------- motion: the travelling lens
  private val mx = Spring()
  private val my = Spring()
  private val mw = Spring()
  private val mh = Spring()
  private val mr = Spring()
  private val bud = Spring(1f)
  private var target: FloatArray? = null
  private var lensActive = false
  private var apart = false
  private var leaving = false
  private var wasTraveling = false
  private var dragX: Float? = null
  private var dragY: Float? = null
  private var downX = 0f
  private var downY = 0f
  private var moved = false
  private var highlight = 1f
  private val holdTimer = Runnable { appear() }
  private val graceTimer = Runnable { leave() }
  private var holdPending = false

  // ---------------------------------------------------------------- motion: the engine's own
  private var touching = false
  private val light = Spring()
  private var lightX = 0f
  private var lightY = 0f
  private var lightOnBlob = false
  private val glow = Spring()
  private val glowSpread = Spring()
  private var flashX = 0f
  private var flashY = 0f
  private var flashHold = 0f
  private var flashLevel = 0f
  private var flashSmall = 0f
  private var flashHeight = 0f
  private var flashChoice = false
  private var flashHalo = false
  private var flashBrief = false
  private var flashHeld = false
  private val pullX = Spring()
  private val pullY = Spring()
  private var driftX = 0f
  private var driftY = 0f
  private var stretchX = 1f
  private var stretchY = 1f
  private var pulling = false
  private var downRawX = 0f
  private var downRawY = 0f
  private var nowRawX = 0f
  private var nowRawY = 0f
  private var pressCenterX = 0f
  private var pressCenterY = 0f
  private var lastRestX = 0f
  private var lastRestY = 0f
  private var pullSize = 0f
  private var running = false
  private var lastFrame = 0L

  // ---------------------------------------------------------------- cohesion and the mirror
  internal val melt = Melt()
  private val nears = FloatArray(NEAR * NEAR_VALUES)
  private val nearsNext = FloatArray(NEAR * NEAR_VALUES)
  private var nearCount = 0
  private var aroundBitmap: Bitmap? = null
  private var aroundShader: Shader? = null
  private val aroundBox = FloatArray(4)
  private var aroundAt = 0L
  private var aroundDue = true
  private var aroundKey = ""
  private var aroundPosted = false
  private val takeAround = Runnable {
    aroundPosted = false
    capture()
  }

  init {
    setWillNotDraw(false)
    clipChildren = false
    clipToPadding = false
  }

  // ================================================================== props

  fun setConfig(config: Map<String, Any?>) {
    fun f(key: String) = (config[key] as? Number)?.toFloat()
    fun b(key: String, fallback: Boolean) = (config[key] as? Boolean) ?: fallback
    fun c(key: String) = (config[key] as? Number)?.toInt()
    val was = driver
    driver = when (config["driver"]) {
      "lens" -> TRAVEL
      "frame" -> FRAME
      else -> LAYER
    }
    clear = (config["material"] as? String ?: "clear") != "tinted"
    val nextColor = c("color") ?: Color.WHITE
    surfaceInt = c("surface") ?: Color.WHITE
    borderInt = c("borderColor")
    borderAlpha = f("borderAlpha") ?: 0f
    borderWidth = f("borderWidth")
    outlineInt = c("outlineColor")
    outlineAlpha = f("outlineAlpha") ?: 0f
    outlineWidth = f("outlineWidth") ?: 1f
    cornerRadius = f("radius")
    cornerEach = (config["corners"] as? List<*>)?.takeIf { it.size == 4 }?.map { (it as? Number)?.toFloat() ?: 0f }?.toFloatArray()
    tint = f("tint") ?: 0.6f
    blur = f("blur") ?: 0f
    live = b("live", false)
    swell = b("swell", driver == LAYER)
    touchSwell = b("touchSwell", true)
    pullable = b("pull", driver == LAYER) && (driver != LAYER || swell)
    button = b("button", driver == LAYER && swell)
    melts = b("melt", true)
    swellBy = clampTo(f("swellBy") ?: 1f, 0f, 1f)
    interactive = b("interactive", driver != FRAME)
    bendContent = b("bendContent", true)
    dropletMode = when (config["droplet"]) {
      "merged" -> 1
      "apart" -> 2
      else -> 0
    }
    val places = config["drops"] as? List<*>
    if (places != null) {
      val count = min(4, places.size)
      dropPlaces = FloatArray(count * 3)
      dropTags = IntArray(count)
      for (i in 0 until count) {
        @Suppress("UNCHECKED_CAST")
        val d = places[i] as? Map<String, Any?> ?: continue
        dropPlaces[i * 3] = (d["x"] as? Number)?.toFloat() ?: 0f
        dropPlaces[i * 3 + 1] = (d["y"] as? Number)?.toFloat() ?: 0f
        dropPlaces[i * 3 + 2] = (d["r"] as? Number)?.toFloat() ?: 0f
        dropTags[i] = (d["tag"] as? Number)?.toInt() ?: -1
      }
    } else {
      dropPlaces = FloatArray(0)
      dropTags = IntArray(0)
    }
    restHeight = f("restHeight")
    @Suppress("UNCHECKED_CAST")
    tune.read(config["optics"] as? Map<String, Any?>)
    vertical = b("vertical", false)
    under = (config["under"] as? Number)?.toInt() ?: 0
    clipFront = b("clipFront", driver == TRAVEL)
    pointer = when (config["pointerEvents"]) {
      "none" -> PointerEvents.NONE
      "box-none" -> PointerEvents.BOX_NONE
      "box-only" -> PointerEvents.BOX_ONLY
      else -> PointerEvents.AUTO
    }
    // Colours come from the host's own look (rest, selected…) and cross-fade.
    val next = FloatArray(3)
    rgbOf(nextColor, next)
    if (!colorSampled || driver != LAYER || clear) {
      System.arraycopy(next, 0, colorFrom, 0, 3)
      System.arraycopy(next, 0, colorTo, 0, 3)
      colorT = 1f
    } else if (abs(next[0] - colorTo[0]) > 0.004f || abs(next[1] - colorTo[1]) > 0.004f || abs(next[2] - colorTo[2]) > 0.004f) {
      for (i in 0 until 3) colorFrom[i] = lerp(colorFrom[i], colorTo[i], colorT)
      System.arraycopy(next, 0, colorTo, 0, 3)
      colorT = 0f
    }
    colorSampled = true
    colorInt = nextColor
    if (was != driver) settle()
    aroundDue = true
    wake()
    refresh()
  }

  fun setBackdropTag(tag: Int?) {
    if (tag == backdropTag) return
    backdropTag = tag
    backdrop = null
    resolveBackdrop()
    refresh()
  }

  /** A press held from JS (a whole row that is the button, a key): the glass answers as to a touch at its centre. */
  fun setHeld(value: Boolean) {
    if (pressedProp == value) return
    pressedProp = value
    if (value && button) startFlash(0f, 0f, false, false, false, null)
    flashHeld = value || touching
    wake()
  }

  fun setDisabled(value: Boolean) {
    if (disabled == value) return
    disabled = value
    if (value) letGo()
    wake()
  }

  /** The options of a segmented control: centre x, centre y, width, height each (dp), in order. */
  fun setOptions(list: List<Double>?) {
    options = list?.map { it.toFloat() * density }?.toFloatArray() ?: FloatArray(0)
    sync(false)
  }

  fun setSelected(index: Int?) {
    val next = index ?: -1
    if (next == selected) return
    selected = next
    sync(true)
  }

  /** One frame of the engine's GlassLens from JS (the `frame` driver); null draws nothing. */
  fun setFrame(next: Map<String, Any?>?) {
    frame = next
    refresh()
    if (next != null) wake()
  }

  /** A pulse: the glass swells as if hovered and pressed for a moment, then lets go. */
  fun pulse(hold: Double?) {
    if (driver != LAYER || !swell || disabled) return
    pulseHold = hold?.toFloat()
    settleLeft = pulseHold ?: Swell.PULSE
    // A button is lit as it swells, as by a press at its centre.
    startFlash(0f, 0f, false, false, false, null)
    wake()
  }

  /** The nod: a hover's swell alone, for a moment (a droplet splitting off or melting in). */
  fun nod() {
    if (driver != LAYER || !swell || disabled) return
    if (dropletMode != 2 && drop.x >= Swell.NOD_AT) nodDue = true else playNod()
    wake()
  }

  /**
   * Lights the glass once with no press behind it (engine.light): at `x`, `y` from its centre
   * (dp). `choice`: the height of a choice made inside a surface, whose soft light it is.
   */
  fun flash(options: Map<String, Any?>?) {
    val x = ((options?.get("x") as? Number)?.toFloat() ?: 0f) * density
    val y = ((options?.get("y") as? Number)?.toFloat() ?: 0f) * density
    val choice = (options?.get("choice") as? Number)?.toFloat()?.times(density)
    val on = (options?.get("on") as? Number)?.toFloat()?.times(density)
    val pressLike = options?.get("press") == true
    val brief = options?.get("brief") == true
    if (button || pressLike) startFlash(x, y, false, pressLike, brief, on)
    else startFlash(x, y, true, false, brief, choice ?: on)
    wake()
  }

  // ================================================================== lifecycle

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(this)
    registry.add(WeakReference(this))
    layerOf = findLayer()
    resolveBackdrop()
    aroundDue = true
    refresh()
    // A press held from JS went on while the view was away.
    if (pressedProp) wake()
  }

  override fun onDetachedFromWindow() {
    // A screen that is covered leaves the window, often in the middle of the press that opened the
    // next one, and comes back as it was left: the glass goes to rest now, or it would come back lit.
    letGo()
    viewTreeObserver.removeOnPreDrawListener(this)
    registry.removeAll { it.get() == null || it.get() === this }
    layerOf = null
    stop()
    removeCallbacks(holdTimer)
    removeCallbacks(graceTimer)
    removeCallbacks(takeAround)
    aroundPosted = false
    settle()
    backdrop = null
    melt.valid = false
    if (Build.VERSION.SDK_INT >= 29) {
      node?.discardDisplayList()
      still?.discardDisplayList()
    }
    super.onDetachedFromWindow()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    aroundDue = true
    refresh()
  }

  private fun resolveBackdrop() {
    val tag = backdropTag
    if (tag == null || backdrop != null) return
    val found = try {
      appContext.findView<GlassBackdropView>(tag)
    } catch (_: Throwable) {
      null
    } ?: return
    // Glass inside the backdrop it reads would be a picture of itself.
    var up = parent
    while (up != null) {
      if (up === found) return
      up = up.parent
    }
    backdrop = found
  }

  // ================================================================== touches

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    val watching = interactive && !disabled
    // A press belongs to the innermost glass under it: a button on a card lights up, the card
    // does not. The children are asked first, and one that takes the press says so.
    if (!watching || event.actionMasked != MotionEvent.ACTION_DOWN) {
      // (A press that has begun is followed to its end, also by glass that stopped answering meanwhile.)
      if (watching || touching) watch(event)
      return super.dispatchTouchEvent(event)
    }
    val handled = super.dispatchTouchEvent(event)
    // A touch nothing here takes is not followed by its release: it is no press.
    if (!handled) return false
    if (claimed != event.downTime || driver == TRAVEL) {
      if (driver != TRAVEL) claimed = event.downTime
      watch(event)
    }
    return handled
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    // Kept, so the rest of the gesture comes here too. React Native reads its touches at the
    // root view, so a Pressable around or inside the glass still gets them.
    return (interactive && !disabled && pointer != PointerEvents.NONE) || super.onTouchEvent(event)
  }

  private fun watch(event: MotionEvent) {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        if (driver == TRAVEL) {
          lensDown(event.x, event.y)
          return
        }
        if (!onGlass(event.x, event.y)) return
        touching = true
        flashHeld = true
        downRawX = event.rawX
        downRawY = event.rawY
        nowRawX = downRawX
        nowRawY = downRawY
        val at = IntArray(2)
        getLocationOnScreen(at)
        pressCenterX = at[0] + width * scaleX / 2f - pullX.x
        pressCenterY = at[1] + height * scaleY / 2f - pullY.x
        lastRestX = pressCenterX
        lastRestY = pressCenterY
        pullSize = max(width, height) / density
        pulling = pullable
        // The light stays at the point of the glass it began at: it does not follow the finger.
        val cx = if (hasLens) lens.left + lens.cx else width / 2f
        val cy = if (hasLens) lens.top + lens.cy else height / 2f
        lightX = event.x - cx
        lightY = event.y - cy
        lightOnBlob = hasLens && lens.blob && onBlob(lightX, lightY) && (abs(lightX - lens.bodyX) > lens.hx || abs(lightY) > lens.hy)
        if (button) startFlash(min(max(event.x - width / 2f, -width / 2f), width / 2f), min(max(event.y - height / 2f, -height / 2f), height / 2f), false, false, false, null)
        onGlassPress(mapOf("down" to true, "x" to event.x / density, "y" to event.y / density))
        wake()
      }
      MotionEvent.ACTION_MOVE -> {
        if (driver == TRAVEL) {
          lensMove(event.x, event.y)
          return
        }
        nowRawX = event.rawX
        nowRawY = event.rawY
        if (touching && pulling) wake()
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        if (driver == TRAVEL) {
          lensUp(event.actionMasked == MotionEvent.ACTION_CANCEL)
          return
        }
        if (touching) onGlassPress(mapOf("down" to false, "x" to event.x / density, "y" to event.y / density))
        release()
        wake()
      }
    }
  }

  private fun release() {
    touching = false
    pulling = false
    flashHeld = pressedProp
  }

  /** Ends a press whose release will not come: the view is going away, or stops answering. */
  private fun letGo() {
    if (driver == TRAVEL) lensUp(true)
    else if (touching) onGlassPress(mapOf("down" to false, "x" to -1f, "y" to -1f))
    release()
  }

  /** Whether a point of the view (px) lies on the glass: its body, or a blob melted into it. */
  private fun onGlass(x: Float, y: Float): Boolean {
    if (!hasLens) return x >= 0 && y >= 0 && x <= width && y <= height
    val lx = x - (lens.left + lens.cx)
    val ly = y - (lens.top + lens.cy)
    if (abs(lx - lens.bodyX) <= lens.hx && abs(ly) <= lens.hy) return true
    // A droplet off the body is the same glass: a press on it is a press on the button.
    if (lens.dropR > 0f && hypot(lx - lens.dropX, ly) <= lens.dropR) return true
    for (i in 0 until lens.dropCount) if (hypot(lx - lens.drops[i * 4], ly - lens.drops[i * 4 + 1]) <= lens.drops[i * 4 + 2]) return true
    return lens.blob && onBlob(lx, ly)
  }

  private fun onBlob(lx: Float, ly: Float) = abs(lx - (lens.bodyX + lens.blobX)) <= lens.blobHx && abs(ly - lens.blobY) <= lens.blobHy

  // ================================================================== the light of a press (LIGHT, GLOW)

  private fun startFlash(x: Float, y: Float, choice: Boolean, halo: Boolean, brief: Boolean, measuredOn: Float?) {
    // A light that is still bright keeps spreading from where it is: only a fresh one starts small.
    if (glow.x < 0.08f) glowSpread.set(0f)
    flashX = x
    flashY = y
    flashChoice = choice
    flashHalo = halo
    flashBrief = brief
    flashHeight = measuredOn ?: height.toFloat()
    // (A surface takes the wide set of values, whatever its own shape.)
    flashSmall = if (choice) 0f else 1f - smooth(2f, 2.4f, width / max(flashHeight, 1f))
    val t = Glow.tune(flashSmall, brief)
    flashLevel = min(max(glow.x, 0f) + (if (choice) t.select else 1f), t.stack)
    flashHold = t.hold
  }

  private fun stepFlash(dt: Float): Boolean {
    if (flashLevel <= 0f && glow.x <= 0f) return false
    val lit = flashHeld || flashHold > 0f
    val holding = flashHold > 0f
    flashHold = max(0f, flashHold - dt)
    val t = Glow.tune(flashSmall, flashBrief)
    val a = glow.step(if (lit) flashLevel else 0f, if (lit) t.riseSpeed else t.fadeSpeed, 1f, dt)
    val b = glowSpread.step(if (lit || glow.x > 0.004f) 1f else 0f, t.spreadSpeed, 1f, dt)
    if (!lit && glow.x <= 0.004f) {
      glow.set(0f)
      flashLevel = 0f
    }
    // A press held still changes nothing: the loop rests until the hold runs out or the press ends.
    return holding || a || (b && glow.x > 0.004f)
  }

  private fun stepLight(dt: Float): Boolean {
    val held = (touching || pressedProp) && (!hasLens || lens.pointerLight)
    return if (held) light.step(1f, (2f * PI.toFloat()) / Light.RISE, clampTo(1f - Light.RISE_BOUNCE, 0.05f, 1f), dt)
    else light.step(0f, (2f * PI.toFloat()) / Light.FADE, 1f, dt)
  }

  private val lit: Boolean
    get() = light.x > 0.004f || glow.x > 0.004f || flashHold > 0f

  // ================================================================== the pull (PULL)

  private fun stepPull(dt: Float): Boolean {
    if (!pullable && !pulling && pullX.x == 0f && pullY.x == 0f && pullX.v == 0f && pullY.v == 0f) {
      stretchX = 1f
      stretchY = 1f
      return false
    }
    var sx = 1f
    var sy = 1f
    var moving = false
    val by = touching && pulling
    if (by || pullX.x != 0f || pullY.x != 0f || pullX.v != 0f || pullY.v != 0f || driftX != 0f || driftY != 0f) {
      val w = max(width.toFloat(), 1f)
      val h = max(height.toFloat(), 1f)
      val size = max(w, h) / density
      val small = size <= Pull.SMALL_UNTIL
      var tx = 0f
      var ty = 0f
      if (by) {
        // Where the glass rests now on screen, without the pull (it may ride on a scroll).
        val at = IntArray(2)
        getLocationOnScreen(at)
        val restX = at[0] + (w * scaleX) / 2f - pullX.x + (if (pivotX != w / 2f) 0f else 0f)
        val restY = at[1] + (h * scaleY) / 2f - pullY.x
        // Small glass: how far the finger has gone since the press. Larger: how far past the edge it is.
        val dx = if (small) nowRawX - downRawX - (restX - pressCenterX) else nowRawX - min(max(nowRawX, restX - w / 2f), restX + w / 2f)
        val dy = if (small) nowRawY - downRawY - (restY - pressCenterY) else nowRawY - min(max(nowRawY, restY - h / 2f), restY + h / 2f)
        val limit = (if (small) Pull.SMALL_REACH + Pull.SMALL_REACH_PER_PX * size else min(Pull.REACH_MAX, Pull.REACH + Pull.REACH_PER_PX * size)) * density
        tx = rubberBand(dx, limit)
        ty = rubberBand(dy, limit)
        if (dt > 0f) {
          driftX += ((restX - lastRestX) / dt - driftX) * min(1f, dt * Pull.DRIFT_IN)
          driftY += ((restY - lastRestY) / dt - driftY) * min(1f, dt * Pull.DRIFT_IN)
        }
        lastRestX = restX
        lastRestY = restY
      } else {
        driftX = if (abs(driftX) < density) 0f else driftX * exp(-dt * Pull.DRIFT_OUT)
        driftY = if (abs(driftY) < density) 0f else driftY * exp(-dt * Pull.DRIFT_OUT)
      }
      val omega = if (by) (2f * PI.toFloat()) / (Pull.FOLLOW + Pull.FOLLOW_PER_PX * pullSize) else (2f * PI.toFloat()) / Pull.RELEASE
      val zeta = if (by) 1f else 1f - Pull.RELEASE_BOUNCE
      val a = pullX.step(tx, omega, zeta, dt)
      val b = pullY.step(ty, omega, zeta, dt)
      val most = if (small) Pull.SMALL_STRETCH_MAX else Pull.STRETCH_MAX
      // (Speeds are CSS px per second in the kit's numbers: ours are device px.)
      val kx = min(most, (Pull.STRETCH * abs(pullX.x)) / w + (Pull.STRETCH_PER_SPEED * abs(pullX.v) + Pull.STRETCH_PER_DRIFT * abs(driftX)) / density)
      val ky = min(most, (Pull.STRETCH * abs(pullY.x)) / h + (Pull.STRETCH_PER_SPEED * abs(pullY.v) + Pull.STRETCH_PER_DRIFT * abs(driftY)) / density)
      sx = (1f + kx) / sqrt(1f + ky)
      sy = (1f + ky) / sqrt(1f + kx)
      moving = by || a || b || driftX != 0f || driftY != 0f
    }
    val even = abs(sx - 1f) < 1e-4f && abs(sy - 1f) < 1e-4f
    val nextX = if (even) 1f else sx
    val nextY = if (even) 1f else sy
    if (nextX != stretchX || nextY != stretchY) moving = true
    stretchX = nextX
    stretchY = nextY
    return moving
  }

  // ================================================================== the layer (glass-layer.tsx)

  private val dropCount: Int
    get() = if (dropletMode == 0) 0 else dropPlaces.size / 3
  private val hasDroplet: Boolean
    get() = dropletMode != 0 && dropCount > 0
  private val row: Boolean
    get() = dropletMode != 0 && dropCount > 1

  private fun maxScale() = 1f + (2f * Swell.MAX_GROW_PX * density) / max(width.toFloat(), 1f)
  private fun swelled(scale: Float) = 1f + (min(scale, maxScale()) - 1f) * swellBy

  private fun playNod() {
    nodDue = false
    // Held, the swell is at rest already: its springs are pushed instead (a pulse's push).
    if (touching && touchSwell) {
      growX.v += Swell.KICK_X
      growY.v += Swell.KICK_Y
    } else nod = Swell.PULSE
  }

  private fun stepLayer(dt: Float): Boolean {
    val greeting = settleLeft > 0f
    settleLeft = max(0f, settleLeft - dt)
    val nodding = nod > 0f
    nod = max(0f, nod - dt)
    val pressed = (touching && interactive) || pressedProp
    // There is no hover on a phone: a touch is both the pointer that rests on the glass and the press.
    val hovered = pressed && touchSwell
    val hov = if (swell && (hovered || greeting || nodding)) 1f else 0f
    // (A finger that holds the glass to pull it keeps it pressed outside it too.)
    val down = swell && (pressed || greeting)
    val goal = if (down) swelled(Swell.PRESS_SCALE) else if (hov > 0f) swelled(Swell.HOVER_SCALE) else 1f
    val a = press.step(if (down) 1f else 0f, Springs.press, dt)
    val b = growX.step(hov, Springs.hoverX, dt)
    val c = growY.step(hov, Springs.hoverY, dt)
    val d = scale.step(goal, Springs.press, dt)
    // A press melts the droplets back in, but only into glass that swells under it (a field keeps them out).
    val away = dropletMode == 2 && isShown && !(pressed && swell)
    var e = if (hasDroplet) drop.step(if (away) 1f else 0f, if (row) (if (away) Springs.budBody else Springs.budIn) else if (away) Springs.dropletOut else Springs.dropletIn, dt) else false
    // The row: the body pulls back first, then the droplets come out, one a moment after the other.
    budClock = if (row && away) budClock + dt else 0f
    if (row) for (i in 0 until dropCount) {
      val out = away && budClock >= Bud.WAIT + (if (i > 0) Bud.LEAD + (i - 1) * Bud.STAGGER else 0f)
      if (budSprings[i].step(if (out) 1f else 0f, if (out) Springs.budOut else Springs.budIn, dt) || (away && !out)) e = true
    }
    closing = clamp01(closing + (if (away) -1f else 1f) * dt * 12f)
    if (nodDue && (away || drop.x < Swell.NOD_AT)) playNod()
    // The content follows the glass while the pulse lasts, and lets go as it settles.
    bend = clamp01(bend + ((if (greeting) 1f else 0f) - bend) * min(1f, dt * (if (greeting) Swell.BEND_IN else Swell.BEND_OUT)))
    if (!greeting && bend < 0.004f) bend = 0f
    bendFrom = clamp01(bendFrom + (hov - bendFrom) * min(1f, dt * (if (hov > bendFrom) Swell.BEND_EVEN else Swell.BEND_BACK)))
    val by = bend * Swell.BEND_AMOUNT * 2f * Swell.HOVER_GROW * swellBy
    if (bend > 0f) {
      bendX = 1f + (by * (growX.x - bendFrom) * height) / max(width.toFloat(), 1f)
      bendY = 1f + by * (growY.x - bendFrom)
    } else {
      bendX = 1f
      bendY = 1f
    }
    val fading = 1f - colorT > 0.004f
    colorT = if (fading) colorT + (1f - colorT) * min(1f, dt * 14f) else 1f
    return a || b || c || d || e || greeting || nodding || nodDue || bend > 0f || fading
  }

  /** The layer's lens for this frame: GlassLayer's `lens()`. */
  private fun layerLens(): Boolean {
    val w = width.toFloat()
    val h = height.toFloat()
    if (w < 2f || h < 2f) return false
    val o = tune
    val p = clampTo(press.x, -0.12f, 1.15f)
    val s = max(0.5f, scale.x)
    val k = lerp(1f, swelled(Swell.PRESS_SCALE), p) / s
    val grow = (h * Swell.HOVER_GROW * swellBy) / s
    val isRow = row
    val t = if (hasDroplet) clampTo(drop.x, 0f, if (isRow) 1.2f else 1.06f) else 0f
    // A row: the body ends as far before the first droplet as the droplets are from each other.
    if (isRow) {
      val x0 = dropPlaces[0] * density
      val r0 = dropPlaces[2] * density
      val x1 = dropPlaces[3] * density
      val r1 = dropPlaces[5] * density
      budPull = max(0f, w / 2f - (x0 - r0 - max(0f, x1 - r1 - x0 - r0)))
    }
    val pulled = if (isRow) budPull * t else h * (1f + Swell.DROPLET_GAP) * t
    // The glass is shaded for this height: its own, or the one it has at rest.
    val sh = max(1f, restHeight?.times(density) ?: h)
    val hy = (h / 2f) * k + grow * growY.x
    val dropX = (w / 2f - h / 2f) * k + grow * lerp(growX.x - growY.x, growX.x * 0.5f, smooth(0f, 0.15f, t))
    val lastBud = if (isRow) dropPlaces[(dropCount - 1) * 3] * density else 0f
    val swing = if (isRow) ceil((lastBud - (w / 2f - budPull)) * Bud.OVERSHOOT) + 2f * density else 0f
    val reach = max((w / 2f) * k + grow * growX.x, if (!isRow && t > 0.001f) dropX + hy else 0f)
    val px = stretchX
    val py = stretchY
    val even = px == 1f && py == 1f
    val most = if (even) 0f else if (max(w, h) / density <= Pull.SMALL_UNTIL) Pull.SMALL_STRETCH_MAX else Pull.STRETCH_MAX
    // A button also keeps room for its side of a bridge to glass it melts into (cohesion).
    val meltRoom = if (swell && melts) (ceil(Cohesion.softness(h / density) / 4f) + 3f) * density else 0f
    val cast = (o.shadow ?: 1f) > 0f
    val softly = (if (swell) 34f else 34f * 0.6f) * max(0.05f, o.shadowSoftness ?: 1f) * 1.5f
    val below = ((if (swell) 22f else 22f * 0.5f) * max(0f, o.shadowOffset ?: 1f) * 1.6f + softly) / DESIGN_HEIGHT
    val beside = if (cast && (o.shadowSoftness ?: 1f) > 1f) ceil((sh * softly) / DESIGN_HEIGHT) + 8f * density else 0f
    // A bezel: its bevel's width and the pull at the very edge, in px.
    val bevelWidth = if (o.bendMode != "bezel") 0f else if (o.bendDepth == null) min(0.3f * min(w, h), 36f * density) else (clamp01(o.bendDepth!!) * min(w, h)) / 2f
    val bezelBend = (o.refraction ?: 2f) * 0.5f * bevelWidth
    val outward = if (bevelWidth > 0f && bezelBend < 0f) ceil(-bezelBend) + 2f * density else 0f
    val padX = max(max(max(8f * density, ceil(reach * (1f + most) - w / 2f + 2f * density)), max(meltRoom, swing)), max(beside, outward))
    val above = max(max(max(10f * density, ceil(hy * (1f + most) - h / 2f + 2f * density)), max(meltRoom, ceil(beside / 3f))), outward)
    // Below the glass the layer keeps room for its drop shadow. Glass that casts none needs no more there than above it.
    val padBottom = max(if (!cast) above else (sh * max(0.8f, below + 0.08f) + 4f * density).roundToInt() + (if (beside > 0f) 8f * density else 0f), outward)
    val pc = clamp01(press.x)
    val unit = sh / DESIGN_HEIGHT
    val bevel = lerp(DESIGN_HEIGHT * 0.42f, 62f, pc)
    val pill = cornerRadius == null && cornerEach == null
    // Square corners swell with the glass.
    val swelled = hy / (h / 2f)
    val radius = if (pill) 999f * density else (cornerRadius ?: cornerEach!![0]) * density * swelled
    // The engine scales the shadow with the light too; divide it back out, so they tune apart.
    val strength = max(clampTo(o.light ?: 1f, 0f, 3f), 1e-4f)
    // The gooey bridge opens as the droplet leaves and closes once it has snapped.
    val bridge = h * 0.34f * py * smooth(0f, 0.15f, t) * (1f - smooth(0.8f, 1f, t))
    val dip = hypot(hy * py, (pulled * k * px) / 2f) - hy * py

    val m = lens
    m.reset()
    m.left = -padX
    m.top = -above
    m.width = w + 2f * padX
    m.height = h + above + padBottom
    m.unit = unit
    m.cx = padX + w / 2f
    m.cy = above + h / 2f
    m.hx = ((w / 2f - pulled / 2f) * k + grow * growX.x) * px
    m.hy = hy * py
    m.radius = radius
    m.corners = cornerEach?.let { each -> FloatArray(4) { each[it] * density * swelled } }
    m.bodyX = (-pulled / 2f) * k * px
    if (isRow) {
      // The first droplet swells where it belongs, as the body's end passes it; the others leave
      // its far side, small, and grow on the way to their own places. Their elements ride along.
      var count = 0
      val firstX = dropPlaces[0] * density
      for (i in 0 until dropCount) {
        val bx = dropPlaces[i * 3] * density
        val bY = dropPlaces[i * 3 + 1] * density
        val br = dropPlaces[i * 3 + 2] * density
        val d = min(budSprings[i].x, 1f + Bud.OVERSHOOT)
        val size = lerp(Bud.SEED, 1f, smooth(0f, min(1f, Bud.GROWN + i * Bud.GROWN_STEP), d))
        val x = lerp(lerp(firstX, bx, clamp01(Bud.FROM)), bx, d)
        ride(i, x - bx, size, clamp01(d))
        if (d <= 0.001f) continue
        val soft = sh * Bud.SOFTNESS * smooth(0f, 0.15f, d) * (1f - smooth(0.8f, 1f, d))
        m.drops[count * 4] = x
        m.drops[count * 4 + 1] = bY
        m.drops[count * 4 + 2] = br * size
        // On its way in a droplet is let go of sooner: its bridge would swell the body's end.
        m.drops[count * 4 + 3] = soft * (1f - 0.6f * closing)
        count++
      }
      m.dropCount = count
    } else if (t > 0.001f) {
      m.dropX = dropX * px
      m.dropR = hy * py
      m.dropK = lerp(bridge, min(bridge, 4f * dip), closing)
    }
    // Shading bands deeper than a square corner would meet in diagonal seams: the bevel stays
    // within the corner, and the bend keeps the depth it has on a pill.
    m.bevel = (if (pill) bevel else min(bevel, (radius / unit) * 1.2f)) * max(0.05f, o.bevel ?: 1f)
    m.band = if (pill || hasDroplet) null else bevel * 0.35f * max(0.05f, o.bendDepth ?: 1f)
    m.shadow = (0.12f * lerp(0.55f, 1f, pc) * max(0f, o.shadow ?: 1f)) / strength
    m.shadowSoftness = 34f * lerp(0.6f, 1f, pc) * max(0.05f, o.shadowSoftness ?: 1f)
    m.shadowOffset = 22f * lerp(0.5f, 1f, pc) * max(0f, o.shadowOffset ?: 1f)
    m.shadowFlush = o.shadowFlush
    m.strength = strength
    m.tRim = o.rim ?: 1f
    m.tRimWidth = o.rimWidth ?: 1f
    m.tFresnel = o.fresnel ?: 1f
    m.tInner = o.inner ?: 1f
    m.tReflection = o.reflection ?: 1f
    m.tCaustic = o.caustic ?: 1f
    m.tMirror = o.mirror ?: 1f
    m.tBendCurve = o.bendCurve ?: 1.6f
    m.tBendDepth = o.bendDepth ?: 1f
    m.tSaturation = o.saturation ?: 1f
    m.tFrostEdge = o.frostEdge ?: 1f
    for (i in 0 until 3) m.color[i] = lerp(colorFrom[i], colorTo[i], colorT)
    rgbOf(surfaceInt, m.surface)
    val line = borderInt
    if (line != null && (borderAlpha > 0f || !clear)) {
      m.border = FloatArray(3).also { rgbOf(line, it) }
      m.borderAlpha = if (clear) borderAlpha else 1f
      m.borderWidth = (borderWidth ?: 1f) * density
    }
    val edge = outlineInt
    if (clear && edge != null && outlineAlpha > 0f) {
      m.outline = FloatArray(3).also { rgbOf(edge, it) }
      m.outlineAlpha = outlineAlpha
      m.outlineWidth = max(0f, outlineWidth) * density
    }
    m.edgeClear = 0.2f
    m.textured = clear
    if (clear) {
      // What the rim of clear glass mirrors: the page around it. Tinted glass mirrors nothing.
      m.reflectionHeight = sh
      m.reflectionLive = live
      m.refract = lerp(44f, 37f, pc) * max(0f, o.refraction ?: 1f)
      m.magnify = max(0f, o.magnify ?: 0f)
      m.dispersion = max(0f, o.dispersion ?: 0.12f)
      m.blurCenter = max(0f, o.clearBlur ?: 0.35f)
      m.blurEdge = max(0f, o.clearBlurEdge ?: 2.2f)
      m.frost = clamp01(tint)
      m.blur = max(0f, blur) * density
      m.blurMix = o.frostMix ?: 1f
      m.radial = if (o.bendMode == "radial") 0.065f * max(0f, o.refraction ?: 1f) else 0f
      if (bevelWidth > 0f) {
        m.bezelDepth = bevelWidth
        m.bezelBend = bezelBend
        m.bezelZoom = o.zoom ?: 1f
        m.bezelSplit = 0.2f * max(0f, o.dispersion ?: 0.6f)
        m.bezelShine = o.rimShine ?: 0f
      }
    }
    m.grow = if (swell) scale.x else 1f
    return true
  }

  /** A droplet's own element rides with it: where it is from its place, its size, how far out it is. */
  private fun ride(i: Int, dx: Float, size: Float, out: Float) {
    val tag = dropTags.getOrNull(i) ?: return
    if (tag < 0) return
    val view = try {
      appContext.findView<View>(tag)
    } catch (_: Throwable) {
      null
    } ?: return
    view.translationX = dx
    view.scaleX = size
    view.scaleY = size
    view.alpha = out
  }

  // ================================================================== the travelling lens (glass-lens.tsx)

  private fun optionCount() = options.size / 4

  private fun boxOf(i: Int): FloatArray? = if (i < 0 || i >= optionCount()) null else floatArrayOf(options[i * 4], options[i * 4 + 1], options[i * 4 + 2], options[i * 4 + 3])

  private fun placeLens(b: FloatArray) {
    mx.set(b[0])
    my.set(b[1])
    mw.set(b[2])
    mh.set(b[3])
    mr.set(cornerRadius?.times(density) ?: min(b[2], b[3]) / 2f)
  }

  private fun isColumn(): Boolean {
    val n = optionCount()
    if (n < 2) return false
    var minRight = Float.MAX_VALUE
    var maxLeft = -Float.MAX_VALUE
    var minY = Float.MAX_VALUE
    var maxY = -Float.MAX_VALUE
    for (i in 0 until n) {
      minRight = min(minRight, options[i * 4] + options[i * 4 + 2] / 2f)
      maxLeft = max(maxLeft, options[i * 4] - options[i * 4 + 2] / 2f)
      minY = min(minY, options[i * 4 + 1])
      maxY = max(maxY, options[i * 4 + 1])
    }
    return minRight > maxLeft && maxY - minY > 0.5f
  }

  private fun nearest(x: Float, y: Float): Int {
    val col = vertical && isColumn()
    var best = -1
    var d = Float.MAX_VALUE
    for (i in 0 until optionCount()) {
      val ox = options[i * 4]
      val oy = options[i * 4 + 1]
      val ow = options[i * 4 + 2]
      val dd = if (vertical) abs(oy - y) + (if (col) 0f else max(0f, abs(ox - x) - ow / 2f) * 4f) else abs(ox - x) + abs(oy - y) * 4f
      if (dd < d) {
        d = dd
        best = i
      }
    }
    return best
  }

  private fun clampGoal(x: Float, y: Float, near: Int): FloatArray {
    var lo = Float.MAX_VALUE
    var hi = -Float.MAX_VALUE
    for (i in 0 until optionCount()) {
      val v = if (vertical) options[i * 4 + 1] else options[i * 4]
      lo = min(lo, v)
      hi = max(hi, v)
    }
    return if (vertical) floatArrayOf(options[near * 4], clampTo(y, lo, hi), options[near * 4 + 2], options[near * 4 + 3])
    else floatArrayOf(clampTo(x, lo, hi), options[near * 4 + 1], options[near * 4 + 2], options[near * 4 + 3])
  }

  private fun stopLens() {
    lensActive = false
    press.set(0f)
    apart = false
    leaving = false
    bud.set(1f)
    highlight = 1f
    target?.let { placeLens(it) }
  }

  private fun startLens() {
    val t = target ?: return
    if (lensActive) return
    placeLens(t)
    lensActive = true
  }

  /** The selection or the options changed: the lens is told where it belongs, and travels there (`slide`). */
  private fun sync(slide: Boolean) {
    if (driver != TRAVEL) return
    val old = target
    val next = boxOf(selected)
    val same = next != null && old != null && abs(next[0] - old[0]) < 0.5f && abs(next[1] - old[1]) < 0.5f && abs(next[2] - old[2]) < 0.5f && abs(next[3] - old[3]) < 0.5f
    if (same) return
    // Glass that appeared under the press is the selection's lens from here on: it settles.
    if (apart) {
      apart = false
      leaving = false
      removeCallbacks(graceTimer)
    }
    if (!slide || next == null || old == null || !isShown) {
      target = next
      if (!lensActive || !touching) stopLens()
      refresh()
      return
    }
    startLens()
    target = next
    wake()
  }

  /** Glass appears under a press held on another option: it grows out of the press, already clear. */
  private fun appear() {
    holdPending = false
    if (!touching || lensActive || target == null || !isShown || optionCount() == 0) return
    val x = dragX ?: downX
    val y = dragY ?: downY
    val near = nearest(x, y)
    if (near < 0) return
    placeLens(clampGoal(x, y, near))
    bud.set(0f)
    press.set(1f)
    apart = true
    lensActive = true
    dragX = x
    dragY = y
    wake()
  }

  /** The press chose nothing: the glass goes back into the point it grew from, and the highlight returns. */
  private fun leave() {
    if (!apart || touching) return
    leaving = true
    wake()
  }

  private fun lensDown(x: Float, y: Float) {
    if (target == null || !isShown || optionCount() == 0) return
    val hit = optionAt(x, y)
    if (hit < 0) return
    removeCallbacks(holdTimer)
    removeCallbacks(graceTimer)
    // A new press ends glass that was on its way out.
    if (leaving) stopLens()
    touching = true
    moved = false
    downX = x
    downY = y
    lightX = x - mx.x
    lightY = y - my.x
    // The glass opens where the press lands. On the selected option the lens opens in place, at
    // once. On another, a quick tap sends the lens travelling as ever; held or dragged, the
    // press has glass appear under it.
    if (!lensActive && hit != selected) {
      holdPending = true
      postDelayed(holdTimer, HOLD)
    } else startLens()
    wake()
  }

  private fun optionAt(x: Float, y: Float): Int {
    for (i in 0 until optionCount()) {
      if (abs(x - options[i * 4]) <= options[i * 4 + 2] / 2f && abs(y - options[i * 4 + 1]) <= options[i * 4 + 3] / 2f) return i
    }
    return -1
  }

  private fun lensMove(x: Float, y: Float) {
    if (!touching) return
    if (!moved && abs(if (vertical) y - downY else x - downX) < 4f * density) return
    moved = true
    if (vertical) dragY = y else dragX = x
    // Dragged before it was held long enough: the glass appears now.
    if (holdPending) {
      removeCallbacks(holdTimer)
      appear()
    }
    // The lens is the finger's from here: a list around it must not scroll with the drag.
    parent?.requestDisallowInterceptTouchEvent(true)
    wake()
  }

  private fun lensUp(cancelled: Boolean) {
    if (!touching) return
    removeCallbacks(holdTimer)
    holdPending = false
    touching = false
    if (moved && (dragX != null || dragY != null) && !cancelled) {
      val near = nearest(dragX ?: mx.x, dragY ?: my.x)
      if (near >= 0 && near != selected) onLensSelect(mapOf("index" to near))
      else apart = false // Dragged back over the selected option, the glass settles on it like any dragged lens.
    }
    // Let go where it appeared: the tap that follows chooses the option. A press that is
    // cancelled, or one no choice follows, chooses nothing.
    if (apart) {
      if (cancelled) leave() else postDelayed(graceTimer, GRACE)
    }
    dragX = null
    dragY = null
    wake()
  }

  private fun stepLens(dt: Float): Boolean {
    val t = target ?: return false
    if (!lensActive) return false
    var goal = t
    val dragging = dragX != null || dragY != null
    if (dragging) {
      val px = dragX ?: mx.x
      val py = dragY ?: my.x
      val near = nearest(px, py)
      if (near >= 0) goal = clampGoal(px, py, near)
    } else if (apart) goal = floatArrayOf(mx.x, my.x, mw.x, mh.x) // Let go, it stays where it appeared.
    val spring = if (dragging) Springs.drag else Springs.slide
    val a = mx.step(goal[0], spring, dt)
    val b = my.step(goal[1], spring, dt)
    val c = mw.step(goal[2], spring, dt)
    val d = mh.step(goal[3], spring, dt)
    val round = cornerRadius
    val f = round != null && mr.step(round * density, spring, dt)
    // The lens stays clear until it is within 6 % of an option's size along its axis from its target.
    val traveling = !dragging && hypot(mx.x - goal[0], my.x - goal[1]) > (if (vertical) t[3] else t[2]) * 0.06f
    // A lens that arrives by itself is lit softly as it lands.
    if (wasTraveling && !traveling && !touching && !apart && !leaving) startFlash(0f, 0f, true, false, true, mh.x)
    wasTraveling = traveling
    // Glass apart from the selection stays clear, on its way out too.
    val open = touching || traveling || apart
    val e = press.step(if (open) 1f else 0f, Springs.press, dt)
    val g = bud.step(if (leaving) 0f else 1f, Springs.press, dt)
    // The selected highlight fades out while the glass is apart from it, and back as it leaves (140 ms).
    val wanted = if (apart && !leaving) 0f else 1f
    val fading = highlight != wanted
    if (fading) highlight = if (wanted > highlight) min(1f, highlight + dt / 0.14f) else max(0f, highlight - dt / 0.14f)
    if (leaving && bud.x < 0.02f) {
      stopLens()
      return false
    }
    val moving = a || b || c || d || e || f || g || fading
    // The lens has landed, and stays for as long as its light does.
    if (!moving && !touching && !apart && !lit) stopLens()
    return moving
  }

  /** The lens for this frame: GlassLens's `lens()`. At rest it is the flat highlight itself. */
  private fun travelLens(): Boolean {
    val t = target ?: return false
    if (width < 2 || height < 2) return false
    // Glass that appears apart from the selection grows out of the press, whole and already
    // clear: the open lens, scaled about its centre.
    val s = clampTo(bud.x, 0f, 1.15f)
    val p = clampTo(press.x, -0.12f, 1.15f)
    val pc = clamp01(press.x)
    val frost = 1f - pc
    val padX = 16f * density
    // Room for the larger of the lens and its target: it may travel between sizes.
    val tall = max(t[3], mh.x)
    val padTop = (tall * 0.3f + 6f * density).roundToInt().toFloat()
    val padBottom = (tall * 1.1f + 8f * density).roundToInt().toFloat()
    // The optics follow the lens's own height, so they scale as it changes size.
    val unit = max((mh.x / Travel.OPTION_UNITS) * max(s, 0.02f), 1e-3f)
    val swelled = 1f + Travel.H * p
    val hx = (mw.x / 2f) * (1f + Travel.W * p) * s
    val hy = (mh.x / 2f) * swelled * s
    val bevel = lerp(Travel.OPTION_UNITS * 0.42f, 62f * Travel.OPTICS, pc)
    val pill = cornerRadius == null
    // The highlight's corners, growing with the glass; a pill stays a pill.
    val radius = if (pill) 999f * density else min(mr.x * swelled * s, min(hx, hy))
    val m = lens
    m.reset()
    m.left = -padX
    m.top = -padTop
    m.width = width + 2f * padX
    m.height = height + padTop + padBottom
    m.unit = unit
    m.cx = padX + mx.x
    m.cy = padTop + my.x
    m.hx = hx
    m.hy = hy
    m.radius = radius
    m.bevel = if (pill) bevel else min(bevel, (radius / unit) * 1.2f)
    m.band = if (pill) null else bevel * 0.35f
    m.shadow = 0.12f * lerp(0.55f, 1f, pc)
    m.shadowSoftness = 34f * Travel.OPTICS * lerp(0.6f, 1f, pc)
    m.shadowOffset = 22f * Travel.OPTICS * lerp(0.5f, 1f, pc)
    m.strength = pc
    rgbOf(colorInt, m.color)
    rgbOf(surfaceInt, m.surface)
    m.edgeClear = 0f
    m.textured = true
    m.refract = lerp(6f, 37f, pc) * Travel.OPTICS * lerp(0.06f, 1f, pc)
    m.magnify = 0.12f * pc
    m.dispersion = 0.12f * pc
    m.blurCenter = lerp(0.35f, 4f, frost)
    m.blurEdge = lerp(2.2f, 4f, frost)
    m.frost = frost
    // What the lens's rim mirrors while it travels (clear): the page around the options.
    m.reflectionHeight = tall
    return s >= 0.02f
  }

  // ================================================================== the frame loop

  private fun wake() {
    if (!isAttachedToWindow) {
      settle()
      return
    }
    if (running) return
    running = true
    lastFrame = 0L
    Choreographer.getInstance().postFrameCallback(this)
  }

  private fun stop() {
    if (running) Choreographer.getInstance().removeFrameCallback(this)
    running = false
  }

  /** Off screen nothing moves: every spring is put where it is going. */
  private fun settle() {
    press.set(0f)
    growX.set(0f)
    growY.set(0f)
    scale.set(1f)
    drop.set(if (hasDroplet && dropletMode == 2) 1f else 0f)
    for (b in budSprings) b.set(drop.x)
    closing = if (drop.x > 0f) 0f else 1f
    settleLeft = 0f
    nod = 0f
    nodDue = false
    bend = 0f
    bendX = 1f
    bendY = 1f
    colorT = 1f
    light.set(0f)
    glow.set(0f)
    glowSpread.set(0f)
    flashHold = 0f
    flashLevel = 0f
    flashHeld = pressedProp
    pullX.set(0f)
    pullY.set(0f)
    driftX = 0f
    driftY = 0f
    stretchX = 1f
    stretchY = 1f
    touching = false
    pulling = false
    if (driver == TRAVEL) {
      holdPending = false
      dragX = null
      dragY = null
      wasTraveling = false
      target = boxOf(selected)
      stopLens()
    }
  }

  override fun doFrame(frameTimeNanos: Long) {
    if (!running) return
    val dt = if (lastFrame == 0L) 1f / 60f else min((frameTimeNanos - lastFrame) / 1e9f, 1f / 20f)
    lastFrame = frameTimeNanos
    var moving = when (driver) {
      LAYER -> stepLayer(dt)
      TRAVEL -> stepLens(dt)
      else -> false
    }
    moving = stepLight(dt) || moving
    moving = stepFlash(dt) || moving
    moving = stepPull(dt) || moving
    refresh()
    if (moving) Choreographer.getInstance().postFrameCallback(this) else running = false
  }

  /** Brings the lens of this frame and the view's own transform up to date, and asks for a draw. */
  private fun refresh() {
    if (width <= 0 || height <= 0) return
    hasLens = when (driver) {
      LAYER -> layerLens()
      TRAVEL -> travelLens()
      else -> frame?.let {
        lens.read(it, density)
        lens.width >= 2f && lens.height >= 2f
      } ?: false
    }
    // The host itself is scaled; the glass inside the layer is divided by that scale. The engine
    // writes the host's scale: its swell, times the stretch of a pull.
    val grow = if (hasLens) max(0.5f, lens.grow) else 1f
    scaleX = grow * stretchX
    scaleY = grow * stretchY
    translationX = if (abs(pullX.x) > 0.01f) pullX.x else 0f
    translationY = if (abs(pullY.x) > 0.01f) pullY.x else 0f
    invalidate()
  }

  override fun onPreDraw(): Boolean {
    if (Build.VERSION.SDK_INT < 29 || node == null || !isShown) return true
    if (backdrop == null && backdropTag != null) resolveBackdrop()
    // Scrolled off, or covered by its parents' edges: nothing of it is drawn, so nothing is worked out.
    if (!getLocalVisibleRect(visible)) {
      melt.valid = false
      return true
    }
    val own = ownBackdrop()
    val source = own ?: backdrop
    mine.reset()
    transformMatrixToGlobal(mine)
    val canSample = hasLens && lens.textured && source != null && source.ready
    if (canSample) {
      theirs.reset()
      source!!.transformMatrixToGlobal(theirs)
      if (mine.invert(inverse)) {
        toBackdrop.set(theirs)
        toBackdrop.postConcat(inverse)
        toBackdrop.getValues(scratch)
        var changed = !sampling || seenRecordings != source.recordings
        for (i in 0 until 9) if (abs(scratch[i] - lastToBackdrop[i]) > 1e-3f) changed = true
        if (changed) {
          System.arraycopy(scratch, 0, lastToBackdrop, 0, 9)
          seenRecordings = source.recordings
          sampling = true
          invalidate()
        }
        // Its own backdrop holds only what is in its own view: the page behind shows through from the scope's.
        val scope = if (own != null) backdrop else null
        if (scope != null && scope.ready) {
          theirs.reset()
          scope.transformMatrixToGlobal(theirs)
          toScope.set(theirs)
          toScope.postConcat(inverse)
          toScope.getValues(scratch)
          var moved = !scopeSampling || seenScope != scope.recordings
          for (i in 0 until 9) if (abs(scratch[i] - lastToScope[i]) > 1e-3f) moved = true
          if (moved) {
            System.arraycopy(scratch, 0, lastToScope, 0, 9)
            seenScope = scope.recordings
            scopeSampling = true
            invalidate()
          }
        } else if (scopeSampling) {
          scopeSampling = false
          invalidate()
        }
      }
      // What lies behind can change without this view being drawn again (a list scrolled under it):
      // a property that changes marks the layer as needing to be drawn again on this frame.
      val scope = if (scopeSampling) backdrop else null
      val scopeChanges = scope?.changes ?: -1
      if (source.isDirty || scope?.isDirty == true || seenChanges != source.changes || seenScopeChanges != scopeChanges) {
        seenChanges = source.changes
        seenScopeChanges = scopeChanges
        flip = !flip
        node.setCameraDistance(if (flip) 1281f else 1280f)
      }
    } else if (sampling) {
      sampling = false
      invalidate()
    }
    if (hasLens) {
      measureMelt()
      if (button && cohere()) invalidate()
      if (mirrors()) scheduleAround()
    }
    return true
  }

  /** A backdrop among this view's own leading children (the options under a travelling lens). */
  private fun ownBackdrop(): GlassBackdropView? {
    for (i in 0 until min(under, childCount)) (getChildAt(i) as? GlassBackdropView)?.let { return it }
    return null
  }

  // ================================================================== cohesion (COHESION)

  /** Where this glass is on screen, and what its neighbours share of its look (engine.ts `measure`). */
  private fun measureMelt() {
    val m = lens
    mine.getValues(scratch)
    val g = max(hypot(scratch[Matrix.MSCALE_X], scratch[Matrix.MSKEW_Y]) / max(stretchX, 1e-3f), 1e-3f)
    val at = floatArrayOf(m.left + m.cx, m.top + m.cy)
    mine.mapPoints(at)
    val radius = max(0f, min(m.radius, min(m.hx, m.hy) - 0.5f * density))
    val band = if (m.textured) (m.band ?: 0f) * m.unit else 0f
    val o = melt
    o.valid = isShown && m.width >= 2f && m.height >= 2f
    o.g = g
    o.sx = at[0]
    o.sy = at[1]
    o.x = at[0] + m.bodyX * g
    o.y = at[1]
    o.hx = max(m.hx, 0.5f * m.unit) * g
    o.hy = max(m.hy, 0.5f * m.unit) * g
    o.r = radius * g
    o.fr = min(max(radius, band), max(0f, min(m.hx, m.hy) - 0.5f * density)) * g
    o.rest = DESIGN_HEIGHT * m.unit * g
    o.du = m.unit * g
    System.arraycopy(m.color, 0, o.color, 0, 3)
    o.frost = if (m.textured) clamp01(m.frost) else 0f
    val line = m.border ?: m.color
    System.arraycopy(line, 0, o.line, 0, 3)
    val lineWidth = if (m.border != null) max(0f, m.borderWidth) else 0f
    o.lineAlpha = if (lineWidth > 0f) clamp01(m.borderAlpha) else 0f
    o.lineWidth = lineWidth * g
    o.refract = if (m.textured) m.refract else 0f
    o.textured = m.textured
    o.bevel = max(m.bevel, 2f)
    o.shadow = m.shadow * m.strength
    o.shadowSoft = m.shadowSoftness
    o.shadowOffset = m.shadowOffset
    val reached = reachOf(m)
    o.mirror = mirrorOf(m)
    o.mirrorDeep = max(0.01f, Mirror.DEPTH) * max(density, min(min(m.hx, m.hy), if (reached > 0f) reached else Float.MAX_VALUE)) * g
    o.mirrorReach = (if (o.mirror > 0f && m.reflectionHeight > 0f) reached else 0f) * g
    o.mirrorSoft = max(0f, Mirror.SOFT) * reached * g
    // Its light of a press, where it is on screen.
    glowOf(o.glow)
    if (o.glow[3] > 0f) {
      o.glow[0] = at[0] + o.glow[0] * g
      o.glow[1] = at[1] + o.glow[1] * g
      o.glow[2] = o.glow[2] * g
    }
    shineOf(o.light)
    if (o.light[3] > 0f) {
      o.light[0] = at[0] + o.light[0] * g
      o.light[1] = at[1] + o.light[1] * g
      o.light[2] = o.light[2] * g
    }
  }

  /**
   * The sheet of the page this glass lies in: its nearest scroller or backdrop. Only glass in the
   * same one melts together: a list that scrolls under a bar, or a page under what opened over it,
   * passes behind it and never touches it.
   */
  private fun layer(): ViewParent? = layerOf
  private var layerOf: ViewParent? = null
  private val visible = Rect()

  private fun findLayer(): ViewParent? {
    var at = parent
    while (at != null && at !is ScrollView && at !is HorizontalScrollView && at !is GlassBackdropView) at = at.parent
    return at
  }

  /** Works out this button's neighbours (engine.ts `cohere`); true when what its shader takes for them changed. */
  private fun cohere(): Boolean {
    val a = melt
    var count = 0
    if (a.valid && melts) {
      val found = ArrayList<Triple<GlassView, Float, FloatArray>>()
      for (ref in registry) {
        val other = ref.get() ?: continue
        if (other === this || !other.button || !other.melts || !other.hasLens || !other.melt.valid || !other.isShown) continue
        if (other.rootView !== rootView || other.layer() !== layer() || isAncestorOf(other) || other.isAncestorOf(this)) continue
        val b = other.melt
        val soft = Cohesion.softness(min(a.rest, b.rest) / density) * density
        if (soft <= 0f) continue
        val gap = max(abs(b.x - a.x) - a.hx - b.hx, abs(b.y - a.y) - a.hy - b.hy)
        // The bridge eases in as they near each other: none at `soft` apart, all of it at half that.
        val k = soft * (1f - smooth(0.5f, 1f, gap / soft))
        // Joined from the moment the bridge forms, fully once it has some body; for the light, by
        // as much as Cohesion.LIGHT lets it run on.
        if (k > 0.05f * density) found.add(Triple(other, gap, floatArrayOf(k, (1f - smooth(soft / 4f, soft / 2f, gap)) * clamp01(Cohesion.LIGHT))))
      }
      found.sortBy { it.second }
      for ((other, _, kj) in found.take(NEAR)) {
        nearValues(a, other, kj[0], kj[1], nearsNext, count * NEAR_VALUES)
        count++
      }
    }
    var changed = count != nearCount
    for (i in 0 until count * NEAR_VALUES) if (nearsNext[i] != nears[i]) changed = true
    if (changed) {
      System.arraycopy(nearsNext, 0, nears, 0, count * NEAR_VALUES)
      nearCount = count
    }
    return changed
  }

  /** What this glass takes for its neighbour (uNear… in the shader), in its own design units. */
  private fun nearValues(a: Melt, other: GlassView, k: Float, join: Float, out: FloatArray, at: Int) {
    val b = other.melt
    val to = 1f / a.du
    var i = at
    fun put(x: Float, y: Float, z: Float, w: Float) {
      out[i++] = x; out[i++] = y; out[i++] = z; out[i++] = w
    }
    put((b.x - a.sx) * to, (b.y - a.sy) * to, b.hx * to, b.hy * to)
    put(b.r * to, b.fr * to, max(k * to, 1e-3f), b.bevel * b.du * to)
    put(b.color[0], b.color[1], b.color[2], b.frost)
    put(b.line[0], b.line[1], b.line[2], b.lineAlpha)
    put(b.refract * b.du * to, if (b.textured) 1f else 0f, b.lineWidth * to, -PI.toFloat() / 2f)
    put(b.shadow, b.shadowSoft * b.du * to, b.shadowOffset * b.du * to, b.du * to)
    put(b.mirrorDeep * to, b.mirrorReach * to, b.mirrorSoft * to, if (a.mirror > 0f) b.mirror / a.mirror else 0f)
    if (b.glow[3] > 0f) put((b.glow[0] - a.sx) * to, (b.glow[1] - a.sy) * to, b.glow[2] * to, b.glow[3]) else put(0f, 0f, 1f, 0f)
    if (b.light[3] > 0f) put((b.light[0] - a.sx) * to, (b.light[1] - a.sy) * to, b.light[2] * to, b.light[3]) else put(0f, 0f, 1f, 0f)
    // Glass later in the tree is painted over glass before it.
    out[i++] = if (other.drawsAfter(this)) 1f else 0f
    out[i] = join
  }

  private fun isAncestorOf(other: View): Boolean {
    var up = other.parent
    while (up != null) {
      if (up === this) return true
      up = up.parent
    }
    return false
  }

  /** Whether this view is drawn after `other` (it lies over it where the two overlap). */
  private fun drawsAfter(other: View): Boolean {
    val mineUp = ArrayList<View>()
    var v: View? = this
    while (v != null) {
      mineUp.add(v)
      v = v.parent as? View
    }
    var child: View = other
    var up = other.parent as? ViewGroup
    while (up != null) {
      val at = mineUp.indexOf(up)
      if (at > 0) return up.indexOfChild(mineUp[at - 1]) > up.indexOfChild(child)
      child = up
      up = up.parent as? ViewGroup
    }
    return false
  }

  // ================================================================== the rim's mirror (MIRROR)

  /** How much a lens mirrors of its surroundings: only clear glass does. */
  private fun mirrorOf(m: Lens) = if (m.textured) m.strength * max(0f, m.tMirror) * clamp01((1f - m.frost) / 0.4f) else 0f

  /** How far the rim's edge looks (px). */
  private fun reachOf(m: Lens) = if (m.reflectionHeight > 0f) clampTo(m.reflectionHeight * Mirror.REACH, Mirror.REACH_MIN * density, max(Mirror.REACH_MIN, Mirror.REACH_MAX) * density) else 0f

  private fun mirrors() = Build.VERSION.SDK_INT >= 33 && shader != null && sampling && mirrorOf(lens) > 1e-3f && lens.reflectionHeight > 0f

  /**
   * The picture of what surrounds the glass is small and taken rarely: when it is first needed,
   * when the glass changes size, and while the page behind it changes, EVERY apart at most.
   */
  private fun scheduleAround() {
    val key = "${lens.width.roundToInt()}x${lens.height.roundToInt()}:${reachOf(lens).roundToInt()}"
    if (key != aroundKey) aroundDue = true
    // What is behind rode along with a scroll or moved by itself: only a new picture can tell.
    if (lens.reflectionLive || seenRecordings != aroundSeen || !toBackdropSame()) aroundDue = true
    if (!aroundDue || aroundPosted) return
    val wait = Mirror.EVERY - (SystemClock.uptimeMillis() - aroundAt)
    aroundPosted = true
    aroundKey = key
    postDelayed(takeAround, max(0L, if (aroundBitmap == null) 0L else wait))
  }

  private var aroundSeen = -1
  private val aroundMatrix = FloatArray(9)

  private fun toBackdropSame(): Boolean {
    for (i in 0 until 9) if (abs(aroundMatrix[i] - lastToBackdrop[i]) > 0.5f) return false
    return true
  }

  /** Paints the backdrop around the glass into a small bitmap, softened as far as the rim looks. */
  private fun capture() {
    if (Build.VERSION.SDK_INT < 33 || !isAttachedToWindow || !mirrors()) return
    val source = ownBackdrop() ?: backdrop ?: return
    val m = lens
    val reach = reachOf(m)
    // One texel is about half the patch a point of the rim gathers (Mirror.SOFT × the reach).
    val texel = max(reach * max(Mirror.SOFT, 0.1f) * 0.5f, 2f)
    val fullW = m.width + 2f * reach
    val fullH = m.height + 2f * reach
    val first = 0.25f
    val w0 = max(2, ceil(fullW * first).toInt())
    val h0 = max(2, ceil(fullH * first).toInt())
    if (w0 * h0 > 1_500_000) return
    try {
      var picture = Bitmap.createBitmap(w0, h0, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(picture)
      canvas.scale(first, first)
      canvas.translate(reach - m.left, reach - m.top)
      val to = Matrix()
      to.setValues(lastToBackdrop)
      canvas.concat(to)
      source.draw(canvas)
      // Halved until a texel is as wide as the patch: each step filters, so nothing flickers.
      var scale = first
      while (1f / (scale * 0.5f) <= texel && picture.width > 4 && picture.height > 4) {
        val half = Bitmap.createScaledBitmap(picture, max(2, picture.width / 2), max(2, picture.height / 2), true)
        if (half !== picture) picture.recycle()
        picture = half
        scale *= 0.5f
      }
      aroundBitmap?.recycle()
      aroundBitmap = picture
      aroundShader = BitmapShader(picture, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { filterMode = BitmapShader.FILTER_MODE_LINEAR }
      aroundBox[0] = -reach
      aroundBox[1] = -reach
      aroundBox[2] = fullW
      aroundBox[3] = fullH
    } catch (_: Throwable) {
      // A page that cannot be painted this way (a hardware bitmap in it) is mirrored as its surface colour.
      aroundShader = null
    }
    aroundAt = SystemClock.uptimeMillis()
    aroundDue = false
    aroundSeen = seenRecordings
    System.arraycopy(lastToBackdrop, 0, aroundMatrix, 0, 9)
    invalidate()
  }

  // ================================================================== drawing

  override fun dispatchDraw(canvas: Canvas) {
    glassDrawn = false
    drawingFront = false
    if (under <= 0 || childCount == 0) drawGlass(canvas)
    super.dispatchDraw(canvas)
    if (!glassDrawn) drawGlass(canvas)
    drawingFront = false
  }

  override fun drawChild(canvas: Canvas, child: View, drawingTime: Long): Boolean {
    if (!glassDrawn && indexOfChild(child) >= under) drawGlass(canvas)
    if (!glassDrawn || !hasLens) return super.drawChild(canvas, child, drawingTime)
    // What rides on the glass. Under a travelling lens it is cut to the lens's shape and fades as
    // the lens clears (the labels in the selected colour); on a layer it bends with a pulse.
    if (clipFront) {
      val alpha = clamp01(lens.frost)
      var drew = false
      if (apartHighlight() > 0.004f) {
        val save = canvas.saveLayerAlpha(highlightBounds, (apartHighlight() * 255f).toInt())
        canvas.clipPath(highlightPath)
        drew = super.drawChild(canvas, child, drawingTime)
        canvas.restoreToCount(save)
      }
      if (alpha <= 0.004f) return drew
      lensShape()
      val save = if (alpha < 0.996f) canvas.saveLayerAlpha(lensBounds, (alpha * 255f).toInt()) else canvas.save()
      canvas.clipPath(lensPath)
      drew = super.drawChild(canvas, child, drawingTime)
      canvas.restoreToCount(save)
      return drew
    }
    if (bendContent && (bendX != 1f || bendY != 1f)) {
      val save = canvas.save()
      canvas.scale(bendX, bendY, width / 2f, height / 2f)
      val drew = super.drawChild(canvas, child, drawingTime)
      canvas.restoreToCount(save)
      return drew
    }
    return super.drawChild(canvas, child, drawingTime)
  }

  private val highlightPath = Path()
  private val highlightBounds = RectF()

  /** How much of the flat highlight shows where the selection rests, while glass is apart from it. */
  private fun apartHighlight(): Float {
    if (driver != TRAVEL || !(apart || highlight < 1f)) return 0f
    val t = target ?: return 0f
    highlightBounds.set(t[0] - t[2] / 2f, t[1] - t[3] / 2f, t[0] + t[2] / 2f, t[1] + t[3] / 2f)
    val r = cornerRadius?.times(density) ?: min(t[2], t[3]) / 2f
    highlightPath.rewind()
    highlightPath.addRoundRect(highlightBounds, r, r, Path.Direction.CW)
    return highlight
  }

  private fun drawGlass(canvas: Canvas) {
    glassDrawn = true
    if (!hasLens || width <= 0 || height <= 0) return
    val showing = apartHighlight()
    if (showing > 0.004f) {
      highlightPaint.color = Color.argb((showing * 255f).toInt(), Color.red(colorInt), Color.green(colorInt), Color.blue(colorInt))
      canvas.drawPath(highlightPath, highlightPaint)
    }
    if (Build.VERSION.SDK_INT >= 33 && shader != null && node != null && canvas.isHardwareAccelerated) drawLens(canvas)
    else drawFlat(canvas)
  }

  /** The body's outline in the view's own px (for the flat look and for what rides on the lens). */
  private fun lensShape() {
    val m = lens
    val cx = m.left + m.cx + m.bodyX
    val cy = m.top + m.cy
    lensBounds.set(cx - m.hx, cy - m.hy, cx + m.hx, cy + m.hy)
    val most = min(m.hx, m.hy)
    val each = m.corners
    lensPath.rewind()
    if (each != null) {
      lensPath.addRoundRect(lensBounds, floatArrayOf(min(each[0], most), min(each[0], most), min(each[1], most), min(each[1], most), min(each[2], most), min(each[2], most), min(each[3], most), min(each[3], most)), Path.Direction.CW)
    } else {
      val r = min(m.radius, most)
      lensPath.addRoundRect(lensBounds, r, r, Path.Direction.CW)
    }
  }

  /** Without the lens shader: the kit's CSS fallback, a tinted shape with a line on its rim. */
  private fun drawFlat(canvas: Canvas) {
    val m = lens
    lensShape()
    val c = m.color
    val s = m.surface
    val cover = if (m.textured) clamp01(m.frost) else 1f
    val alpha = if (m.textured) max(cover, 0.72f) else 1f
    flatPaint.color = Color.argb(
      (alpha * 255f).toInt(),
      (lerp(s[0], c[0], cover) * 255f).toInt(),
      (lerp(s[1], c[1], cover) * 255f).toInt(),
      (lerp(s[2], c[2], cover) * 255f).toInt(),
    )
    val save = canvas.save()
    if (stretchX != 1f || stretchY != 1f) canvas.scale(1f / stretchX, 1f / stretchY, width / 2f, height / 2f)
    canvas.drawPath(lensPath, flatPaint)
    if (m.blob) {
      val bx = m.left + m.cx + m.bodyX + m.blobX
      val by = m.top + m.cy + m.blobY
      canvas.drawRoundRect(bx - m.blobHx, by - m.blobHy, bx + m.blobHx, by + m.blobHy, m.blobR, m.blobR, flatPaint)
    }
    val light = luminanceOf(c) > 0.5f
    val line = m.border
    val lineAlpha = if (line != null) m.borderAlpha else if (light) 0.08f else 0.16f
    flatLine.color = if (line != null) Color.argb((lineAlpha * 255f).toInt(), (line[0] * 255f).toInt(), (line[1] * 255f).toInt(), (line[2] * 255f).toInt())
    else Color.argb((lineAlpha * 255f).toInt(), if (light) 0 else 255, if (light) 0 else 255, if (light) 0 else 255)
    flatLine.strokeWidth = max(1f, density * 0.75f)
    canvas.drawPath(lensPath, flatLine)
    canvas.restoreToCount(save)
  }

  /** The flash of a press as a lens's `glow` (engine.ts flashOf): x, y, r in px from the centre, amount. */
  private fun glowOf(out: FloatArray) {
    val m = lens
    if (m.glowAmount > 0f) {
      out[0] = m.glowX; out[1] = m.glowY; out[2] = m.glowR; out[3] = m.glowAmount
      return
    }
    if (glow.x <= 0.004f) {
      out[0] = 0f; out[1] = 0f; out[2] = 1f; out[3] = 0f
      return
    }
    val t = Glow.tune(flashSmall, flashBrief)
    val k = max(0.5f, m.grow)
    val far = clamp01(glowSpread.x)
    val reach = if (flashChoice) t.selectReach + t.selectSpread * far else t.reach + t.spread * far
    out[0] = flashX / k
    out[1] = flashY / k
    out[2] = flashHeight * reach
    out[3] = max(0f, glow.x) * t.amount
  }

  /** The light of a press as the shader takes it (engine.ts shineOf): centre and radius in px, how white. */
  private fun shineOf(out: FloatArray) {
    val m = lens
    val shine = if (m.pointerLight) clamp01(light.x) else 0f
    if (shine <= 0f) {
      out[0] = 0f; out[1] = 0f; out[2] = 1f; out[3] = 0f
      return
    }
    val pageL = luminanceOf(m.surface)
    // (A press on a surface beside the control takes the surface's size, not the control's.)
    val side = if (lightOnBlob && m.blob) max(m.blobHx, m.blobHy) else max(m.hx, m.hy)
    val span = clampTo(Light.SIZE * 2f * side, Light.SIZE_MIN * density, max(Light.SIZE_MIN, Light.SIZE_MAX) * density)
    out[0] = lightX
    out[1] = lightY
    out[2] = span
    out[3] = shine * clamp01(lerp(Light.STRENGTH_DARK, Light.STRENGTH, smooth(0.25f, 0.6f, pageL)))
  }

  private val four = FloatArray(4)

  @RequiresApi(33)
  private fun drawLens(canvas: Canvas) {
    val node = node ?: return
    val shader = shader ?: return
    val m = lens
    val sx = stretchX
    val sy = stretchY
    val even = sx == 1f && sy == 1f
    val layerW = ceil(m.width).toInt()
    val layerH = ceil(m.height).toInt()
    if (layerW < 2 || layerH < 2) return
    node.setPosition(0, 0, layerW, layerH)
    node.setClipToBounds(false)

    val source = ownBackdrop() ?: backdrop
    val reads = sampling && m.textured && source != null && source.ready
    val recording = node.beginRecording()
    try {
      recording.drawColor(Color.TRANSPARENT)
      if (reads) {
        recording.save()
        recording.translate(-m.left, -m.top)
        // The stretch of a pull is undone on the layer and drawn by the lens itself: it stays a
        // pill with round ends, and bends what really lies behind it.
        if (!even) recording.scale(sx, sy, width / 2f, height / 2f)
        val scope = backdrop
        if (scopeSampling && scope != null && scope !== source && scope.ready) {
          recording.save()
          recording.concat(toScope)
          recording.drawRenderNode(scope.contentNode!!)
          recording.restore()
        }
        recording.concat(toBackdrop)
        recording.drawRenderNode(source!!.contentNode!!)
        recording.restore()
      }
    } finally {
      node.endRecording()
    }

    // ---- the frame's uniforms, as engine.ts `draw` sends them (lengths in design units) ----
    val unit = max(m.unit, 1e-3f)
    val half = 0.5f * density
    val hx = m.hx
    val hy = m.hy
    val r = m.textured
    val bezel = r && m.bezelDepth > 0f
    val radius = max(0f, min(m.radius, min(hx, hy) - half) / unit)
    val band = if (r) (if (bezel) m.bezelDepth / unit else (m.band ?: 0f)) else 0f
    val limit = max(0f, (min(hx, hy) - half) / unit)
    fun field(corner: Float) = min(max(corner, band), limit)
    val each = m.corners
    val tl = if (each != null) max(0f, min(each[0], min(hx, hy) - half) / unit) else radius
    val tr = if (each != null) max(0f, min(each[1], min(hx, hy) - half) / unit) else radius
    val br = if (each != null) max(0f, min(each[2], min(hx, hy) - half) / unit) else radius
    val bl = if (each != null) max(0f, min(each[3], min(hx, hy) - half) / unit) else radius

    set(shader, "uSize", layerW.toFloat(), layerH.toFloat())
    set(shader, "uUnit", unit)
    set(shader, "uDevicePx", 1f / unit)
    set(shader, "uCssPx", density / unit)
    set(shader, "uCenter", m.cx / unit, m.cy / unit)
    set(shader, "uHalf", max(hx / unit, 0.5f), max(hy / unit, 0.5f))
    set(shader, "uBand", band)
    set(shader, "uCorners", tl, tr, br, bl)
    set(shader, "uFieldCorners", field(tl), field(tr), field(br), field(bl))
    set(shader, "uBodyX", m.bodyX / unit)
    set(shader, "uDrop", m.dropX / unit, m.dropR / unit, m.dropK / unit)
    set(shader, "uDropCount", m.dropCount.toFloat())
    val drops = FloatArray(16)
    for (i in 0 until m.dropCount * 4) drops[i] = m.drops[i] / unit
    shader.setFloatUniform("uDrops", drops)
    val blob = m.blob
    set(shader, "uBlob", if (blob) m.blobX / unit else 0f, if (blob) m.blobY / unit else 0f, if (blob) m.blobHx / unit else 0f, if (blob) m.blobHy / unit else 0f)
    set(shader, "uBlobShape", if (blob) m.blobR / unit else 0f, if (blob) m.blobK / unit else 0f)
    set(shader, "uBlobNeck", if (blob) m.neckX / unit else 0f, if (blob) m.neckW / unit else 0f)
    set(shader, "uBlobFade", if (blob) m.fadeAmount else 0f, if (blob) m.fadeReach else 0.5f)
    val mat = blob && m.blobMaterial
    set(shader, "uBlobLine", if (mat) max(0f, m.blobBorderWidth) / unit else 0f, if (mat) clamp01(m.blobBorderAlpha) else 0f, if (mat) 1f else 0f, if (mat) clamp01(m.blobBorderShade) else 1f)
    // (Without a colour or a saturation of its own, the blob's glass has the body's.)
    val look = (if (mat) m.blobColor else null) ?: m.color
    set(shader, "uBlobLook", look[0], look[1], look[2], max(0f, (if (mat) m.blobSaturation else null) ?: m.tSaturation))
    set(shader, "uBevel", max(m.bevel, 2f))
    set(shader, "uRim", 0.55f * m.strength * m.tRim)
    set(shader, "uCaustic", 0.08f * m.strength * m.tCaustic)
    set(shader, "uInner", 0.1f * m.strength * m.tInner)
    set(shader, "uTopRefl", 0.3f * m.strength * m.tReflection)
    set(shader, "uTopBase", 0.02f * m.strength * m.tReflection)
    set(shader, "uRimWidth", max(0.05f, m.tRimWidth))
    set(shader, "uFresnel", 0.02f * m.tFresnel)
    // Only clear glass mirrors: in full while its own colour covers it no more than a clear
    // button's tint does (0.6), less as the cover grows, and not at all once the glass is its own colour.
    val clearness = if (r) clamp01((1f - m.frost) / 0.4f) else 0f
    val mirror = m.strength * max(0f, m.tMirror) * clearness
    val reached = reachOf(m)
    val around = if (mirror > 1e-3f && m.reflectionHeight > 0f) aroundShader else null
    val deep = (max(0.01f, Mirror.DEPTH) * max(density, min(min(hx, hy), if (reached > 0f) reached else Float.MAX_VALUE))) / unit
    set(shader, "uMirror", if (around != null) clamp01(Mirror.LINE) * mirror else 0f, if (around != null) Mirror.BAND * mirror else 0f, deep, clamp01(Mirror.DIM))
    set(shader, "uSoft", (max(0f, Mirror.SOFT) * reached) / unit)
    val shares = max(Mirror.NEAR + Mirror.MID + Mirror.FAR, 1e-3f)
    set(shader, "uSeen", Mirror.NEAR / shares, Mirror.MID / shares, Mirror.FAR / shares, max(0f, Mirror.GAIN))
    // The far side of the rim light takes the surroundings' colour on clear glass only.
    set(shader, "uBounce", max(0f, Mirror.BOUNCE), clamp01(Mirror.TINT) * clearness)
    set(shader, "uFall", max(0.05f, Mirror.FALL))
    set(shader, "uUnder", max(0f, Mirror.UNDER), max(Mirror.UNDER + 1e-3f, Mirror.UNDER_FULL))
    if (around != null) {
      shader.setInputShader("around", around)
      set(shader, "uAroundBox", aroundBox[0] / unit, aroundBox[1] / unit, aroundBox[2] / unit, aroundBox[3] / unit)
      set(shader, "uAroundSize", aroundBitmap!!.width.toFloat(), aroundBitmap!!.height.toFloat())
      set(shader, "uReach", reached / unit)
    } else {
      shader.setInputShader("around", blankShader)
      set(shader, "uAroundBox", 0f, 0f, 1f, 1f)
      set(shader, "uAroundSize", 1f, 1f)
      set(shader, "uReach", 0f)
    }
    set(shader, "uTextured", if (r) 1f else 0f)
    set(shader, "uRefract", if (r) m.refract else 0f)
    set(shader, "uMag", if (r) m.magnify else 0f)
    set(shader, "uDisp", if (r) m.dispersion else 0f)
    set(shader, "uBlurCenter", if (r) m.blurCenter else 0f)
    set(shader, "uBlurEdge", if (r) m.blurEdge else 0f)
    // Blur level follows screen density (reference: 2.27 device px per design unit).
    set(shader, "uBlurShift", ln(max(unit / 2.27f, 1e-3f)) / LN2)
    set(shader, "uFrost", if (r) m.frost else 0f)
    val sigma = if (r) max(0f, m.blur) else 0f
    set(shader, "uFrostMix", clamp01(m.blurMix))
    // One even frost over the whole lens is blurred before the shader; any other is gathered in it.
    val pre = reads && sigma > 0.6f && m.blurMix >= 1f && m.tFrostEdge == 1f && !mat
    set(shader, "uFrostPre", if (pre) 1f else 0f)
    // A wide frost gathered from 32 readings would show them as a pattern: the picture is softened
    // first by as much as the readings lie apart, and the readings gather the rest.
    // (A blob with glass of its own shares that picture with the lens: it is softened for the wider frost of
    // the two, as far as the other is frosted as much, or is covered by its colour so it doesn't show there.)
    val ownSigma = if (mat && r) max(0f, m.blobBlur) else 0f
    val widest = max(sigma, ownSigma)
    val shared = if (mat) min(takesSoft(m.frost, sigma, widest), takesSoft(m.blobFrost, ownSigma, widest)) else 1f
    val soften = if (!pre && reads && widest > 3f) widest * 0.62f * shared else 0f
    set(shader, "uFrostBlur", sqrt(max(0f, sigma * sigma - soften * soften)) / unit)
    set(shader, "uBlobMat", if (mat) clamp01(m.blobFrost) else 0f, sqrt(max(0f, ownSigma * ownSigma - soften * soften)) / unit, max(0.05f, if (mat) m.blobBendCurve else 1.6f), 0.35f * max(0.05f, if (mat) m.blobBendDepth else 1f))
    val root = rootView
    val radial = if (r) max(0f, m.radial) else 0f
    set(shader, "uRadial", (radial * root.width) / unit, (radial * root.height) / unit)
    set(shader, "uBezel", if (bezel) m.bezelDepth / unit else 0f, if (bezel) m.bezelBend / unit else 0f, if (bezel) clampTo(m.bezelZoom, 0.25f, 8f) else 1f, if (bezel) max(0f, m.bezelSplit) else 0f)
    set(shader, "uBezelShine", if (bezel) clamp01(m.bezelShine) else 0f)
    set(shader, "uBendCurve", max(0.05f, m.tBendCurve))
    set(shader, "uEdgeBand", 0.35f * max(0.05f, m.tBendDepth))
    set(shader, "uSaturation", max(0f, m.tSaturation))
    set(shader, "uFrostEdge", max(0.05f, m.tFrostEdge))
    set(shader, "uShadow", m.shadow * m.strength)
    set(shader, "uShadowSoft", max(m.shadowSoftness, 0.5f))
    set(shader, "uShadowOffset", m.shadowOffset)
    set(shader, "uShadowFlush", if (m.shadowFlush) 1f else 0f)
    set(shader, "uSurface", m.surface[0], m.surface[1], m.surface[2])
    set(shader, "uColor", m.color[0], m.color[1], m.color[2])
    set(shader, "uEdgeClear", m.edgeClear)
    val line = m.border ?: m.color
    set(shader, "uBorder", line[0], line[1], line[2])
    // Under an outline the border line is as much wider as the outline covers of it.
    val outline = m.outline
    val outlined = if (outline != null && m.outlineAlpha > 0f) max(0f, m.outlineWidth) else 0f
    set(shader, "uBorderWidth", if (m.border != null) (max(0f, m.borderWidth) + outlined) / unit else 0f)
    val edge = outline ?: m.color
    set(shader, "uOutline", edge[0], edge[1], edge[2], if (outlined > 0f) clamp01(m.outlineAlpha) else 0f)
    set(shader, "uOutlineWidth", outlined / unit)
    set(shader, "uBorderAlpha", clamp01(m.borderAlpha))
    // There is no cursor on a phone: the rim is lit as in a studio, from above.
    set(shader, "uLightDir", cos(-PI.toFloat() / 2f), sin(-PI.toFloat() / 2f))
    set(shader, "uLightMix", 0f)
    glowOf(four)
    set(shader, "uGlow", four[0] / unit, four[1] / unit, four[2] / unit, max(0f, four[3]))
    val halo = if (m.glowAmount > 0f) m.glowHalo else if (flashHalo && glow.x > 0.004f) 1 else 0
    set(shader, "uGlowHalo", halo.toFloat(), clamp01(if (m.glowAmount > 0f) m.glowHaloAmount else Glow.tune(flashSmall, flashBrief).halo))
    set(shader, "uGlowBlob", clamp01(m.glowBlob))
    shineOf(four)
    set(shader, "uLight", four[0] / unit, four[1] / unit, four[2] / unit, four[3])
    // The glass it melts into, as its shader takes them.
    val count = if (button) nearCount else 0
    set(shader, "uNearCount", count.toFloat())
    set(shader, "uNearFade", max(0.01f, Cohesion.LIGHT_FADE))
    for (j in 0 until 9) {
      val packed = FloatArray(NEAR * 4)
      for (i in 0 until count) System.arraycopy(nears, i * NEAR_VALUES + j * 4, packed, i * 4, 4)
      shader.setFloatUniform(NEAR_NAMES[j], packed)
    }
    val pairs = FloatArray(NEAR * 2)
    for (i in 0 until count) {
      pairs[i * 2] = nears[i * NEAR_VALUES + 36]
      pairs[i * 2 + 1] = nears[i * NEAR_VALUES + 37]
    }
    shader.setFloatUniform("uNearPair", pairs)

    var effect = RenderEffect.createRuntimeShaderEffect(shader, "content")
    if (pre) {
      // (Android's blur radius is not the deviation: sigma = 0.57735 × radius + 0.5.)
      val blurRadius = max((sigma * min(1f, max(0.05f, m.tFrostEdge)) - 0.5f) / 0.57735f, 0.1f)
      effect = RenderEffect.createChainEffect(effect, RenderEffect.createBlurEffect(blurRadius, blurRadius, Shader.TileMode.MIRROR))
    }
    if (soften > 0.6f) {
      val blurRadius = max((soften - 0.5f) / 0.57735f, 0.1f)
      effect = RenderEffect.createChainEffect(effect, RenderEffect.createBlurEffect(blurRadius, blurRadius, Shader.TileMode.MIRROR))
    }
    node.setRenderEffect(effect)

    val save = canvas.save()
    if (!even) canvas.scale(1f / sx, 1f / sy, width / 2f, height / 2f)
    canvas.translate(m.left, m.top)
    if (reads || still == null) canvas.drawRenderNode(node)
    else {
      still.setPosition(0, 0, layerW, layerH)
      still.beginRecording().drawRenderNode(node)
      still.endRecording()
      canvas.drawRenderNode(still)
    }
    canvas.restoreToCount(save)
  }

  /** How far a glass of this cover and frost can stand on a picture softened for a frost of `widest`. */
  private fun takesSoft(cover: Float, sigma: Float, widest: Float) = max(clamp01((cover - 0.6f) / 0.3f), clamp01(sigma / max(widest, 1e-3f)))

  private fun set(shader: RuntimeShader, name: String, vararg values: Float) {
    if (Build.VERSION.SDK_INT < 33) return
    when (values.size) {
      1 -> shader.setFloatUniform(name, values[0])
      2 -> shader.setFloatUniform(name, values[0], values[1])
      3 -> shader.setFloatUniform(name, values[0], values[1], values[2])
      else -> shader.setFloatUniform(name, values[0], values[1], values[2], values[3])
    }
  }

  private fun createShader(): RuntimeShader? = try {
    if (Build.VERSION.SDK_INT >= 33) RuntimeShader(GLASS_AGSL) else null
  } catch (error: Throwable) {
    android.util.Log.e("LiquidGlass", "The lens shader did not compile; glass is drawn flat.", error)
    null
  }

  // A glass view's children are laid out by React; Android's own pass must not move them.
  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {}

  // Nor is their size Android's to decide: a LinearLayout measuring its children would hand a
  // text whatever width the ones before it left over, and the text would wrap again to fit.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  companion object {
    private const val LAYER = 0
    private const val TRAVEL = 1
    private const val FRAME = 2
    private const val DESIGN_HEIGHT = 120f
    private const val NEAR = 4
    /** Per neighbour: nine vec4, then whether its layer lies over this one's and how joined the two are. */
    private const val NEAR_VALUES = 9 * 4 + 2
    private val NEAR_NAMES = arrayOf("uNear", "uNearShape", "uNearTint", "uNearLine", "uNearLook", "uNearShade", "uNearMirror", "uNearGlow", "uNearLight")
    private const val LN2 = 0.6931472f
    /** A press on another option is held this long (ms) before glass appears under it. */
    private const val HOLD = 100L
    /** The tap that chooses comes right after the press is let go: this long (ms) without one, and the glass that appeared goes out. */
    private const val GRACE = 80L
    /** The press that the innermost glass has taken. */
    private var claimed = -1L
    /** Every glass on screen, for buttons to find their neighbours. */
    private val registry = ArrayList<WeakReference<GlassView>>()
    private val blankShader: Shader by lazy {
      BitmapShader(Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888), Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
    }
  }
}
