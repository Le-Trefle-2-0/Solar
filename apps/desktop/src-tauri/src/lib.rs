//! Solar for Windows and macOS: one window on the Solar web app, plus what a browser tab cannot
//! do (a tray icon, staying in the background when closed if the volunteer chose so, native
//! notifications, solar:// links, updating itself: updater.rs).
//!
//! The window first shows the bundled loading page (../src), which waits for the server and then
//! opens it. The server's pages may call only the commands build.rs grants them.

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

#[cfg(all(windows, debug_assertions))]
mod dev_notifications;
mod updater;

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    webview::{PermissionKind, PermissionResponse},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_deep_link::DeepLinkExt;
#[cfg(not(all(windows, debug_assertions)))]
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::StateFlags;

/// The Solar server: http://localhost:3000 in debug builds, production in release ones (build.rs).
pub const SERVER_URL: &str = env!("SOLAR_SERVER_URL");

const MAIN: &str = "main";
/// Passed by the "start with the computer" registrations of versions up to 1.0.5. That option
/// is gone: such a launch removes its registration and quits (see setup).
const LEGACY_AUTOSTART_ARG: &str = "--minimized";
/// The page opened once the server answers, unless a solar:// link asked for another.
const HOME: &str = "/app";
/// Sites the window may itself go to: Discord's sign-in, which comes back to Solar.
const SIGN_IN_HOSTS: &[&str] = &["discord.com"];
/// Marks that the "Solar keeps running" notice was shown once.
const TRAY_HINT_FILE: &str = "tray-hint-shown";
/// What the close button does (Paramètres › Notifications › Application de bureau): "quit" or
/// "background". Missing or unreadable: quit.
const CLOSE_ACTION_FILE: &str = "close-action";
/// Versions up to 1.0.5 marked "quit" with this empty file (the default was then the tray).
const LEGACY_CLOSE_QUITS_FILE: &str = "close-quits";
/// Added to the webview's user agent, so the server tells the app from a browser (the "Sessions
/// actives" list names it "Application Solar").
const USER_AGENT_TAG: &str = concat!("SolarDesktop/", env!("CARGO_PKG_VERSION"));

/// Links followed inside the window must stay on Solar: every other site opens in the browser.
/// Runs in every page, before the page's own scripts.
const EXTERNAL_LINKS_SCRIPT: &str = r#"
(function () {
  if (window.__solarExternalLinks) return;
  window.__solarExternalLinks = true;
  var invoke = function (cmd, args) {
    var internals = window.__TAURI_INTERNALS__;
    return internals ? internals.invoke(cmd, args) : Promise.reject(new Error('no ipc'));
  };
  var external = function (href) {
    try {
      var url = new URL(href, location.href);
      var web = url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:';
      return web && url.origin !== location.origin ? url.href : null;
    } catch (e) {
      return null;
    }
  };
  // A page of Solar meant for a new tab (the privacy notice, a document): in the browser too, as
  // a link would. The engine would otherwise drop it without a word
  var ownPage = function (href) {
    try {
      var url = new URL(href, location.href);
      return url.origin === location.origin ? url.href : null;
    } catch (e) {
      return null;
    }
  };
  document.addEventListener('click', function (event) {
    var link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!link) return;
    var url = external(link.href);
    if (url) {
      event.preventDefault();
      invoke('open_external', { url: url }).catch(function () {});
      return;
    }
    var page = link.target === '_blank' ? ownPage(link.href) : null;
    if (page) {
      event.preventDefault();
      invoke('open_external', { url: page }).catch(function () {});
    }
  }, true);
  var open = window.open;
  window.open = function (href, target, features) {
    var url = href ? external(String(href)) : null;
    if (url) {
      invoke('open_external', { url: url }).catch(function () {});
      return null;
    }
    var page = href && target === '_blank' ? ownPage(String(href)) : null;
    if (page) {
      invoke('open_external', { url: page }).catch(function () {});
      return null;
    }
    return open.call(window, href, target, features);
  };
})();
"#;

/// Set when an older version's "start with the computer" registration launched Solar.
struct LegacyAutostartLaunch;

/// The page a solar:// link asked for before the window was ready.
struct StartPath(Mutex<Option<String>>);

fn server() -> Url {
    Url::parse(SERVER_URL).expect("SOLAR_SERVER_URL is checked by build.rs")
}

fn same_origin(a: &Url, b: &Url) -> bool {
    a.scheme() == b.scheme() && a.host_str() == b.host_str() && a.port_or_known_default() == b.port_or_known_default()
}

/// Where the bundled loading page is served from: tauri://localhost (macOS) or
/// http://tauri.localhost (Windows) once packaged; during `tauri dev`, the CLI's own development
/// server (http://127.0.0.1:1430), which it passes as devUrl.
fn bundled_origin(app: &AppHandle) -> Url {
    if cfg!(debug_assertions) {
        if let Some(dev) = app.config().build.dev_url.clone() {
            return dev;
        }
    }
    let packaged = if cfg!(windows) { "http://tauri.localhost/" } else { "tauri://localhost/" };
    Url::parse(packaged).expect("valid URL")
}

fn is_bundled(url: &Url, origin: &Url) -> bool {
    same_origin(url, origin)
}

fn bundled_page(origin: &Url) -> Url {
    origin.join("index.html").expect("valid URL")
}

/// A page of the app (/app…) from a solar:// link: solar://app/ticket/x → /app/ticket/x.
fn app_path(link: &Url) -> Option<String> {
    if link.scheme() != "solar" {
        return None;
    }
    let path = format!("/{}{}", link.host_str().unwrap_or_default(), link.path());
    let path = path.trim_end_matches('/');
    let path = if path.is_empty() { HOME } else { path };
    let safe = (path == HOME || path.starts_with("/app/")) && !path.contains("//") && !path.contains("..");
    safe.then(|| match link.query() {
        Some(query) => format!("{path}?{query}"),
        None => path.to_string(),
    })
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN)
}

fn show_main(app: &AppHandle) {
    // macOS: closed with "quit" chosen, the window is gone but the app stays in the Dock
    let window = main_window(app).or_else(|| {
        app.state::<ClosingToDock>().0.store(false, Ordering::Relaxed);
        build_window(app).ok()
    });
    if let Some(window) = window {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn open_link(app: &AppHandle, link: &Url) {
    let Some(path) = app_path(link) else { return };
    match (main_window(app), server().join(&path)) {
        (Some(window), Ok(url)) if window.url().map(|u| same_origin(&u, &server())).unwrap_or(false) => {
            let _ = window.navigate(url);
        }
        // Still on the loading page: it opens this page once the server answers
        _ => *app.state::<StartPath>().0.lock().unwrap() = Some(path),
    }
    show_main(app);
}

/// The first time the window is closed, says that Solar keeps running in the tray.
fn tray_hint_once(app: &AppHandle) {
    let Ok(dir) = app.path().app_config_dir() else { return };
    let marker = dir.join(TRAY_HINT_FILE);
    if marker.exists() {
        return;
    }
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(&marker, b"");
    let place = if cfg!(target_os = "macos") { "la barre des menus" } else { "la zone de notification" };
    let _ = show_notification(
        app,
        "Solar reste ouvert",
        &format!("Solar continue en arrière-plan pour vous prévenir. Retrouvez-le dans {place}."),
    );
}

/// A native notification, signed "Solar" with the logo (see dev_notifications for Windows builds
/// run from target\debug).
fn show_notification(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    #[cfg(all(windows, debug_assertions))]
    {
        let _ = app;
        dev_notifications::show(title, body)
    }
    #[cfg(not(all(windows, debug_assertions)))]
    {
        app.notification().builder().title(title).body(body).show().map_err(|e| e.to_string())
    }
}

// ---- Commands (build.rs lists which page may call which) ----

#[tauri::command]
fn server_url() -> String {
    SERVER_URL.to_string()
}

#[tauri::command]
fn start_path(state: tauri::State<'_, StartPath>) -> String {
    state.0.lock().unwrap().take().unwrap_or_else(|| HOME.to_string())
}

/// Whether the volunteer is looking at the app: shown, not minimized, and in front. Each answer
/// comes from the operating system; the page's own focus does not change when the window is
/// minimized or behind another one.
#[tauri::command]
fn window_active(app: AppHandle) -> Result<bool, String> {
    let window = main_window(&app).ok_or("no main window")?;
    let visible = window.is_visible().map_err(|e| e.to_string())?;
    let minimized = window.is_minimized().map_err(|e| e.to_string())?;
    let focused = window.is_focused().map_err(|e| e.to_string())?;
    Ok(visible && !minimized && focused)
}

#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    let title: String = title.chars().take(100).collect();
    let body: String = body.chars().take(300).collect();
    show_notification(&app, &title, &body)
}

#[tauri::command]
fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|e| e.to_string())?;
    if !matches!(url.scheme(), "http" | "https" | "mailto") {
        return Err("only web and e-mail links open outside".into());
    }
    app.opener().open_url(url.as_str(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// What the window's close button does: true (the default), it quits Solar (no more
/// notifications until it is opened again); false, the window hides and Solar stays in the tray.
struct CloseQuits(AtomicBool);

/// macOS: the window was just closed with "quit" chosen; the app stays in the Dock.
struct ClosingToDock(AtomicBool);

const CLOSE_QUIT: &str = "quit";
const CLOSE_BACKGROUND: &str = "background";

/// The stored choice: only "background" keeps Solar in the tray.
fn parse_close_action(stored: Option<&str>) -> bool {
    stored.map(str::trim) != Some(CLOSE_BACKGROUND)
}

fn close_action_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(CLOSE_ACTION_FILE))
}

/// Reads the choice at start; the old marker meant "quit", now the default, and is removed.
fn load_close_quits(app: &AppHandle) -> bool {
    if let Ok(dir) = app.path().app_config_dir() {
        let _ = std::fs::remove_file(dir.join(LEGACY_CLOSE_QUITS_FILE));
    }
    let stored = close_action_file(app).and_then(|file| std::fs::read_to_string(file).ok());
    parse_close_action(stored.as_deref())
}

#[tauri::command]
fn close_quits(state: tauri::State<'_, CloseQuits>) -> bool {
    state.0.load(Ordering::Relaxed)
}

#[tauri::command]
fn set_close_quits(app: AppHandle, state: tauri::State<'_, CloseQuits>, enabled: bool) -> Result<(), String> {
    let file = close_action_file(&app).ok_or("no configuration folder")?;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&file, if enabled { CLOSE_QUIT } else { CLOSE_BACKGROUND }).map_err(|e| e.to_string())?;
    state.0.store(enabled, Ordering::Relaxed);
    Ok(())
}

/// The "start with the computer" option is gone: a registration left by an older version is
/// removed, at every start (a no-op once done).
fn remove_autostart(app: &AppHandle) {
    let launcher = app.autolaunch();
    if launcher.is_enabled().unwrap_or(false) {
        if let Err(e) = launcher.disable() {
            eprintln!("[solar] start with the computer not removed: {e}");
        }
    }
}

// ---- Setup ----

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Ouvrir Solar", true, None::<&str>)?;
    let reload = MenuItem::with_id(app, "reload", "Recharger", true, None::<&str>)?;
    let update = updater::tray_item(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quitter Solar", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &reload, &update, &separator, &quit])?;
    app.manage(updater::UpdateState::new(update));

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Solar")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "reload" => {
                // Back to the loading page, which also recovers from a lost connection
                if let Some(window) = main_window(app) {
                    let _ = window.navigate(bundled_page(&bundled_origin(app)));
                }
                show_main(app);
            }
            updater::TRAY_ITEM => updater::on_tray_click(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    // Solar's tray icons (icons/, from the identity kit): on macOS a black "template" image that the
    // system recolours for a light or dark menu bar; elsewhere the small symbol in colour
    #[cfg(target_os = "macos")]
    {
        tray = tray
            .icon(tauri::image::Image::from_bytes(include_bytes!("../icons/tray-template.png"))?)
            .icon_as_template(true);
    }
    #[cfg(not(target_os = "macos"))]
    {
        tray = tray.icon(tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?);
    }
    tray.build(app)?;
    Ok(())
}

fn build_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let handle = app.clone();
    let server = server();
    let permission_server = server.clone();
    let bundled = bundled_origin(app);
    let builder = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
        .title("Solar")
        .inner_size(1280.0, 820.0)
        .min_inner_size(900.0, 600.0)
        .visible(false)
        .initialization_script(EXTERNAL_LINKS_SCRIPT)
        .on_navigation(move |url| {
            let signing_in = url.scheme() == "https"
                && url.host_str().is_some_and(|h| SIGN_IN_HOSTS.iter().any(|s| h == *s || h.ends_with(&format!(".{s}"))));
            if is_bundled(url, &bundled) || same_origin(url, &server) || signing_in || matches!(url.scheme(), "about" | "blob") {
                return true;
            }
            // Any other site opens in the volunteer's browser
            if matches!(url.scheme(), "http" | "https" | "mailto") {
                let _ = handle.opener().open_url(url.as_str(), None::<&str>);
            }
            false
        });
    // The microphone for Solar's own server, without the engine's permission bubble (Edge's on
    // Windows, Safari's on macOS), as an app does: Discord's Electron app answers the same request
    // itself. Any other site, and any other permission, keeps the usual question. The system's
    // own microphone setting still applies (asked once by macOS).
    let builder = builder.on_permission_request(move |webview, kind| {
        let ours = webview.url().is_ok_and(|page| same_origin(&page, &permission_server));
        if ours && matches!(kind, PermissionKind::Microphone) {
            PermissionResponse::Allow
        } else {
            PermissionResponse::Default
        }
    });
    // Windows: sounds (a new écoute) play even before anyone has clicked in the window, which
    // often starts hidden in the tray. The first flags are WebView2's defaults in Tauri, kept.
    #[cfg(windows)]
    let builder = builder.additional_browser_args(
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required",
    );
    // WKWebView's own user agent never changes (Safari's version is not in it): ours is it plus the tag
    #[cfg(target_os = "macos")]
    let builder = builder.user_agent(&format!(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) {USER_AGENT_TAG}"
    ));
    let window = builder.build()?;
    #[cfg(windows)]
    tag_user_agent(&window);
    Ok(window)
}

/// WebView2's user agent follows Edge's version: the tag is added to it, before the loading page
/// opens the server.
#[cfg(windows)]
fn tag_user_agent(window: &WebviewWindow) {
    let _ = window.with_webview(|webview| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings2;
        use windows::core::{Interface, HSTRING, PWSTR};

        let Ok(core) = webview.controller().CoreWebView2() else { return };
        let Ok(settings) = core.Settings().and_then(|s| s.cast::<ICoreWebView2Settings2>()) else { return };
        let mut current = PWSTR::null();
        if settings.UserAgent(&mut current).is_err() {
            return;
        }
        let agent = current.to_string().unwrap_or_default();
        windows::Win32::System::Com::CoTaskMemFree(Some(current.0 as *const _));
        if !agent.is_empty() && !agent.contains("SolarDesktop/") {
            let _ = settings.SetUserAgent(&HSTRING::from(format!("{agent} {USER_AGENT_TAG}")));
        }
    });
}

pub fn run() {
    let app = tauri::Builder::default()
        // First: a second launch (or a solar:// link) focuses the running app instead
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Links are opened by the page script above (open_external, allowed for the server's
        // pages); the plugin's own link handler would call open_url, which they may not use
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        // Only to remove the registrations of older versions (remove_autostart): the same
        // builder as theirs, a Launch Agent on macOS
        .plugin(tauri_plugin_autostart::Builder::new().args([LEGACY_AUTOSTART_ARG]).build())
        // Size and position come back; whether it is shown is decided below
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all().difference(StateFlags::VISIBLE))
                .build(),
        )
        .manage(StartPath(Mutex::new(None)))
        .manage(CloseQuits(AtomicBool::new(true)))
        .manage(ClosingToDock(AtomicBool::new(false)))
        .invoke_handler(tauri::generate_handler![
            server_url,
            start_path,
            window_active,
            notify,
            open_external,
            app_version,
            close_quits,
            set_close_quits
        ])
        .on_window_event(|window, event| {
            // The close button quits Solar (the default), or keeps it in the tray to keep
            // notifying, as the volunteer chose
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == MAIN {
                    let app = window.app_handle();
                    if app.state::<CloseQuits>().0.load(Ordering::Relaxed) {
                        // macOS: the window and its page go (nothing runs hidden), the app stays
                        // in the Dock as usual there; elsewhere Solar quits
                        if cfg!(target_os = "macos") {
                            app.state::<ClosingToDock>().0.store(true, Ordering::Relaxed);
                        } else {
                            app.exit(0);
                        }
                        return;
                    }
                    api.prevent_close();
                    let _ = window.hide();
                    tray_hint_once(window.app_handle());
                }
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            remove_autostart(&handle);
            // Started by an older version's registration: nothing opens, Solar quits once running
            if std::env::args().any(|a| a == LEGACY_AUTOSTART_ARG) {
                app.manage(LegacyAutostartLaunch);
                return Ok(());
            }
            app.state::<CloseQuits>().0.store(load_close_quits(&handle), Ordering::Relaxed);

            // Development on Windows: notifications signed "Solar", not "Windows PowerShell"
            #[cfg(all(windows, debug_assertions))]
            if let Err(e) = dev_notifications::register() {
                eprintln!("[solar] notification identity not registered: {e}");
            }

            // solar:// links: registered by the installer; by hand in development
            #[cfg(all(debug_assertions, any(windows, target_os = "linux")))]
            let _ = app.deep_link().register_all();
            if let Ok(Some(links)) = app.deep_link().get_current() {
                if let Some(path) = links.iter().find_map(app_path) {
                    *app.state::<StartPath>().0.lock().unwrap() = Some(path);
                }
            }
            let links_handle = handle.clone();
            app.deep_link().on_open_url(move |event| {
                if let Some(link) = event.urls().first() {
                    open_link(&links_handle, link);
                }
            });

            build_tray(&handle)?;
            updater::start(&handle);
            let window = build_window(&handle)?;
            window.show()?;
            window.set_focus()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Solar");

    app.run(|app, event| match event {
        tauri::RunEvent::Ready if app.try_state::<LegacyAutostartLaunch>().is_some() => app.exit(0),
        // macOS: the window closed with "quit" chosen; the app stays in the Dock, without it
        tauri::RunEvent::ExitRequested { code: None, api, .. }
            if app.state::<ClosingToDock>().0.swap(false, Ordering::Relaxed) =>
        {
            api.prevent_exit();
        }
        // macOS: clicking the Dock icon brings the window back (made again if it was closed)
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => show_main(app),
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(s: &str) -> Option<String> {
        app_path(&Url::parse(s).unwrap())
    }

    #[test]
    fn solar_links_open_app_pages_only() {
        assert_eq!(link("solar://app"), Some("/app".into()));
        assert_eq!(link("solar://app/"), Some("/app".into()));
        assert_eq!(link("solar://app/ticket/ticket-12"), Some("/app/ticket/ticket-12".into()));
        assert_eq!(link("solar://app/settings?tab=notifications"), Some("/app/settings?tab=notifications".into()));
        assert_eq!(link("solar://admin"), None);
        assert_eq!(link("solar://application"), None);
        assert_eq!(link("solar://app/..%2F..%2Fapi"), None);
        assert_eq!(link("https://app/ticket"), None);
    }

    #[test]
    fn close_button_quits_unless_background_was_chosen() {
        assert!(parse_close_action(None));
        assert!(parse_close_action(Some("quit")));
        assert!(parse_close_action(Some("")));
        assert!(parse_close_action(Some("nonsense")));
        assert!(!parse_close_action(Some("background")));
        assert!(!parse_close_action(Some("background\n")));
    }

    #[test]
    fn same_origin_compares_scheme_host_and_port() {
        let a = Url::parse("https://solar.example.org/app").unwrap();
        assert!(same_origin(&a, &Url::parse("https://solar.example.org/x").unwrap()));
        assert!(same_origin(&a, &Url::parse("https://solar.example.org:443/").unwrap()));
        assert!(!same_origin(&a, &Url::parse("http://solar.example.org/").unwrap()));
        assert!(!same_origin(&a, &Url::parse("https://solar.example.org.evil.com/").unwrap()));
        assert!(!same_origin(&a, &Url::parse("https://solar.example.org:8443/").unwrap()));
    }

    #[test]
    fn bundled_page_is_recognised() {
        for origin in ["http://tauri.localhost/", "tauri://localhost/", "http://127.0.0.1:1430/"] {
            let origin = Url::parse(origin).unwrap();
            assert!(is_bundled(&bundled_page(&origin), &origin), "{origin}");
        }
        let windows = Url::parse("http://tauri.localhost/").unwrap();
        assert!(!is_bundled(&Url::parse("http://tauri.localhost.evil.com/").unwrap(), &windows));
        let dev = Url::parse("http://127.0.0.1:1430/").unwrap();
        assert!(!is_bundled(&Url::parse("http://127.0.0.1:3000/app").unwrap(), &dev));
    }
}
