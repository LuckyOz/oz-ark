---
description: Aturan kerja project mss-api-ark (graphify tracing, dev-local testing, auto-version release .exe)
---

# Aturan Project `mss-api-ark`

## 1. Tracing Code Wajib Menggunakan `graphify`
- Sebelum membaca banyak file atau melakukan grep menyeluruh saat menelusuri arsitektur, dependensi antar modul, alur panggilan, atau lokasi simbol, aktifkan skill `graphify` dan periksa [GRAPH_REPORT.md](file:///c:/Users/it14/Code/mss-api-ark/graphify-out/GRAPH_REPORT.md) serta [graph.json](file:///c:/Users/it14/Code/mss-api-ark/graphify-out/graph.json) terlebih dahulu.
- Jika ada perubahan struktural besar (penambahan, pemindahan, atau penghapusan modul/file), perbarui output `graphify-out/` agar graph tetap akurat.

## 2. Uji Coba Perubahan Memakai Script Tercepat
- Untuk iterasi cepat saat mengubah kode frontend (React/TS/CSS) maupun Rust, jalankan `.\scripts\dev-local.ps1` (`tauri dev` dengan live hot-reload).
- Untuk langsung menguji perubahan pada binary terpasang `%LOCALAPPDATA%\ApiArk\apiark.exe`, jalankan `.\scripts\dev-local.ps1 -Apply` (build incremental `debug` + `--features custom-protocol`, backup `.bak` otomatis, data `%USERPROFILE%\.apiark` tetap aman). Tambahkan `-Check` bila perlu validasi `tsc`, `vitest`, dan `cargo test --lib` sebelum apply.
- Jangan menjalankan full NSIS release build selama masih dalam tahap uji coba iteratif.

## 3. Build `.exe` Rilis Otomatis Setelah Perubahan Oke
- Setelah perubahan terverifikasi oke (lulus `tsc --noEmit`, `vitest`, dan `cargo test --lib`), jalankan `.\scripts\release-local.ps1` (default `-Bump patch`; gunakan `-Bump minor` / `-Bump major` bila diperlukan, atau tambahkan `-DeployLocal` untuk sekaligus memperbarui `apiark.exe` terpasang).
- Script akan men-generate versi semver baru secara otomatis dari versi aktif di `apps/desktop/src-tauri/tauri.conf.json` dan `apps/desktop/src-tauri/Cargo.toml` (serta melompati folder `.release\v*` yang sudah ada), lalu menghasilkan installer NSIS (`*-setup.exe`), binary portable (`*-portable.exe`), dan file `.sha256` di `.release\v<versi>\`.
- Pertahankan prinsip lokal/offline-first: jangan menambahkan telemetri, endpoint eksternal yang tidak diminta, maupun data internal nyata di dalam kode atau unit test.
