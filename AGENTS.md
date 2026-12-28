---
description: Aturan kerja project oz-ark / ApiArk (memory.md, graphify tracing, arsitektur, pengujian, dan rilis)
---

# Aturan Project `oz-ark` (ApiArk)

OZ-Ark (ApiArk) adalah aplikasi desktop API client bergaya Postman yang **local-first / offline-first** berbasis Tauri v2 + React/TypeScript + Rust dengan penyimpanan collection YAML lokal dan dukungan multi-protokol (`HTTP/REST`, `GraphQL`, `WebSocket`, `SSE`, `gRPC`, `MQTT`, `Socket.IO`).

## 1. Struktur Monorepo
- `apps/desktop/` — Aplikasi desktop utama (`@apiark/desktop`: React 19, TypeScript, Vite, Tailwind v4, Zustand, Monaco, Tauri v2 + Rust di `src-tauri/`).
- `apps/cli/` — Companion CLI (`apiark-cli`, binary `apiark`) untuk menjalankan collection di terminal/CI.
- `apps/mcp-server/` — Companion MCP server (`apiark-mcp`) untuk integrasi asisten AI ke collection lokal.
- `apps/vscode-extension/` — Ekstensi VS Code (`apiark-vscode`) yang aktif saat menemukan `**/.apiark/apiark.yaml`.
- `packages/types/` — Kontrak tipe bersama (`@apiark/types`).
- `packages/importer/` — Utilitas importer/exporter bersama (`@apiark/importer`).
- `docs/` — Dokumentasi skema YAML ([schema.md](docs/schema.md)), CI, privasi, migrasi UI, dan benchmark.
- `scripts/` — Script dev/release lokal Windows (`dev-local.ps1`, `release-local.ps1`) dan benchmark (`benchmark-apiark.sh`).

## 2. Pengelolaan History & Konteks (`memory.md`)
- Baca [memory.md](memory.md) di awal sesi saat menangani fitur, refactor, debugging lintas modul, atau rilis agar konteks dan keputusan sebelumnya tidak hilang.
- Perbarui [memory.md](memory.md) setelah menyelesaikan perubahan yang berarti: fitur baru, bugfix penting, keputusan arsitektur, perubahan skema/CI/rilis, atau penemuan technical debt baru.
- Catat entry secara ringkas (tanggal, kategori, ringkasan, file utama, catatan/risiko) mengikuti template di bagian bawah `memory.md`.
- **Dilarang** menyimpan secret, token, kredensial, URL internal privat, atau data nyata di `memory.md` maupun `AGENTS.md`.

## 3. Tracing Kode Menggunakan `graphify`
- Sebelum membaca banyak file atau melakukan grep menyeluruh saat menelusuri arsitektur, dependensi antar modul, alur panggilan, atau lokasi simbol, aktifkan skill `graphify` dan periksa [graphify-out/GRAPH_REPORT.md](graphify-out/GRAPH_REPORT.md) serta [graphify-out/graph.json](graphify-out/graph.json) terlebih dahulu (jika tersedia di mesin lokal; folder `graphify-out/` masuk `.gitignore`).
- Jika ada perubahan struktural besar (penambahan, pemindahan, atau penghapusan modul/file), perbarui output `graphify-out/` agar graph tetap akurat.

## 4. Prinsip Arsitektur & Keamanan
- **Local-first & offline-first:** semua collection, environment, dan script disimpan lokal sebagai YAML biasa (`.apiark/apiark.yaml`, `_folder.yaml`, `*.yaml`). Jangan menambahkan telemetri, cloud sync wajib, endpoint eksternal yang tidak diminta, atau data internal nyata di kode/unit test.
- **Keamanan (mengacu [SECURITY.md](SECURITY.md)):**
  - Pertahankan redaksi secret (`[REDACTED]`) pada riwayat request.
  - Gunakan penulisan file atomik (tulis ke file temp lalu rename) untuk mencegah korup.
  - Jangan melemahkan CSP frontend di `apps/desktop/src-tauri/tauri.conf.json` (tanpa `eval()` / remote script) maupun capability Tauri v2.
- **Konsistensi kode:** gunakan ulang tipe dari `packages/types` dan pola store/command yang sudah ada. Pertahankan kompatibilitas script `ark.*` dan `pm.*` jika menyentuh runtime scripting.

## 5. Pengujian & Iterasi Cepat
Jalankan pengecekan yang relevan dengan bagian yang diubah (sesuai [.github/workflows/ci.yml](.github/workflows/ci.yml)):

- **Frontend / Desktop:**
  - `pnpm lint`
  - `pnpm -C apps/desktop exec tsc --noEmit`
  - `pnpm -C apps/desktop test`
- **Rust (Desktop & CLI):**
  - `cargo fmt -- --check`, `cargo clippy -- -W warnings`, `cargo test` di `apps/desktop/src-tauri`
  - `cargo fmt -- --check`, `cargo clippy -- -W warnings`, `cargo test` di `apps/cli`
- **Iterasi cepat di Windows:**
  - `.\scripts\dev-local.ps1` untuk `tauri dev` (live hot-reload).
  - `.\scripts\dev-local.ps1 -Apply` untuk build incremental (`debug` + `--features custom-protocol`) dan update `%LOCALAPPDATA%\ApiArk\apiark.exe` (backup `.bak` otomatis, data `%USERPROFILE%\.apiark` tetap aman). Tambahkan `-Check` untuk menjalankan `tsc`, `vitest`, dan `cargo test --lib` sebelum apply.
  - Jangan menjalankan full NSIS release build selama masih dalam tahap uji coba iteratif.

## 6. Rilis & Versioning
- Versi desktop aktif disimpan sinkron di `apps/desktop/src-tauri/tauri.conf.json` dan `apps/desktop/src-tauri/Cargo.toml` (saat ini `0.4.19`).
- **Windows lokal:** setelah lulus `tsc --noEmit`, `vitest`, dan `cargo test --lib`, jalankan `.\scripts\release-local.ps1` (default `-Bump patch`; opsi `-Bump minor` / `-Bump major`, `-DeployLocal` untuk memperbarui `apiark.exe` terpasang). Output installer NSIS, portable `.exe`, dan `.sha256` masuk ke `.release\v<versi>\`.
- **Lintas platform (CI):** workflow rilis dikelola di `.github/workflows/release.yml` (Windows, macOS, Linux).

## 7. Konvensi Commit & Perubahan
- Gunakan format Conventional Commits mengikuti riwayat git (misalnya `feat(desktop): ...`, `fix(macos): ...`, `docs(readme): ...`, `ci(release): ...`, `chore(desktop): ...`).
- Jaga perubahan tetap fokus pada scope tugas; jangan mengubah file yang tidak terkait atau menghapus perilaku existing tanpa alasan jelas.
- **Pembersihan lokal pasca commit & push:** Setelah semua perubahan selesai di-commit dan di-push ke remote, bersihkan artefak build dan cache lokal (`apps/desktop/src-tauri/target`, `apps/cli/target`, `apps/mcp-server/target`, `apps/desktop/dist`, `node_modules`, `apps/*/node_modules`, `packages/*/node_modules`) agar ukuran direktori lokal tetap ramping (pertahankan `.git` dan `graphify-out/`).
