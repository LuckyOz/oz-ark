<div align="center">

<img src="apps/desktop/public/app-icon.png" alt="OZ-Ark (ApiArk) Logo" width="84" />

# OZ-Ark (ApiArk)

Local-first desktop API client with plain YAML collections and multi-protocol support.

[![Version](https://img.shields.io/badge/version-v0.4.19-4f46e5?style=flat-square)](https://github.com/LuckyOz/oz-ark/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-2a2a2e?style=flat-square)](#downloads--license)
[![Storage](https://img.shields.io/badge/storage-100%25%20Local%20YAML-22c55e?style=flat-square)](#collections-environments--git-workflow)
[![License](https://img.shields.io/badge/license-MIT-3b82f6?style=flat-square)](LICENSE)

[Protocols](#multi-protocol-support) · [Collections & Environments](#collections-environments--git-workflow) · [Scripting & Runner](#scripting-assertions--collection-runner) · [Workspace](#workspace--productivity) · [Import & Export](#import--export) · [Companion Tools](#companion-tools) · [Shortcuts](#keyboard-shortcuts) · [Downloads](#downloads--license)

</div>

---

OZ-Ark (ApiArk) lets you build, send, and test requests across HTTP/REST, GraphQL, WebSocket, SSE, gRPC, MQTT, and Socket.IO from one desktop app. Collections, environments, and test scripts are stored locally as plain YAML files with no mandatory cloud sign-in and no telemetry.

## Multi-Protocol Support

<details open>
<summary><b>HTTP / REST</b></summary>

- Send `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS` requests with automatic `:param` path variable detection, query parameters with bulk edit, toggleable headers, and `{{variable}}` interpolation.
- Paste a `curl` command directly into the URL bar to populate the request automatically.
- Choose from seven body types: None, JSON, XML, Raw, URL Encoded, Form Data (text fields and file uploads), and Binary file upload.
- Authenticate requests with nine methods: No Auth (with folder or collection inheritance), Bearer Token, Basic Auth, API Key (header or query parameter), OAuth 2.0 (Authorization Code with PKCE, Client Credentials, Password, and Implicit flows with token validity status), Digest Auth, AWS Signature v4, NTLM, and JWT Bearer.
- Inspect responses with formatted JSON, XML, HTML, and text views, a binary download card with MIME-based filename detection (such as PDF, XLSX, and images), Headers and Cookies tables, a network timing waterfall, and script console output.
- Save response snapshots with a request and compare any two snapshots line by line in the Response Diff dialog across Body or Headers mode.
- Generate copyable code snippets for cURL, JavaScript (`fetch`), and Python (`requests`) with variables and path parameters resolved.

</details>

<details>
<summary><b>GraphQL</b></summary>

- Write queries in dedicated Query and JSON Variables editors with an optional Operation Name, headers, and authentication settings.
- Run one-click schema introspection to browse `Query`, `Mutation`, `Subscription`, and object types inside the workbench.
- Run `subscription` operations with live Subscribe and Unsubscribe controls and an auto-scrolling message log.

</details>

<details>
<summary><b>WebSocket</b></summary>

- Connect to `ws://` and `wss://` endpoints with optional handshake headers and a live connection status indicator.
- Compose and send plain text or JSON payloads.
- Review a bidirectional message log showing sent and received indicators, timestamps, byte sizes, message counts, auto-scroll, and clear controls.

</details>

<details>
<summary><b>Server-Sent Events (SSE)</b></summary>

- Connect to SSE endpoints and stream events in real time with event type, payload, and timestamp.
- Filter the live event log by event type.

</details>

<details>
<summary><b>gRPC</b></summary>

- Load `.proto` definition files from disk and browse services and methods grouped by call type: Unary, Server Streaming, Client Streaming, and Bidirectional Streaming.
- Filter methods by name, attach custom metadata key-value pairs, and edit JSON request payloads.
- Inspect gRPC status codes, latency, JSON responses, streaming message logs, and response metadata.

</details>

<details>
<summary><b>MQTT</b></summary>

- Connect to MQTT brokers using host, port (default `1883`), Client ID, and optional username and password.
- Subscribe to topic filters (such as `#` or `orders/+`) with QoS `0`, `1`, or `2`.
- Publish payloads with configurable QoS and Retain flags, and monitor inbound and outbound traffic with topic filtering and auto-scroll.

</details>

<details>
<summary><b>Socket.IO</b></summary>

- Connect to servers with a custom namespace (default `/`) and optional headers.
- Emit named events with JSON arguments.
- Inspect inbound and outbound events in real time with event-name filtering and sent/received counters.

</details>

## Collections, Environments & Git Workflow

Every collection lives in an ordinary local folder of plain YAML files, so you can diff changes, review pull requests, and resolve branch merges with Git without depending on a sync server.

- Organize requests in nested folders with real-time fuzzy search, drag-and-drop moving and reordering, copy, paste, duplicate, and soft-delete recovery.
- Configure collection-level defaults for authentication, default environment, and cookie behavior.
- Separate shared team environments from personal `LOCAL` override environments, and pin a default environment per collection so it activates automatically on open.
- Store variables marked as secrets masked in the interface and kept out of version control.
- Detect external file changes on open tabs: reload or keep local edits when a file changes on disk, close or dismiss warnings when a file is deleted, and reload after resolving Git merge conflict markers.
- Migrate older collection formats through a guided dialog when opening them.

### Variable Resolution Priority

When the same `{{name}}` variable is defined in more than one place, later scopes override earlier ones:

1. Root `.env` file in the collection folder
2. Active environment variables
3. Secret overrides
4. Runtime values set by scripts (`ark.env.set`)

### Built-in Dynamic Variables

Use `{{$name}}` in URLs, headers, query parameters, bodies, or auth fields:

| Variable | Generated value |
| --- | --- |
| `{{$uuid}}` | Random UUID v4 |
| `{{$timestamp}}` | Unix timestamp in seconds |
| `{{$timestampMs}}` | Unix timestamp in milliseconds |
| `{{$isoTimestamp}}` | ISO 8601 timestamp (RFC 3339) |
| `{{$randomInt}}` | Random integer from `0` to `1000` |
| `{{$randomFloat}}` | Random float from `0` to `1` |
| `{{$randomString}}` | Random 16-character alphanumeric string |
| `{{$randomEmail}}` | Random email address (`*@example.com`) |

## Scripting, Assertions & Collection Runner

### Pre-request, Post-response & Test Scripts

Write JavaScript hooks for request signing, token chaining, and custom response checks. Scripts support both the native `ark.*` API and a Postman-compatible `pm.*` API, including `CryptoJS`, `Buffer`, `console`, and `pm.sendRequest`.

### Declarative YAML Assertions

Validate responses under the Assertions tab without writing JavaScript:

| Operator | Check | Example |
| --- | --- | --- |
| Direct value | Exact equality | `status: 200` |
| `eq` / `neq` | Equal / not equal | `body.role: { eq: "admin" }` |
| `gt` / `gte` / `lt` / `lte` | Numeric comparison | `responseTime: { lt: 1500 }` |
| `in` | Value inside array | `status: { in: [200, 201] }` |
| `contains` | Substring match | `body.message: { contains: "ok" }` |
| `matches` | Regular expression match | `body.email: { matches: "^.+@.+$" }` |
| `type` | Value type check | `body.id: { type: string }` |
| `exists` | Key existence | `body.token: { exists: true }` |
| `length` | Array or string length | `body.items: { length: 10 }` |

### Collection Runner

Run all HTTP requests in a collection or folder sequentially with environment selection, configurable delay between requests, multiple iterations, and an option to stop on error. Track execution through a live progress bar and per-request results table (method, status, duration, tests, and assertions), then export the summary as JSON or JUnit XML. Environment updates made by post-response and test scripts carry forward within the same iteration.

## Workspace & Productivity

- Start on first launch by creating a sample collection with a guided tour, importing an existing collection, or opening an existing local folder.
- Switch between three panel layouts: Stacked (split body and response metadata), Side-by-Side, and Tabbed. Drag any divider to resize panels or double-click a divider to reset it.
- Enter Zen Mode to hide navigation bars and focus on the active request and response.
- Manage tabs with drag-and-drop reordering, preview tabs, pinning, duplicate, close others/all, unsaved-change indicators, per-tab undo and redo, automatic session restore, and multi-window support (including moving a tab to a new window).
- Open the Command Palette to create protocol tabs, switch open tabs, collections, or environments, and jump to tools like the Collection Runner, Import, and Settings.
- Browse searchable request history with status codes and relative timestamps, and manage per-collection cookie jars with optional persistence across sessions.
- Customize appearance and behavior in Settings with five themes (`System`, `Light`, `Dark`, `Black` OLED, `Dracula`), eight accent colors (`Indigo`, `Blue`, `Emerald`, `Amber`, `Rose`, `Violet`, `Cyan`, `Orange`), SSL verification, redirect following, configurable request timeout, and `.zip` backup and restore of settings and optional history.

## Import & Export

| Action | Supported formats |
| --- | --- |
| Import collections | Postman v2.1, Insomnia v4, Bruno (`.bru` folder), OpenAPI 3.x, Hoppscotch, HAR (HTTP Archive), ApiArk Archive (`.apiark.zip`) |
| Import cURL | Bash, Windows CMD, PowerShell, and browser DevTools copy, with live preview into a new or current tab (or direct paste into the URL bar) |
| Export collections | Postman v2.1, ApiArk Archive (`.apiark.zip`), OpenAPI 3.0, Insomnia v4, Bruno folder |

## Companion Tools

- **CLI (`apiark`):** Run collections headlessly in terminals and CI/CD pipelines with environment selection, inter-request delays, multi-iteration runs, CSV/JSON/YAML data-driven runs, `cli`, `json`, `junit`, and `html` reporters, and collection import/export.
- **MCP server:** Connects AI coding assistants to local collections with seven tools: list collections, list requests, read request, create request, update request, send request, and list environments.
- **VS Code extension:** Activates automatically in workspaces with ApiArk collections so you can browse requests in the Explorer sidebar, send requests directly in VS Code, run collection tests, and open collections in the desktop app.

## Keyboard Shortcuts

On macOS, use `Cmd` in place of `Ctrl`.

| Action | Shortcut |
| --- | --- |
| New request tab | `Ctrl` + `N` |
| New window | `Ctrl` + `Shift` + `N` |
| Close active tab | `Ctrl` + `W` |
| Save request | `Ctrl` + `S` |
| Send request | `Ctrl` + `Enter` |
| Open Command Palette | `Ctrl` + `K` |
| Open Import cURL | `Ctrl` + `I` |
| Open Settings | `Ctrl` + `,` |
| Focus URL bar | `Ctrl` + `L` |
| Focus environment selector | `Ctrl` + `E` |
| Toggle sidebar | `Ctrl` + `\` |
| Toggle Zen Mode | `Ctrl` + `.` (or `Esc` to exit) |
| Undo tab change | `Ctrl` + `Z` |
| Redo tab change | `Ctrl` + `Shift` + `Z` |

## Run on Web (Docker)

Run the same ApiArk UI and Rust backend inside a single container serving both the web app and API on port `8080`. Collections stay as plain YAML files in a mounted host directory.

```bash
# Quick start from source
docker compose up -d --build

# Or pull the published image from GHCR (after a release tag is pushed)
docker run -d --name apiark-web \
  -p 127.0.0.1:8080:8080 \
  -e APIARK_PASSWORD=change-me \
  -v "$(pwd)/collections:/data/collections" \
  -v apiark_config:/data/config \
  ghcr.io/luckyoz/apiark:latest
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `APIARK_PASSWORD` | _(unset)_ | Optional single password protecting `/api/*` via an `HttpOnly; SameSite=Strict` session cookie or `Authorization: Bearer` header. |
| `APIARK_SESSION_SECRET` | _(random per boot)_ | Optional secret used to derive stable session tokens across container restarts. |
| `APIARK_PORT` | `8080` | HTTP port bound inside the container. |
| `APIARK_COLLECTIONS_DIR` | `/data/collections` | Sandboxed root directory for YAML collections. |
| `APIARK_DATA_DIR` | `/data/config` | App settings, SQLite history DB, cookies, trash, and temporary uploads. |
| `APIARK_MAX_UPLOAD_MB` | `50` | Upload size limit for imports, `.proto` files, form-data files, and backups. |

> [!WARNING]
> Only bind ApiArk to `127.0.0.1` on a trusted machine, or set `APIARK_PASSWORD` behind HTTPS/a reverse proxy. An unauthenticated exposed container lets anyone read mounted collections and send HTTP requests from inside your Docker network.

## Downloads & License

Download installers and binaries from [GitHub Releases](https://github.com/LuckyOz/oz-ark/releases):

- **Windows (x64):** NSIS installer (`*-setup.exe`) and standalone portable executable (`*-portable.exe`)
- **macOS:** Apple Silicon (`*_aarch64.dmg`) and Intel (`*_x64.dmg`)
- **Linux:** `.AppImage`, `.deb`, and `.rpm`

> [!NOTE]
> Releases built without an Apple Developer ID certificate are ad-hoc signed. If macOS blocks the app from opening, move `ApiArk.app` into `/Applications` and run `xattr -cr /Applications/ApiArk.app`.

[Security Policy](SECURITY.md) · [MIT License](LICENSE)
