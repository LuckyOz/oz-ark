pub mod app_context;
pub mod commands;
pub mod events;
mod exporter;
mod grpc;
pub mod http;
mod importer;
pub mod models;
mod mqtt;
mod oauth;
mod plugins;
mod runner;
pub mod scripting;
#[cfg(feature = "web")]
pub mod server;
mod sse;
pub mod storage;
mod watcher;
mod websocket;

#[cfg(feature = "desktop")]
use std::sync::{Arc, Mutex};

#[cfg(feature = "desktop")]
use commands::backup::{export_app_state, import_app_state};
#[cfg(feature = "desktop")]
use commands::collection::{
    copy_item, create_collection, create_folder, create_request, create_sample_collection,
    delete_item, duplicate_request, get_collection_defaults, move_item, open_collection,
    read_request_file, rename_item, save_folder_order, save_request_file,
    update_collection_defaults,
};
#[cfg(feature = "desktop")]
use commands::cookies::{clear_cookie_jar, delete_cookie, get_cookie_jar};
#[cfg(feature = "desktop")]
use commands::curl::{export_curl_command, parse_curl_command};
#[cfg(feature = "desktop")]
use commands::environment::{
    delete_environment, get_resolved_variables, load_environments, load_root_dotenv,
    save_environment,
};
#[cfg(feature = "desktop")]
use commands::greet;
#[cfg(feature = "desktop")]
use commands::grpc::{
    grpc_call_bidi_stream, grpc_call_client_stream, grpc_call_server_stream, grpc_call_unary,
    grpc_disconnect, grpc_load_proto,
};
#[cfg(feature = "desktop")]
use commands::history::{
    clear_history, delete_history_entry, get_history, search_history, AppState,
};
#[cfg(feature = "desktop")]
use commands::http::{
    read_full_response, save_response_file, send_request, send_request_with_scripts,
};
#[cfg(feature = "desktop")]
use commands::import_export::{
    detect_import_format, export_collection, export_collection_to_path, import_collection,
    import_environment, import_preview,
};
#[cfg(feature = "desktop")]
use commands::license::{activate_license, deactivate_license, get_license_status, LicenseState};
#[cfg(feature = "desktop")]
use commands::migration::{check_collection_version, migrate_collection};
#[cfg(feature = "desktop")]
use commands::mqtt::{mqtt_connect, mqtt_disconnect, mqtt_publish, mqtt_subscribe};
#[cfg(feature = "desktop")]
use commands::oauth::{oauth_clear_token, oauth_get_token_status, oauth_start_flow};
#[cfg(feature = "desktop")]
use commands::plugins::{install_plugin, list_plugins, toggle_plugin, uninstall_plugin};
#[cfg(feature = "desktop")]
use commands::runner::run_collection_command;
#[cfg(feature = "desktop")]
use commands::settings::{get_settings, update_settings, SettingsState};
#[cfg(feature = "desktop")]
use commands::socketio::socketio_build_url;
#[cfg(feature = "desktop")]
use commands::sse::{sse_connect, sse_disconnect, SseManager};
#[cfg(feature = "desktop")]
use commands::state::{load_persisted_state, save_persisted_state};
#[cfg(feature = "desktop")]
use commands::trash::{empty_trash, list_trash, restore_from_trash};
#[cfg(feature = "desktop")]
use commands::watcher::{unwatch_collection, watch_collection};
#[cfg(feature = "desktop")]
use commands::websocket::{ws_connect, ws_disconnect, ws_send};
#[cfg(feature = "desktop")]
use commands::window::open_new_window;
#[cfg(feature = "desktop")]
use grpc::client::GrpcManager;
#[cfg(feature = "desktop")]
use http::cookies::CookieJarManager;
#[cfg(feature = "desktop")]
use mqtt::client::MqttManager;
#[cfg(feature = "desktop")]
use oauth::OAuthTokenStore;
#[cfg(feature = "desktop")]
use plugins::manager::PluginManager;
#[cfg(feature = "desktop")]
use storage::history::HistoryDb;
#[cfg(feature = "desktop")]
use storage::settings;
#[cfg(feature = "desktop")]
use tauri::Manager;
#[cfg(feature = "desktop")]
use watcher::collection_watcher::CollectionWatcher;
#[cfg(feature = "desktop")]
use websocket::manager::WsManager;

#[cfg(feature = "desktop")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Work around WebKitGTK EGL crashes on some Linux systems (e.g. Fedora)
    // See: https://github.com/nickvdyck/webtop/issues/58, tauri #9304
    #[cfg(target_os = "linux")]
    {
        if std::env::var("WEBKIT_DISABLE_DMABUF_RENDERER").is_err() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }

    // Initialize history database
    let apiark_dir = storage::paths::apiark_data_dir().expect("Could not determine data directory");

    // Set up logging with file rotation
    let log_dir = apiark_dir.join("logs");
    let _ = std::fs::create_dir_all(&log_dir);
    let file_appender = tracing_appender::rolling::daily(&log_dir, "apiark.log");
    // _guard must be kept alive for the app's lifetime to flush logs
    let (non_blocking, _log_guard) = tracing_appender::non_blocking(file_appender);

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "apiark=info".into()),
        )
        .with_writer(non_blocking)
        .with_ansi(false)
        .init();

    // Install panic hook for crash reports
    let crash_dir = apiark_dir.join("crash-reports");
    let _ = std::fs::create_dir_all(&crash_dir);
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let timestamp = chrono::Utc::now().format("%Y%m%d_%H%M%S").to_string();
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown".to_string());
        let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
            s.to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "Unknown panic".to_string()
        };
        let report = serde_json::json!({
            "timestamp": chrono::Utc::now().to_rfc3339(),
            "appVersion": env!("CARGO_PKG_VERSION"),
            "os": std::env::consts::OS,
            "arch": std::env::consts::ARCH,
            "location": location,
            "message": payload,
        });
        let path = crash_dir.join(format!("crash_{timestamp}.json"));
        let _ = std::fs::write(
            &path,
            serde_json::to_string_pretty(&report).unwrap_or_default(),
        );
        tracing::error!("PANIC at {location}: {payload}");
        default_hook(info);
    }));

    let db_path = apiark_dir.join("data.db");

    let history_db = match HistoryDb::open(&db_path) {
        Ok(db) => Arc::new(db),
        Err(e) => {
            tracing::error!("Failed to open history database: {e}");
            // Try to recover: rename corrupt DB and create fresh
            if db_path.exists() {
                let backup = db_path.with_extension(format!(
                    "db.corrupt.{}",
                    chrono::Utc::now().format("%Y%m%d_%H%M%S")
                ));
                let _ = std::fs::rename(&db_path, &backup);
                tracing::info!("Renamed corrupt DB to {}", backup.display());
            }
            Arc::new(HistoryDb::open(&db_path).expect("Failed to create fresh history database"))
        }
    };

    // Load settings
    let settings_path = apiark_dir.join("settings.json");
    let app_settings = settings::load_settings(&settings_path);
    tracing::info!("Settings loaded (theme: {})", app_settings.theme);

    let app_state = AppState { history_db };
    let settings_state = SettingsState {
        settings: Mutex::new(app_settings),
        settings_path,
    };

    let license_state = LicenseState::new(&apiark_dir);
    tracing::info!(
        "License tier: {:?}",
        license_state.status.lock().unwrap().tier
    );

    // Load persisted window state before creating the window
    let state_path = apiark_dir.join("state.json");
    let persisted = storage::state::load_persisted_state(&state_path);
    let should_maximize = persisted
        .window_state
        .as_ref()
        .map(|ws| ws.maximized)
        .unwrap_or(false);

    tauri::Builder::default()
        .manage(app_state)
        .manage(settings_state)
        .manage(license_state)
        .manage(WsManager::new())
        .manage(SseManager::new())
        .manage(OAuthTokenStore::new())
        .manage(CollectionWatcher::new())
        .manage(CookieJarManager::new())
        .manage(GrpcManager::new())
        .manage(PluginManager::new(&apiark_dir))
        .manage(MqttManager::new())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_deep_link::init())
        .setup(move |app| {
            if should_maximize {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.maximize();
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            send_request,
            send_request_with_scripts,
            read_full_response,
            save_response_file,
            // Collection commands
            open_collection,
            read_request_file,
            save_request_file,
            create_request,
            create_folder,
            delete_item,
            rename_item,
            move_item,
            copy_item,
            duplicate_request,
            save_folder_order,
            create_sample_collection,
            create_collection,
            get_collection_defaults,
            update_collection_defaults,
            // Migration commands
            check_collection_version,
            migrate_collection,
            // Backup commands
            export_app_state,
            import_app_state,
            // Environment commands
            load_environments,
            save_environment,
            delete_environment,
            get_resolved_variables,
            load_root_dotenv,
            // History commands
            get_history,
            search_history,
            clear_history,
            delete_history_entry,
            // cURL commands
            parse_curl_command,
            export_curl_command,
            // State persistence commands
            load_persisted_state,
            save_persisted_state,
            // Runner commands
            run_collection_command,
            // WebSocket commands
            ws_connect,
            ws_send,
            ws_disconnect,
            // SSE commands
            sse_connect,
            sse_disconnect,
            // OAuth commands
            oauth_start_flow,
            oauth_get_token_status,
            oauth_clear_token,
            // Import/Export commands
            detect_import_format,
            import_preview,
            import_collection,
            import_environment,
            export_collection,
            export_collection_to_path,
            // Settings commands
            get_settings,
            update_settings,
            // Watcher commands
            watch_collection,
            unwatch_collection,
            // gRPC commands
            grpc_load_proto,
            grpc_call_unary,
            grpc_call_server_stream,
            grpc_call_client_stream,
            grpc_call_bidi_stream,
            grpc_disconnect,
            // Cookie Jar commands
            get_cookie_jar,
            delete_cookie,
            clear_cookie_jar,
            // Trash commands
            list_trash,
            restore_from_trash,
            empty_trash,
            // License commands
            get_license_status,
            activate_license,
            deactivate_license,
            // Window commands
            open_new_window,
            // Socket.IO commands
            socketio_build_url,
            // MQTT commands
            mqtt_connect,
            mqtt_subscribe,
            mqtt_publish,
            mqtt_disconnect,
            // Plugin commands
            list_plugins,
            toggle_plugin,
            uninstall_plugin,
            install_plugin,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
