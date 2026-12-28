pub mod auth;
pub mod routes;
pub mod rpc;
pub mod sandbox;

use std::sync::Arc;

use tokio::sync::broadcast;

use crate::app_context::AppContext;
use crate::events::ServerEvent;
use auth::AuthConfig;
use sandbox::PathSandbox;

/// Shared state passed to all Axum web handlers.
pub struct WebState {
    pub ctx: AppContext,
    pub events_tx: broadcast::Sender<ServerEvent>,
    pub sandbox: PathSandbox,
    pub auth: AuthConfig,
}

impl WebState {
    pub fn new(
        ctx: AppContext,
        events_tx: broadcast::Sender<ServerEvent>,
        auth: AuthConfig,
    ) -> Result<Arc<Self>, String> {
        let sandbox = PathSandbox::new(
            ctx.collections_dir.clone(),
            ctx.data_dir.join("uploads"),
            ctx.data_dir.join("trash"),
            ctx.data_dir.join("plugins"),
        )?;
        sandbox.ensure_dirs()?;
        Ok(Arc::new(Self {
            ctx,
            events_tx,
            sandbox,
            auth,
        }))
    }
}
