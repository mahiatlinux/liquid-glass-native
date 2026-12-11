package expo.modules.liquidglass

import android.os.Build
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LiquidGlassModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LiquidGlass")

    /** Whether this device draws the lens (Android 13+). Below it the glass is flat. */
    Constant("lens") { Build.VERSION.SDK_INT >= 33 }

    View(GlassBackdropView::class) {
      Name("GlassBackdropView")
    }

    View(GlassEdgeView::class) {
      Name("GlassEdgeView")

      Prop("radius") { view: GlassEdgeView, radius: Float -> view.radius = radius }
      Prop("line") { view: GlassEdgeView, line: Float -> view.line = line }
      Prop("sheen") { view: GlassEdgeView, sheen: Float -> view.sheen = sheen }
      Prop("colors") { view: GlassEdgeView, colors: List<Double> ->
        view.topLight = colors.getOrElse(0) { 0.0 }.toLong().toInt()
        view.sideLight = colors.getOrElse(1) { 0.0 }.toLong().toInt()
        view.bottomLight = colors.getOrElse(2) { 0.0 }.toLong().toInt()
      }
      OnViewDidUpdateProps { view: GlassEdgeView -> view.changed() }
    }

    View(GlassPageView::class) {
      Name("GlassPageView")

      Prop("pageTag") { view: GlassPageView, tag: Int? -> view.setPageTag(tag) }

      AsyncFunction("setField") { view: GlassPageView, field: Map<String, Any?>? -> view.setField(field) }
      AsyncFunction("lean") { view: GlassPageView, gather: Double, haze: Double, along: Double, ring: Double -> view.lean(gather.toFloat(), haze.toFloat(), along.toFloat(), ring.toFloat()) }
      AsyncFunction("startTurn") { view: GlassPageView, turn: Map<String, Any?> -> view.startTurn(turn) }
      AsyncFunction("strike") { view: GlassPageView, promise: Promise -> view.strike { promise.resolve(it) } }
      AsyncFunction("go") { view: GlassPageView, keepOld: Boolean, promise: Promise -> view.go(keepOld) { promise.resolve(null) } }
      AsyncFunction("endTurn") { view: GlassPageView -> view.endTurn() }
    }

    View(GlassView::class) {
      Name("GlassView")
      Events("onLensSelect", "onGlassPress")

      Prop("config") { view: GlassView, config: Map<String, Any?>? -> view.setConfig(config ?: emptyMap()) }
      Prop("backdropTag") { view: GlassView, tag: Int? -> view.setBackdropTag(tag) }
      Prop("options") { view: GlassView, options: List<Double>? -> view.setOptions(options) }
      Prop("selected") { view: GlassView, index: Int? -> view.setSelected(index) }
      Prop("frame") { view: GlassView, frame: Map<String, Any?>? -> view.setFrame(frame) }
      Prop("held") { view: GlassView, held: Boolean? -> view.setHeld(held == true) }
      Prop("disabled") { view: GlassView, disabled: Boolean? -> view.setDisabled(disabled == true) }

      AsyncFunction("setFrame") { view: GlassView, frame: Map<String, Any?>? -> view.setFrame(frame) }
      AsyncFunction("pulse") { view: GlassView, hold: Double? -> view.pulse(hold) }
      AsyncFunction("nod") { view: GlassView -> view.nod() }
      AsyncFunction("flash") { view: GlassView, options: Map<String, Any?>? -> view.flash(options) }
    }
  }
}
