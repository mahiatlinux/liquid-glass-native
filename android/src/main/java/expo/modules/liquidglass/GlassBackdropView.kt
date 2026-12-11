package expo.modules.liquidglass

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.RenderNode
import android.os.Build
import android.view.View
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * What glass looks through. Its children are recorded into a RenderNode of their own, which a
 * GlassView elsewhere in the tree draws again through its lens. Nothing is copied: the node is
 * the children's own display list, so the glass shows them live (a list scrolling, a video).
 *
 * A GlassView must never sit inside the backdrop it reads: the picture would contain itself.
 */
@SuppressLint("ViewConstructor")
class GlassBackdropView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /** The children's picture; null below Android 10, where glass is drawn flat. */
  internal val contentNode: RenderNode? = if (Build.VERSION.SDK_INT >= 29) RenderNode("LiquidGlassBackdrop") else null

  /** Counts the recordings, so glass that drew before the first one knows to draw again. */
  internal var recordings = 0
    private set

  /** Counts what has changed inside: anything drawn again, moved or scrolled. */
  internal var changes = 0
    private set

  internal val ready: Boolean
    get() = Build.VERSION.SDK_INT >= 29 && isAttachedToWindow && contentNode?.hasDisplayList() == true

  override fun onDescendantInvalidated(child: View, target: View) {
    changes++
    super.onDescendantInvalidated(child, target)
  }

  override fun dispatchDraw(canvas: Canvas) {
    val node = contentNode
    if (Build.VERSION.SDK_INT < 29 || node == null || !canvas.isHardwareAccelerated || width <= 0 || height <= 0) {
      super.dispatchDraw(canvas)
      return
    }
    node.setPosition(0, 0, width, height)
    val recording = node.beginRecording()
    try {
      super.dispatchDraw(recording)
    } finally {
      node.endRecording()
    }
    recordings++
    canvas.drawRenderNode(node)
  }

  // The children are laid out by React; Android's own pass (ExpoView is a LinearLayout) must not move them.
  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {}

  // Nor is their size Android's to decide: a LinearLayout measuring its children would hand a
  // text whatever width the ones before it left over, and the text would wrap again to fit.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    // Whatever read this backdrop must not keep drawing a picture that no longer changes.
    if (Build.VERSION.SDK_INT >= 29) contentNode?.discardDisplayList()
  }
}
