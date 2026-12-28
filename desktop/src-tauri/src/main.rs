#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod documents;
#[cfg(target_os = "macos")]
mod mcp;
mod rpc;
#[cfg(debug_assertions)]
mod smoke;

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    AppHandle, Emitter, Manager, RunEvent, WebviewWindowBuilder, WindowEvent,
};

#[tauri::command]
fn documents_ready(app: AppHandle) {
    let ready = app.state::<AtomicBool>().swap(true, Ordering::AcqRel);
    if !ready && std::env::args().nth(1).as_deref() == Some("--receive-story") {
        rpc::toggle(&app);
    }
    #[cfg(debug_assertions)]
    if std::env::var_os("DSM_RPC_SMOKE").is_some() && std::env::args().any(|a| a == "--smoke-test")
    {
        smoke::rpc_test(app);
    }
}

#[tauri::command]
fn finish_close(app: AppHandle) {
    app.exit(0);
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    let items = menu.items()?;
    // Keep platform Edit, Window and Services menus and their native actions.
    let file = items
        .iter()
        .filter_map(|i| i.as_submenu())
        .find(|m| m.text().as_deref().ok() == Some("File"));
    let file = match file {
        Some(file) => file.clone(),
        None => {
            let file = Submenu::new(app, "File", true)?;
            menu.prepend(&file)?;
            file
        }
    };
    let esdm = Submenu::new(app, "Import ESDM YAML", true)?;
    for (id, label) in [
        ("occurrences", "Sentence Occurrences…"),
        ("shared", "Share Work Objects by Name…"),
    ] {
        esdm.append(&MenuItem::with_id(app, id, label, true, None::<&str>)?)?;
    }
    let control = MenuItem::with_id(app, "toggleRpc", "Start Local JSON-RPC", true, None::<&str>)?;
    app.manage(control.clone());
    file.prepend_items(&[
        &MenuItem::with_id(app, "open", "Open…", true, Some("CmdOrCtrl+O"))?,
        &esdm,
        &MenuItem::with_id(app, "wardley", "Wardley Map…", true, None::<&str>)?,
        &MenuItem::with_id(
            app,
            "exportEsdm",
            "Export ESDM YAML Copy…",
            true,
            None::<&str>,
        )?,
        &MenuItem::with_id(
            app,
            "source",
            "Show ESDM Source Location…",
            true,
            None::<&str>,
        )?,
        &MenuItem::with_id(app, "save", "Save", true, Some("CmdOrCtrl+S"))?,
        &MenuItem::with_id(app, "saveAs", "Save As…", true, Some("CmdOrCtrl+Shift+S"))?,
        &control,
        &PredefinedMenuItem::separator(app)?,
    ])?;
    #[cfg(target_os = "macos")]
    {
        // The default Cocoa Quit action terminates without a window close event.
        let application = items[0].as_submenu_unchecked();
        application.remove_at(application.items()?.len() - 1)?;
        application.append(&MenuItem::with_id(
            app,
            "close",
            "Quit Domain Story Modeller",
            true,
            Some("Cmd+Q"),
        )?)?;
    }
    let layout = Submenu::new(app, "Layout", true)?;
    for (id, label) in [
        ("pin", "Pin Selected Nodes"),
        ("unpin", "Unpin Selected Nodes"),
        ("arrange", "Arrange Unpinned Nodes"),
        ("saveLayout", "Save Layout As…"),
        ("loadLayout", "Load Layout…"),
    ] {
        layout.append(&MenuItem::with_id(app, id, label, true, None::<&str>)?)?;
    }
    menu.append(&layout)?;
    Ok(menu)
}

fn route_close(app: &AppHandle) -> bool {
    app.state::<AtomicBool>().load(Ordering::Acquire)
        && app.emit("document-action", "close").is_ok()
}

fn main() {
    #[cfg(target_os = "macos")]
    if let Some(mode @ ("--mcp" | "--mcp-read-only" | "--mcp-proposals")) = std::env::args_os()
        .nth(1)
        .as_deref()
        .and_then(|s| s.to_str())
    {
        if let Err(error) = mcp::run(mode) {
            eprintln!("MCP stdio: {error}");
            std::process::exit(1);
        }
        return;
    }
    tauri::Builder::default()
        .manage(Mutex::new(documents::Documents::default()))
        .manage(rpc::Control::default())
        .manage(AtomicBool::new(false))
        .invoke_handler(tauri::generate_handler![
            rpc::rpc_reply,
            documents::open_esdm,
            documents::wardley_source,
            documents::open_wardley,
            documents::save_wardley,
            documents::export_esdm,
            documents::show_source,
            documents::open_layout,
            documents::save_layout,
            documents::open_document,
            documents::save_document,
            documents::confirm_changes,
            documents_ready,
            finish_close
        ])
        .menu(menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggleRpc" => rpc::toggle(app),
            "close" if !route_close(app) => app.exit(0),
            action @ ("open" | "save" | "saveAs" | "pin" | "unpin" | "arrange" | "saveLayout"
            | "loadLayout" | "occurrences" | "shared" | "source" | "exportEsdm"
            | "wardley") => {
                let _ = app.emit("document-action", action);
            }
            _ => {}
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if route_close(window.app_handle()) {
                    api.prevent_close();
                }
            }
        })
        .setup(|app| {
            let builder = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?;
            #[cfg(debug_assertions)]
            if std::env::args().any(|arg| arg == "--smoke-test") {
                app.state::<Mutex<documents::Documents>>()
                    .lock()
                    .unwrap()
                    .smoke_dir = Some(tempfile::tempdir()?);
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
        .build(tauri::generate_context!())
        .expect("failed to build Domain Story Modeller")
        .run(|app, event| {
            if matches!(event, RunEvent::Exit) {
                rpc::stop(app);
            }
            if let RunEvent::ExitRequested {
                code: None, api, ..
            } = event
            {
                if route_close(app) {
                    api.prevent_exit();
                }
            }
        });
}
