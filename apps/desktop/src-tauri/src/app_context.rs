use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use crate::commands::history::AppState;
use crate::commands::license::LicenseState;
use crate::commands::settings::SettingsState;
use crate::commands::sse::SseManager;
use crate::events::EventSink;
use crate::grpc::client::GrpcManager;
use crate::http::cookies::CookieJarManager;
use crate::mqtt::client::MqttManager;
use crate::oauth::callback::PendingOAuthCallbacks;
use crate::oauth::OAuthTokenStore;
use crate::plugins::manager::PluginManager;
use crate::storage::history::HistoryDb;
use crate::storage::{paths, settings};
use crate::watcher::collection_watcher::CollectionWatcher;
use crate::websocket::manager::WsManager;

/// Shared backend services used by the Axum web server (and reusable by desktop).
pub struct AppContext {
    pub app_state: AppState,
    pub settings_state: SettingsState,
    pub license_state: LicenseState,
    pub ws_manager: WsManager,
    pub sse_manager: SseManager,
    pub oauth_store: OAuthTokenStore,
    pub oauth_callbacks: PendingOAuthCallbacks,
    pub watcher: CollectionWatcher,
    pub cookie_jar: CookieJarManager,
    pub grpc_manager: GrpcManager,
    pub plugin_manager: PluginManager,
    pub mqtt_manager: MqttManager,
    pub emitter: EventSink,
    pub data_dir: PathBuf,
    pub collections_dir: PathBuf,
}

impl AppContext {
    pub fn init(emitter: EventSink) -> Result<Self, String> {
        let data_dir = paths::apiark_data_dir()?;
        let collections_dir = paths::default_collections_dir()?;
        std::fs::create_dir_all(&data_dir).map_err(|e| {
            format!(
                "Failed to create data directory {}: {e}",
                data_dir.display()
            )
        })?;
        std::fs::create_dir_all(&collections_dir).map_err(|e| {
            format!(
                "Failed to create collections directory {}: {e}",
                collections_dir.display()
            )
        })?;
        std::fs::create_dir_all(data_dir.join("uploads"))
            .map_err(|e| format!("Failed to create uploads directory: {e}"))?;
        std::fs::create_dir_all(data_dir.join("trash"))
            .map_err(|e| format!("Failed to create trash directory: {e}"))?;

        let db_path = data_dir.join("data.db");
        let history_db = match HistoryDb::open(&db_path) {
            Ok(db) => Arc::new(db),
            Err(e) => {
                tracing::error!("Failed to open history database: {e}");
                if db_path.exists() {
                    let backup = db_path.with_extension(format!(
                        "db.corrupt.{}",
                        chrono::Utc::now().format("%Y%m%d_%H%M%S")
                    ));
                    let _ = std::fs::rename(&db_path, &backup);
                    tracing::info!("Renamed corrupt DB to {}", backup.display());
                }
                Arc::new(
                    HistoryDb::open(&db_path)
                        .map_err(|err| format!("Failed to create fresh history database: {err}"))?,
                )
            }
        };

        let settings_path = data_dir.join("settings.json");
        let app_settings = settings::load_settings(&settings_path);
        tracing::info!("Settings loaded (theme: {})", app_settings.theme);

        let license_state = LicenseState::new(&data_dir);
        let plugin_manager = PluginManager::new(&data_dir);

        Ok(Self {
            app_state: AppState { history_db },
            settings_state: SettingsState {
                settings: Mutex::new(app_settings),
                settings_path,
            },
            license_state,
            ws_manager: WsManager::new(),
            sse_manager: SseManager::new(),
            oauth_store: OAuthTokenStore::new(),
            oauth_callbacks: PendingOAuthCallbacks::new(),
            watcher: CollectionWatcher::new(),
            cookie_jar: CookieJarManager::new(),
            grpc_manager: GrpcManager::new(),
            plugin_manager,
            mqtt_manager: MqttManager::new(),
            emitter,
            data_dir,
            collections_dir,
        })
    }
}
