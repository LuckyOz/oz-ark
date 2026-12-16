# Migrasi UI `oz-ark` (ApiArk v0.4.14) ke Google Stitch

Dokumen ini mencatat referensi resmi hasil migrasi sistem desain dan 10 layar utama antarmuka desktop **OZ-Ark (ApiArk v0.4.14)** ke Google Stitch untuk mempercepat perancangan fitur baru ke depannya dengan konsistensi visual penuh.

## Informasi Project & Design System Stitch

| Properti | Nilai |
|---|---|
| **Stitch Project Title** | `OZ-Ark (ApiArk) — Desktop API Client` |
| **Stitch Project ID** | `18072657706521642115` |
| **URL Project Stitch** | https://stitch.withgoogle.com/projects/18072657706521642115 |
| **Design System Asset ID** | `assets/b1ec4c424f9e448e831c23806d02a846` (`API Development Workbench`) |
| **Sumber Spesifikasi Token** | [`DESIGN.md`](../DESIGN.md) (`screenId: 13727458904016908968`, tervalidasi `designmd lint` 0 error / 0 warning) |
| **Token Aplikasi Sumber** | `apps/desktop/src/styles/global.css`, `apps/desktop/src/styles/tokens.ts` |

---

## Pemetaan 10 Layar Stitch & Komponen Sumber

| No | Judul Layar di Stitch | Screen ID | Komponen Sumber di `apps/desktop/src/` |
|---|---|---|---|
| 01 | HTTP Workbench — Stacked Split-Body | `663464ee09614d1faa800e76b73bd453` | `App.tsx`, `layout/activity-bar.tsx`, `layout/side-panel.tsx`, `collection/collection-tree.tsx`, `tabs/tab-bar.tsx`, `layout/breadcrumb.tsx`, `request/url-bar.tsx`, `request/request-panel.tsx`, `response/response-panel.tsx`, `layout/status-bar.tsx` |
| 02 | Environments Manager — Side-by-Side HTTP Layout | `3d9824975b6b49d5aa0758ce7772cbe8` | `layout/side-panel.tsx` (`EnvironmentsPanel` + `EnvironmentEditor`), `environment/environment-selector.tsx`, `layout/status-bar.tsx` (`StatusBarEnvMenu`), `request/request-panel.tsx` (Auth), `response/timing-panel.tsx` |
| 03 | History Sidebar & Command Palette (Ctrl+K) | `f4eeecba6bbe473e892e36d16ed5c3c5` | `history/history-panel.tsx`, `command-palette/command-palette.tsx` |
| 04 | GraphQL Workbench & Schema Explorer | `4d59272263424688bf159d215ddb9c4a` | `graphql/graphql-view.tsx`, `request/url-bar.tsx`, `response/response-panel.tsx` |
| 05 | WebSocket & Realtime Stream Workbench | `a7ee8459a5d540d193df7d3825f90c9a` | `websocket/websocket-view.tsx`, `sse/sse-view.tsx`, `mqtt/mqtt-view.tsx`, `socketio/socketio-view.tsx` |
| 06 | gRPC Client Workbench | `1eaea31a1392447f97b9b11b5e62897a` | `grpc/grpc-view.tsx`, `request/key-value-editor.tsx` |
| 07 | Collection Runner Modal | `75d9e453cf1b4f3d86acaff4c1426c94` | `runner/collection-runner-dialog.tsx`, `runner/run-results-table.tsx` |
| 08 | Settings & Appearance Modal | `332711e385904b55944feb5a72d37c41` | `settings/settings-dialog.tsx`, `layout/layout-toggle.tsx` |
| 09 | Import cURL & Collection Modal | `1e2c7ba2b3914e4a84e8db23c08bd82c` | `request/curl-import-dialog.tsx`, `import/import-dialog.tsx` |
| 10 | Welcome Onboarding & Empty Workspace State | `d500da01b1d44fe3bc289ddc7c397204` | `onboarding/welcome-screen.tsx`, `App.tsx` (`EmptyState`) |

---

## Workflow Penambahan Fitur Baru di Stitch

1. **Generate layar fitur baru dengan Design System aktif:**
   Panggil Stitch MCP `generate_screen_from_text` menggunakan:
   - `projectId`: `"18072657706521642115"`
   - `deviceType`: `"DESKTOP"`
   - `designSystem`: `"assets/b1ec4c424f9e448e831c23806d02a846"`
   > **Catatan teknis:** Jalankan `generate_screen_from_text` secara sekuensial (satu per satu) atau panggil `update_project` (`updateMask: ["screen_instances"]`) setelahnya untuk mencegah race condition pada array `screenInstances` di canvas Stitch.

2. **Iterasi layar yang sudah ada:**
   Gunakan `edit_screens` dengan `projectId: "18072657706521642115"` dan `selectedScreenIds: ["<screenId>"]` untuk memodifikasi layar eksisting (misalnya menambah panel baru di `HTTP Workbench`).

3. **Sinkronisasi perubahan token desain:**
   Jika ada perubahan warna, tipografi, atau spacing di `apps/desktop/src/styles/global.css` atau `tokens.ts`, perbarui `DESIGN.md`, validasi dengan `npx -y -p @google/design.md designmd lint DESIGN.md`, lalu unggah ulang atau perbarui lewat `update_design_system`.

4. **Implementasi ke kode React/Tauri:**
   Unduh HTML/screenshot referensi dari Stitch bila perlu (`get_screen` / `download_file`), lalu implementasikan komponen di `apps/desktop/src/components/` dengan tetap menggunakan CSS custom properties `--color-*` dari `global.css` / `tokens.ts`.
