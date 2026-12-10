package expo.modules.liquidglass

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.max
import kotlin.math.min

/**
 * The light on the edge of a still pane: one line round its inside, bright along the top and
 * fainter down its sides. It is a single stroke with a gradient, which the GPU draws by itself.
 * (An inset box shadow looks the same, but is painted in software and sent to the GPU as a picture
 * of the whole pane, again on every frame in which glass moves over it.)
 */
@SuppressLint("ViewConstructor")
class GlassEdgeView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var radius = 0f
  var line = 0.5f
  var topLight = 0
  var sideLight = 0
  var bottomLight = 0

  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

  init {
    setWillNotDraw(false)
  }

  fun changed() {
    paint.shader = null
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    paint.shader = null
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    if (width <= 0 || height <= 0) return
    val density = resources.displayMetrics.density
    val w = max(1f, line * density)
    // The light leaves the line as it turns down round the corners.
    val corner = min(radius * density, min(width, height) / 2f)
    if (paint.shader == null) {
      val turn = (corner / height).coerceIn(0.01f, 0.5f)
      paint.shader = LinearGradient(0f, 0f, 0f, height.toFloat(), intArrayOf(topLight, sideLight, sideLight, bottomLight), floatArrayOf(0f, turn, 1f - turn, 1f), Shader.TileMode.CLAMP)
    }
    paint.strokeWidth = w
    val r = max(0f, corner - w / 2f)
    canvas.drawRoundRect(w / 2f, w / 2f, width - w / 2f, height - w / 2f, r, r, paint)
  }
}
