import { create } from "zustand";

// ── Runtime detection ──

/** True only inside the Tauri desktop webview. */
export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** True when running in a standard web browser (Docker / self-hosted server). */
export function isWeb(): boolean {
  return !isTauri();
}

// ── Web server metadata & auth ──

export interface DetectedCollection {
  name: string;
  path: string;
}

export interface WebServerInfo {
  mode: "web";
  version: string;
  collectionsDir: string;
  authRequired: boolean;
  detectedCollections: DetectedCollection[];
}

export interface AuthStatus {
  authRequired: boolean;
  authenticated: boolean;
}

let cachedServerInfo: WebServerInfo | null = null;

export function clearServerInfoCache(): void {
  cachedServerInfo = null;
}

export async function getAuthStatus(): Promise<AuthStatus> {
  if (isTauri()) {
    return { authRequired: false, authenticated: true };
  }
  const resp = await fetch("/api/auth/status", { credentials: "same-origin" });
  if (!resp.ok) {
    throw new Error(`Failed to check authentication status (${resp.status})`);
  }
  return (await resp.json()) as AuthStatus;
}

export async function loginWeb(password: string): Promise<void> {
  const resp = await fetch("/api/auth/login", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (!resp.ok) {
    let message = "Invalid password";
    try {
      const data = (await resp.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // keep default message
    }
    throw new Error(message);
  }
  clearServerInfoCache();
}

export async function logoutWeb(): Promise<void> {
  await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "same-origin",
  });
  clearServerInfoCache();
  closeEventStream();
}

export async function getServerInfo(forceRefresh = false): Promise<WebServerInfo> {
  if (!forceRefresh && cachedServerInfo) {
    return cachedServerInfo;
  }
  const resp = await fetch("/api/info", { credentials: "same-origin" });
  if (resp.status === 401) {
    window.dispatchEvent(new CustomEvent("apiark:auth-required"));
    throw new Error("Authentication required");
  }
  if (!resp.ok) {
    throw new Error(`Failed to fetch server info (${resp.status})`);
  }
  cachedServerInfo = (await resp.json()) as WebServerInfo;
  return cachedServerInfo;
}

export async function getAppVersion(): Promise<string> {
  if (isTauri()) {
    const { getVersion } = await import("@tauri-apps/api/app");
    return await getVersion();
  }
  const resp = await fetch("/api/health", { credentials: "same-origin" });
  if (!resp.ok) return "";
  const data = (await resp.json()) as { version?: string };
  return data.version ?? "";
}

export async function getDefaultCollectionsDir(): Promise<string> {
  if (isTauri()) {
    const { homeDir, join } = await import("@tauri-apps/api/path");
    const home = await homeDir();
    return await join(home, "ApiArk");
  }
  const info = await getServerInfo();
  return info.collectionsDir;
}

// ── Unified event listener (Tauri IPC or shared SSE EventSource) ──

type EventHandler<T = unknown> = (event: { payload: T }) => void;

const sseListeners = new Map<string, Set<EventHandler>>();
let eventSource: EventSource | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

function totalSseListenerCount(): number {
  let count = 0;
  for (const set of sseListeners.values()) count += set.size;
  return count;
}

function ensureEventSource(): void {
  if (eventSource || typeof EventSource === "undefined") return;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  const es = new EventSource("/api/events", { withCredentials: true });
  eventSource = es;

  es.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(msg.data) as { event: string; payload: unknown };
      const handlers = sseListeners.get(parsed.event);
      if (!handlers) return;
      for (const handler of handlers) {
        handler({ payload: parsed.payload });
      }
    } catch {
      // Ignore malformed keep-alive or partial payloads
    }
  };

  es.onerror = () => {
    es.close();
    if (eventSource === es) {
      eventSource = null;
    }
    if (totalSseListenerCount() > 0 && !reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (totalSseListenerCount() > 0) {
          ensureEventSource();
        }
      }, 2000);
    }
  };
}

function closeEventStream(): void {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

export async function listenEvent<T>(
  eventName: string,
  handler: EventHandler<T>,
): Promise<() => void> {
  if (isTauri()) {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<T>(eventName, handler);
  }

  let set = sseListeners.get(eventName);
  if (!set) {
    set = new Set();
    sseListeners.set(eventName, set);
  }
  const wrapped = handler as EventHandler;
  set.add(wrapped);
  ensureEventSource();

  return () => {
    const current = sseListeners.get(eventName);
    if (current) {
      current.delete(wrapped);
      if (current.size === 0) {
        sseListeners.delete(eventName);
      }
    }
    if (totalSseListenerCount() === 0) {
      closeEventStream();
    }
  };
}

// ── Folder picker store (used by FolderPickerDialog in web mode) ──

interface FolderPickerState {
  open: boolean;
  title: string;
  initialPath: string | null;
  resolver: ((path: string | null) => void) | null;
  request: (options?: { title?: string; initialPath?: string }) => Promise<string | null>;
  close: (selectedPath: string | null) => void;
}

export const useFolderPickerStore = create<FolderPickerState>((set, get) => ({
  open: false,
  title: "Select Folder",
  initialPath: null,
  resolver: null,

  request: (options) => {
    const existing = get().resolver;
    if (existing) existing(null);
    return new Promise<string | null>((resolve) => {
      set({
        open: true,
        title: options?.title ?? "Select Folder",
        initialPath: options?.initialPath ?? null,
        resolver: resolve,
      });
    });
  },

  close: (selectedPath) => {
    const resolver = get().resolver;
    set({ open: false, resolver: null });
    resolver?.(selectedPath);
  },
}));

export async function pickDirectory(options?: {
  title?: string;
  initialPath?: string;
}): Promise<string | null> {
  if (isTauri()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      directory: true,
      multiple: false,
      title: options?.title,
    });
    return typeof selected === "string" ? selected : null;
  }
  return await useFolderPickerStore.getState().request(options);
}

// ── File upload picker (native dialog on desktop, <input type="file"> + upload on web) ──

export interface FilePickerFilter {
  name: string;
  extensions: string[];
}

export async function pickFilesForBackend(options?: {
  multiple?: boolean;
  filters?: FilePickerFilter[];
  accept?: string;
}): Promise<string | string[] | null> {
  if (isTauri()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      multiple: options?.multiple ?? false,
      filters: options?.filters,
    });
    return selected ?? null;
  }

  const accept =
    options?.accept ??
    options?.filters
      ?.flatMap((f) => f.extensions.filter((e) => e !== "*").map((e) => `.${e}`))
      .join(",");

  const files = await selectBrowserFiles(Boolean(options?.multiple), accept || undefined);
  if (!files || files.length === 0) return null;

  const uploadedPaths: string[] = [];
  for (const file of files) {
    const form = new FormData();
    form.append("file", file);
    const resp = await fetch("/api/files/upload", {
      method: "POST",
      credentials: "same-origin",
      body: form,
    });
    if (resp.status === 401) {
      window.dispatchEvent(new CustomEvent("apiark:auth-required"));
      throw new Error("Authentication required");
    }
    if (!resp.ok) {
      let msg = `Upload failed (${resp.status})`;
      try {
        const data = (await resp.json()) as { error?: string };
        if (data.error) msg = data.error;
      } catch {
        // keep default message
      }
      throw new Error(msg);
    }
    const data = (await resp.json()) as { path: string };
    uploadedPaths.push(data.path);
  }

  return options?.multiple ? uploadedPaths : uploadedPaths[0];
}

function selectBrowserFiles(multiple: boolean, accept?: string): Promise<File[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    if (accept) input.accept = accept;
    input.style.display = "none";

    let settled = false;
    const finish = (files: File[] | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };

    input.addEventListener("change", () => {
      const list = input.files ? Array.from(input.files) : [];
      finish(list.length > 0 ? list : null);
    });
    input.addEventListener("cancel", () => finish(null));

    document.body.appendChild(input);
    input.click();
  });
}

// ── Browser downloads ──

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadFromEndpoint(
  url: string,
  init: RequestInit | undefined,
  fallbackFilename: string,
): Promise<string> {
  const resp = await fetch(url, {
    ...init,
    credentials: "same-origin",
  });
  if (resp.status === 401) {
    window.dispatchEvent(new CustomEvent("apiark:auth-required"));
    throw new Error("Authentication required");
  }
  if (!resp.ok) {
    let msg = `Download failed (${resp.status})`;
    try {
      const data = (await resp.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // keep default
    }
    throw new Error(msg);
  }
  const cd = resp.headers.get("content-disposition") ?? "";
  const match = cd.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? fallbackFilename;
  const blob = await resp.blob();
  downloadBlob(blob, filename);
  return filename;
}
