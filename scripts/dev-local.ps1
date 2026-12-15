<#
.SYNOPSIS
  Jalankan ApiArk untuk uji coba langsung dari source code:
  - Mode default: `tauri dev` (live hot-reload frontend + auto rebuild Rust saat file berubah).
  - Mode `-Apply`: build perubahan lalu langsung menimpa & membuka `%LOCALAPPDATA%\ApiArk\apiark.exe`.

.EXAMPLE
  # Mode live hot-reload (direkomendasikan saat ngoding & langsung coba di UI)
  .\scripts\dev-local.ps1

.EXAMPLE
  # Build cepat incremental (debug + custom-protocol) lalu langsung timpa & jalankan apiark.exe terpasang
  .\scripts\dev-local.ps1 -Apply

.EXAMPLE
  # Cek tsc + vitest + cargo test dulu, lalu build release dan timpa apiark.exe terpasang
  .\scripts\dev-local.ps1 -Apply -Release -Check
#>
param(
  [switch]$Apply,
  [switch]$Release,
  [switch]$Check
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$cargoTomlPath = Join-Path $repoRoot "apps\desktop\src-tauri\Cargo.toml"

function Find-PnpmCommand {
  $cmd = Get-Command pnpm -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }

  $fnmCandidates = Get-ChildItem -Path "$env:APPDATA\fnm\node-versions\*\installation\pnpm.cmd" -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending
  if ($fnmCandidates -and $fnmCandidates.Count -gt 0) {
    return $fnmCandidates[0].FullName
  }

  $localPnpm = Join-Path $env:LOCALAPPDATA "pnpm\pnpm.cmd"
  if (Test-Path $localPnpm) { return $localPnpm }

  throw "pnpm not found in PATH or fnm/localappdata."
}

$pnpmCmd = Find-PnpmCommand
$pnpmBinDir = Split-Path -Parent $pnpmCmd
if ($env:PATH -notlike "*$pnpmBinDir*") {
  $env:PATH = "$pnpmBinDir;$env:PATH"
}
$env:npm_config_verify_deps_before_run = "false"

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
  throw "cargo not found in PATH."
}

Push-Location $repoRoot
try {
  if ($Check) {
    Write-Host "Running TypeScript check..." -ForegroundColor Cyan
    & $pnpmCmd --filter @apiark/desktop exec tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "tsc --noEmit failed with exit code $LASTEXITCODE" }

    Write-Host "Running Vitest..." -ForegroundColor Cyan
    & $pnpmCmd --filter @apiark/desktop test
    if ($LASTEXITCODE -ne 0) { throw "vitest failed with exit code $LASTEXITCODE" }

    Write-Host "Running Cargo unit tests..." -ForegroundColor Cyan
    & cargo test --manifest-path $cargoTomlPath --lib
    if ($LASTEXITCODE -ne 0) { throw "cargo test failed with exit code $LASTEXITCODE" }
  }

  if (-not $Apply) {
    Write-Host "Starting Tauri dev mode (live hot-reload; data ~/.apiark tetap aman)..." -ForegroundColor Green
    & $pnpmCmd --filter @apiark/desktop tauri dev
    exit $LASTEXITCODE
  }

  Write-Host "Building frontend..." -ForegroundColor Cyan
  & $pnpmCmd --filter @apiark/desktop build
  if ($LASTEXITCODE -ne 0) { throw "frontend build failed with exit code $LASTEXITCODE" }

  $profileName = if ($Release) { "release" } else { "debug" }
  Write-Host "Building Rust binary ($profileName, custom-protocol)..." -ForegroundColor Cyan
  if ($Release) {
    & cargo build --release --features custom-protocol --manifest-path $cargoTomlPath
  }
  else {
    & cargo build --features custom-protocol --manifest-path $cargoTomlPath
  }
  if ($LASTEXITCODE -ne 0) { throw "cargo build failed with exit code $LASTEXITCODE" }

  $builtExe = Join-Path $repoRoot "apps\desktop\src-tauri\target\$profileName\apiark.exe"
  if (-not (Test-Path $builtExe)) {
    throw "Built binary not found at $builtExe"
  }

  $installDir = Join-Path $env:LOCALAPPDATA "ApiArk"
  $installedExe = Join-Path $installDir "apiark.exe"
  if (-not (Test-Path $installDir)) {
    New-Item -ItemType Directory -Force -Path $installDir | Out-Null
  }

  Write-Host "Updating installed binary at $installedExe..." -ForegroundColor Cyan
  Stop-Process -Name "apiark" -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500

  if (Test-Path $installedExe) {
    Copy-Item -LiteralPath $installedExe -Destination "$installedExe.bak" -Force
  }
  Copy-Item -LiteralPath $builtExe -Destination $installedExe -Force

  Write-Host "Launching updated ApiArk (user data in $env:USERPROFILE\.apiark preserved)..." -ForegroundColor Green
  Start-Process -FilePath $installedExe
}
finally {
  Pop-Location
}
