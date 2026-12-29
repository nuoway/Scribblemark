mod commands;
mod menu;
mod watcher;

use commands::WorkspaceState;
use serde::Serialize;
use tauri::{Emitter, Manager};
use watcher::WorkspaceWatcher;

#[derive(Clone, Serialize)]
struct NativeMenuCommand {
    id: String,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(WorkspaceState::default())
        .manage(WorkspaceWatcher::default())
        .register_uri_scheme_protocol("scribblemark-asset", |context, request| {
            let state = context.app_handle().state::<WorkspaceState>();
            commands::serve_workspace_asset(state.inner(), &request)
        })
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id.is_empty() {
                return;
            }
            let _ = app.emit(
                "native-menu-command",
                NativeMenuCommand { id: id.to_string() },
            );
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_workspace,
            commands::open_single_file,
            commands::refresh_workspace,
            commands::existing_paths,
            commands::read_workspace_file,
            commands::save_workspace_file,
            commands::create_workspace_file,
            commands::save_workspace_file_as,
            commands::move_workspace_file,
            commands::rename_workspace_file,
            commands::trash_workspace_file,
            commands::list_workspace_directories,
            commands::import_workspace_image,
            commands::import_workspace_image_bytes,
            commands::workspace_file_properties,
            commands::reveal_workspace_file,
            commands::reveal_workspace_asset,
            commands::read_workspace_image_bytes,
            commands::close_active_window,
            commands::quit_app,
            menu::configure_app_menu,
            commands::write_export_file,
            commands::print_active_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running Scribblemark");
}
