#[cfg(feature = "desktop")]
use tauri::{AppHandle, State};

#[cfg(feature = "desktop")]
use crate::events::EventSink;
#[cfg(feature = "desktop")]
use crate::watcher::collection_watcher::CollectionWatcher;

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn watch_collection(
    collection_path: String,
    watcher: State<'_, CollectionWatcher>,
    app: AppHandle,
) -> Result<(), String> {
    watcher.watch(&collection_path, EventSink::from_tauri(app))
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn unwatch_collection(
    collection_path: String,
    watcher: State<'_, CollectionWatcher>,
) -> Result<(), String> {
    watcher.unwatch(&collection_path)
}
