#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::WebviewWindowBuilder;

#[cfg(debug_assertions)]
mod smoke;

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let builder = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?;
            #[cfg(debug_assertions)]
            if std::env::args().any(|arg| arg == "--smoke-test") {
                smoke::run(builder)?;
                return Ok(());
            }
            builder
                .on_document_title_changed(|window, title| {
                    let _ = window.set_title(&title);
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to run Domain Story Modeller");
}
