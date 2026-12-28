# Project Memory — `oz-ark` (ApiArk)

File ini menyimpan ringkasan konteks, keputusan arsitektur, technical debt, dan riwayat perubahan lintas sesi untuk project `oz-ark` (ApiArk). Baca sebelum memulai tugas besar dan perbarui setelah perubahan signifikan.

## 1. Snapshot Project
- **Produk:** OZ-Ark (ApiArk) — API client desktop bergaya Postman yang local-first, offline-first, tanpa telemetri wajib.
- **Repository:** `github.com/LuckyOz/oz-ark` (lisensi MIT).
- **Versi komponen saat setup (`2026-12-27`):**
  - Desktop (`apps/desktop/src-tauri/tauri.conf.json` & `Cargo.toml`): `0.4.19`
  - Desktop package (`apps/desktop/package.json`): `0.3.2`
  - Root manifest (`package.json`): `0.2.28`
  - CLI (`apps/cli/Cargo.toml`): `0.2.1`
  - MCP Server (`apps/mcp-server/Cargo.toml`): `0.2.1`
  - VS Code Extension (`apps/vscode-extension/package.json`): `0.2.1`
  - Shared packages (`packages/types`, `packages/importer`): `0.1.0`
- **Cakupan fitur utama (per `README.md`):**
  - 7 protokol: HTTP/REST, GraphQL (termasuk subscription & introspeksi), WebSocket, SSE, gRPC (`.proto`), MQTT, Socket.IO.
  - Collection & environment berbasis YAML lokal, Git-friendly, pendeteksi perubahan eksternal/konflik.
  - Scripting `ark.*` & kompatibel `pm.*` (`rquickjs`), declarative YAML assertions, dan Collection Runner.
  - Import/export: Postman v2.1, Insomnia v4, Bruno, OpenAPI 3.x, Hoppscotch, HAR, ApiArk Archive (`.apiark.zip`), cURL.
  - Companion tools: CLI (`apiark`), MCP server (`apiark-mcp`), ekstensi VS Code (`apiark-vscode`).

## 2. Peta Arsitektur & Simbol Inti
Sumber: [graphify-out/GRAPH_REPORT.md](graphify-out/GRAPH_REPORT.md) (snapshot `2026-12-27`: 309 file, 2642 node, 5693 edge, 148 community).

- **Frontend (`apps/desktop/src/`):** `components/`, `hooks/`, `lib/`, `locales/`, `stores/`, `styles/`, `__tests__/`, entry `App.tsx` & `main.tsx`.
- **Backend Rust (`apps/desktop/src-tauri/src/`):** `commands/`, `exporter/`, `grpc/`, `http/`, `importer/`, `models/`, `mqtt/`, `oauth/`, `plugins/`, `runner/`, `scripting/`, `sse/`, `storage/`, `watcher/`, `websocket/`.
- **God nodes utama (paling terhubung):**
  1. `useTabStore` (69 edges)
  2. `react` (51 edges)
  3. `useCollectionStore` (48 edges)
  4. `execute_script()` (42 edges)
  5. `lucide-react` (41 edges)
  6. `evaluate_assertions()` (36 edges)
  7. `useActiveTab()` (33 edges)
  8. `App()` (32 edges)
  9. `react-i18next` (31 edges)
  10. `TreeNodeRow()` (27 edges)

## 3. Keputusan Teknis & Konvensi
- **Format penyimpanan:** folder biasa berisi file YAML standar (`.apiark/apiark.yaml`, `.apiark/.env`, `.apiark/environments/*.yaml`, `_folder.yaml`, `*.yaml`). Detail lengkap ada di [docs/schema.md](docs/schema.md).
- **Prioritas resolusi variabel `{{name}}`:** `.env` root collection → active environment → secret overrides → runtime `ark.env.set`.
- **Keamanan:** tanpa `eval()` di CSP frontend, redaksi token jadi `[REDACTED]` di history, penulisan file atomik, audit dependensi via `cargo audit` dan `pnpm audit`.
- **Graphify:** output `graphify-out/` disimpan lokal dan masuk `.gitignore` sejak commit `dfbe649`.
- **CI (`.github/workflows/ci.yml`):** Node 22 + pnpm 10 (`pnpm lint`, `tsc --noEmit`, `vitest`) dan Rust stable (`cargo fmt --check`, `cargo clippy -- -W warnings`, `cargo test` untuk `apps/desktop/src-tauri` dan `apps/cli`).

## 4. Known Issues / Technical Debt
- **Perbedaan versi antar manifest:** `tauri.conf.json`/`Cargo.toml` desktop di `0.4.19`, sedangkan `apps/desktop/package.json` (`0.3.2`) dan root `package.json` (`0.2.28`) tertinggal karena script rilis lokal hanya memperbarui `tauri.conf.json` dan `apps/desktop/src-tauri/Cargo.toml`.
- **Import cycle terdeteksi `graphify`:**
  - `apps/desktop/src-tauri/src/commands/http.rs` → diri sendiri (1-file cycle).
  - `apps/desktop/src-tauri/src/commands/watcher.rs` ↔ `apps/desktop/src-tauri/src/watcher/collection_watcher.rs` (2-file cycle).
- **macOS signing:** build tanpa sertifikat Apple Developer ID menggunakan ad-hoc signing sehingga pengguna perlu `xattr -cr /Applications/ApiArk.app` bila diblokir Gatekeeper.
- **Lingkungan Linux lokal saat setup:** `node v26.15.1` terpasang; `pnpm` dan `cargo` belum terdeteksi di `PATH` pada shell saat pengecekan `2026-12-27`.

## 5. Riwayat Perubahan (History)

### `2026-12-27` — Web Mode via Docker (`apiark-server`) + GHCR Release
- **Kategori:** `feat` / `ci`
- **Ringkasan:** Menambahkan dukungan menjalankan OZ-Ark (ApiArk) di web melalui Docker dengan satu frontend React dan satu crate Rust (`default = ["desktop"]` vs `--no-default-features --features web` → binary `apiark-server`). Menambahkan `EventSink`, sentralisasi `storage::paths`, `AppContext`, dukungan OAuth callback `SharedRouter`, PathSandbox + hardening `read_full_response`, autentikasi single-password opsional (`APIARK_PASSWORD`), adapter frontend `src/lib/platform.ts` (`FolderPickerDialog`, `WebAuthGate`, SSE event bus, upload/download), `Dockerfile`, `docker-compose.yml`, job `rust-web` & `docker` di CI, serta publish GHCR di `release.yml`.
- **File:** `apps/desktop/src-tauri/{Cargo.toml,build.rs,src/events.rs,src/app_context.rs,src/server_main.rs,src/server/*,src/storage/paths.rs}`, `apps/desktop/src/{lib/platform.ts,lib/tauri-api.ts,lib/export-collection.ts,components/web/*,App.tsx}`, `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.github/workflows/{ci.yml,release.yml}`, `README.md`
- **Catatan / Risiko:** `libwebkit2gtk-4.1-dev` dan `docker` tidak terpasang pada host Linux ini, sehingga verifikasi build `desktop` (Tauri) dan `docker build` dijalankan di CI GitHub Actions. Instance Docker publik wajib memakai `APIARK_PASSWORD` + HTTPS/reverse proxy atau bind `127.0.0.1` untuk mencegah akses koleksi & SSRF.

### `2026-12-27` — Setup Memori & Aturan Agent
- **Kategori:** `docs` / `chore`
- **Ringkasan:** Memperbarui [AGENTS.md](AGENTS.md) (menghapus referensi usang `mss-api-ark` & path Windows absolut, menambah struktur monorepo, aturan `memory.md`, prinsip keamanan, serta perintah CI lintas platform) dan membuat [memory.md](memory.md) sebagai log konteks dan history project.
- **File:** `AGENTS.md`, `memory.md`

### Riwayat Git Sebelumnya (`2026-12-15` – `2026-12-19`)
| Tanggal | Commit | Ringkasan |
| --- | --- | --- |
| `2026-12-19` | `5f2da6e` | `docs(readme): remove screenshots section` |
| `2026-12-19` | `1ba249f` | `docs(readme): focus documentation on user-facing features` |
| `2026-12-18` | `2fdd039` | `ci(release): consolidate macOS runners, make release idempotent, and bump to v0.4.19` |
| `2026-12-18` | `ecf245e` | `fix(desktop): full-height scripts/tests, response error tabs, and macos release signing (v0.4.18)` |
| `2026-12-18` | `dfbe649` | `chore(desktop): bump version to v0.4.17 and ignore graphify-out` |
| `2026-12-18` | `cf00833` | `fix(desktop): make request body editor fill available vertical space` |
| `2026-12-18` | `4a06f8b` | `fix(macos): add macOS bundle signing, verification, and Homebrew cask fixes (v0.4.16)` |
| `2026-12-16` | `32510cb` | `docs(readme): translate GitHub documentation to English` |
| `2026-12-16` | `205f60f` | `docs(readme): add comprehensive interactive usage guide for GitHub` |
| `2026-12-16` | `f9d3185` | `feat(desktop): add Collection Runner button to Activity Bar and migrate UI specs to Stitch (v0.4.15)` |
| `2026-12-15` | `f6ae6d6` | `chore: initial codebase import and gitignore setup` |
| `2026-12-15` | `597beca` | `Initial commit` |

## 6. Template Entry Baru
Gunakan format berikut saat menambah history baru di bagian atas Bagian 5:

```markdown
### `YYYY-MM-DD` — <Judul singkat>
- **Kategori:** `feat` | `fix` | `refactor` | `docs` | `ci` | `chore`
- **Ringkasan:** <apa yang berubah dan alasannya>
- **File:** `<path utama>`
- **Catatan / Risiko:** <dampak, follow-up, atau hal yang belum diverifikasi>
```
