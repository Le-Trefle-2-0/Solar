package org.letrefle.solar.keycommands

import android.view.KeyEvent
import android.view.View
import androidx.core.view.ViewCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

/** One shortcut, as JavaScript describes it. On Android, "command" is Ctrl (or the Meta key). */
class KeyCommandRecord : Record {
  @Field val id: String = ""
  @Field val input: String = ""
  @Field val modifiers: List<String> = emptyList()
  @Field val title: String = ""
}

/**
 * Hardware keyboard shortcuts on Android tablets and Chromebooks: keys that no view handled
 * (a text field keeps its own) reach this listener on the window's root view.
 */
class KeyCommandsModule : Module() {
  private var commands: List<KeyCommandRecord> = emptyList()
  private var attachedTo: View? = null

  private val listener = ViewCompat.OnUnhandledKeyEventListenerCompat { _, event -> handle(event) }

  override fun definition() = ModuleDefinition {
    Name("KeyCommands")

    Events("onKeyCommand")

    Function("setCommands") { records: List<KeyCommandRecord> ->
      commands = records
      attach()
    }

    OnActivityEntersForeground { attach() }

    OnDestroy { detach() }
  }

  private fun attach() {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      val decor = activity.window?.decorView ?: return@runOnUiThread
      if (attachedTo === decor) return@runOnUiThread
      detach()
      ViewCompat.addOnUnhandledKeyEventListener(decor, listener)
      attachedTo = decor
    }
  }

  private fun detach() {
    val view = attachedTo ?: return
    view.post { ViewCompat.removeOnUnhandledKeyEventListener(view, listener) }
    attachedTo = null
  }

  private fun handle(event: KeyEvent): Boolean {
    if (event.action != KeyEvent.ACTION_DOWN || event.repeatCount > 0) return false
    val match = commands.firstOrNull { matches(it, event) } ?: return false
    sendEvent("onKeyCommand", mapOf("id" to match.id))
    return true
  }

  private fun matches(command: KeyCommandRecord, event: KeyEvent): Boolean {
    if (keyCode(command.input) != event.keyCode) return false
    val wantsCommand = "command" in command.modifiers || "control" in command.modifiers
    val hasCommand = event.isCtrlPressed || event.isMetaPressed
    return wantsCommand == hasCommand &&
      ("shift" in command.modifiers) == event.isShiftPressed &&
      ("option" in command.modifiers) == event.isAltPressed
  }

  private fun keyCode(input: String): Int = when (input) {
    "escape" -> KeyEvent.KEYCODE_ESCAPE
    "up" -> KeyEvent.KEYCODE_DPAD_UP
    "down" -> KeyEvent.KEYCODE_DPAD_DOWN
    "\r", "\n" -> KeyEvent.KEYCODE_ENTER
    "," -> KeyEvent.KEYCODE_COMMA
    else -> {
      val c = input.singleOrNull()?.lowercaseChar()
      when {
        c == null -> KeyEvent.KEYCODE_UNKNOWN
        c in '0'..'9' -> KeyEvent.KEYCODE_0 + (c - '0')
        c in 'a'..'z' -> KeyEvent.KEYCODE_A + (c - 'a')
        else -> KeyEvent.KEYCODE_UNKNOWN
      }
    }
  }
}
