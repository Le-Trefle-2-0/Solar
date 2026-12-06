//! Updates of the app itself, from Solar's GitHub releases (latest.json, made by the Desktop
//! installers workflow and signed with the key whose public half is in tauri.conf.json).
//!
//! - When Solar starts: a new version is downloaded and installed straight away (on Windows the
//!   installer shows its progress and opens Solar again), as Discord does: nothing is going on yet.
//! - While it runs (for days, in the tray): checked every few hours and downloaded in the
//!   background, never installed in the middle of an écoute. A notification says so, and the tray's
//!   « Redémarrer pour mettre à jour » installs it; otherwise it comes at the next start.
//! - Development builds never look for updates.

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::time::Duration;

use tauri::{menu::MenuItem, AppHandle, Manager, Wry};
use tauri_plugin_updater::{Update, UpdaterExt};

/// Waited after the start before the first check: the window and the network settle first.
const FIRST_CHECK_AFTER: Duration = Duration::from_secs(8);
/// Between two checks while Solar runs.
const CHECK_EVERY: Duration = Duration::from_secs(3 * 60 * 60);

pub const TRAY_ITEM: &str = "update";
const TRAY_CHECK: &str = "Rechercher une mise à jour";

/// What the updater holds: the tray item it renames, the version downloaded and waiting, and
/// whether a check is under way.
pub struct UpdateState {
    item: MenuItem<Wry>,
    ready: Mutex<Option<(Update, Vec<u8>)>>,
    busy: AtomicBool,
}

impl UpdateState {
    pub fn new(item: MenuItem<Wry>) -> Self {
        Self { item, ready: Mutex::new(None), busy: AtomicBool::new(false) }
    }
}

/// The tray item: « Rechercher une mise à jour », or « Redémarrer pour mettre à jour (x.y.z) ».
pub fn tray_item(app: &AppHandle) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, TRAY_ITEM, TRAY_CHECK, true, None::<&str>)
}

/// Started once at launch, in release builds only.
pub fn start(app: &AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK_AFTER).await;
        // At start: installed at once
        check(&app, true, false).await;
        loop {
            tokio::time::sleep(CHECK_EVERY).await;
            check(&app, false, false).await;
        }
    });
}

/// The tray item was clicked: installs the version waiting, or looks for one and says what it found.
pub fn on_tray_click(app: &AppHandle) {
    let waiting = app.state::<UpdateState>().ready.lock().unwrap().take();
    if let Some((update, bytes)) = waiting {
        install(app, update, bytes);
        return;
    }
    if cfg!(debug_assertions) {
        let _ = crate::show_notification(app, "Mises à jour", "Les versions de développement ne se mettent pas à jour.");
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move { check(&app, false, true).await });
}

/// Looks for a new version and downloads it; installs it when `install_now`. `asked`: the
/// volunteer asked from the tray, so "à jour" and failures are told too.
async fn check(app: &AppHandle, install_now: bool, asked: bool) {
    let state = app.state::<UpdateState>();
    if state.ready.lock().unwrap().is_some() || state.busy.swap(true, Ordering::SeqCst) {
        return;
    }
    let result = find_and_download(app).await;
    state.busy.store(false, Ordering::SeqCst);
    match result {
        Ok(Some((update, bytes))) if install_now => {
            let _ = crate::show_notification(
                app,
                "Mise à jour de Solar",
                &format!("Solar passe à la version {} : il se rouvre dans un instant.", update.version),
            );
            install(app, update, bytes);
        }
        Ok(Some((update, bytes))) => {
            let version = update.version.clone();
            let _ = state.item.set_text(format!("Redémarrer pour mettre à jour ({version})"));
            *state.ready.lock().unwrap() = Some((update, bytes));
            let _ = crate::show_notification(
                app,
                "Mise à jour de Solar prête",
                &format!(
                    "La version {version} s'installera au prochain démarrage de Solar, ou tout de suite depuis son icône : « Redémarrer pour mettre à jour »."
                ),
            );
        }
        Ok(None) if asked => {
            let _ = crate::show_notification(app, "Solar est à jour", &format!("Vous avez la dernière version ({}).", app.package_info().version));
        }
        Ok(None) => {}
        Err(e) => {
            eprintln!("[solar] update check failed: {e}");
            if asked {
                let _ = crate::show_notification(app, "Mise à jour impossible", "Solar n'a pas pu vérifier ses mises à jour. Réessayez plus tard.");
            }
        }
    }
}

async fn find_and_download(app: &AppHandle) -> Result<Option<(Update, Vec<u8>)>, String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else { return Ok(None) };
    let bytes = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    Ok(Some((update, bytes)))
}

/// Installs and opens the new version. On Windows the installer closes Solar and opens it again
/// itself; on macOS the app is replaced, then restarted.
fn install(app: &AppHandle, update: Update, bytes: Vec<u8>) {
    match update.install(bytes) {
        Ok(()) => app.restart(),
        Err(e) => {
            eprintln!("[solar] update install failed: {e}");
            let state = app.state::<UpdateState>();
            let _ = state.item.set_text(TRAY_CHECK);
            let _ = crate::show_notification(app, "Mise à jour impossible", "La nouvelle version de Solar n'a pas pu s'installer. Réessayez plus tard.");
        }
    }
}
