package expo.modules.liquidglass

import android.graphics.Color

/**
 * One frame of one glass shape: the engine's GlassLens (engine.ts). Lengths are device px with
 * the layer's top-left as origin, except those the engine keeps in design units (the bevel, the
 * band, the shadow's softness and offset, the bend and the clear blur), which stay in them.
 */
internal class Lens {
  /** The layer inside the view: where its top-left lies from the view's, and its size. */
  var left = 0f
  var top = 0f
  var width = 0f
  var height = 0f
  /** Device px per design unit. */
  var unit = 1f
  var cx = 0f
  var cy = 0f
  var hx = 0f
  var hy = 0f
  var radius = 999f
  var corners: FloatArray? = null
  var bodyX = 0f
  /** Separated droplet: centre x from the lens centre, radius, bridge softness. r = 0: none. */
  var dropX = 0f
  var dropR = 0f
  var dropK = 0f
  /** Up to four more droplets: x, y, r, k each. */
  val drops = FloatArray(16)
  var dropCount = 0
  /** A second rounded box melted into the body: centre from the body's, half size, radius, softness (k = 0: none). */
  var blob = false
  var blobX = 0f
  var blobY = 0f
  var blobHx = 0f
  var blobHy = 0f
  var blobR = 0f
  var blobK = 0f
  var neckX = 0f
  var neckW = 0f
  var fadeAmount = 0f
  var fadeReach = 0.5f
  /** The blob's own glass, when it is not the body's. */
  var blobMaterial = false
  var blobFrost = 0f
  var blobBlur = 0f
  var blobBendCurve = 1.6f
  var blobBendDepth = 1f
  var blobBorderAlpha = 0f
  var blobBorderWidth = 0f
  var blobColor: FloatArray? = null
  var blobSaturation: Float? = null
  var blobBorderShade = 1f
  /** Design units. */
  var bevel = 50.4f
  var band: Float? = null
  var shadow = 0f
  var shadowSoftness = 20.4f
  var shadowOffset = 11f
  var shadowFlush = false
  var strength = 1f
  val color = floatArrayOf(1f, 1f, 1f)
  val surface = floatArrayOf(1f, 1f, 1f)
  var edgeClear = 0.2f
  var border: FloatArray? = null
  var borderAlpha = 1f
  var borderWidth = 1f
  var outline: FloatArray? = null
  var outlineAlpha = 0f
  var outlineWidth = 1f
  /** Textured lens: bends what lies beneath. */
  var textured = true
  var refract = 44f
  var magnify = 0f
  var dispersion = 0.12f
  var blurCenter = 0.35f
  var blurEdge = 2.2f
  var frost = 0.6f
  /** Frost in device px (a gaussian deviation). */
  var blur = 0f
  var blurMix = 1f
  var radial = 0f
  var bezelDepth = 0f
  var bezelBend = 0f
  var bezelZoom = 1f
  var bezelSplit = 0f
  var bezelShine = 0f
  /** The rim mirrors the page around the glass: its height at rest in device px (0 = no mirror). */
  var reflectionHeight = 0f
  var reflectionLive = false
  var tRim = 1f
  var tRimWidth = 1f
  var tFresnel = 1f
  var tInner = 1f
  var tReflection = 1f
  var tCaustic = 1f
  var tMirror = 1f
  var tBendCurve = 1.6f
  var tBendDepth = 1f
  var tSaturation = 1f
  var tFrostEdge = 1f
  /** Light let in at one point: centre from the body's centre, reach (device px), how strong. */
  var glowX = 0f
  var glowY = 0f
  var glowR = 0f
  var glowAmount = 0f
  var glowBlob = 1f
  var glowHalo = 0
  var glowHaloAmount = 0f
  var pointerLight = true
  /** The host's own scale (a swell); the pull's stretch is multiplied on. */
  var grow = 1f

  fun reset() {
    corners = null
    bodyX = 0f
    dropR = 0f
    dropCount = 0
    blob = false
    blobMaterial = false
    blobColor = null
    blobSaturation = null
    neckW = 0f
    fadeAmount = 0f
    band = null
    shadowFlush = false
    border = null
    outline = null
    outlineAlpha = 0f
    radial = 0f
    bezelDepth = 0f
    bezelShine = 0f
    reflectionHeight = 0f
    reflectionLive = false
    tRim = 1f; tRimWidth = 1f; tFresnel = 1f; tInner = 1f; tReflection = 1f; tCaustic = 1f; tMirror = 1f
    tBendCurve = 1.6f; tBendDepth = 1f; tSaturation = 1f; tFrostEdge = 1f
    glowAmount = 0f
    glowHalo = 0
    glowBlob = 1f
    pointerLight = true
    grow = 1f
    blurMix = 1f
    blur = 0f
    magnify = 0f
    edgeClear = 0.2f
    borderAlpha = 1f
    borderWidth = 1f
    outlineWidth = 1f
  }

  /**
   * Reads a frame sent from JS: the engine's GlassLens as it is written there (CSS px and design
   * units, colours as [r, g, b] 0–1), made device px with `density`.
   */
  fun read(m: Map<String, Any?>, density: Float) {
    reset()
    fun n(map: Map<String, Any?>, key: String, fallback: Float) = (map[key] as? Number)?.toFloat() ?: fallback
    fun px(map: Map<String, Any?>, key: String, fallback: Float = 0f) = ((map[key] as? Number)?.toFloat() ?: fallback) * density
    @Suppress("UNCHECKED_CAST")
    fun obj(map: Map<String, Any?>, key: String) = map[key] as? Map<String, Any?>
    fun rgb(value: Any?, into: FloatArray): Boolean {
      val list = value as? List<*> ?: return false
      if (list.size < 3) return false
      for (i in 0 until 3) into[i] = (list[i] as? Number)?.toFloat() ?: 0f
      return true
    }
    left = px(m, "left")
    top = px(m, "top")
    width = px(m, "width")
    height = px(m, "height")
    unit = n(m, "unit", 1f) * density
    cx = px(m, "cx")
    cy = px(m, "cy")
    hx = px(m, "hx")
    hy = px(m, "hy")
    radius = px(m, "radius", 999f)
    (m["corners"] as? List<*>)?.takeIf { it.size == 4 }?.let { list -> corners = FloatArray(4) { ((list[it] as? Number)?.toFloat() ?: 0f) * density } }
    bodyX = px(m, "bodyX")
    obj(m, "droplet")?.let {
      dropX = px(it, "x")
      dropR = px(it, "r")
      dropK = px(it, "k")
    }
    (m["droplets"] as? List<*>)?.let { list ->
      dropCount = minOf(4, list.size)
      for (i in 0 until dropCount) {
        @Suppress("UNCHECKED_CAST")
        val d = list[i] as? Map<String, Any?> ?: continue
        drops[i * 4] = px(d, "x")
        drops[i * 4 + 1] = px(d, "y")
        drops[i * 4 + 2] = px(d, "r")
        drops[i * 4 + 3] = px(d, "k")
      }
    }
    obj(m, "blob")?.let { b ->
      blob = true
      blobX = px(b, "x")
      blobY = px(b, "y")
      blobHx = px(b, "hx")
      blobHy = px(b, "hy")
      blobR = px(b, "r")
      blobK = px(b, "k")
      obj(b, "neck")?.let {
        neckX = px(it, "x")
        neckW = px(it, "w")
      }
      obj(b, "fade")?.let {
        fadeAmount = n(it, "amount", 0f)
        fadeReach = n(it, "reach", 0.5f)
      }
      obj(b, "material")?.let { mat ->
        blobMaterial = true
        blobFrost = n(mat, "frost", 0f)
        blobBlur = px(mat, "blur")
        blobBendCurve = n(mat, "bendCurve", 1.6f)
        blobBendDepth = n(mat, "bendDepth", 1f)
        blobBorderAlpha = n(mat, "borderAlpha", 0f)
        blobBorderWidth = px(mat, "borderWidth")
        FloatArray(3).let { c -> if (rgb(mat["color"], c)) blobColor = c }
        blobSaturation = (mat["saturation"] as? Number)?.toFloat()
        blobBorderShade = n(mat, "borderShade", 1f)
      }
    }
    bevel = n(m, "bevel", 50.4f)
    band = (m["band"] as? Number)?.toFloat()
    shadow = n(m, "shadow", 0f)
    shadowSoftness = n(m, "shadowSoftness", 20.4f)
    shadowOffset = n(m, "shadowOffset", 11f)
    shadowFlush = m["shadowFlush"] == true
    strength = n(m, "strength", 1f)
    rgb(m["color"], color)
    rgb(m["surface"], surface)
    edgeClear = n(m, "edgeClear", 0.2f)
    FloatArray(3).let { c -> if (rgb(m["border"], c)) border = c }
    borderAlpha = n(m, "borderAlpha", 1f)
    borderWidth = n(m, "borderWidth", 1f) * density
    obj(m, "outline")?.let { o ->
      FloatArray(3).let { c -> if (rgb(o["color"], c)) outline = c }
      outlineAlpha = n(o, "alpha", 0f)
      outlineWidth = n(o, "width", 1f) * density
    }
    val r = obj(m, "refraction")
    textured = r != null
    if (r != null) {
      refract = n(r, "refract", 0f)
      magnify = n(r, "magnify", 0f)
      dispersion = n(r, "dispersion", 0f)
      blurCenter = n(r, "blurCenter", 0f)
      blurEdge = n(r, "blurEdge", 0f)
      frost = n(r, "frost", 0f)
      blur = px(r, "blur")
      blurMix = n(r, "blurMix", 1f)
      radial = n(r, "radial", 0f)
      obj(r, "bezel")?.let { b ->
        bezelDepth = px(b, "depth")
        bezelBend = px(b, "bend")
        bezelZoom = n(b, "zoom", 1f)
        bezelSplit = n(b, "split", 0f)
        bezelShine = n(b, "shine", 0f)
      }
    }
    obj(m, "reflection")?.let {
      reflectionHeight = px(it, "height")
      reflectionLive = it["live"] == true
    }
    obj(m, "tune")?.let { t ->
      tRim = n(t, "rim", 1f)
      tRimWidth = n(t, "rimWidth", 1f)
      tFresnel = n(t, "fresnel", 1f)
      tInner = n(t, "inner", 1f)
      tReflection = n(t, "reflection", 1f)
      tCaustic = n(t, "caustic", 1f)
      tMirror = n(t, "mirror", 1f)
      tBendCurve = n(t, "bendCurve", 1.6f)
      tBendDepth = n(t, "bendDepth", 1f)
      tSaturation = n(t, "saturation", 1f)
      tFrostEdge = n(t, "frostEdge", 1f)
    }
    obj(m, "glow")?.let { g ->
      glowX = px(g, "x")
      glowY = px(g, "y")
      glowR = px(g, "r")
      glowAmount = n(g, "amount", 0f)
      glowBlob = n(g, "blob", 1f)
      obj(g, "halo")?.let { h ->
        glowHalo = if (h["around"] == "blob" && blob) 2 else 1
        glowHaloAmount = n(h, "amount", 0f)
      }
    }
    pointerLight = m["pointerLight"] != false
    grow = n(m, "grow", 1f)
  }
}

internal fun rgbOf(color: Int, into: FloatArray) {
  into[0] = Color.red(color) / 255f
  into[1] = Color.green(color) / 255f
  into[2] = Color.blue(color) / 255f
}

internal fun luminanceOf(c: FloatArray) = 0.2126f * c[0] + 0.7152f * c[1] + 0.0722f * c[2]
