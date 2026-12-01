package org.letrefle.solar.callservice

import android.content.Intent
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Starts and stops the call's foreground service (CallForegroundService), from JavaScript. */
class CallServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CallService")

    Function("start") { title: String, text: String ->
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(context, CallForegroundService::class.java)
        .putExtra(CallForegroundService.EXTRA_TITLE, title)
        .putExtra(CallForegroundService.EXTRA_TEXT, text)
      try {
        ContextCompat.startForegroundService(context, intent)
        true
      } catch (e: Exception) {
        // Android refuses it when the app is not in front (Android 12+): the call goes on, unprotected
        false
      }
    }

    Function("stop") {
      val context = appContext.reactContext
      context?.stopService(Intent(context, CallForegroundService::class.java)) ?: false
    }
  }
}
