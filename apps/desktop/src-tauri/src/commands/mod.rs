pub mod backup;
pub mod collection;
pub mod cookies;
pub mod curl;
pub mod environment;
pub mod grpc;
pub mod history;
pub mod http;
pub mod import_export;
pub mod license;
pub mod migration;
pub mod mqtt;
pub mod oauth;
pub mod plugins;
pub mod runner;
pub mod settings;
pub mod socketio;
pub mod sse;
pub mod state;
pub mod trash;
pub mod watcher;
pub mod websocket;
#[cfg(feature = "desktop")]
pub mod window;

#[cfg_attr(feature = "desktop", tauri::command)]
pub fn greet(name: &str) -> String {
    format!("Hello, {}! Welcome to ApiArk.", name)
}
