use serde::Serialize;

/// Event envelope pushed over SSE in web mode.
#[derive(Debug, Clone, Serialize)]
pub struct ServerEvent {
    pub event: String,
    pub payload: serde_json::Value,
}

/// Platform-agnostic event emitter shared between Tauri desktop and Axum web server.
#[derive(Clone)]
pub enum EventSink {
    #[cfg(feature = "desktop")]
    Tauri(tauri::AppHandle),
    #[cfg(feature = "web")]
    Broadcast(tokio::sync::broadcast::Sender<ServerEvent>),
    #[allow(dead_code)]
    Noop,
}

impl EventSink {
    #[cfg(feature = "desktop")]
    pub fn from_tauri(app: tauri::AppHandle) -> Self {
        Self::Tauri(app)
    }

    #[cfg(feature = "web")]
    pub fn from_broadcast(tx: tokio::sync::broadcast::Sender<ServerEvent>) -> Self {
        Self::Broadcast(tx)
    }

    pub fn emit<S: Serialize>(&self, event: &str, payload: &S) -> Result<(), String> {
        match self {
            #[cfg(feature = "desktop")]
            Self::Tauri(app) => {
                use tauri::Emitter;
                app.emit(event, payload)
                    .map_err(|e| format!("Failed to emit event '{event}': {e}"))
            }
            #[cfg(feature = "web")]
            Self::Broadcast(tx) => {
                let value = serde_json::to_value(payload)
                    .map_err(|e| format!("Failed to serialize event '{event}': {e}"))?;
                // Ignore SendError when no browser SSE client is currently connected.
                let _ = tx.send(ServerEvent {
                    event: event.to_string(),
                    payload: value,
                });
                Ok(())
            }
            Self::Noop => {
                let _ = (event, payload);
                Ok(())
            }
        }
    }
}
