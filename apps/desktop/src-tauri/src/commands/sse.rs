use std::collections::HashMap;
use std::sync::Mutex;

#[cfg(feature = "desktop")]
use tauri::{AppHandle, State};
use tokio::sync::watch;

use crate::events::EventSink;
use crate::sse::client::connect_sse;
use crate::sse::SseConnectParams;

pub struct SseManager {
    connections: Mutex<HashMap<String, watch::Sender<bool>>>,
}

impl Default for SseManager {
    fn default() -> Self {
        Self::new()
    }
}

impl SseManager {
    pub fn new() -> Self {
        Self {
            connections: Mutex::new(HashMap::new()),
        }
    }

    pub fn connect(
        &self,
        emitter: EventSink,
        connection_id: String,
        params: SseConnectParams,
    ) -> Result<(), String> {
        let (cancel_tx, cancel_rx) = watch::channel(false);

        {
            let mut connections = self
                .connections
                .lock()
                .map_err(|e| format!("Lock error: {e}"))?;
            if let Some(old) = connections.remove(&connection_id) {
                let _ = old.send(true);
            }
            connections.insert(connection_id.clone(), cancel_tx);
        }

        tokio::spawn(async move {
            connect_sse(emitter, connection_id, params, cancel_rx).await;
        });

        Ok(())
    }

    pub fn disconnect(&self, connection_id: &str) -> Result<(), String> {
        let mut connections = self
            .connections
            .lock()
            .map_err(|e| format!("Lock error: {e}"))?;
        if let Some(cancel) = connections.remove(connection_id) {
            let _ = cancel.send(true);
        }
        Ok(())
    }
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn sse_connect(
    app: AppHandle,
    state: State<'_, SseManager>,
    connection_id: String,
    params: SseConnectParams,
) -> Result<(), String> {
    state.connect(EventSink::from_tauri(app), connection_id, params)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn sse_disconnect(
    state: State<'_, SseManager>,
    connection_id: String,
) -> Result<(), String> {
    state.disconnect(&connection_id)
}
