<div align="center">

<img src="apps/desktop/public/app-icon.png" alt="OZ-Ark (ApiArk) Logo" width="84" />

# OZ-Ark (ApiArk)

**Klien API Desktop Local-First & Git-Friendly Berbasis File YAML**

[![Version](https://img.shields.io/badge/version-v0.4.15-4f46e5?style=flat-square)](https://github.com/LuckyOz/oz-ark/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-2a2a2e?style=flat-square)](#instalasi--quick-start)
[![Stack](https://img.shields.io/badge/stack-Tauri%202%20%2B%20React%20%2B%20Rust-0f0f11?style=flat-square)](#development--build-dari-source)
[![Local-First](https://img.shields.io/badge/storage-100%25%20Local%20YAML-22c55e?style=flat-square)](docs/schema.md)
[![License](https://img.shields.io/badge/license-MIT-3b82f6?style=flat-square)](LICENSE)

[Galeri Tampilan](#-galeri-tampilan) • [Quick Start](#-instalasi--quick-start) • [Workbench Tour](#-panduan-antarmuka-workbench-tour) • [7 Protokol](#-panduan-7-protokol) • [Environments](#-collections-environments-variabel--git-workflow) • [Scripting & Tests](#-scripting-assertions--testing) • [Collection Runner](#-collection-runner) • [CLI & MCP](#-ekosistem-tambahan-cli-mcp-server-vs-code) • [Shortcuts](#-daftar-lengkap-keyboard-shortcuts)

</div>

---

**OZ-Ark (ApiArk)** adalah aplikasi klien API desktop untuk pengujian dan pengembangan endpoint **HTTP/REST**, **GraphQL**, **WebSocket**, **SSE**, **gRPC**, **MQTT**, dan **Socket.IO**. Seluruh koleksi, environment, dan skrip pengujian disimpan langsung sebagai folder berisi file YAML standar di disk tanpa login cloud wajib maupun telemetri tersembunyi.

> [!IMPORTANT]
> **Prinsip Local-First & No Lock-In:** Setiap koleksi adalah direktori biasa di komputer Anda. Anda dapat melakukan `git diff`, *code review*, *merge branch*, dan mengeksekusinya di CI/CD tanpa bergantung pada sinkronisasi server pihak ketiga.

---

## 📸 Galeri Tampilan

![HTTP Request & Response Workbench](docs/screenshots/rest-get.png)

<details>
<summary><b>Lihat preview protokol lainnya (GraphQL, WebSocket, SSE)</b></summary>

#### GraphQL Workbench & Schema Introspection
![GraphQL Workbench](docs/screenshots/graphql.png)

#### WebSocket Realtime Stream
![WebSocket Stream](docs/screenshots/websocket.png)

#### Server-Sent Events (SSE)
![SSE Stream](docs/screenshots/sse.png)

</details>

---

## 🧩 Arsitektur & Ekosistem

Satu format koleksi YAML di disk dapat dipakai bersama oleh aplikasi desktop, CLI untuk CI/CD, MCP Server untuk AI agent, serta ekstensi VS Code.

```mermaid
flowchart LR
    Repo["Folder Koleksi Lokal<br/>.apiark/ · environments/ · *.yaml"]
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

| Komponen | Lokasi Repo | Fungsi Utama |
|---|---|---|
| **Desktop App** | `apps/desktop` | GUI multi-protokol, runner, diff viewer, cookie jar, mock & backup lokal |
| **CLI** | `apps/cli` | Eksekusi koleksi di terminal/CI dengan output `cli`, `json`, `junit`, dan `html` |
| **MCP Server** | `apps/mcp-server` | Server MCP `stdio` untuk membaca, membuat, mengedit, dan mengirim request dari AI editor |
| **VS Code Extension** | `apps/vscode-extension` | Menjelajahi koleksi YAML dan menjalankan request langsung dari VS Code |

---

## 🚀 Instalasi & Quick Start

### 1. Mengunduh Binary Rilis
Unduh paket sesuai sistem operasi melalui halaman [GitHub Releases](https://github.com/LuckyOz/oz-ark/releases):

| Sistem Operasi | Pilihan Artefak |
|---|---|
| **Windows (x64)** | `ApiArk_<versi>_x64-setup.exe` (Installer NSIS) atau `ApiArk_<versi>_x64-portable.exe` (Portable tanpa instalasi) |
| **macOS** | `*_aarch64.dmg` (Apple Silicon) atau `*_x64.dmg` (Intel) |
| **Linux** | `.AppImage`, `.deb`, atau `.rpm` |

### 2. Onboarding Pertama Kali
Saat pertama kali membuka ApiArk, **Welcome Screen** menyediakan 3 jalur awal:
1. **Start from Scratch** — Membuat koleksi contoh dan membuka *guided tour* interaktif.
2. **Import Existing Collection** — Mengimpor koleksi dari Postman, Insomnia, Bruno, OpenAPI, Hoppscotch, atau HAR.
3. **Open Existing Folder** — Membuka direktori proyek yang sudah memiliki folder `.apiark/apiark.yaml`.

### 3. Mengirim Request Pertama dalam 4 Langkah
1. Klik tombol **`+ New`** di kanan atas Tab Bar (atau tekan <kbd>Ctrl</kbd>+<kbd>N</kbd> / <kbd>Cmd</kbd>+<kbd>N</kbd>).
2. Pilih metode HTTP (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`) lalu isi URL, misalnya `https://api.example.com/v1/users`.
3. Tambahkan **Params**, **Headers**, **Body**, atau **Auth** pada panel kiri/atas.
4. Klik **Send** atau tekan <kbd>Ctrl</kbd>+<kbd>Enter</kbd> (<kbd>Cmd</kbd>+<kbd>Enter</kbd>) — tombol akan berkedip hijau untuk status `< 400` atau merah bila terjadi error/status `>= 400`.

> [!TIP]
> Punya perintah `curl` dari terminal atau DevTools browser? Anda cukup menempel (`paste`) perintah `curl ...` langsung ke kolom URL HTTP — ApiArk akan otomatis mengonversinya menjadi request siap kirim.

---

## 🖥️ Panduan Antarmuka (Workbench Tour)

Antarmuka desktop ApiArk dibagi menjadi 4 zona kerja utama plus navigasi cepat:

```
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

### 1. Activity Bar (Panel Kiri `48px`)
Berisi tombol navigasi vertikal dari atas ke bawah:
- **Collections** *(biru)* — Membuka/menutup daftar koleksi & folder request.
- **Environments** *(hijau)* — Membuka pengelola environment dan editor variabel.
- **History** *(kuning/amber)* — Membuka riwayat request yang pernah dikirim beserta status & waktu relatif.
- **Collection Runner** *(ungu, ikon Play)* — Membuka dialog eksekusi batch untuk menjalankan seluruh request dalam satu koleksi.
- **Settings** *(bawah, ikon Gear / <kbd>Ctrl</kbd>+<kbd>,</kbd>)* — Membuka pengaturan tampilan, jaringan, dan backup state.

### 2. Side Panel (`400px` default, dapat di-resize & di-toggle)
- **Toolbar Koleksi:** tombol cepat `New` (buat koleksi), `Open` (buka folder), `Import`, `Export`, dan `cURL`.
- **Fuzzy Search:** menyaring nama folder maupun request secara instan.
- **Drag & Drop:** seret request ke dalam folder lain, atur ulang urutan di dalam folder (tersimpan di `_folder.yaml`), atau seret urutan koleksi teratas.
- **Context Menu (Klik Kanan):**
  - Pada **Koleksi**: `New Request`, `New Folder`, `Paste`, `Export Collection`, `Collection Defaults` (default auth, default env, pengaturan cookie), `Close Collection`, `Delete Collection`.
  - Pada **Folder / Request**: `Rename`, `Copy`, `Paste`, `Duplicate`, `Delete` (dipindahkan ke `~/.apiark/trash/`, bukan dihapus permanen), serta `Cookie Settings` (Cookie Jar per koleksi).

### 3. Main Workspace & Layout Toggle
- **Tab Bar:** mendukung *drag-and-drop* urutan tab, klik kanan (`Pin Tab`, `Duplicate Tab`, `Close Others`, `Close All`, `Move to New Window`), klik tengah untuk menutup tab, indikator titik ungu untuk perubahan yang belum disimpan, serta *preview mode* (judul miring saat single-click di sidebar; double-click atau edit untuk menjadikannya tab permanen).
- **3 Mode Panel Layout** (dapat diganti dari ikon Layout Toggle di Tab Bar atau Status Bar):
  1. **Stacked / Split-Body** *(default)*: Kiri atas untuk `RequestPanel`, kiri bawah untuk `ResponseBodyPanel`, dan kanan untuk metadata `ResponsePanel` (`Headers`, `Cookies`, `Tests`, `Timing`, `Console`, `Code`, `Saved`).
  2. **Side-by-Side**: Membagi 50/50 kiri (`RequestPanel`) dan kanan (`ResponsePanel`).
  3. **Tabbed**: Satu area penuh dengan tab pengalih `Request` dan `Response` (cocok untuk layar kecil).
  - *Tips:* seret garis pembatas antar panel untuk mengubah rasio, atau **double-click** pembatas untuk mengembalikannya ke `50% / 50%`.
- **Zen Mode (<kbd>Ctrl</kbd>+<kbd>.</kbd>):** menyembunyikan Activity Bar, Side Panel, Tab Bar, dan Status Bar agar fokus penuh pada editor. Tekan <kbd>Esc</kbd> untuk keluar.
- **Command Palette (<kbd>Ctrl</kbd>+<kbd>K</kbd>):** akses cepat untuk membuat tab protokol baru, berpindah tab/request/environment, membuka Runner/Import/Settings, atau mengaktifkan Zen Mode.

### 4. Status Bar (Bawah `36px`)
- **Environment Popover (`Globe`):** mengganti environment aktif tanpa berpindah panel sidebar, membuat environment cepat (`New Env`), menandai `DEFAULT` (ikon bintang), menghapus environment, atau klik **Edit Env** untuk langsung membuka editor variabel.
- **Status Koleksi, Layout Toggle & Versi Aplikasi.**

---

## 🔌 Panduan 7 Protokol

Klik tiap protokol di bawah ini untuk melihat detail fitur dan cara pakainya.

<details open>
<summary><b>1. HTTP / REST — Request Builder, 9 Metode Auth, Response Inspector & Diff</b></summary>

#### Request Panel (`Params`, `Headers`, `Body`, `Auth`, `Scripts`, `Tests`)
- **Params & Path Variables:** Parameter `:id` atau `:slug` pada URL otomatis terdeteksi di bagian **Path Variables** di atas tabel Query Params. Mendukung mode **Bulk Edit** untuk menempel banyak parameter sekaligus.
- **Headers:** Tabel key-value dengan checkbox enable/disable per baris dan dukungan variabel `{{...}}`.
- **Body Types:**
  - `None`
  - `JSON` (syntax-highlighted Monaco editor)
  - `XML`
  - `Raw`
  - `URL Encoded` (`application/x-www-form-urlencoded`)
  - `Form Data` (`multipart/form-data`, mendukung field teks & file upload)
  - `Binary` (pilih file langsung dari disk)
- **9 Metode Autentikasi:**
  1. `No Auth` (atau mewarisi dari Folder / Collection Defaults)
  2. `Bearer Token`
  3. `Basic Auth`
  4. `API Key` (`Header` atau `Query Param`)
  5. `OAuth 2.0` (`Authorization Code` + **PKCE**, `Client Credentials`, `Password`, dengan tombol `Get Token` & status token valid/expired)
  6. `Digest Auth`
  7. `AWS Signature v4` (`Access Key`, `Secret Key`, `Region`, `Service`, `Session Token`)
  8. `NTLM` (`Username`, `Password`, `Domain`)
  9. `JWT Bearer` (`Algorithm`, `Secret`, `Payload`, `Header Prefix`)

#### Response Panel & Perbandingan (Diff)
- **Ringkasan Status:** Kode status HTTP (`2xx` hijau, `3xx` kuning, `4xx/5xx` merah), waktu respons (`ms`), dan ukuran payload (`B`/`KB`/`MB`).
- **Tab `Body`:**
  - Format otomatis JSON/XML/HTML/Text, tombol **Copy**, **Save** (simpan ke file lokal; untuk response biner seperti PDF/XLSX/PNG otomatis tampil **Binary Response Card** lengkap dengan deteksi ekstensi MIME), **Save Response** (simpan snapshot ke dalam file `.yaml` request), **Save for Diff**, dan **Compare**.
  - **Response Diff Dialog:** membandingkan dua snapshot response (baik mode `Body` JSON terformat maupun `Headers`) secara baris demi baris (`+` hijau / `-` merah).
- **Tab `Headers` & `Cookies`:** tabel header response serta daftar cookie (`Name`, `Value`, `Domain`, `Path`).
- **Tab `Tests`:** hasil pass/fail dari `ark.test(...)` dan YAML declarative assertions.
- **Tab `Timing`:** visualisasi *waterfall* fase jaringan.
- **Tab `Console`:** output `console.log` / `warn` / `error` / `info` dari skrip pre-request dan post-response.
- **Tab `Code`:** generator kode siap salin untuk **cURL**, **JavaScript (`fetch`)**, dan **Python (`requests`)** dengan seluruh variabel `{{...}}` dan `:pathVar` sudah ter-resolusi.
- **Tab `Saved`:** mengelola snapshot response tersimpan pada request tersebut.

</details>

<details>
<summary><b>2. GraphQL — Query Editor, Variables, Introspection Schema & Subscriptions</b></summary>

1. Buat tab via **`+ New` → `GraphQL`** (badge ungu `GQL`).
2. Masukkan endpoint GraphQL (misalnya `https://api.example.com/graphql`).
3. Klik tombol **`Schema`** di URL bar untuk menjalankan *introspection query* dan menampilkan daftar tipe (`Query`, `Mutation`, `Subscription`, object types) langsung di workbench.
4. Gunakan 4 tab editor:
   - **Query:** Editor GraphQL + input opsional **Operation Name**.
   - **Variables:** Editor JSON untuk variabel query/mutation.
   - **Headers** & **Auth:** Mengatur header/autentikasi seperti request HTTP.
5. Jika operasi dimulai dengan `subscription ...`, ApiArk otomatis beralih ke kontrol **Subscribe / Unsubscribe** dengan log pesan realtime dan toggle `Auto-scroll`.

</details>

<details>
<summary><b>3. WebSocket — Koneksi Dua Arah & Message Composer</b></summary>

1. Buat tab via **`+ New` → `WebSocket`** (badge cyan `WS`).
2. Masukkan URL `ws://` atau `wss://` (misalnya `wss://echo.example.com/ws`), buka bagian collapsible **Headers** bila butuh header handshake, lalu klik **Connect**.
3. Indikator status berubah dari `disconnected` → `connecting` → `connected` (titik hijau), dan tombol berubah menjadi **Disconnect**.
4. Tulis pesan (teks atau JSON) pada area komposer lalu klik **Send**.
5. Log pesan menampilkan jumlah total, **Sent** (`↑` hijau), **Received** (`↓` biru), timestamp, dan ukuran payload per pesan dengan opsi **Auto-scroll** dan **Clear**.

</details>

<details>
<summary><b>4. SSE (Server-Sent Events) — Stream Listener & Event Filter</b></summary>

1. Buat tab via **`+ New` → `SSE`** (badge oranye `SSE`).
2. Isi URL endpoint SSE dan klik **Connect**.
3. Event yang masuk ditampilkan secara realtime lengkap dengan tipe event (`eventType`), data payload, dan timestamp.
4. Gunakan input **Filter** untuk menyaring stream berdasarkan nama tipe event tertentu.

</details>

<details>
<summary><b>5. gRPC — `.proto` Loader, Unary & Streaming Calls</b></summary>

1. Buat tab via **`+ New` → `gRPC`** (badge hijau `gRPC`).
2. Isi alamat server (contoh `localhost:50051`), lalu klik **Load `.proto`** untuk memilih file skema `.proto` dari disk.
3. Pilih **Service** dan cari/pilih **Method** yang otomatis dikelompokkan berdasarkan jenis panggilan:
   - `Unary`
   - `Server Streaming`
   - `Client Streaming`
   - `Bidirectional Streaming`
4. Atur **Metadata** (key-value header gRPC) dan isi payload **Request Message (JSON)**, lalu klik **Invoke** (atau kirim/tutup stream pada mode streaming).
5. Panel kanan menampilkan kode status gRPC, waktu eksekusi, JSON response, dan **Response Metadata**.

</details>

<details>
<summary><b>6. MQTT — Broker Connection, Subscribe & Publish QoS</b></summary>

1. Buat tab via **`+ New` → `MQTT`** (badge ungu `MQTT`).
2. Isi pengaturan koneksi broker (`Broker Host`, `Port` default `1883`, `Client ID`, dan opsional `Username` / `Password`), lalu klik **Connect**.
3. **Subscribe:** masukkan pola topik (misalnya `#` atau `orders/+`) dan pilih **QoS** (`0`, `1`, `2`).
4. **Publish:** masukkan topik tujuan, payload, pilih **QoS**, dan centang **Retain** bila diperlukan.
5. Gunakan **Topic Filter** dan **Auto-scroll** pada log untuk memantau pesan masuk/keluar secara realtime.

</details>

<details>
<summary><b>7. Socket.IO — Namespace, Event Emit & Listeners</b></summary>

1. Buat tab via **`+ New` → `Socket.IO`** (badge pink `SIO`).
2. Masukkan URL server (contoh `http://localhost:3000`), **Namespace** (default `/`), dan optional **Headers**, lalu klik **Connect**.
3. Bagian **Emit** memungkinkan Anda mengirim event bernama beserta argumen JSON.
4. Bagian **Listeners** menampilkan event masuk dan keluar lengkap dengan filter nama event serta counter `Sent` / `Received`.

</details>

---

## 📁 Collections, Environments, Variabel & Git Workflow

### Struktur Folder Koleksi di Disk
Setiap koleksi ApiArk mengikuti tata letak YAML standar berikut (spesifikasi lengkap ada di [docs/schema.md](docs/schema.md)):

```text
my-api-project/
├── .apiark/
│   ├── apiark.yaml           # Nama koleksi, versi skema, dan defaults (auth, cookies, defaultEnvironment)
│   ├── .env                  # Nilai variabel rahasia / secrets (otomatis di-gitignore)
│   ├── .gitignore
│   └── environments/
│       ├── staging.yaml      # Shared environment (aman di-commit ke Git)
│       └── local.yaml        # Personal/local override environment (ditandai badge LOCAL)
├── users/
│   ├── _folder.yaml          # Urutan anak folder & folder-level auth (opsional)
│   ├── list-users.yaml
│   └── create-user.yaml
└── health-check.yaml
```

### Manajemen Environment & Secrets
- **Shared vs Local (`LOCAL`):** Environment tim disimpan di `environments/*.yaml`, sedangkan environment personal (ditandai badge `LOCAL`) cocok untuk konfigurasi lokal developer.
- **Secret Variables:** Variabel yang ditandai sebagai *secret* pada Environment Editor nilainya disamarkan di UI dan disimpan terpisah di `.apiark/.env` agar tidak bocor ke repositori Git.
- **Default Environment:** Setiap koleksi dapat menentukan satu **Default Environment** (ikon bintang `DEFAULT`) sehingga otomatis terpilih saat koleksi dibuka.

### Prioritas Resolusi Variabel `{{nama}}`
Jika ada nama variabel yang sama, nilai diambil berdasarkan urutan prioritas berikut (yang lebih bawah menimpa yang di atas):
1. File `.env` di root direktori koleksi
2. Field `variables` pada file environment YAML aktif
3. Nilai secret di `.apiark/.env`
4. Mutasi runtime dari skrip (`ark.env.set("key", "value")`)

### Dynamic Variables (Dibuat Otomatis Saat Kirim)
Gunakan sintaks `{{$nama}}` di URL, header, query parameter, body, maupun auth:

| Variabel | Output yang Dihasilkan |
|---|---|
| `{{$uuid}}` | UUID v4 acak |
| `{{$timestamp}}` | Unix timestamp (detik) |
| `{{$timestampMs}}` | Unix timestamp (milidetik) |
| `{{$isoTimestamp}}` | Timestamp format ISO 8601 (`RFC 3339`) |
| `{{$randomInt}}` | Bilangan bulat acak `0`–`1000` |
| `{{$randomFloat}}` | Bilangan desimal acak `0`–`1` |
| `{{$randomString}}` | String alfanumerik acak 16 karakter |
| `{{$randomEmail}}` | Alamat email acak (`*@example.com`) |

### File Watcher & Git Conflict Handling
ApiArk memantau perubahan file `.yaml` di disk secara langsung. Jika file request berubah saat dibuka:
- **Changed externally:** Banner biru muncul dengan pilihan **Reload** atau **Keep Mine**.
- **Deleted externally:** Banner merah muncul dengan pilihan **Close** atau tutup notifikasi.
- **Git merge conflict (`<<<<<<<` / `=======` / `>>>>>>>`):** Banner kuning memperingatkan agar konflik diselesaikan di editor/Git terlebih dahulu lalu klik **Reload**.

---

## 🧪 Scripting, Assertions & Testing

### Alur Eksekusi Request

```mermaid
sequenceDiagram
    participant UI as ApiArk UI
    participant Vars as Variable Interpolator
    participant Pre as Pre-request Script (QuickJS)
    participant HTTP as Rust HTTP Engine
    participant Post as Post-response & Tests

    UI->>Vars: Interpolasi {{env}} & {{$dynamic}}
    Vars->>Pre: Jalankan preRequestScript (ark.request / ark.env)
    Pre->>HTTP: Inject Cookie Jar & Auth (Bearer/OAuth2/AWS/dll.)
    HTTP-->>Post: Response (status, headers, body, timeMs)
    Post->>Post: Evaluasi postResponseScript, YAML assert, dan tests
    Post-->>UI: Update Response Panel, Test Results, Console & Env
```

### Declarative YAML Assertions (`assert`)
Pada tab **Tests → Assertions (YAML)**, Anda dapat menulis aturan validasi tanpa kode JavaScript:

| Operator | Arti | Contoh YAML |
|---|---|---|
| *(nilai langsung)* | Sama persis | `status: 200` |
| `eq` / `neq` | Sama / Tidak sama | `body.role: { eq: "admin" }` |
| `gt` / `gte` / `lt` / `lte` | Perbandingan angka | `responseTime: { lt: 1500 }` |
| `in` | Termasuk dalam daftar | `status: { in: [200, 201] }` |
| `contains` | Mengandung substring | `body.message: { contains: "ok" }` |
| `matches` | Cocok dengan regex | `body.email: { matches: "^.+@.+$" }` |
| `type` | Cek tipe data | `body.id: { type: string }` |
| `exists` | Cek keberadaan field | `body.token: { exists: true }` |
| `length` | Panjang array / string | `body.items: { length: 10 }` |

<details>
<summary><b>Contoh Pre-request, Post-response, dan Test Script (ark.* & pm.* compatibility)</b></summary>

ApiArk menjalankan skrip di sandbox **QuickJS** dan mendukung API native `ark.*` sekaligus *compatibility shim* Postman `pm.*` (termasuk `CryptoJS`, `Buffer`, `console.log`, dan `pm.sendRequest`).

```javascript
// Pre-request Script: tambahkan header dinamis dan hash HMAC
const ts = Date.now().toString();
ark.env.set("reqTimestamp", ts);
ark.request.setHeader("X-Timestamp", ts);

const sig = CryptoJS.HmacSHA256(ts, ark.env.get("apiSecret") || "").toString();
ark.request.setHeader("X-Signature", sig);
```

```javascript
// Post-response Script: simpan token dari response JSON ke environment
const data = ark.response.json();
if (data && data.accessToken) {
  ark.env.set("authToken", data.accessToken);
  console.log("Token updated for next request");
}
```

```javascript
// Test Script (ark.test / pm.test)
ark.test("Status harus 200 OK", () => {
  ark.expect(ark.response.status).to.equal(200);
});

pm.test("Response JSON memiliki field id", () => {
  const json = pm.response.json();
  pm.expect(json).to.have.property("id");
});
```

</details>

---

## ▶️ Collection Runner

Gunakan **Collection Runner** untuk menjalankan seluruh request HTTP di dalam satu koleksi secara berurutan (mengikuti urutan pohon folder).

### Cara Membuka
- Klik ikon **`Play` (Collection Runner)** di **Activity Bar** (tepat di bawah ikon History), **atau**
- Tekan <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd>) → ketik **`Run Collection`** → tekan <kbd>Enter</kbd>.

### Kontrol Konfigurasi & Output

| Kontrol | Fungsi |
|---|---|
| **Collection** | Memilih koleksi terbuka yang akan dijalankan |
| **Environment** | Memilih environment variabel untuk sesi run (`None` atau salah satu environment koleksi) |
| **Delay (ms)** | Jeda waktu antar-request (`>= 0 ms`) untuk menghindari *rate limit* |
| **Iterations** | Jumlah pengulangan eksekusi seluruh koleksi (`>= 1`) |
| **Stop on error** | Menghentikan eksekusi pada iterasi berjalan jika ada error atau assertion/test yang gagal |
| **Run Collection** | Menjalankan batch secara berurutan dengan progress bar realtime dan tabel hasil live (`Name`, `Method`, `Status`, `Time`, `Tests`, `Asserts`) |
| **Export `JSON` / `JUnit`** | Setelah selesai, ringkasan (`Total`, `Passed`, `Failed`, `Time`) dapat diekspor sebagai `results.json` atau `results.xml` (JUnit XML) |

> [!NOTE]
> **Catatan Perilaku Runner Desktop:** Request dinyatakan `Passed` jika tidak ada error transport/script dan seluruh `tests` + `assert` lulus. Mutasi variabel dari `postResponseScript` maupun `tests` diteruskan ke request berikutnya dalam iterasi yang sama. Saat ini, `preRequestScript` dan opsi *data-driven* (`--data`) tersedia di **ApiArk CLI**, sedangkan Runner di UI desktop mengeksekusi request, `cookies`, `postResponseScript`, YAML `assert`, dan `tests`.

---

## 📦 Import, Export, Settings & Backup

### Format Import & Export yang Didukung

| Arah | Format yang Didukung |
|---|---|
| **Import Koleksi** | **Postman v2.1**, **Insomnia v4**, **Bruno** (folder `.bru`), **OpenAPI 3.x**, **Hoppscotch**, **HAR (HTTP Archive)**, **ApiArk Archive (`.apiark.zip`)** |
| **Import cURL** | **Bash** (`\`, `$'...'`), **Windows CMD** (`^`), **PowerShell** (`` ` ``), dan salinan DevTools browser — mendukung live preview sebelum import ke *New Tab* atau *Current Tab* |
| **Export Koleksi** | **Postman v2.1**, **ApiArk Archive (`.apiark.zip`)**, **OpenAPI 3.0**, **Insomnia v4**, **Bruno Folder** |

### Pengaturan (Settings — <kbd>Ctrl</kbd>+<kbd>,</kbd>)
- **Theme:** `System`, `Light`, `Dark` *(default)*, `Black` (OLED), dan `Dracula`.
- **Accent Color (8 Preset):** `Indigo`, `Blue`, `Emerald`, `Amber`, `Rose`, `Violet`, `Cyan`, `Orange`.
- **Panel Layout:** `Stacked`, `Side by Side`, `Tabbed`.
- **Network:** `SSL Verification`, `Follow Redirects`, dan `Request Timeout (ms)` (default `30000`).
- **Backup & Restore:** `Export App State (.zip)` dan `Import App State (.zip)` dengan opsi menyertakan riwayat request.

### Lokasi Penyimpanan Data Lokal (`~/.apiark/`)
- `settings.json` — preferensi tema, layout, dan jaringan.
- `state.json` — daftar tab terbuka dan posisi jendela.
- `data.db` — database SQLite untuk riwayat request.
- `cookies/` — Cookie Jar per koleksi (jika `persistCookies` diaktifkan).
- `trash/` — backup file request/folder yang dihapus dari aplikasi.
- `logs/` — log rotasi harian.

---

## ⌨️ Daftar Lengkap Keyboard Shortcuts

> Pengguna macOS menggunakan <kbd>Cmd</kbd> sebagai pengganti <kbd>Ctrl</kbd>.

| Aksi | Shortcut |
|---|---|
| Tab request baru | <kbd>Ctrl</kbd> + <kbd>N</kbd> |
| Jendela baru | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>N</kbd> |
| Tutup tab aktif | <kbd>Ctrl</kbd> + <kbd>W</kbd> |
| Simpan request | <kbd>Ctrl</kbd> + <kbd>S</kbd> |
| Kirim request | <kbd>Ctrl</kbd> + <kbd>Enter</kbd> |
| Buka Command Palette | <kbd>Ctrl</kbd> + <kbd>K</kbd> |
| Buka Import cURL | <kbd>Ctrl</kbd> + <kbd>I</kbd> |
| Buka Settings | <kbd>Ctrl</kbd> + <kbd>,</kbd> |
| Fokus ke URL Bar | <kbd>Ctrl</kbd> + <kbd>L</kbd> |
| Fokus ke Environment Selector | <kbd>Ctrl</kbd> + <kbd>E</kbd> |
| Tampilkan / sembunyikan Sidebar | <kbd>Ctrl</kbd> + <kbd>\</kbd> |
| Aktifkan / keluar Zen Mode | <kbd>Ctrl</kbd> + <kbd>.</kbd> *(atau <kbd>Esc</kbd> untuk keluar)* |
| Undo perubahan tab | <kbd>Ctrl</kbd> + <kbd>Z</kbd> |
| Redo perubahan tab | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd> |

---

## 🛠️ Ekosistem Tambahan (CLI, MCP Server, VS Code)

### 1. ApiArk CLI (`apps/cli`)
Dirancang untuk eksekusi headless di terminal maupun pipeline CI/CD (lihat juga [docs/ci-integration.md](docs/ci-integration.md)).

```bash
# Jalankan koleksi dengan environment dan delay
apiark run ./my-api-collection --env staging --delay 100 --iterations 1

# Data-driven testing dari CSV/JSON/YAML dan ekspor laporan JUnit XML
apiark run ./my-api-collection --env production --data ./users.csv --reporter junit --output results.xml

# Format laporan lain yang tersedia: cli (default), json, junit, html
apiark run ./my-api-collection --reporter html --output report.html

# Import & Export dari CLI
apiark import ./postman_collection.json --output ./my-api-collection
apiark export ./my-api-collection --format openapi --output ./openapi.json
```

<details>
<summary><b>Contoh Workflow GitHub Actions</b></summary>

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
Server **Model Context Protocol (MCP)** berbasis `stdio` JSON-RPC yang memungkinkan AI coding agent berinteraksi langsung dengan koleksi lokal Anda melalui 7 tools bawaan:

- `list_collections` — memindai direktori untuk menemukan koleksi ApiArk.
- `list_requests` — mendaftar seluruh request dalam satu koleksi.
- `read_request` — membaca isi file request `.yaml`.
- `create_request` — membuat request baru (lengkap dengan headers, params, body, `preRequestScript`, `postResponseScript`, dan `tests`).
- `update_request` — memperbarui request yang sudah ada.
- `send_request` — mengeksekusi HTTP request dan mengembalikan response.
- `list_environments` — melihat daftar environment pada koleksi.

### 3. VS Code Extension (`apps/vscode-extension`)
Aktif otomatis pada workspace yang memiliki `**/.apiark/apiark.yaml`. Menyediakan tree view **ApiArk Collections** di Explorer serta perintah:
- `ApiArk: Open Collection`
- `ApiArk: Send Request` (tersedia juga di context menu klik kanan file `.yaml`)
- `ApiArk: Run Collection Tests`
- `ApiArk: Open in Desktop App`

---

## 💻 Development & Build dari Source

### Prasyarat
- **Node.js** `>= 22.0.0`
- **pnpm** `>= 10.0.0`
- **Rust & Cargo** (stable toolchain untuk Tauri 2)

### Struktur Monorepo

```text
oz-ark/
├── apps/
│   ├── desktop/            # Tauri 2 + React + Vite + Tailwind CSS v4 + Rust backend
│   ├── cli/                # Binary CLI Rust + wrapper npm
│   ├── mcp-server/         # MCP stdio server (Rust)
│   └── vscode-extension/   # Ekstensi VS Code (TypeScript)
├── packages/               # Shared TypeScript packages & types (@apiark/types)
├── docs/                   # Skema YAML, panduan CI, screenshot, dan referensi Stitch
├── scripts/                # Skrip dev-local.ps1 dan release-local.ps1 (Windows)
├── DESIGN.md               # Spesifikasi token desain (@google/design.md)
└── LAUNCH_CHECKLIST.md
```

### Perintah Pengembangan (Windows PowerShell)

```powershell
# 1. Install dependencies
pnpm install

# 2. Jalankan desktop app dalam mode dev (live hot-reload)
.\scripts\dev-local.ps1

# 3. Build cepat & timpa binary lokal (%LOCALAPPDATA%\ApiArk\apiark.exe) untuk uji coba
.\scripts\dev-local.ps1 -Apply

# 4. Jalankan seluruh unit test & typecheck
pnpm --filter @apiark/desktop exec tsc --noEmit
pnpm --filter @apiark/desktop test -- --run
cargo test --manifest-path apps\desktop\src-tauri\Cargo.toml --lib

# 5. Build installer NSIS + portable .exe rilis ke .release\v<versi>\ (auto patch bump)
.\scripts\release-local.ps1 -DeployLocal
```

---

## 📚 Dokumentasi & Referensi Terkait

- [Collection & YAML Schema Reference](docs/schema.md)
- [CI/CD Integration Guide](docs/ci-integration.md)
- [Design System Specification (`DESIGN.md`)](DESIGN.md)
- [Stitch UI Migration Reference](docs/stitch-migration.md)
- [Security Policy](SECURITY.md) • [License (MIT)](LICENSE)
