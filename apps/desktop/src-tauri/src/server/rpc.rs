use std::collections::HashMap;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{Path as AxumPath, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};

use crate::commands;
use crate::grpc::GrpcMetadata;
use crate::models::auth::AuthConfig as ApiAuthConfig;
use crate::models::collection::{CollectionDefaults, RequestFile};
use crate::models::environment::EnvironmentFile;
use crate::models::request::{HttpMethod, SendRequestParams};
use crate::mqtt::client::MqttConnectParams;
use crate::oauth::flow::{execute_oauth_flow_with_mode, CallbackMode};
use crate::runner::RunConfig;
use crate::sse::SseConnectParams;
use crate::storage::state::PersistedState;
use crate::websocket::WsConnectParams;

use super::sandbox::validate_single_name;
use super::WebState;

pub async fn handle_invoke(
    State(state): State<Arc<WebState>>,
    AxumPath(cmd): AxumPath<String>,
    body: Bytes,
) -> Response {
    let args: Value = if body.iter().all(|b| b.is_ascii_whitespace()) {
        Value::Object(Default::default())
    } else {
        match serde_json::from_slice(&body) {
            Ok(v) => v,
            Err(e) => return err_resp(StatusCode::BAD_REQUEST, format!("Invalid JSON body: {e}")),
        }
    };

    match dispatch(&state, &cmd, &args).await {
        Ok(Some(value)) => (StatusCode::OK, Json(value)).into_response(),
        Ok(None) => err_resp(StatusCode::NOT_FOUND, format!("Unknown command: {cmd}")),
        Err(msg) => err_resp(StatusCode::BAD_REQUEST, msg),
    }
}

fn err_resp(status: StatusCode, msg: String) -> Response {
    (status, Json(json!({ "error": msg }))).into_response()
}

fn req_arg<T: DeserializeOwned>(args: &Value, key: &str) -> Result<T, String> {
    let v = args
        .get(key)
        .ok_or_else(|| format!("Missing required argument '{key}'"))?;
    serde_json::from_value(v.clone()).map_err(|e| format!("Invalid argument '{key}': {e}"))
}

fn opt_arg<T: DeserializeOwned>(args: &Value, key: &str) -> Result<Option<T>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => serde_json::from_value(v.clone())
            .map(Some)
            .map_err(|e| format!("Invalid argument '{key}': {e}")),
    }
}

fn to_json<T: serde::Serialize>(val: T) -> Result<Option<Value>, String> {
    serde_json::to_value(val)
        .map(Some)
        .map_err(|e| format!("Failed to serialize response: {e}"))
}

fn unit_ok() -> Result<Option<Value>, String> {
    Ok(Some(Value::Null))
}

async fn dispatch(state: &WebState, cmd: &str, args: &Value) -> Result<Option<Value>, String> {
    let ctx = &state.ctx;
    let sb = &state.sandbox;

    match cmd {
        "greet" => {
            let name: String = req_arg(args, "name")?;
            to_json(commands::greet(&name))
        }

        // ── HTTP ──
        "send_request" => {
            let params: SendRequestParams = req_arg(args, "params")?;
            sb.validate_request_files(&params)?;
            let variables: Option<HashMap<String, String>> = opt_arg(args, "variables")?;
            let collection_path: Option<String> = opt_arg(args, "collectionPath")?;
            let collection_path = match collection_path {
                Some(p) => Some(
                    sb.validate_collection_path(&p)?
                        .to_string_lossy()
                        .to_string(),
                ),
                None => None,
            };
            let request_name: Option<String> = opt_arg(args, "requestName")?;
            let res = commands::http::send_request_core(
                &ctx.app_state,
                &ctx.oauth_store,
                &ctx.cookie_jar,
                &ctx.plugin_manager,
                params,
                variables,
                collection_path,
                request_name,
            )
            .await?;
            to_json(res)
        }
        "send_request_with_scripts" => {
            let params: SendRequestParams = req_arg(args, "params")?;
            sb.validate_request_files(&params)?;
            let variables: Option<HashMap<String, String>> = opt_arg(args, "variables")?;
            let collection_path: Option<String> = opt_arg(args, "collectionPath")?;
            let collection_path = match collection_path {
                Some(p) => Some(
                    sb.validate_collection_path(&p)?
                        .to_string_lossy()
                        .to_string(),
                ),
                None => None,
            };
            let request_name: Option<String> = opt_arg(args, "requestName")?;
            let pre_request_script: Option<String> = opt_arg(args, "preRequestScript")?;
            let post_response_script: Option<String> = opt_arg(args, "postResponseScript")?;
            let test_script: Option<String> = opt_arg(args, "testScript")?;
            let assertions_yaml: Option<String> = opt_arg(args, "assertionsYaml")?;
            let res = commands::http::send_request_with_scripts_core(
                &ctx.app_state,
                &ctx.oauth_store,
                &ctx.cookie_jar,
                &ctx.plugin_manager,
                params,
                variables,
                collection_path,
                request_name,
                pre_request_script,
                post_response_script,
                test_script,
                assertions_yaml,
            )
            .await?;
            to_json(res)
        }
        "read_full_response" => {
            let path: String = req_arg(args, "path")?;
            let safe = sb.validate_temp_response_path(&path)?;
            let res =
                commands::http::read_full_response(safe.to_string_lossy().to_string()).await?;
            to_json(res)
        }
        "save_response_file" => {
            let temp_path: String = req_arg(args, "tempPath")?;
            let dest_path: String = req_arg(args, "destPath")?;
            let safe_temp = sb.validate_temp_response_path(&temp_path)?;
            let safe_dest = sb.validate_collection_path(&dest_path)?;
            let res = commands::http::save_response_file(
                safe_temp.to_string_lossy().to_string(),
                safe_dest.to_string_lossy().to_string(),
            )
            .await?;
            to_json(res)
        }

        // ── Collections ──
        "open_collection" => {
            let path: String = req_arg(args, "path")?;
            let safe = sb.validate_collection_path(&path)?;
            let res =
                commands::collection::open_collection(safe.to_string_lossy().to_string()).await?;
            to_json(res)
        }
        "read_request_file" => {
            let path: String = req_arg(args, "path")?;
            let safe = sb.validate_collection_path(&path)?;
            let res =
                commands::collection::read_request_file(safe.to_string_lossy().to_string()).await?;
            to_json(res)
        }
        "save_request_file" => {
            let path: String = req_arg(args, "path")?;
            let safe = sb.validate_collection_path(&path)?;
            let request: RequestFile = req_arg(args, "request")?;
            commands::collection::save_request_file(safe.to_string_lossy().to_string(), request)
                .await?;
            unit_ok()
        }
        "create_request" => {
            let dir: String = req_arg(args, "dir")?;
            let safe_dir = sb.validate_collection_path(&dir)?;
            let filename: String = req_arg(args, "filename")?;
            validate_single_name(&filename)?;
            let name: String = req_arg(args, "name")?;
            let method: HttpMethod = opt_arg(args, "method")?.unwrap_or(HttpMethod::GET);
            let url: String = opt_arg(args, "url")?.unwrap_or_default();
            let res = commands::collection::create_request(
                safe_dir.to_string_lossy().to_string(),
                filename,
                name,
                method,
                url,
            )
            .await?;
            to_json(res)
        }
        "create_folder" => {
            let parent: String = req_arg(args, "parent")?;
            let safe_parent = sb.validate_collection_path(&parent)?;
            let name: String = req_arg(args, "name")?;
            validate_single_name(&name)?;
            let res = commands::collection::create_folder(
                safe_parent.to_string_lossy().to_string(),
                name,
            )
            .await?;
            to_json(res)
        }
        "delete_item" => {
            let path: String = req_arg(args, "path")?;
            let safe_path = sb.validate_collection_path(&path)?;
            let collection_name: String = req_arg(args, "collectionName")?;
            validate_single_name(&collection_name)?;
            let res = commands::collection::delete_item(
                safe_path.to_string_lossy().to_string(),
                collection_name,
            )
            .await?;
            to_json(res)
        }
        "rename_item" => {
            let path: String = req_arg(args, "path")?;
            let safe_path = sb.validate_collection_path(&path)?;
            let new_name: String = req_arg(args, "newName")?;
            validate_single_name(&new_name)?;
            let res = commands::collection::rename_item(
                safe_path.to_string_lossy().to_string(),
                new_name,
            )
            .await?;
            to_json(res)
        }
        "move_item" => {
            let source_path: String = req_arg(args, "sourcePath")?;
            let target_dir: String = req_arg(args, "targetDir")?;
            let safe_src = sb.validate_collection_path(&source_path)?;
            let safe_dst = sb.validate_collection_path(&target_dir)?;
            let res = commands::collection::move_item(
                safe_src.to_string_lossy().to_string(),
                safe_dst.to_string_lossy().to_string(),
            )
            .await?;
            to_json(res)
        }
        "copy_item" => {
            let source_path: String = req_arg(args, "sourcePath")?;
            let target_dir: String = req_arg(args, "targetDir")?;
            let safe_src = sb.validate_collection_path(&source_path)?;
            let safe_dst = sb.validate_collection_path(&target_dir)?;
            let res = commands::collection::copy_item(
                safe_src.to_string_lossy().to_string(),
                safe_dst.to_string_lossy().to_string(),
            )
            .await?;
            to_json(res)
        }
        "duplicate_request" => {
            let path: String = req_arg(args, "path")?;
            let safe_path = sb.validate_collection_path(&path)?;
            let res =
                commands::collection::duplicate_request(safe_path.to_string_lossy().to_string())
                    .await?;
            to_json(res)
        }
        "save_folder_order" => {
            let dir: String = req_arg(args, "dir")?;
            let safe_dir = sb.validate_collection_path(&dir)?;
            let order: Vec<String> = req_arg(args, "order")?;
            commands::collection::save_folder_order(safe_dir.to_string_lossy().to_string(), order)
                .await?;
            unit_ok()
        }
        "create_sample_collection" => {
            let res = commands::collection::create_sample_collection().await?;
            to_json(res)
        }
        "create_collection" => {
            let parent_dir: String = req_arg(args, "parentDir")?;
            let safe_parent = sb.validate_collection_path(&parent_dir)?;
            let name: String = req_arg(args, "name")?;
            let res = commands::collection::create_collection(
                safe_parent.to_string_lossy().to_string(),
                name,
            )
            .await?;
            to_json(res)
        }
        "get_collection_defaults" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let res =
                commands::collection::get_collection_defaults(safe.to_string_lossy().to_string())
                    .await?;
            to_json(res)
        }
        "update_collection_defaults" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let defaults: CollectionDefaults = req_arg(args, "defaults")?;
            commands::collection::update_collection_defaults(
                safe.to_string_lossy().to_string(),
                defaults,
            )
            .await?;
            unit_ok()
        }

        // ── Migration ──
        "check_collection_version" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let res =
                commands::migration::check_collection_version(safe.to_string_lossy().to_string())
                    .await?;
            to_json(res)
        }
        "migrate_collection" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let res =
                commands::migration::migrate_collection(safe.to_string_lossy().to_string()).await?;
            to_json(res)
        }

        // ── Backup ──
        "export_app_state" => {
            let output_path: String = req_arg(args, "outputPath")?;
            let safe = sb.validate_collection_path(&output_path)?;
            let include_history: bool = req_arg(args, "includeHistory")?;
            let res = commands::backup::export_app_state(
                safe.to_string_lossy().to_string(),
                include_history,
            )
            .await?;
            to_json(res)
        }
        "import_app_state" => {
            let zip_path: String = req_arg(args, "zipPath")?;
            let safe = sb.validate_import_source(&zip_path)?;
            let res =
                commands::backup::import_app_state(safe.to_string_lossy().to_string()).await?;
            to_json(res)
        }

        // ── Environments ──
        "load_environments" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let res = commands::environment::load_environments(safe.to_string_lossy().to_string())
                .await?;
            to_json(res)
        }
        "save_environment" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let env: EnvironmentFile = req_arg(args, "env")?;
            let scope: Option<String> = opt_arg(args, "scope")?;
            commands::environment::save_environment(safe.to_string_lossy().to_string(), env, scope)
                .await?;
            unit_ok()
        }
        "delete_environment" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let name: String = req_arg(args, "name")?;
            validate_single_name(&name)?;
            let scope: Option<String> = opt_arg(args, "scope")?;
            commands::environment::delete_environment(
                safe.to_string_lossy().to_string(),
                name,
                scope,
            )
            .await?;
            unit_ok()
        }
        "get_resolved_variables" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let environment_name: String = req_arg(args, "environmentName")?;
            let res = commands::environment::get_resolved_variables(
                safe.to_string_lossy().to_string(),
                environment_name,
            )
            .await?;
            to_json(res)
        }
        "load_root_dotenv" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let res =
                commands::environment::load_root_dotenv(safe.to_string_lossy().to_string()).await?;
            to_json(res)
        }

        // ── History ──
        "get_history" => {
            let limit: Option<i64> = opt_arg(args, "limit")?;
            let offset: Option<i64> = opt_arg(args, "offset")?;
            to_json(commands::history::get_history_core(
                &ctx.app_state,
                limit,
                offset,
            )?)
        }
        "search_history" => {
            let query: String = req_arg(args, "query")?;
            let limit: Option<i64> = opt_arg(args, "limit")?;
            to_json(commands::history::search_history_core(
                &ctx.app_state,
                &query,
                limit,
            )?)
        }
        "clear_history" => {
            commands::history::clear_history_core(&ctx.app_state)?;
            unit_ok()
        }
        "delete_history_entry" => {
            let id: i64 = req_arg(args, "id")?;
            commands::history::delete_history_entry_core(&ctx.app_state, id)?;
            unit_ok()
        }

        // ── cURL ──
        "parse_curl_command" => {
            let input: String = req_arg(args, "input")?;
            to_json(commands::curl::parse_curl_command(input).await?)
        }
        "export_curl_command" => {
            let method: String = req_arg(args, "method")?;
            let url: String = req_arg(args, "url")?;
            let headers: HashMap<String, String> = req_arg(args, "headers")?;
            let body: Option<String> = opt_arg(args, "body")?;
            let auth_basic: Option<(String, String)> = opt_arg(args, "authBasic")?;
            to_json(
                commands::curl::export_curl_command(method, url, headers, body, auth_basic).await?,
            )
        }

        // ── Persisted state ──
        "load_persisted_state" => to_json(commands::state::load_persisted_state().await?),
        "save_persisted_state" => {
            let st: PersistedState = req_arg(args, "state")?;
            commands::state::save_persisted_state(st).await?;
            unit_ok()
        }

        // ── Runner ──
        "run_collection_command" => {
            let mut config: RunConfig = req_arg(args, "config")?;
            config.collection_path = sb
                .validate_collection_path(&config.collection_path)?
                .to_string_lossy()
                .to_string();
            if let Some(ref folder) = config.folder_path {
                config.folder_path = Some(
                    sb.validate_collection_path(folder)?
                        .to_string_lossy()
                        .to_string(),
                );
            }
            if let Some(ref data_file) = config.data_file {
                config.data_file = Some(
                    sb.validate_import_source(data_file)?
                        .to_string_lossy()
                        .to_string(),
                );
            }
            let summary = crate::runner::collection_runner::run_collection(
                ctx.emitter.clone(),
                config,
                ctx.app_state.history_db.clone(),
                &ctx.oauth_store,
                &ctx.cookie_jar,
            )
            .await?;
            to_json(summary)
        }

        // ── WebSocket ──
        "ws_connect" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let params: WsConnectParams = req_arg(args, "params")?;
            ctx.ws_manager
                .connect(ctx.emitter.clone(), connection_id, params)?;
            unit_ok()
        }
        "ws_send" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let message: String = req_arg(args, "message")?;
            ctx.ws_manager.send(&connection_id, message)?;
            unit_ok()
        }
        "ws_disconnect" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            ctx.ws_manager.disconnect(&connection_id)?;
            unit_ok()
        }

        // ── SSE ──
        "sse_connect" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let params: SseConnectParams = req_arg(args, "params")?;
            ctx.sse_manager
                .connect(ctx.emitter.clone(), connection_id, params)?;
            unit_ok()
        }
        "sse_disconnect" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            ctx.sse_manager.disconnect(&connection_id)?;
            unit_ok()
        }

        // ── OAuth ──
        "oauth_start_flow" => {
            let auth_config: ApiAuthConfig = req_arg(args, "authConfig")?;
            let emitter = ctx.emitter.clone();
            let token = execute_oauth_flow_with_mode(
                &auth_config,
                &ctx.oauth_store,
                CallbackMode::SharedRouter(&ctx.oauth_callbacks),
                move |url| emitter.emit("oauth:open-url", &json!({ "url": url })),
            )
            .await?;
            to_json(token)
        }
        "oauth_get_token_status" => {
            let key: String = req_arg(args, "key")?;
            to_json(commands::oauth::oauth_get_token_status_core(
                &ctx.oauth_store,
                &key,
            ))
        }
        "oauth_clear_token" => {
            let key: String = req_arg(args, "key")?;
            commands::oauth::oauth_clear_token_core(&ctx.oauth_store, &key);
            unit_ok()
        }

        // ── Import / Export ──
        "detect_import_format" => {
            let file_path: String = req_arg(args, "filePath")?;
            let safe = sb.validate_import_source(&file_path)?;
            to_json(commands::import_export::detect_import_format(
                &safe.to_string_lossy(),
            )?)
        }
        "import_preview" => {
            let file_path: String = req_arg(args, "filePath")?;
            let safe = sb.validate_import_source(&file_path)?;
            let format: String = req_arg(args, "format")?;
            to_json(commands::import_export::import_preview(
                &safe.to_string_lossy(),
                &format,
            )?)
        }
        "import_collection" => {
            let file_path: String = req_arg(args, "filePath")?;
            let format: String = req_arg(args, "format")?;
            let target_dir: String = req_arg(args, "targetDir")?;
            let safe_src = sb.validate_import_source(&file_path)?;
            let safe_dst = sb.validate_collection_path(&target_dir)?;
            to_json(commands::import_export::import_collection(
                &safe_src.to_string_lossy(),
                &format,
                &safe_dst.to_string_lossy(),
            )?)
        }
        "import_environment" => {
            let file_path: String = req_arg(args, "filePath")?;
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe_src = sb.validate_import_source(&file_path)?;
            let safe_col = sb.validate_collection_path(&collection_path)?;
            to_json(commands::import_export::import_environment(
                &safe_src.to_string_lossy(),
                &safe_col.to_string_lossy(),
            )?)
        }
        "export_collection" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let format: String = req_arg(args, "format")?;
            to_json(commands::import_export::export_collection(
                &safe.to_string_lossy(),
                &format,
            )?)
        }
        "export_collection_to_path" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe_col = sb.validate_collection_path(&collection_path)?;
            let format: String = req_arg(args, "format")?;
            let output_path: String = req_arg(args, "outputPath")?;
            let safe_out = sb.validate_collection_path(&output_path)?;
            to_json(commands::import_export::export_collection_to_path(
                &safe_col.to_string_lossy(),
                &format,
                &safe_out.to_string_lossy(),
            )?)
        }

        // ── Settings ──
        "get_settings" => to_json(commands::settings::get_settings_core(&ctx.settings_state)?),
        "update_settings" => {
            let patch: Value = req_arg(args, "patch")?;
            to_json(commands::settings::update_settings_core(
                &ctx.settings_state,
                patch,
            )?)
        }

        // ── Watcher ──
        "watch_collection" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            ctx.watcher
                .watch(&safe.to_string_lossy(), ctx.emitter.clone())?;
            unit_ok()
        }
        "unwatch_collection" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            ctx.watcher.unwatch(&safe.to_string_lossy())?;
            unit_ok()
        }

        // ── gRPC ──
        "grpc_load_proto" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let proto_path: String = req_arg(args, "protoPath")?;
            let safe = sb.validate_import_source(&proto_path)?;
            to_json(commands::grpc::grpc_load_proto_core(
                &connection_id,
                &safe.to_string_lossy(),
                &ctx.grpc_manager,
            )?)
        }
        "grpc_call_unary" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let address: String = req_arg(args, "address")?;
            let service_name: String = req_arg(args, "serviceName")?;
            let method_name: String = req_arg(args, "methodName")?;
            let request_json: String = req_arg(args, "requestJson")?;
            let metadata: Vec<GrpcMetadata> = req_arg(args, "metadata")?;
            to_json(
                ctx.grpc_manager
                    .call_unary(
                        &connection_id,
                        &address,
                        &service_name,
                        &method_name,
                        &request_json,
                        metadata,
                    )
                    .await?,
            )
        }
        "grpc_call_server_stream" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let address: String = req_arg(args, "address")?;
            let service_name: String = req_arg(args, "serviceName")?;
            let method_name: String = req_arg(args, "methodName")?;
            let request_json: String = req_arg(args, "requestJson")?;
            let metadata: Vec<GrpcMetadata> = req_arg(args, "metadata")?;
            ctx.grpc_manager
                .call_server_streaming(
                    &connection_id,
                    &address,
                    &service_name,
                    &method_name,
                    &request_json,
                    metadata,
                    ctx.emitter.clone(),
                )
                .await?;
            unit_ok()
        }
        "grpc_call_client_stream" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let address: String = req_arg(args, "address")?;
            let service_name: String = req_arg(args, "serviceName")?;
            let method_name: String = req_arg(args, "methodName")?;
            let messages_json: Vec<String> = req_arg(args, "messagesJson")?;
            let metadata: Vec<GrpcMetadata> = req_arg(args, "metadata")?;
            to_json(
                ctx.grpc_manager
                    .call_client_streaming(
                        &connection_id,
                        &address,
                        &service_name,
                        &method_name,
                        messages_json,
                        metadata,
                        ctx.emitter.clone(),
                    )
                    .await?,
            )
        }
        "grpc_call_bidi_stream" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let address: String = req_arg(args, "address")?;
            let service_name: String = req_arg(args, "serviceName")?;
            let method_name: String = req_arg(args, "methodName")?;
            let messages_json: Vec<String> = req_arg(args, "messagesJson")?;
            let metadata: Vec<GrpcMetadata> = req_arg(args, "metadata")?;
            to_json(
                ctx.grpc_manager
                    .call_bidi_streaming(
                        &connection_id,
                        &address,
                        &service_name,
                        &method_name,
                        messages_json,
                        metadata,
                        ctx.emitter.clone(),
                    )
                    .await?,
            )
        }
        "grpc_disconnect" => {
            let address: String = req_arg(args, "address")?;
            ctx.grpc_manager.disconnect(&address)?;
            unit_ok()
        }

        // ── Cookie Jar ──
        "get_cookie_jar" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            to_json(commands::cookies::get_cookie_jar_core(
                &safe.to_string_lossy(),
                &ctx.cookie_jar,
            )?)
        }
        "delete_cookie" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            let name: String = req_arg(args, "name")?;
            let domain: String = req_arg(args, "domain")?;
            commands::cookies::delete_cookie_core(
                &safe.to_string_lossy(),
                &name,
                &domain,
                &ctx.cookie_jar,
            )?;
            unit_ok()
        }
        "clear_cookie_jar" => {
            let collection_path: String = req_arg(args, "collectionPath")?;
            let safe = sb.validate_collection_path(&collection_path)?;
            commands::cookies::clear_cookie_jar_core(&safe.to_string_lossy(), &ctx.cookie_jar)?;
            unit_ok()
        }

        // ── Trash ──
        "list_trash" => to_json(commands::trash::list_trash().await?),
        "restore_from_trash" => {
            let trash_path: String = req_arg(args, "trashPath")?;
            let restore_to: String = req_arg(args, "restoreTo")?;
            let safe_trash = sb.validate_trash_path(&trash_path)?;
            let safe_dest = sb.validate_collection_path(&restore_to)?;
            commands::trash::restore_from_trash(
                safe_trash.to_string_lossy().to_string(),
                safe_dest.to_string_lossy().to_string(),
            )
            .await?;
            unit_ok()
        }
        "empty_trash" => {
            commands::trash::empty_trash().await?;
            unit_ok()
        }

        // ── License ──
        "get_license_status" => to_json(commands::license::get_license_status_core(
            &ctx.license_state,
        )?),
        "activate_license" => {
            let key: String = req_arg(args, "key")?;
            to_json(commands::license::activate_license_core(
                &ctx.license_state,
                &key,
            )?)
        }
        "deactivate_license" => to_json(commands::license::deactivate_license_core(
            &ctx.license_state,
        )?),

        // ── Window ──
        "open_new_window" => to_json("web-window"),

        // ── Socket.IO ──
        "socketio_build_url" => {
            let url: String = req_arg(args, "url")?;
            let namespace: String = req_arg(args, "namespace")?;
            to_json(commands::socketio::socketio_build_url(url, namespace)?)
        }

        // ── MQTT ──
        "mqtt_connect" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let params: MqttConnectParams = req_arg(args, "params")?;
            ctx.mqtt_manager
                .connect(&connection_id, params, ctx.emitter.clone())
                .await?;
            unit_ok()
        }
        "mqtt_subscribe" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let topic: String = req_arg(args, "topic")?;
            let qos: u8 = req_arg(args, "qos")?;
            ctx.mqtt_manager
                .subscribe(&connection_id, &topic, qos)
                .await?;
            unit_ok()
        }
        "mqtt_publish" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            let topic: String = req_arg(args, "topic")?;
            let payload: String = req_arg(args, "payload")?;
            let qos: u8 = req_arg(args, "qos")?;
            let retain: bool = req_arg(args, "retain")?;
            ctx.mqtt_manager
                .publish(&connection_id, &topic, &payload, qos, retain)
                .await?;
            unit_ok()
        }
        "mqtt_disconnect" => {
            let connection_id: String = req_arg(args, "connectionId")?;
            ctx.mqtt_manager.disconnect(&connection_id).await?;
            unit_ok()
        }

        // ── Plugins ──
        "list_plugins" => to_json(ctx.plugin_manager.list()),
        "toggle_plugin" => {
            let name: String = req_arg(args, "name")?;
            to_json(ctx.plugin_manager.toggle(&name)?)
        }
        "uninstall_plugin" => {
            let name: String = req_arg(args, "name")?;
            ctx.plugin_manager.uninstall(&name)?;
            unit_ok()
        }
        "install_plugin" => {
            let path: String = req_arg(args, "path")?;
            let safe = sb.validate_plugin_path(&path)?;
            to_json(ctx.plugin_manager.install_from_dir(&safe)?)
        }

        _ => Ok(None),
    }
}
