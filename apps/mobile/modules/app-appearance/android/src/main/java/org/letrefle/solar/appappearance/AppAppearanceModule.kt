package org.letrefle.solar.appappearance

import android.app.UiModeManager
import android.content.ComponentCallbacks
import android.content.res.Configuration
import android.os.Build
import com.facebook.react.bridge.ReactContext
import com.facebook.react.modules.appearance.AppearanceModule
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Solar's appearance chosen in Paramètres (light, dark, or the phone's), for the whole app.
 *
 * React Native's Appearance.setColorScheme only sets AppCompat's night mode, which reaches the
 * activities but not the application's resources, where the screens' system colours
 * (PlatformColor, Material You's) are read: they kept following the phone. Android 12 gives each
 * app its own night mode, kept by the system across launches; older versions have none.
 *
 * The change reaches the application's configuration while the app is open, but not React
 * Native's Appearance, which listens to the activity: it is told here.
 */
class AppAppearanceModule : Module() {
  private var lastNight: Int? = null

  private val callbacks = object : ComponentCallbacks {
    override fun onConfigurationChanged(config: Configuration) {
      val night = config.uiMode and Configuration.UI_MODE_NIGHT_MASK
      if (night == lastNight) return
      lastNight = night
      val context = appContext.reactContext as? ReactContext ?: return
      context.runOnUiQueueThread {
        context.getNativeModule(AppearanceModule::class.java)?.onConfigurationChanged(context)
      }
    }

    override fun onLowMemory() = Unit
  }

  override fun definition() = ModuleDefinition {
    Name("AppAppearance")

    OnCreate {
      val context = appContext.reactContext ?: return@OnCreate
      lastNight = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
      context.applicationContext.registerComponentCallbacks(callbacks)
    }

    OnDestroy {
      appContext.reactContext?.applicationContext?.unregisterComponentCallbacks(callbacks)
    }

    /** Whether the app can have its own appearance on this phone (Android 12 and later). */
    Function("isSupported") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.S }

    /** "light", "dark" or "auto": false when the phone cannot. */
    Function("setNightMode") { mode: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@Function false
      val context = appContext.reactContext ?: return@Function false
      val manager = context.getSystemService(UiModeManager::class.java) ?: return@Function false
      manager.setApplicationNightMode(
        when (mode) {
          "dark" -> UiModeManager.MODE_NIGHT_YES
          "light" -> UiModeManager.MODE_NIGHT_NO
          else -> UiModeManager.MODE_NIGHT_AUTO
        }
      )
      true
    }
  }
}
