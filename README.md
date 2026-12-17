<div align="center">

<img src="apps/desktop/public/app-icon.png" alt="OZ-Ark (ApiArk) Logo" width="84" />

# OZ-Ark (ApiArk)

**Local-First, Git-Friendly Desktop API Client Powered by Plain YAML Files**

[![Version](https://img.shields.io/badge/version-v0.4.16-4f46e5?style=flat-square)](https://github.com/LuckyOz/oz-ark/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-2a2a2e?style=flat-square)](#-installation--quick-start)
[![Stack](https://img.shields.io/badge/stack-Tauri%202%20%2B%20React%20%2B%20Rust-0f0f11?style=flat-square)](#-development--build-from-source)
[![Local-First](https://img.shields.io/badge/storage-100%25%20Local%20YAML-22c55e?style=flat-square)](docs/schema.md)
[![License](https://img.shields.io/badge/license-MIT-3b82f6?style=flat-square)](LICENSE)

[Screenshots](#-screenshots) • [Quick Start](#-installation--quick-start) • [Workbench Tour](#-workbench-tour) • [7 Protocols](#-7-protocol-guides) • [Environments](#-collections-environments-variables--git-workflow) • [Scripting & Tests](#-scripting-assertions--testing) • [Collection Runner](#-collection-runner) • [CLI & MCP](#-ecosystem-tools-cli-mcp-server-vs-code) • [Shortcuts](#-keyboard-shortcuts)

</div>

---

**OZ-Ark (ApiArk)** is a desktop API client for building and testing **HTTP/REST**, **GraphQL**, **WebSocket**, **SSE**, **gRPC**, **MQTT**, and **Socket.IO** endpoints. Collections, environments, and test scripts live as plain YAML files on disk with zero mandatory cloud sign-in and zero telemetry.

> [!IMPORTANT]
> **Local-First & No Lock-In:** Every collection is an ordinary directory on disk. You can run `git diff`, review PRs, resolve branch merges, and execute collections in CI/CD without depending on a third-party sync server.

---

## 📸 Screenshots

![HTTP Request & Response Workbench](docs/screenshots/rest-get.png)

<details>
<summary><b>View more protocol previews (GraphQL, WebSocket, SSE)</b></summary>

#### GraphQL Workbench & Schema Introspection
![GraphQL Workbench](docs/screenshots/graphql.png)

#### WebSocket Realtime Stream
![WebSocket Stream](docs/screenshots/websocket.png)

#### Server-Sent Events (SSE)
![SSE Stream](docs/screenshots/sse.png)

</details>

---

## 🧩 Architecture & Ecosystem

A single on-disk YAML collection format works across the desktop app, headless CLI for CI/CD, stdio MCP server for AI editors, and VS Code extension.

```mermaid
flowchart LR
    Repo["Local Collection Directory<br/>.apiark/ · environments/ · *.yaml"]
    Desktop["ApiArk Desktop App<br/>(Tauri 2 + React + Rust)"]
    CLI["ApiArk CLI<br/>(apiark run / import / export)"]
    MCP["ApiArk MCP Server<br/>(stdio JSON-RPC)"]
    VSC["VS Code Extension<br/>(apiark-vscode)"]
    Git["Git / CI Pipeline<br/>(GitHub Actions / GitLab CI)"]

    Desktop <--> Repo
    CLI <--> Repo
    MCP <--> Repo
    VSC <--> Repo
    Repo <--> Git
    CLI --> Git
```

| Component | Repository Path | Primary Role |
|---|---|---|
| **Desktop App** | `apps/desktop` | Multi-protocol GUI, collection runner, response diff viewer, cookie jar, and local backup |
| **CLI** | `apps/cli` | Headless collection execution for terminals and CI with `cli`, `json`, `junit`, and `html` reports |
| **MCP Server** | `apps/mcp-server` | `stdio` MCP server allowing AI coding agents to read, create, update, and send requests |
| **VS Code Extension** | `apps/vscode-extension` | Browse YAML collections and send requests directly inside VS Code |

---

## 🚀 Installation & Quick Start

### 1. Download Release Binaries
Download the package for your operating system from [GitHub Releases](https://github.com/LuckyOz/oz-ark/releases):

| Operating System | Available Artifacts |
|---|---|
| **Windows (x64)** | `ApiArk_<version>_x64-setup.exe` (NSIS installer) or `ApiArk_<version>_x64-portable.exe` (standalone portable binary) |
| **macOS** | `*_aarch64.dmg` (Apple Silicon) or `*_x64.dmg` (Intel) |
| **Linux** | `.AppImage`, `.deb`, or `.rpm` |

> [!NOTE]
> **macOS Gatekeeper:** Releases built without an Apple Developer ID certificate are ad-hoc signed. If macOS reports that ApiArk cannot be opened, drag `ApiArk.app` into `/Applications` and run:
> ```bash
> xattr -cr /Applications/ApiArk.app
> ```

### 2. First-Run Onboarding
When launching ApiArk for the first time, the **Welcome Screen** offers three starting paths:
1. **Start from Scratch** — Creates a sample collection and starts an interactive guided tour.
2. **Import Existing Collection** — Imports collections from Postman, Insomnia, Bruno, OpenAPI, Hoppscotch, or HAR.
3. **Open Existing Folder** — Opens a local project directory that already contains `.apiark/apiark.yaml`.

### 3. Send Your First Request in 4 Steps
1. Click **`+ New`** at the top-right of the Tab Bar (or press <kbd>Ctrl</kbd>+<kbd>N</kbd> / <kbd>Cmd</kbd>+<kbd>N</kbd>).
2. Choose an HTTP method (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`) and enter a URL, such as `https://api.example.com/v1/users`.
3. Configure **Params**, **Headers**, **Body**, or **Auth** in the request panel.
4. Click **Send** or press <kbd>Ctrl</kbd>+<kbd>Enter</kbd> (<kbd>Cmd</kbd>+<kbd>Enter</kbd>) — the button flashes green on status `< 400` or red on errors / status `>= 400`.

> [!TIP]
> Have a `curl` command from your terminal or browser DevTools? Paste `curl ...` directly into the HTTP URL bar and ApiArk will automatically parse and populate the request.

---

## 🖥️ Workbench Tour

The desktop interface is organized into four main zones plus quick navigation tools:

```text
┌───────┬───────────────────────┬───────────────────────────────────────────────┐
│ Logo  │ COLLECTIONS           │ [GET List] [POST Create ●] [+]  Layout [+New] │
│       │ [New][Open][Imp][Exp] ├───────────────────────────────────────────────┤
│ [Col] │ [Search requests...]  │ Collection > Folder > Request                 │
│ [Env] │ ▼ My API              │ [POST v] {{baseUrl}}/v1/orders        [Send]  │
│ [His] │   ▶ Auth              ├───────────────────────┬───────────────────────┤
│ [Run] │   ▼ Orders            │ Request Panel         │ Response Panel        │
│       │     POST Create       │ (Params/Headers/Body) │ Status · Time · Size  │
│       │     GET Detail        ├───────────────────────┤ Body / Headers / Tests│
│ [Set] │                       │ Response Body (Split) │ Timing / Console/Code │
├───────┴───────────────────────┴───────────────────────┴───────────────────────┤
│ 🌐 Staging ^  Edit Env  1 collection                       [Layout] ApiArk    │
└───────────────────────────────────────────────────────────────────────────────┘
```

### 1. Activity Bar (`48px` Left Rail)
Vertical navigation from top to bottom:
- **Collections** *(blue)* — Toggle the collection and request folder tree.
- **Environments** *(emerald)* — Manage environments and edit variables.
- **History** *(amber)* — Browse previously sent requests with status codes and relative timestamps.
- **Collection Runner** *(violet, Play icon)* — Open the batch runner dialog to execute all requests in a collection sequentially.
- **Settings** *(bottom gear icon / <kbd>Ctrl</kbd>+<kbd>,</kbd>)* — Open appearance, network, and app-state backup settings.

### 2. Side Panel (`400px` default, resizable & collapsible)
- **Collection Toolbar:** Quick actions for `New`, `Open`, `Import`, `Export`, and `cURL`.
- **Fuzzy Search:** Filter folders and requests by name in real time.
- **Drag & Drop:** Move requests between folders, reorder items within a folder (persisted in `_folder.yaml`), or reorder top-level collections.
- **Context Menu (Right-Click):**
  - On **Collections**: `New Request`, `New Folder`, `Paste`, `Export Collection`, `Collection Defaults` (default auth, default environment, cookie behavior), `Close Collection`, `Delete Collection`.
  - On **Folders / Requests**: `Rename`, `Copy`, `Paste`, `Duplicate`, `Delete` (soft-deleted to `~/.apiark/trash/`), and `Cookie Settings` (per-collection Cookie Jar).

### 3. Main Workspace & Layout Modes
- **Tab Bar:** Supports drag-and-drop tab reordering, right-click actions (`Pin Tab`, `Duplicate Tab`, `Close Others`, `Close All`, `Move to New Window`), middle-click to close, an accent dot for unsaved changes, and *preview tabs* (italic title on single click in the sidebar; double-click or edit to keep permanently).
- **3 Panel Layout Modes** (switchable from the Layout Toggle in the Tab Bar or Status Bar):
  1. **Stacked / Split-Body** *(default)*: Top-left `RequestPanel`, bottom-left `ResponseBodyPanel`, and right `ResponsePanel` metadata (`Headers`, `Cookies`, `Tests`, `Timing`, `Console`, `Code`, `Saved`).
  2. **Side-by-Side**: 50/50 horizontal split with `RequestPanel` on the left and full `ResponsePanel` on the right.
  3. **Tabbed**: Full-width single pane switching between `Request` and `Response` tabs.
  - *Tip:* Drag any divider to resize panels, or **double-click** a divider to reset to `50% / 50%`.
- **Zen Mode (<kbd>Ctrl</kbd>+<kbd>.</kbd>):** Hides the Activity Bar, Side Panel, Tab Bar, and Status Bar for distraction-free editing. Press <kbd>Esc</kbd> to exit.
- **Command Palette (<kbd>Ctrl</kbd>+<kbd>K</kbd>):** Keyboard-first launcher for creating protocol tabs, switching open tabs/collections/environments, or opening Runner/Import/Settings.

### 4. Status Bar (`36px` Bottom Bar)
- **Environment Popover (`Globe`):** Switch active environments without leaving your current sidebar view, create a quick `New Env`, star a `DEFAULT` environment, delete environments, or click **Edit Env** to jump directly to the variable editor.
- **Open Collection Count, Compact Layout Toggle & App Version.**

---

## 🔌 7-Protocol Guides

Expand any protocol below for detailed usage instructions.

<details open>
<summary><b>1. HTTP / REST — Request Builder, 9 Auth Methods, Response Inspector & Diff</b></summary>

#### Request Panel (`Params`, `Headers`, `Body`, `Auth`, `Scripts`, `Tests`)
- **Params & Path Variables:** Parameters prefixed with `:` (such as `:id` or `:slug`) in the URL automatically appear under **Path Variables** above the Query Params table. Supports **Bulk Edit** mode for pasting multiple key-value pairs at once.
- **Headers:** Key-value table with per-row enable/disable checkboxes and `{{variable}}` interpolation.
- **Body Types:**
  - `None`
  - `JSON` (syntax-highlighted Monaco editor)
  - `XML`
  - `Raw`
  - `URL Encoded` (`application/x-www-form-urlencoded`)
  - `Form Data` (`multipart/form-data` supporting both text fields and file uploads)
  - `Binary` (select a file directly from disk)
- **9 Authentication Methods:**
  1. `No Auth` (or inherit from Folder / Collection Defaults)
  2. `Bearer Token`
  3. `Basic Auth`
  4. `API Key` (`Header` or `Query Param`)
  5. `OAuth 2.0` (`Authorization Code` + **PKCE**, `Client Credentials`, `Password`, with `Get Token` and token validity indicator)
  6. `Digest Auth`
  7. `AWS Signature v4` (`Access Key`, `Secret Key`, `Region`, `Service`, `Session Token`)
  8. `NTLM` (`Username`, `Password`, `Domain`)
  9. `JWT Bearer` (`Algorithm`, `Secret`, `Payload`, `Header Prefix`)

#### Response Panel & Diff Comparison
- **Status Summary:** HTTP status code (`2xx` green, `3xx` yellow, `4xx/5xx` red), latency (`ms`), and payload size (`B`/`KB`/`MB`).
- **`Body` Tab:**
  - Auto-formatted JSON/XML/HTML/Text view with **Copy**, **Save** (save to disk; binary payloads such as PDF/XLSX/PNG display a dedicated **Binary Response Card** with MIME-based extension detection), **Save Response** (store snapshot inside the request `.yaml`), **Save for Diff**, and **Compare**.
  - **Response Diff Dialog:** Compares two saved snapshots line by line (`+` green / `-` red) in either formatted `Body` mode or `Headers` mode.
- **`Headers` & `Cookies` Tabs:** Clean key-value tables for response headers and cookies (`Name`, `Value`, `Domain`, `Path`).
- **`Tests` Tab:** Pass/fail breakdown for `ark.test(...)` scripts and declarative YAML assertions.
- **`Timing` Tab:** Network phase waterfall visualization.
- **`Console` Tab:** Captures `console.log` / `warn` / `error` / `info` output from pre-request and post-response scripts.
- **`Code` Tab:** Ready-to-copy snippet generator for **cURL**, **JavaScript (`fetch`)**, and **Python (`requests`)** with `{{variables}}` and `:pathParams` resolved.
- **`Saved` Tab:** Manage saved response snapshots attached to the request.

</details>

<details>
<summary><b>2. GraphQL — Query Editor, Variables, Introspection Schema & Subscriptions</b></summary>

1. Open a tab via **`+ New` → `GraphQL`** (violet `GQL` badge).
2. Enter your GraphQL endpoint (e.g., `https://api.example.com/graphql`).
3. Click **`Schema`** in the URL bar to run an introspection query and browse types (`Query`, `Mutation`, `Subscription`, object types) directly in the workbench.
4. Edit across four tabs:
   - **Query:** GraphQL query editor with optional **Operation Name**.
   - **Variables:** JSON variables editor.
   - **Headers** & **Auth:** Standard request headers and authentication configuration.
5. Operations starting with `subscription ...` automatically switch to **Subscribe / Unsubscribe** controls with a live message log and `Auto-scroll`.

</details>

<details>
<summary><b>3. WebSocket — Bidirectional Messaging & Live Stream Log</b></summary>

1. Open a tab via **`+ New` → `WebSocket`** (cyan `WS` badge).
2. Enter a `ws://` or `wss://` URL (e.g., `wss://echo.example.com/ws`), expand **Headers** if handshake headers are needed, and click **Connect**.
3. The status dot transitions `disconnected` → `connecting` → `connected` (green dot), and the action button toggles to **Disconnect**.
4. Compose plain text or JSON payloads and click **Send**.
5. The message log tracks total count, **Sent** (`↑` green), **Received** (`↓` blue), timestamps, and byte sizes with **Auto-scroll** and **Clear** controls.

</details>

<details>
<summary><b>4. SSE (Server-Sent Events) — Live Event Stream & Type Filtering</b></summary>

1. Open a tab via **`+ New` → `SSE`** (orange `SSE` badge).
2. Enter the SSE endpoint URL and click **Connect**.
3. Incoming events stream in real time with `eventType`, payload data, and timestamp.
4. Use the **Filter** input to narrow the log to specific event types.

</details>

<details>
<summary><b>5. gRPC — `.proto` Loader, Unary & Streaming Calls</b></summary>

1. Open a tab via **`+ New` → `gRPC`** (emerald `gRPC` badge).
2. Enter the server address (e.g., `localhost:50051`) and click **Load `.proto`** to pick a `.proto` definition file from disk.
3. Select a **Service** and filter/pick a **Method** grouped by call type:
   - `Unary`
   - `Server Streaming`
   - `Client Streaming`
   - `Bidirectional Streaming`
4. Configure **Metadata** key-value pairs and edit the **Request Message (JSON)** payload, then click **Invoke** (or send/complete stream messages for streaming RPCs).
5. View gRPC status code, latency, JSON response payload, and **Response Metadata** in the right pane.

</details>

<details>
<summary><b>6. MQTT — Broker Connection, Subscribe & Publish QoS</b></summary>

1. Open a tab via **`+ New` → `MQTT`** (purple `MQTT` badge).
2. Fill in broker settings (`Broker Host`, `Port` defaulting to `1883`, `Client ID`, and optional `Username` / `Password`), then click **Connect**.
3. **Subscribe:** Enter a topic filter (such as `#` or `orders/+`) and select **QoS** (`0`, `1`, `2`).
4. **Publish:** Enter a topic, payload, **QoS**, and toggle **Retain** if needed.
5. Monitor inbound and outbound traffic in real time with **Topic Filter** and **Auto-scroll**.

</details>

<details>
<summary><b>7. Socket.IO — Namespace, Event Emit & Listeners</b></summary>

1. Open a tab via **`+ New` → `Socket.IO`** (pink `SIO` badge).
2. Enter the server URL (e.g., `http://localhost:3000`), **Namespace** (default `/`), and optional **Headers**, then click **Connect**.
3. Use **Emit** to send named events with JSON arguments.
4. Inspect inbound and outbound events in **Listeners** with event-name filtering and `Sent` / `Received` counters.

</details>

---

## 📁 Collections, Environments, Variables & Git Workflow

### On-Disk Directory Layout
Every ApiArk collection uses a standard YAML folder layout (full specification in [docs/schema.md](docs/schema.md)):

```text
my-api-project/
├── .apiark/
│   ├── apiark.yaml           # Collection name, schema version, and defaults (auth, cookies, defaultEnvironment)
│   ├── .env                  # Secret variable values (automatically gitignored)
│   ├── .gitignore
│   └── environments/
│       ├── staging.yaml      # Shared environment (safe to commit to Git)
│       └── local.yaml        # Personal/local override environment (tagged LOCAL)
├── users/
│   ├── _folder.yaml          # Child ordering & optional folder-level auth
│   ├── list-users.yaml
│   └── create-user.yaml
└── health-check.yaml
```

### Environments & Secrets
- **Shared vs. Local (`LOCAL`):** Team environments live in `environments/*.yaml`, while personal overrides (badged `LOCAL`) let individual developers override values locally.
- **Secret Variables:** Variables marked as secrets in the Environment Editor are masked in the UI and stored separately in `.apiark/.env` so credentials are never committed to Git.
- **Default Environment:** Each collection can mark one **Default Environment** (star icon / `DEFAULT` badge) so it activates automatically when the collection opens.

### Variable Resolution Priority (`{{name}}`)
When the same variable name exists in multiple scopes, values resolve in this order (later overrides earlier):
1. Root `.env` file in the collection directory
2. `variables` in the active environment YAML file
3. Secret values in `.apiark/.env`
4. Runtime script mutations (`ark.env.set("key", "value")`)

### Built-in Dynamic Variables
Use `{{$name}}` syntax in URLs, headers, query params, bodies, or auth fields:

| Variable | Generated Value |
|---|---|
| `{{$uuid}}` | Random UUID v4 |
| `{{$timestamp}}` | Unix timestamp (seconds) |
| `{{$timestampMs}}` | Unix timestamp (milliseconds) |
| `{{$isoTimestamp}}` | ISO 8601 timestamp (`RFC 3339`) |
| `{{$randomInt}}` | Random integer `0`–`1000` |
| `{{$randomFloat}}` | Random float `0`–`1` |
| `{{$randomString}}` | Random 16-character alphanumeric string |
| `{{$randomEmail}}` | Random email address (`*@example.com`) |

### File Watcher & Git Conflict Handling
ApiArk watches `.yaml` files on disk continuously. If an open request file changes outside the app:
- **Changed externally:** A blue banner offers **Reload** or **Keep Mine**.
- **Deleted externally:** A red banner lets you **Close** the tab or dismiss the warning.
- **Git merge conflict (`<<<<<<<` / `=======` / `>>>>>>>`):** A yellow banner prompts you to resolve the conflict in your editor/Git tool and click **Reload**.

---

## 🧪 Scripting, Assertions & Testing

### Request Execution Pipeline

```mermaid
sequenceDiagram
    participant UI as ApiArk UI
    participant Vars as Variable Interpolator
    participant Pre as Pre-request Script (QuickJS)
    participant HTTP as Rust HTTP Engine
    participant Post as Post-response & Tests

    UI->>Vars: Interpolate {{env}} & {{$dynamic}}
    Vars->>Pre: Execute preRequestScript (ark.request / ark.env)
    Pre->>HTTP: Inject Cookie Jar & Auth (Bearer/OAuth2/AWS/etc.)
    HTTP-->>Post: Response (status, headers, body, timeMs)
    Post->>Post: Evaluate postResponseScript, YAML assert, and tests
    Post-->>UI: Update Response Panel, Test Results, Console & Env
```

### Declarative YAML Assertions (`assert`)
Under **Tests → Assertions (YAML)**, validate responses declaratively without writing JavaScript:

| Operator | Meaning | Example YAML |
|---|---|---|
| *(direct value)* | Exact equality | `status: 200` |
| `eq` / `neq` | Equal / Not equal | `body.role: { eq: "admin" }` |
| `gt` / `gte` / `lt` / `lte` | Numeric comparison | `responseTime: { lt: 1500 }` |
| `in` | Value inside array | `status: { in: [200, 201] }` |
| `contains` | Substring match | `body.message: { contains: "ok" }` |
| `matches` | Regex match | `body.email: { matches: "^.+@.+$" }` |
| `type` | Type check | `body.id: { type: string }` |
| `exists` | Key existence | `body.token: { exists: true }` |
| `length` | Array or string length | `body.items: { length: 10 }` |

<details>
<summary><b>Examples: Pre-request, Post-response & Test Scripts (ark.* and pm.* compatibility)</b></summary>

Scripts execute in a **QuickJS** sandbox supporting both the native `ark.*` API and a Postman `pm.*` compatibility shim (including `CryptoJS`, `Buffer`, `console.log`, and `pm.sendRequest`).

```javascript
// Pre-request Script: attach dynamic timestamp and HMAC signature
const ts = Date.now().toString();
ark.env.set("reqTimestamp", ts);
ark.request.setHeader("X-Timestamp", ts);

const sig = CryptoJS.HmacSHA256(ts, ark.env.get("apiSecret") || "").toString();
ark.request.setHeader("X-Signature", sig);
```

```javascript
// Post-response Script: capture token for subsequent requests
const data = ark.response.json();
if (data && data.accessToken) {
  ark.env.set("authToken", data.accessToken);
  console.log("Token updated for next request");
}
```

```javascript
// Test Script (ark.test / pm.test)
ark.test("Status must be 200 OK", () => {
  ark.expect(ark.response.status).to.equal(200);
});

pm.test("JSON response contains id", () => {
  const json = pm.response.json();
  pm.expect(json).to.have.property("id");
});
```

</details>

---

## ▶️ Collection Runner

Use **Collection Runner** to execute all HTTP requests in a collection sequentially (depth-first folder traversal).

### How to Open
- Click the **`Play` (Collection Runner)** icon in the **Activity Bar** (directly below History), **or**
- Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd>) → type **`Run Collection`** → press <kbd>Enter</kbd>.

### Configuration & Output Controls

| Control | Purpose |
|---|---|
| **Collection** | Select an open collection to run |
| **Environment** | Choose an environment for variable interpolation (`None` or any collection environment) |
| **Delay (ms)** | Wait time between consecutive requests (`>= 0 ms`) to avoid rate limiting |
| **Iterations** | Number of times to repeat the entire collection (`>= 1`) |
| **Stop on error** | Halt the current iteration immediately if a request error or test/assertion failure occurs |
| **Run Collection** | Starts sequential execution with a live progress bar and per-request result table (`Name`, `Method`, `Status`, `Time`, `Tests`, `Asserts`) |
| **Export `JSON` / `JUnit`** | Download the summary (`Total`, `Passed`, `Failed`, `Time`) as `results.json` or `results.xml` (JUnit XML) |

> [!NOTE]
> **Desktop Runner Behavior:** A request is marked `Passed` when no transport/script error occurs and all `tests` + `assert` rules pass. Environment mutations from `postResponseScript` and `tests` carry forward to subsequent requests within the same iteration. Currently, `preRequestScript` execution and `--data` file-driven iterations are supported via **ApiArk CLI**, while the desktop UI runner executes requests, cookies, `postResponseScript`, YAML `assert`, and `tests`.

---

## 📦 Import, Export, Settings & Backup

### Supported Import & Export Formats

| Direction | Supported Formats |
|---|---|
| **Import Collections** | **Postman v2.1**, **Insomnia v4**, **Bruno** (`.bru` folder), **OpenAPI 3.x**, **Hoppscotch**, **HAR (HTTP Archive)**, **ApiArk Archive (`.apiark.zip`)** |
| **Import cURL** | **Bash** (`\`, `$'...'`), **Windows CMD** (`^`), **PowerShell** (`` ` ``), and browser DevTools copy — with live parsed preview into *New Tab* or *Current Tab* |
| **Export Collections** | **Postman v2.1**, **ApiArk Archive (`.apiark.zip`)**, **OpenAPI 3.0**, **Insomnia v4**, **Bruno Folder** |

### Settings (<kbd>Ctrl</kbd>+<kbd>,</kbd>)
- **Theme:** `System`, `Light`, `Dark` *(default)*, `Black` (OLED), and `Dracula`.
- **Accent Color (8 Presets):** `Indigo`, `Blue`, `Emerald`, `Amber`, `Rose`, `Violet`, `Cyan`, `Orange`.
- **Panel Layout:** `Stacked`, `Side by Side`, `Tabbed`.
- **Network:** `SSL Verification`, `Follow Redirects`, and `Request Timeout (ms)` (default `30000`).
- **Backup & Restore:** `Export App State (.zip)` and `Import App State (.zip)` with an option to include request history.

### Local App Data Directory (`~/.apiark/`)
- `settings.json` — theme, layout, and network preferences.
- `state.json` — open tabs and window geometry.
- `data.db` — SQLite request history database.
- `cookies/` — persisted Cookie Jars per collection (when `persistCookies` is enabled).
- `trash/` — soft-deleted request/folder YAML backups.
- `logs/` — daily rotating application logs.

---

## ⌨️ Keyboard Shortcuts

> On macOS, use <kbd>Cmd</kbd> in place of <kbd>Ctrl</kbd>.

| Action | Shortcut |
|---|---|
| New request tab | <kbd>Ctrl</kbd> + <kbd>N</kbd> |
| New window | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>N</kbd> |
| Close active tab | <kbd>Ctrl</kbd> + <kbd>W</kbd> |
| Save request | <kbd>Ctrl</kbd> + <kbd>S</kbd> |
| Send request | <kbd>Ctrl</kbd> + <kbd>Enter</kbd> |
| Open Command Palette | <kbd>Ctrl</kbd> + <kbd>K</kbd> |
| Open Import cURL | <kbd>Ctrl</kbd> + <kbd>I</kbd> |
| Open Settings | <kbd>Ctrl</kbd> + <kbd>,</kbd> |
| Focus URL Bar | <kbd>Ctrl</kbd> + <kbd>L</kbd> |
| Focus Environment Selector | <kbd>Ctrl</kbd> + <kbd>E</kbd> |
| Toggle Sidebar | <kbd>Ctrl</kbd> + <kbd>\</kbd> |
| Toggle Zen Mode | <kbd>Ctrl</kbd> + <kbd>.</kbd> *(or <kbd>Esc</kbd> to exit)* |
| Undo tab change | <kbd>Ctrl</kbd> + <kbd>Z</kbd> |
| Redo tab change | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd> |

---

## 🛠️ Ecosystem Tools (CLI, MCP Server, VS Code)

### 1. ApiArk CLI (`apps/cli`)
Built for headless terminal execution and CI/CD pipelines (see [docs/ci-integration.md](docs/ci-integration.md)).

```bash
# Run a collection with an environment and inter-request delay
apiark run ./my-api-collection --env staging --delay 100 --iterations 1

# Data-driven testing from CSV/JSON/YAML with JUnit XML output
apiark run ./my-api-collection --env production --data ./users.csv --reporter junit --output results.xml

# Available reporter formats: cli (default), json, junit, html
apiark run ./my-api-collection --reporter html --output report.html

# Import & Export from the CLI
apiark import ./postman_collection.json --output ./my-api-collection
apiark export ./my-api-collection --format openapi --output ./openapi.json
```

<details>
<summary><b>Example GitHub Actions Workflow</b></summary>

```yaml
name: API Tests
on: [push, pull_request]

jobs:
  api-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Install ApiArk CLI
        run: npm install -g @apiark/cli
      - name: Run API Collection
        run: apiark run ./my-collection --env staging --reporter junit --output results.xml
      - name: Upload JUnit Report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: apiark-test-results
          path: results.xml
```

</details>

### 2. ApiArk MCP Server (`apps/mcp-server`)
A `stdio` JSON-RPC **Model Context Protocol (MCP)** server enabling AI coding agents to work directly with your local collections through 7 built-in tools:

- `list_collections` — scan a directory for ApiArk collections.
- `list_requests` — list all requests inside a collection.
- `read_request` — inspect a `.yaml` request file.
- `create_request` — create a new request file (with headers, params, body, `preRequestScript`, `postResponseScript`, and `tests`).
- `update_request` — update an existing request file.
- `send_request` — execute an HTTP request and return the response.
- `list_environments` — list available environments for a collection.

### 3. VS Code Extension (`apps/vscode-extension`)
Activates automatically in workspaces containing `**/.apiark/apiark.yaml`. Provides an **ApiArk Collections** Explorer tree view and commands:
- `ApiArk: Open Collection`
- `ApiArk: Send Request` (also available in the `.yaml` file right-click context menu)
- `ApiArk: Run Collection Tests`
- `ApiArk: Open in Desktop App`

---

## 💻 Development & Build from Source

### Prerequisites
- **Node.js** `>= 22.0.0`
- **pnpm** `>= 10.0.0`
- **Rust & Cargo** (stable toolchain for Tauri 2)

### Monorepo Structure

```text
oz-ark/
├── apps/
│   ├── desktop/            # Tauri 2 + React + Vite + Tailwind CSS v4 + Rust backend
│   ├── cli/                # Rust CLI binary + npm wrapper
│   ├── mcp-server/         # MCP stdio server (Rust)
│   └── vscode-extension/   # VS Code extension (TypeScript)
├── packages/               # Shared TypeScript packages & types (@apiark/types)
├── docs/                   # YAML schema, CI guide, screenshots, and Stitch UI reference
├── scripts/                # Windows helper scripts (dev-local.ps1, release-local.ps1)
├── DESIGN.md               # Design token specification (@google/design.md)
└── LAUNCH_CHECKLIST.md
```

### Development Commands (Windows PowerShell)

```powershell
# 1. Install dependencies
pnpm install

# 2. Run desktop app in dev mode (live hot-reload)
.\scripts\dev-local.ps1

# 3. Fast incremental build & update local installed binary (%LOCALAPPDATA%\ApiArk\apiark.exe)
.\scripts\dev-local.ps1 -Apply

# 4. Run typecheck and unit tests
pnpm --filter @apiark/desktop exec tsc --noEmit
pnpm --filter @apiark/desktop test -- --run
cargo test --manifest-path apps\desktop\src-tauri\Cargo.toml --lib

# 5. Build NSIS installer + portable .exe release into .release\v<version>\ (auto patch bump)
.\scripts\release-local.ps1 -DeployLocal
```

---

## 📚 Additional Documentation

- [Collection & YAML Schema Reference](docs/schema.md)
- [CI/CD Integration Guide](docs/ci-integration.md)
- [Design System Specification (`DESIGN.md`)](DESIGN.md)
- [Stitch UI Migration Reference](docs/stitch-migration.md)
- [Security Policy](SECURITY.md) • [License (MIT)](LICENSE)
