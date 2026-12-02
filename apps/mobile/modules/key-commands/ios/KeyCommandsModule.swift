import ExpoModulesCore
import UIKit

/// One shortcut, as JavaScript describes it.
struct KeyCommandRecord: Record {
  @Field var id: String = ""
  /// A character ("1", ",", "\r") or a special key: "escape", "up", "down".
  @Field var input: String = ""
  /// Any of "command", "shift", "option", "control".
  @Field var modifiers: [String] = []
  /// Shown in the overlay iPadOS displays while ⌘ is held down.
  @Field var title: String = ""
}

private let keyCommandNotification = Notification.Name("SolarKeyCommand")

/// The key commands are attached to the window's root view controller: it ends every responder
/// chain, even from a text field or a presented sheet (a presented controller's next responder is
/// the one that presented it). UIKit sends the action up that chain to the first responder that
/// implements it: the extension below gives it to every view controller.
extension UIViewController {
  @objc func solarKeyCommand(_ sender: UIKeyCommand) {
    guard let id = sender.propertyList as? String else { return }
    NotificationCenter.default.post(name: keyCommandNotification, object: nil, userInfo: ["id": id])
  }
}

public class KeyCommandsModule: Module {
  private var commands: [UIKeyCommand] = []
  private weak var host: UIViewController?
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("KeyCommands")

    Events("onKeyCommand")

    OnCreate {
      self.observer = NotificationCenter.default.addObserver(forName: keyCommandNotification, object: nil, queue: .main) { [weak self] note in
        guard let id = note.userInfo?["id"] as? String else { return }
        self?.sendEvent("onKeyCommand", ["id": id])
      }
    }

    OnDestroy {
      if let observer = self.observer { NotificationCenter.default.removeObserver(observer) }
      DispatchQueue.main.async { self.detach() }
    }

    // The app's root controller may come later than the module (or change): attach again on return
    OnAppEntersForeground {
      self.attach()
    }

    Function("setCommands") { (records: [KeyCommandRecord]) in
      let built = records.map(Self.keyCommand)
      DispatchQueue.main.async {
        self.detach()
        self.commands = built
        self.attach()
      }
    }
  }

  private func rootController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let windows = scenes.flatMap { $0.windows }
    return (windows.first { $0.isKeyWindow } ?? windows.first)?.rootViewController
  }

  private func attach() {
    guard let root = rootController() else { return }
    if host !== root { detach() }
    host = root
    let existing = root.keyCommands ?? []
    for command in commands where !existing.contains(command) {
      root.addKeyCommand(command)
    }
  }

  private func detach() {
    guard let host = host else { return }
    for command in commands { host.removeKeyCommand(command) }
    self.host = nil
  }

  private static func keyCommand(_ record: KeyCommandRecord) -> UIKeyCommand {
    var flags: UIKeyModifierFlags = []
    for m in record.modifiers {
      switch m {
      case "command": flags.insert(.command)
      case "shift": flags.insert(.shift)
      case "option": flags.insert(.alternate)
      case "control": flags.insert(.control)
      default: break
      }
    }
    let input: String
    switch record.input {
    case "escape": input = UIKeyCommand.inputEscape
    case "up": input = UIKeyCommand.inputUpArrow
    case "down": input = UIKeyCommand.inputDownArrow
    default: input = record.input
    }
    let command = UIKeyCommand(
      title: record.title,
      action: #selector(UIViewController.solarKeyCommand(_:)),
      input: input,
      modifierFlags: flags,
      propertyList: record.id
    )
    // Before the text field's own handling: ⌘↩ sends rather than doing nothing
    command.wantsPriorityOverSystemBehavior = true
    return command
  }
}
