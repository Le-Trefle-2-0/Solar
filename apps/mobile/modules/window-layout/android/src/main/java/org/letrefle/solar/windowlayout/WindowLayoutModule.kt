package org.letrefle.solar.windowlayout

import android.app.Activity
import androidx.core.content.ContextCompat
import androidx.core.util.Consumer
import androidx.window.java.layout.WindowInfoTrackerCallbackAdapter
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import androidx.window.layout.WindowLayoutInfo
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Where a foldable's fold or hinge lies in Solar's window, in density-independent pixels, so the
 * two columns of Écoutes, Planning and Historique can meet on it rather than be cut by it.
 * Nothing on phones that do not fold.
 */
class WindowLayoutModule : Module() {
  private var tracker: WindowInfoTrackerCallbackAdapter? = null
  private var trackedActivity: Activity? = null
  private var last: Map<String, Any?>? = null

  private val consumer = Consumer<WindowLayoutInfo> { info ->
    val activity = trackedActivity ?: return@Consumer
    val density = activity.resources.displayMetrics.density
    val fold = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull()
    last = fold?.let {
      mapOf(
        "left" to it.bounds.left / density,
        "top" to it.bounds.top / density,
        "right" to it.bounds.right / density,
        "bottom" to it.bounds.bottom / density,
        "vertical" to (it.orientation == FoldingFeature.Orientation.VERTICAL),
        // A hinge, or a screen folded at an angle: content on both sides would be cut
        "separating" to it.isSeparating,
        "halfOpened" to (it.state == FoldingFeature.State.HALF_OPENED),
      )
    }
    sendEvent("onFoldChange", mapOf("fold" to last))
  }

  override fun definition() = ModuleDefinition {
    Name("WindowLayout")

    Events("onFoldChange")

    Function("getFold") { last }

    OnActivityEntersForeground { track() }

    OnActivityDestroys { untrack() }

    OnDestroy { untrack() }
  }

  private fun track() {
    val activity = appContext.currentActivity ?: return
    if (trackedActivity === activity) return
    untrack()
    val adapter = WindowInfoTrackerCallbackAdapter(WindowInfoTracker.getOrCreate(activity))
    adapter.addWindowLayoutInfoListener(activity, ContextCompat.getMainExecutor(activity), consumer)
    tracker = adapter
    trackedActivity = activity
  }

  private fun untrack() {
    tracker?.removeWindowLayoutInfoListener(consumer)
    tracker = null
    trackedActivity = null
  }
}
