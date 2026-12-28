#[cfg(feature = "desktop")]
use tauri::{AppHandle, State};

#[cfg(feature = "desktop")]
use crate::events::EventSink;
#[cfg(feature = "desktop")]
use crate::websocket::manager::WsManager;
#[cfg(feature = "desktop")]
use crate::websocket::WsConnectParams;

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn ws_connect(
    app: AppHandle,
    state: State<'_, WsManager>,
    connection_id: String,
    params: WsConnectParams,
) -> Result<(), String> {
    state.connect(EventSink::from_tauri(app), connection_id, params)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn ws_send(
    state: State<'_, WsManager>,
    connection_id: String,
    message: String,
) -> Result<(), String> {
    state.send(&connection_id, message)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn ws_disconnect(
    state: State<'_, WsManager>,
    connection_id: String,
) -> Result<(), String> {
    state.disconnect(&connection_id)
}
