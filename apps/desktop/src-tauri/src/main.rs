// No console window next to Solar on Windows, in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    solar_desktop_lib::run()
}
