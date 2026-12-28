use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;

use tokio::sync::broadcast;

use apiark_lib::app_context::AppContext;
use apiark_lib::events::{EventSink, ServerEvent};
use apiark_lib::server::auth::AuthConfig;
use apiark_lib::server::routes::build_router;
use apiark_lib::server::WebState;

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--healthcheck") {
        let port: u16 = std::env::var("APIARK_PORT")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(8080);
        let url = format!("http://127.0.0.1:{port}/api/health");
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(3))
            .build()
            .unwrap();
        match client.get(&url).send().await {
            Ok(resp) if resp.status().is_success() => std::process::exit(0),
            _ => std::process::exit(1),
        }
    }

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "apiark=info".into()),
        )
        .init();

    let host = std::env::var("APIARK_HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
    let port: u16 = std::env::var("APIARK_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8080);
    let static_dir = std::env::var("APIARK_STATIC_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("./dist"));
    let max_upload_mb: usize = std::env::var("APIARK_MAX_UPLOAD_MB")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(50);

    let addr: SocketAddr = format!("{host}:{port}")
        .parse()
        .unwrap_or_else(|e| panic!("Invalid APIARK_HOST/APIARK_PORT ({host}:{port}): {e}"));

    let auth = AuthConfig::from_env();
    if !auth.is_required() && !addr.ip().is_loopback() {
        tracing::warn!(
            "APIARK_PASSWORD is not set while binding to {addr}. Anyone who can reach this port can read mounted collections and send requests from this container. Set APIARK_PASSWORD or bind to 127.0.0.1."
        );
    }

    let (events_tx, _) = broadcast::channel::<ServerEvent>(512);
    let ctx = AppContext::init(EventSink::from_broadcast(events_tx.clone()))
        .unwrap_or_else(|e| panic!("Failed to initialize ApiArk server context: {e}"));
    let collections_dir = ctx.collections_dir.clone();
    let data_dir = ctx.data_dir.clone();

    let state = WebState::new(ctx, events_tx, auth)
        .unwrap_or_else(|e| panic!("Failed to initialize web server state: {e}"));

    let static_opt = if static_dir.is_dir() {
        tracing::info!("Serving static UI from {}", static_dir.display());
        Some(static_dir)
    } else {
        tracing::warn!(
            "Static UI directory not found at {}; serving API only",
            static_dir.display()
        );
        None
    };

    let router = build_router(state, static_opt, max_upload_mb);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .unwrap_or_else(|e| panic!("Failed to bind {addr}: {e}"));

    tracing::info!(
        "ApiArk web server listening on http://{addr} (collections: {}, data: {})",
        collections_dir.display(),
        data_dir.display()
    );

    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .unwrap_or_else(|e| panic!("Server error: {e}"));
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("Shutdown signal received, stopping ApiArk web server");
}
