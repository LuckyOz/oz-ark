use std::sync::Arc;

#[cfg(feature = "desktop")]
use tauri::State;

use crate::storage::history::{HistoryDb, HistoryEntry};

pub struct AppState {
    pub history_db: Arc<HistoryDb>,
}

pub fn get_history_core(
    state: &AppState,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<HistoryEntry>, String> {
    state
        .history_db
        .list(limit.unwrap_or(200), offset.unwrap_or(0))
}

pub fn search_history_core(
    state: &AppState,
    query: &str,
    limit: Option<i64>,
) -> Result<Vec<HistoryEntry>, String> {
    state.history_db.search(query, limit.unwrap_or(200))
}

pub fn clear_history_core(state: &AppState) -> Result<(), String> {
    tracing::info!("Clearing all history");
    state.history_db.clear()
}

pub fn delete_history_entry_core(state: &AppState, id: i64) -> Result<(), String> {
    state.history_db.delete(id)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn get_history(
    state: State<'_, AppState>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<HistoryEntry>, String> {
    get_history_core(&state, limit, offset)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn search_history(
    state: State<'_, AppState>,
    query: String,
    limit: Option<i64>,
) -> Result<Vec<HistoryEntry>, String> {
    search_history_core(&state, &query, limit)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn clear_history(state: State<'_, AppState>) -> Result<(), String> {
    clear_history_core(&state)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn delete_history_entry(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    delete_history_entry_core(&state, id)
}
