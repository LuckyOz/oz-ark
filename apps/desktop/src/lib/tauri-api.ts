import type {
  SendRequestParams,
  ResponseData,
  ScriptedResponseData,
  HttpError,
  CollectionNode,
  RequestFile,
  EnvironmentData,
  HistoryEntry,
  AppSettings,
  ParsedCurlRequest,
  PersistedState,
  RunConfig,
  RunSummary,
  WsConnectParams,
  AuthConfig,
  OAuthTokenStatus,
  ImportPreview,
  ImportFormat,
  ExportFormat,
} from "@apiark/types";

import { isTauri } from "@/lib/platform";
export { isTauri };

// ── Transport layer: Tauri IPC on desktop, Axum HTTP RPC in browser ──

let _invoke: typeof import("@tauri-apps/api/core").invoke | undefined;

async function getInvoke() {
  if (!_invoke) {
    const mod = await import("@tauri-apps/api/core");
    _invoke = mod.invoke;
  }
  return _invoke;
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri()) {
    const fn = await getInvoke();
    return fn<T>(cmd, args);
  }

  const resp = await fetch(`/api/invoke/${encodeURIComponent(cmd)}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args ?? {}),
  });

  if (resp.status === 401) {
    window.dispatchEvent(new CustomEvent("apiark:auth-required"));
    throw "Authentication required";
  }

  if (!resp.ok) {
    let message = `Request failed (${resp.status})`;
    try {
      const data = (await resp.json()) as { error?: string };
      if (typeof data.error === "string") message = data.error;
    } catch {
      const text = await resp.text().catch(() => "");
      if (text) message = text;
    }
    throw message;
  }

  const text = await resp.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

// ── Error handling ──

function handleTauriError(err: unknown): never {
  if (typeof err === "string") {
    try {
      const httpError: HttpError = JSON.parse(err);
      throw httpError;
    } catch (parseErr) {
      if ((parseErr as HttpError).errorType) {
        throw parseErr;
      }
      throw {
        errorType: "unknown",
        message: err,
      } satisfies HttpError;
    }
  }
  throw {
    errorType: "unknown",
    message: String(err),
  } satisfies HttpError;
}

// ── HTTP ──

export async function sendRequest(
  params: SendRequestParams,
  variables?: Record<string, string>,
  collectionPath?: string,
  requestName?: string,
): Promise<ResponseData> {
  try {
    return await invoke<ResponseData>("send_request", {
      params,
      variables: variables ?? null,
      collectionPath: collectionPath ?? null,
      requestName: requestName ?? null,
    });
  } catch (err) {
    handleTauriError(err);
  }
}

export async function sendRequestWithScripts(
  params: SendRequestParams,
  variables?: Record<string, string>,
  collectionPath?: string,
  requestName?: string,
  preRequestScript?: string | null,
  postResponseScript?: string | null,
  testScript?: string | null,
  assertionsYaml?: string | null,
): Promise<ScriptedResponseData> {
  try {
    return await invoke<ScriptedResponseData>("send_request_with_scripts", {
      params,
      variables: variables ?? null,
      collectionPath: collectionPath ?? null,
      requestName: requestName ?? null,
      preRequestScript: preRequestScript ?? null,
      postResponseScript: postResponseScript ?? null,
      testScript: testScript ?? null,
      assertionsYaml: assertionsYaml ?? null,
    });
  } catch (err) {
    handleTauriError(err);
  }
}

export async function readFullResponse(path: string): Promise<string> {
  return await invoke<string>("read_full_response", { path });
}

export async function saveResponseFile(
  tempPath: string,
  destPath: string,
): Promise<number> {
  return await invoke<number>("save_response_file", { tempPath, destPath });
}

// ── Collections ──

export async function openCollection(path: string): Promise<CollectionNode> {
  return await invoke<CollectionNode>("open_collection", { path });
}

export async function readRequestFile(path: string): Promise<RequestFile> {
  return await invoke<RequestFile>("read_request_file", { path });
}

export async function saveRequestFile(
  path: string,
  request: RequestFile,
): Promise<void> {
  return await invoke<void>("save_request_file", { path, request });
}

export async function createRequest(
  dir: string,
  filename: string,
  name: string,
): Promise<string> {
  return await invoke<string>("create_request", {
    dir,
    filename,
    name,
    method: "GET",
    url: "",
  });
}

export async function createFolder(
  parent: string,
  name: string,
): Promise<string> {
  return await invoke<string>("create_folder", { parent, name });
}

export async function deleteItem(
  path: string,
  collectionName: string,
): Promise<string> {
  return await invoke<string>("delete_item", { path, collectionName });
}

export async function saveFolderOrder(
  dir: string,
  order: string[],
): Promise<void> {
  return await invoke<void>("save_folder_order", { dir, order });
}

export async function renameItem(
  path: string,
  newName: string,
): Promise<string> {
  return await invoke<string>("rename_item", { path, newName });
}

export async function moveItem(
  sourcePath: string,
  targetDir: string,
): Promise<string> {
  return await invoke<string>("move_item", { sourcePath, targetDir });
}

export async function copyItem(
  sourcePath: string,
  targetDir: string,
): Promise<string> {
  return await invoke<string>("copy_item", { sourcePath, targetDir });
}

export async function duplicateRequest(path: string): Promise<string> {
  return await invoke<string>("duplicate_request", { path });
}

// ── Collection Defaults ──

export async function getCollectionDefaults(
  collectionPath: string,
): Promise<import("@apiark/types").CollectionDefaults> {
  return await invoke<import("@apiark/types").CollectionDefaults>("get_collection_defaults", {
    collectionPath,
  });
}

export async function updateCollectionDefaults(
  collectionPath: string,
  defaults: import("@apiark/types").CollectionDefaults,
): Promise<void> {
  return await invoke<void>("update_collection_defaults", {
    collectionPath,
    defaults,
  });
}

// ── Migration ──

export async function checkCollectionVersion(
  collectionPath: string,
): Promise<import("@apiark/types").VersionStatus> {
  return await invoke<import("@apiark/types").VersionStatus>("check_collection_version", {
    collectionPath,
  });
}

export async function migrateCollection(
  collectionPath: string,
): Promise<number> {
  return await invoke<number>("migrate_collection", { collectionPath });
}

// ── Environments ──

export async function loadEnvironments(
  collectionPath: string,
): Promise<EnvironmentData[]> {
  return await invoke<EnvironmentData[]>("load_environments", {
    collectionPath,
  });
}

export async function getResolvedVariables(
  collectionPath: string,
  environmentName: string,
): Promise<Record<string, string>> {
  return await invoke<Record<string, string>>("get_resolved_variables", {
    collectionPath,
    environmentName,
  });
}

export async function loadRootDotenv(
  collectionPath: string,
): Promise<Record<string, string>> {
  return await invoke<Record<string, string>>("load_root_dotenv", {
    collectionPath,
  });
}

export async function saveEnvironment(
  collectionPath: string,
  env: EnvironmentData,
  scope?: "shared" | "personal",
): Promise<void> {
  await invoke<void>("save_environment", { collectionPath, env, scope: scope ?? env.scope ?? null });
}

export async function deleteEnvironment(
  collectionPath: string,
  name: string,
  scope?: "shared" | "personal",
): Promise<void> {
  await invoke<void>("delete_environment", { collectionPath, name, scope: scope ?? null });
}

// ── History ──

export async function getHistory(): Promise<HistoryEntry[]> {
  return await invoke<HistoryEntry[]>("get_history", {});
}

export async function searchHistory(query: string): Promise<HistoryEntry[]> {
  return await invoke<HistoryEntry[]>("search_history", { query });
}

export async function clearHistory(): Promise<void> {
  return await invoke<void>("clear_history", {});
}

// ── State Persistence ──

export async function loadPersistedState(): Promise<PersistedState> {
  return await invoke<PersistedState>("load_persisted_state", {});
}

export async function savePersistedState(state: PersistedState): Promise<void> {
  return await invoke<void>("save_persisted_state", { state });
}

// ── cURL ──

export async function parseCurlCommand(input: string): Promise<ParsedCurlRequest> {
  return await invoke<ParsedCurlRequest>("parse_curl_command", { input });
}

export async function exportCurlCommand(
  method: string,
  url: string,
  headers: Record<string, string>,
  body?: string,
  authBasic?: [string, string],
): Promise<string> {
  return await invoke<string>("export_curl_command", {
    method,
    url,
    headers,
    body: body ?? null,
    authBasic: authBasic ?? null,
  });
}

// ── Collection Runner ──

export async function runCollection(config: RunConfig): Promise<RunSummary> {
  try {
    return await invoke<RunSummary>("run_collection_command", { config });
  } catch (err) {
    handleTauriError(err);
  }
}

// ── WebSocket ──

export async function wsConnect(connectionId: string, params: WsConnectParams): Promise<void> {
  return await invoke<void>("ws_connect", { connectionId, params });
}

export async function wsSend(connectionId: string, message: string): Promise<void> {
  return await invoke<void>("ws_send", { connectionId, message });
}

export async function wsDisconnect(connectionId: string): Promise<void> {
  return await invoke<void>("ws_disconnect", { connectionId });
}

// ── SSE ──

export async function sseConnect(connectionId: string, params: { url: string; headers: import("@apiark/types").KeyValuePair[] }): Promise<void> {
  return await invoke<void>("sse_connect", { connectionId, params });
}

export async function sseDisconnect(connectionId: string): Promise<void> {
  return await invoke<void>("sse_disconnect", { connectionId });
}

// ── OAuth ──

export async function oauthStartFlow(authConfig: AuthConfig): Promise<string> {
  try {
    return await invoke<string>("oauth_start_flow", { authConfig });
  } catch (err) {
    handleTauriError(err);
  }
}

export async function oauthGetTokenStatus(key: string): Promise<OAuthTokenStatus> {
  return await invoke<OAuthTokenStatus>("oauth_get_token_status", { key });
}

export async function oauthClearToken(key: string): Promise<void> {
  return await invoke<void>("oauth_clear_token", { key });
}

// ── Import/Export ──

export async function detectImportFormat(filePath: string): Promise<string> {
  return await invoke<string>("detect_import_format", { filePath });
}

export async function importPreview(
  filePath: string,
  format: ImportFormat,
): Promise<ImportPreview> {
  return await invoke<ImportPreview>("import_preview", { filePath, format });
}

export async function importCollection(
  filePath: string,
  format: ImportFormat,
  targetDir: string,
): Promise<string> {
  return await invoke<string>("import_collection", { filePath, format, targetDir });
}

export async function importEnvironment(
  filePath: string,
  collectionPath: string,
): Promise<string> {
  return await invoke<string>("import_environment", { filePath, collectionPath });
}

export async function exportCollection(
  collectionPath: string,
  format: ExportFormat,
): Promise<string> {
  return await invoke<string>("export_collection", { collectionPath, format });
}

export async function exportCollectionToPath(
  collectionPath: string,
  format: ExportFormat,
  outputPath: string,
): Promise<string> {
  return await invoke<string>("export_collection_to_path", {
    collectionPath,
    format,
    outputPath,
  });
}

// ── gRPC ──

export async function grpcLoadProto(connectionId: string, protoPath: string): Promise<import("@apiark/types").GrpcServiceInfo[]> {
  return await invoke<import("@apiark/types").GrpcServiceInfo[]>("grpc_load_proto", { connectionId, protoPath });
}

export async function grpcCallUnary(
  connectionId: string,
  address: string,
  serviceName: string,
  methodName: string,
  requestJson: string,
  metadata: import("@apiark/types").GrpcMetadataEntry[],
): Promise<import("@apiark/types").GrpcResponse> {
  try {
    return await invoke<import("@apiark/types").GrpcResponse>("grpc_call_unary", {
      connectionId, address, serviceName, methodName, requestJson, metadata,
    });
  } catch (err) {
    handleTauriError(err);
  }
}

export async function grpcCallServerStream(
  connectionId: string,
  address: string,
  serviceName: string,
  methodName: string,
  requestJson: string,
  metadata: import("@apiark/types").GrpcMetadataEntry[],
): Promise<void> {
  return await invoke<void>("grpc_call_server_stream", {
    connectionId, address, serviceName, methodName, requestJson, metadata,
  });
}

export async function grpcCallClientStream(
  connectionId: string,
  address: string,
  serviceName: string,
  methodName: string,
  messagesJson: string[],
  metadata: import("@apiark/types").GrpcMetadataEntry[],
): Promise<import("@apiark/types").GrpcResponse> {
  try {
    return await invoke<import("@apiark/types").GrpcResponse>("grpc_call_client_stream", {
      connectionId, address, serviceName, methodName, messagesJson, metadata,
    });
  } catch (err) {
    handleTauriError(err);
  }
}

export async function grpcCallBidiStream(
  connectionId: string,
  address: string,
  serviceName: string,
  methodName: string,
  messagesJson: string[],
  metadata: import("@apiark/types").GrpcMetadataEntry[],
): Promise<import("@apiark/types").GrpcResponse> {
  try {
    return await invoke<import("@apiark/types").GrpcResponse>("grpc_call_bidi_stream", {
      connectionId, address, serviceName, methodName, messagesJson, metadata,
    });
  } catch (err) {
    handleTauriError(err);
  }
}

export async function grpcDisconnect(address: string): Promise<void> {
  return await invoke<void>("grpc_disconnect", { address });
}

// ── Cookie Jar ──

export async function getCookieJar(collectionPath: string): Promise<import("@apiark/types").CookieJarEntry[]> {
  return await invoke<import("@apiark/types").CookieJarEntry[]>("get_cookie_jar", { collectionPath });
}

export async function deleteCookie(collectionPath: string, name: string, domain: string): Promise<void> {
  return await invoke<void>("delete_cookie", { collectionPath, name, domain });
}

export async function clearCookieJar(collectionPath: string): Promise<void> {
  return await invoke<void>("clear_cookie_jar", { collectionPath });
}

// ── Backup ──

export interface ExportSummary {
  path: string;
  filesIncluded: string[];
}

export interface ImportSummary {
  filesRestored: string[];
  historyEntries: string | null;
}

export async function exportAppState(
  outputPath: string,
  includeHistory: boolean,
): Promise<ExportSummary> {
  return await invoke<ExportSummary>("export_app_state", { outputPath, includeHistory });
}

export async function importAppState(zipPath: string): Promise<ImportSummary> {
  return await invoke<ImportSummary>("import_app_state", { zipPath });
}

// ── Trash ──

export interface TrashItem {
  name: string;
  collectionName: string;
  trashPath: string;
  deletedAt: string;
  isFolder: boolean;
}

export async function listTrash(): Promise<TrashItem[]> {
  return await invoke<TrashItem[]>("list_trash", {});
}

export async function restoreFromTrash(trashPath: string, restoreTo: string): Promise<void> {
  return await invoke<void>("restore_from_trash", { trashPath, restoreTo });
}

export async function emptyTrash(): Promise<void> {
  return await invoke<void>("empty_trash", {});
}

// ── File Watcher ──

export async function watchCollection(collectionPath: string): Promise<void> {
  return await invoke<void>("watch_collection", { collectionPath });
}

export async function unwatchCollection(collectionPath: string): Promise<void> {
  return await invoke<void>("unwatch_collection", { collectionPath });
}

// ── Sample Collection ──

export async function createSampleCollection(): Promise<string> {
  return await invoke<string>("create_sample_collection", {});
}

export async function createCollection(parentDir: string, name: string): Promise<string> {
  return await invoke<string>("create_collection", { parentDir, name });
}

// ── Settings ──

export async function getSettings(): Promise<AppSettings> {
  return await invoke<AppSettings>("get_settings", {});
}

export async function updateSettings(
  patch: Partial<AppSettings>,
): Promise<AppSettings> {
  return await invoke<AppSettings>("update_settings", { patch });
}

// ── License ──

export interface LicenseStatus {
  tier: "free";
  email: string | null;
  expiresAt: string | null;
  seats: number | null;
  gracePeriod: boolean;
  valid: boolean;
}

export async function getLicenseStatus(): Promise<LicenseStatus> {
  return await invoke<LicenseStatus>("get_license_status", {});
}

export async function activateLicense(key: string): Promise<LicenseStatus> {
  return await invoke<LicenseStatus>("activate_license", { key });
}

export async function deactivateLicense(): Promise<LicenseStatus> {
  return await invoke<LicenseStatus>("deactivate_license", {});
}

// ── Window ──

export async function openNewWindow(): Promise<string> {
  if (!isTauri()) {
    window.open(window.location.href, "_blank");
    return "web-window";
  }
  return await invoke<string>("open_new_window", {});
}

// ── Plugins ──

export interface PluginManifest {
  name: string;
  version: string;
  description: string;
  author: string;
  runtime: "js" | "wasm";
  entry: string;
  hooks: string[];
}

export interface PluginInfo {
  manifest: PluginManifest;
  path: string;
  enabled: boolean;
}

export async function listPlugins(): Promise<PluginInfo[]> {
  return await invoke<PluginInfo[]>("list_plugins", {});
}

export async function togglePlugin(name: string): Promise<boolean> {
  return await invoke<boolean>("toggle_plugin", { name });
}

export async function uninstallPlugin(name: string): Promise<void> {
  return await invoke<void>("uninstall_plugin", { name });
}

export async function installPlugin(path: string): Promise<PluginInfo> {
  return await invoke<PluginInfo>("install_plugin", { path });
}

// ── MQTT ──

export interface MqttConnectParams {
  brokerUrl: string;
  port: number;
  clientId: string;
  username?: string;
  password?: string;
  keepAliveSecs?: number;
}

export async function mqttConnect(connectionId: string, params: MqttConnectParams): Promise<void> {
  return await invoke<void>("mqtt_connect", { connectionId, params });
}

export async function mqttSubscribe(connectionId: string, topic: string, qos: number): Promise<void> {
  return await invoke<void>("mqtt_subscribe", { connectionId, topic, qos });
}

export async function mqttPublish(connectionId: string, topic: string, payload: string, qos: number, retain: boolean): Promise<void> {
  return await invoke<void>("mqtt_publish", { connectionId, topic, payload, qos, retain });
}

export async function mqttDisconnect(connectionId: string): Promise<void> {
  return await invoke<void>("mqtt_disconnect", { connectionId });
}

// ── Socket.IO ──

export async function socketioBuildUrl(url: string, namespace: string): Promise<string> {
  return await invoke<string>("socketio_build_url", { url, namespace });
}
