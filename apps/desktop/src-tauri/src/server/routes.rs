use std::convert::Infallible;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{DefaultBodyLimit, Multipart, Query, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::middleware;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::stream::{self, Stream};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt as _;
use tower_http::services::{ServeDir, ServeFile};

use crate::commands::backup;
use crate::oauth::callback::{implicit_fragment_html, CallbackResult, SUCCESS_HTML};

use super::auth;
use super::rpc;
use super::sandbox::{sanitize_filename, validate_single_name};
use super::WebState;

const WEB_CSP: &str = "default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; frame-src 'self' blob: data:";

pub fn build_router(
    state: Arc<WebState>,
    static_dir: Option<PathBuf>,
    max_upload_mb: usize,
) -> Router {
    let max_bytes = max_upload_mb.max(1) * 1024 * 1024;

    let public_api = Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/status", get(auth::auth_status))
        .route("/api/auth/login", post(auth::login))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/oauth/callback", get(oauth_callback_get))
        .route("/api/oauth/callback/token", post(oauth_callback_token));

    let protected_api = Router::new()
        .route("/api/info", get(info))
        .route("/api/invoke/:cmd", post(rpc::handle_invoke))
        .route("/api/events", get(events_sse))
        .route("/api/fs/list", get(fs_list))
        .route("/api/fs/mkdir", post(fs_mkdir))
        .route(
            "/api/files/upload",
            post(upload_file).layer(DefaultBodyLimit::max(max_bytes)),
        )
        .route("/api/files/download", get(download_temp_file))
        .route("/api/export/collection", post(export_collection_download))
        .route("/api/export/app-state", post(export_app_state_download))
        .route_layer(middleware::from_fn_with_state(
            Arc::clone(&state),
            auth::require_auth,
        ));

    let mut router = Router::new()
        .merge(public_api)
        .merge(protected_api)
        .with_state(state);

    if let Some(dir) = static_dir {
        if dir.is_dir() {
            let index = dir.join("index.html");
            let serve = ServeDir::new(&dir).fallback(ServeFile::new(index));
            router = router.fallback_service(serve);
        }
    }

    router.layer(middleware::from_fn(security_headers))
}

async fn security_headers(req: axum::extract::Request, next: middleware::Next) -> Response {
    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(WEB_CSP),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    resp
}

async fn health() -> Json<serde_json::Value> {
    Json(json!({
        "status": "ok",
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DetectedCollection {
    name: String,
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerInfoResponse {
    mode: &'static str,
    version: &'static str,
    collections_dir: String,
    auth_required: bool,
    detected_collections: Vec<DetectedCollection>,
}

async fn info(State(state): State<Arc<WebState>>) -> Result<Json<ServerInfoResponse>, ApiError> {
    let root = state
        .sandbox
        .canonical_collections_dir()
        .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let detected_collections = detect_collections(&root);
    Ok(Json(ServerInfoResponse {
        mode: "web",
        version: env!("CARGO_PKG_VERSION"),
        collections_dir: root.to_string_lossy().to_string(),
        auth_required: state.auth.is_required(),
        detected_collections,
    }))
}

fn detect_collections(root: &Path) -> Vec<DetectedCollection> {
    let mut found = Vec::new();
    let entries = match std::fs::read_dir(root) {
        Ok(e) => e,
        Err(_) => return found,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        if is_collection_dir(&path) {
            found.push(to_detected(&path));
            continue;
        }
        if let Ok(sub_entries) = std::fs::read_dir(&path) {
            for sub in sub_entries.flatten() {
                let sub_path = sub.path();
                if sub_path.is_dir() && is_collection_dir(&sub_path) {
                    found.push(to_detected(&sub_path));
                }
            }
        }
    }

    found.sort_by(|a, b| a.name.cmp(&b.name));
    found
}

fn is_collection_dir(dir: &Path) -> bool {
    dir.join(".apiark").join("apiark.yaml").is_file()
}

fn to_detected(path: &Path) -> DetectedCollection {
    let name = crate::storage::collection::load_collection_config(path)
        .map(|c| c.name)
        .unwrap_or_else(|_| {
            path.file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("Collection")
                .to_string()
        });
    DetectedCollection {
        name,
        path: path.to_string_lossy().to_string(),
    }
}

async fn events_sse(
    State(state): State<Arc<WebState>>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = state.events_tx.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|item| match item {
        Ok(ev) => match serde_json::to_string(&ev) {
            Ok(data) => Some(Ok(Event::default().data(data))),
            Err(_) => None,
        },
        Err(_) => None,
    });
    Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("keep-alive"),
    )
}

#[derive(Deserialize)]
struct FsListQuery {
    path: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FsEntry {
    name: String,
    path: String,
    is_dir: bool,
    is_collection: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FsListResponse {
    current_path: String,
    parent_path: Option<String>,
    root_path: String,
    entries: Vec<FsEntry>,
}

async fn fs_list(
    State(state): State<Arc<WebState>>,
    Query(query): Query<FsListQuery>,
) -> Result<Json<FsListResponse>, ApiError> {
    let root = state
        .sandbox
        .canonical_collections_dir()
        .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let target = match query.path.as_deref().map(str::trim) {
        None | Some("") => root.clone(),
        Some(p) => state
            .sandbox
            .validate_collection_path(p)
            .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?,
    };

    if !target.is_dir() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Path is not a directory".to_string(),
        ));
    }

    let parent_path = if target == root {
        None
    } else {
        target
            .parent()
            .filter(|p| p.starts_with(&root))
            .map(|p| p.to_string_lossy().to_string())
    };

    let mut entries = Vec::new();
    let rd = std::fs::read_dir(&target)
        .map_err(|e| ApiError(StatusCode::BAD_REQUEST, format!("Failed to read dir: {e}")))?;

    for entry in rd.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let is_dir = path.is_dir();
        if !is_dir {
            continue;
        }
        entries.push(FsEntry {
            name,
            is_collection: is_collection_dir(&path),
            path: path.to_string_lossy().to_string(),
            is_dir,
        });
    }
    entries.sort_by_key(|a| a.name.to_lowercase());

    Ok(Json(FsListResponse {
        current_path: target.to_string_lossy().to_string(),
        parent_path,
        root_path: root.to_string_lossy().to_string(),
        entries,
    }))
}

#[derive(Deserialize)]
struct FsMkdirRequest {
    parent: String,
    name: String,
}

async fn fs_mkdir(
    State(state): State<Arc<WebState>>,
    Json(body): Json<FsMkdirRequest>,
) -> Result<Json<serde_json::Value>, ApiError> {
    validate_single_name(&body.name).map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;
    let safe_parent = state
        .sandbox
        .validate_collection_path(&body.parent)
        .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;
    let new_dir = safe_parent.join(body.name.trim());
    std::fs::create_dir_all(&new_dir).map_err(|e| {
        ApiError(
            StatusCode::BAD_REQUEST,
            format!("Failed to create folder: {e}"),
        )
    })?;
    Ok(Json(json!({
        "path": new_dir.to_string_lossy().to_string(),
    })))
}

async fn upload_file(
    State(state): State<Arc<WebState>>,
    mut multipart: Multipart,
) -> Result<Json<serde_json::Value>, ApiError> {
    let field = multipart
        .next_field()
        .await
        .map_err(|e| ApiError(StatusCode::BAD_REQUEST, format!("Invalid upload: {e}")))?
        .ok_or_else(|| {
            ApiError(
                StatusCode::BAD_REQUEST,
                "No file field provided".to_string(),
            )
        })?;

    let original_name = field.file_name().unwrap_or("upload.bin").to_string();
    let safe_name = sanitize_filename(&original_name);
    let data = field.bytes().await.map_err(|e| {
        ApiError(
            StatusCode::BAD_REQUEST,
            format!("Failed to read upload: {e}"),
        )
    })?;

    let stored_name = format!("{}-{safe_name}", uuid::Uuid::new_v4());
    let dest = state.sandbox.uploads_dir.join(&stored_name);
    std::fs::write(&dest, &data).map_err(|e| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Failed to store file: {e}"),
        )
    })?;

    Ok(Json(json!({
        "path": dest.to_string_lossy().to_string(),
        "fileName": safe_name,
        "sizeBytes": data.len(),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DownloadTempQuery {
    temp_path: String,
    file_name: Option<String>,
}

async fn download_temp_file(
    State(state): State<Arc<WebState>>,
    Query(query): Query<DownloadTempQuery>,
) -> Result<Response, ApiError> {
    let safe = state
        .sandbox
        .validate_temp_response_path(&query.temp_path)
        .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;

    let bytes = std::fs::read(&safe)
        .map_err(|e| ApiError(StatusCode::NOT_FOUND, format!("Failed to read file: {e}")))?;
    let name = sanitize_filename(query.file_name.as_deref().unwrap_or("response.bin"));
    Ok(attachment_response(
        bytes,
        "application/octet-stream",
        &name,
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportCollectionBody {
    collection_path: String,
    format: String,
    collection_name: Option<String>,
}

async fn export_collection_download(
    State(state): State<Arc<WebState>>,
    Json(body): Json<ExportCollectionBody>,
) -> Result<Response, ApiError> {
    let safe_col = state
        .sandbox
        .validate_collection_path(&body.collection_path)
        .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;

    let slug = sanitize_filename(
        &body
            .collection_name
            .unwrap_or_else(|| "collection".to_string())
            .to_lowercase()
            .replace(' ', "-"),
    );

    let (bytes, content_type, filename) = match body.format.as_str() {
        "postman" => {
            let content = crate::exporter::postman::export_to_postman(&safe_col)
                .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;
            (
                content.into_bytes(),
                "application/json",
                format!("{slug}.postman_collection.json"),
            )
        }
        "openapi" => {
            let content = crate::exporter::openapi::export_to_openapi(&safe_col)
                .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;
            (
                content.into_bytes(),
                "application/json",
                format!("{slug}.openapi.json"),
            )
        }
        "insomnia" => {
            let content = crate::exporter::insomnia::export_to_insomnia(&safe_col)
                .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;
            (
                content.into_bytes(),
                "application/json",
                format!("{slug}.insomnia.json"),
            )
        }
        "apiark" => {
            let tmp_zip =
                std::env::temp_dir().join(format!("apiark-export-{}.zip", uuid::Uuid::new_v4()));
            crate::exporter::apiark::export_to_apiark_zip_at(&safe_col, &tmp_zip)
                .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;
            let bytes = std::fs::read(&tmp_zip)
                .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
            let _ = std::fs::remove_file(&tmp_zip);
            (bytes, "application/zip", format!("{slug}.apiark.zip"))
        }
        "bruno" => {
            let tmp_dir =
                std::env::temp_dir().join(format!("apiark-bruno-export-{}", uuid::Uuid::new_v4()));
            crate::exporter::bruno::export_to_bruno_dir(&safe_col, &tmp_dir)
                .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;
            let zip_bytes = zip_directory(&tmp_dir)
                .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e))?;
            let _ = std::fs::remove_dir_all(&tmp_dir);
            (zip_bytes, "application/zip", format!("{slug}.bruno.zip"))
        }
        other => {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                format!("Unsupported export format: {other}"),
            ));
        }
    };

    Ok(attachment_response(bytes, content_type, &filename))
}

fn zip_directory(dir: &Path) -> Result<Vec<u8>, String> {
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut zip = zip::ZipWriter::new(&mut cursor);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for entry in walkdir::WalkDir::new(dir) {
            let entry = entry.map_err(|e| format!("Walk error: {e}"))?;
            let path = entry.path();
            let rel = path
                .strip_prefix(dir)
                .map_err(|e| format!("Strip prefix error: {e}"))?;
            if rel.as_os_str().is_empty() {
                continue;
            }
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            if path.is_file() {
                let data = std::fs::read(path)
                    .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
                zip.start_file(&rel_str, options)
                    .map_err(|e| format!("Zip error: {e}"))?;
                zip.write_all(&data)
                    .map_err(|e| format!("Zip write error: {e}"))?;
            } else {
                zip.add_directory(&rel_str, options)
                    .map_err(|e| format!("Zip dir error: {e}"))?;
            }
        }
        zip.finish().map_err(|e| format!("Zip finish error: {e}"))?;
    }
    Ok(cursor.into_inner())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportAppStateBody {
    #[serde(default = "default_true")]
    include_history: bool,
}

fn default_true() -> bool {
    true
}

async fn export_app_state_download(
    Json(body): Json<ExportAppStateBody>,
) -> Result<Response, ApiError> {
    let tmp_zip = std::env::temp_dir().join(format!("apiark-backup-{}.zip", uuid::Uuid::new_v4()));
    backup::export_app_state(tmp_zip.to_string_lossy().to_string(), body.include_history)
        .await
        .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e))?;
    let bytes = std::fs::read(&tmp_zip)
        .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let _ = std::fs::remove_file(&tmp_zip);
    let filename = format!(
        "apiark-backup-{}.zip",
        chrono::Utc::now().format("%Y-%m-%d")
    );
    Ok(attachment_response(bytes, "application/zip", &filename))
}

#[derive(Deserialize)]
struct OAuthCallbackQuery {
    code: Option<String>,
    state: Option<String>,
    access_token: Option<String>,
    token_type: Option<String>,
    expires_in: Option<u64>,
}

async fn oauth_callback_get(
    State(web): State<Arc<WebState>>,
    Query(params): Query<OAuthCallbackQuery>,
) -> Html<String> {
    if params.code.is_some() || params.access_token.is_some() {
        if let Some(ref st) = params.state {
            web.ctx.oauth_callbacks.complete(
                st,
                CallbackResult {
                    code: params.code,
                    state: params.state.clone(),
                    access_token: params.access_token,
                    token_type: params.token_type,
                    expires_in: params.expires_in,
                },
            );
        }
        return Html(SUCCESS_HTML.to_string());
    }
    Html(implicit_fragment_html("/api/oauth/callback/token"))
}

async fn oauth_callback_token(
    State(web): State<Arc<WebState>>,
    Query(params): Query<OAuthCallbackQuery>,
) -> Html<String> {
    if let Some(ref st) = params.state {
        web.ctx.oauth_callbacks.complete(
            st,
            CallbackResult {
                code: None,
                state: params.state.clone(),
                access_token: params.access_token,
                token_type: params.token_type,
                expires_in: params.expires_in,
            },
        );
    }
    Html(SUCCESS_HTML.to_string())
}

fn attachment_response(bytes: Vec<u8>, content_type: &str, filename: &str) -> Response {
    let mut resp = (StatusCode::OK, bytes).into_response();
    let headers = resp.headers_mut();
    if let Ok(ct) = HeaderValue::from_str(content_type) {
        headers.insert(header::CONTENT_TYPE, ct);
    }
    if let Ok(cd) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\"")) {
        headers.insert(header::CONTENT_DISPOSITION, cd);
    }
    resp
}

struct ApiError(StatusCode, String);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

// Keep stream import used without clippy warnings
#[allow(dead_code)]
fn _assert_stream_send() {
    let _ = stream::empty::<Result<Event, Infallible>>();
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tokio::sync::broadcast;
    use tower::ServiceExt;

    use crate::app_context::AppContext;
    use crate::events::EventSink;
    use crate::server::auth::AuthConfig;

    fn test_router(password: Option<&str>) -> (tempfile::TempDir, Router) {
        let tmp = tempfile::tempdir().unwrap();
        std::env::set_var("APIARK_DATA_DIR", tmp.path().join("data"));
        std::env::set_var("APIARK_COLLECTIONS_DIR", tmp.path().join("collections"));

        let (tx, _rx) = broadcast::channel(64);
        let ctx = AppContext::init(EventSink::from_broadcast(tx.clone())).unwrap();
        let auth = AuthConfig::new(password.map(String::from), Some("test-secret".into()));
        let state = WebState::new(ctx, tx, auth).unwrap();
        let router = build_router(state, None, 5);
        (tmp, router)
    }

    async fn json_body(resp: Response) -> serde_json::Value {
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn health_info_invoke_fs_and_sandbox() {
        let _lock = TEST_ENV_LOCK.lock().unwrap();
        let (_tmp, app) = test_router(None);

        let resp = app
            .clone()
            .oneshot(Request::get("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        assert!(resp.headers().contains_key(header::CONTENT_SECURITY_POLICY));
        assert_eq!(json_body(resp).await["status"], "ok");

        let resp = app
            .clone()
            .oneshot(
                Request::post("/api/invoke/greet")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"name":"Docker"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        assert!(json_body(resp).await.as_str().unwrap().contains("Docker"));

        let resp = app
            .clone()
            .oneshot(
                Request::post("/api/invoke/open_collection")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"path":"/etc"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

        let resp = app
            .clone()
            .oneshot(Request::get("/api/fs/list").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let root = json_body(resp).await["rootPath"]
            .as_str()
            .unwrap()
            .to_string();

        let resp = app
            .oneshot(
                Request::post("/api/fs/mkdir")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::json!({ "parent": root, "name": "demo" }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn password_auth_protects_api_and_sets_cookie() {
        let _lock = TEST_ENV_LOCK.lock().unwrap();
        let (_tmp, app) = test_router(Some("hunter2"));

        // Protected route rejects anonymous
        let resp = app
            .clone()
            .oneshot(Request::get("/api/info").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);

        // Wrong password returns 401
        let resp = app
            .clone()
            .oneshot(
                Request::post("/api/auth/login")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"password":"nope"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);

        // Valid password sets HttpOnly session cookie
        let resp = app
            .clone()
            .oneshot(
                Request::post("/api/auth/login")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"password":"hunter2"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let set_cookie = resp
            .headers()
            .get(header::SET_COOKIE)
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();
        assert!(set_cookie.contains("HttpOnly"));
        assert!(set_cookie.contains("SameSite=Strict"));
        let cookie_pair = set_cookie.split(';').next().unwrap();

        // Cookie authorizes protected route
        let resp = app
            .oneshot(
                Request::get("/api/info")
                    .header(header::COOKIE, cookie_pair)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
    }

    static TEST_ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
}
