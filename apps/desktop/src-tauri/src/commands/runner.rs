#[cfg(feature = "desktop")]
use tauri::{AppHandle, State};

#[cfg(feature = "desktop")]
use crate::commands::history::AppState;
#[cfg(feature = "desktop")]
use crate::events::EventSink;
#[cfg(feature = "desktop")]
use crate::http::cookies::CookieJarManager;
#[cfg(feature = "desktop")]
use crate::oauth::OAuthTokenStore;
#[cfg(feature = "desktop")]
use crate::runner::collection_runner;
#[cfg(feature = "desktop")]
use crate::runner::{RunConfig, RunSummary};

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn run_collection_command(
    app: AppHandle,
    state: State<'_, AppState>,
    oauth_store: State<'_, OAuthTokenStore>,
    cookie_jar: State<'_, CookieJarManager>,
    config: RunConfig,
) -> Result<RunSummary, String> {
    let history_db = state.history_db.clone();
    collection_runner::run_collection(
        EventSink::from_tauri(app),
        config,
        history_db,
        &oauth_store,
        &cookie_jar,
    )
    .await
}
