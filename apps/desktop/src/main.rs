#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod api;
mod backend;
mod config;
mod models;
mod update;

use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            app.manage(backend::BackendState::new());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            backend::api_session,
            backend::api_login,
            backend::api_logout,
            backend::api_query,
            backend::api_mutate,
            backend::open_external,
            backend::update_check,
            backend::update_download,
            backend::update_install,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run 多资产定投监控台");
}
