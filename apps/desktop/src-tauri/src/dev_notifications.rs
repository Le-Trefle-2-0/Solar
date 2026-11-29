//! Development builds on Windows only: notifications signed "Solar" with the logo, instead of
//! "Windows PowerShell".
//!
//! Windows shows a notification under the name and icon of its sender's identity (AppUserModelID).
//! The installed app gets one from the installer's Start menu shortcut, and the notification plugin
//! uses it. A build run from target\debug has none, so the plugin falls back to PowerShell's. This
//! registers an identity for the current user (HKCU, no administrator rights), separate from the
//! installed app's so it never overrides it, and sends development notifications with it.

use std::path::PathBuf;

use winreg::{enums::HKEY_CURRENT_USER, RegKey};

/// The development build's identity (the installed app is org.letrefle.solar).
const APP_ID: &str = "org.letrefle.solar.dev";

/// Gives the identity its name and logo. Run at every start: cheap, and follows the checkout if
/// it moves.
pub fn register() -> std::io::Result<()> {
    let icon = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("icons").join("icon.png");
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(format!(r"Software\Classes\AppUserModelId\{APP_ID}"))?;
    key.set_value("DisplayName", &"Solar")?;
    key.set_value("IconUri", &icon.to_string_lossy().into_owned())?;
    Ok(())
}

pub fn show(title: &str, body: &str) -> Result<(), String> {
    tauri_winrt_notification::Toast::new(APP_ID)
        .title(title)
        .text1(body)
        .show()
        .map_err(|e| e.to_string())
}
