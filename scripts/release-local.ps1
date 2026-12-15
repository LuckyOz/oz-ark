<#
.SYNOPSIS
  Build local Windows .exe artifacts for ApiArk into .release\v<version>\ and optionally update the installed app.

.EXAMPLE
  # Auto-generate next patch version (e.g. 0.4.6 -> 0.4.7), build NSIS + portable into .release\v0.4.7\
  .\scripts\release-local.ps1

.EXAMPLE
  # Auto-generate next minor version (e.g. 0.4.6 -> 0.5.0) and also update installed apiark.exe
  .\scripts\release-local.ps1 -Bump minor -DeployLocal

.EXAMPLE
  # Keep current version (no bump) or specify explicit version
  .\scripts\release-local.ps1 -Bump none
  .\scripts\release-local.ps1 -Version 0.4.7

.EXAMPLE
  # Fast build (portable exe only) and update installed %LOCALAPPDATA%\ApiArk\apiark.exe
  .\scripts\release-local.ps1 -Quick -DeployLocal -Bump none
#>
param(
  [string]$Version = "",
  [ValidateSet("patch", "minor", "major", "none")]
  [string]$Bump = "patch",
  [switch]$Quick,
  [switch]$DeployLocal
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$tauriConfPath = Join-Path $repoRoot "apps\desktop\src-tauri\tauri.conf.json"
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

function Update-VersionFiles([string]$NewVersion) {
  if ($NewVersion -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z\.-]+)?$') {
    throw "Invalid semver format '$NewVersion'. Expected e.g. 0.4.7 or 0.4.7-beta.1"
  }

  $confRaw = Get-Content -Path $tauriConfPath -Raw -Encoding UTF8
  $confUpdated = [regex]::Replace(
    $confRaw,
    '("version"\s*:\s*")([^"]+)(")',
    { param($m) $m.Groups[1].Value + $NewVersion + $m.Groups[3].Value },
    1
  )
  [System.IO.File]::WriteAllText($tauriConfPath, $confUpdated, (New-Object System.Text.UTF8Encoding($false)))

  $cargoRaw = Get-Content -Path $cargoTomlPath -Raw -Encoding UTF8
  $cargoUpdated = [regex]::Replace(
    $cargoRaw,
    '(?m)^(version\s*=\s*")([^"]+)(")',
    { param($m) $m.Groups[1].Value + $NewVersion + $m.Groups[3].Value },
    1
  )
  [System.IO.File]::WriteAllText($cargoTomlPath, $cargoUpdated, (New-Object System.Text.UTF8Encoding($false)))
}

function Get-ConfiguredVersion {
  $conf = Get-Content -Path $tauriConfPath -Raw -Encoding UTF8 | ConvertFrom-Json
  return [string]$conf.version
}

function Get-NextVersion([string]$CurrentVersion, [string]$BumpType, [string]$ReleaseRoot) {
  if ($CurrentVersion -notmatch '^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z\.-]+)?$') {
    throw "Cannot auto-bump non-semver version '$CurrentVersion'."
  }
  $major = [int]$Matches[1]
  $minor = [int]$Matches[2]
  $patch = [int]$Matches[3]

  switch ($BumpType) {
    "major" { $major++; $minor = 0; $patch = 0 }
    "minor" { $minor++; $patch = 0 }
    "patch" { $patch++ }
    default { return $CurrentVersion }
  }

  $candidate = "$major.$minor.$patch"
  while (Test-Path (Join-Path $ReleaseRoot "v$candidate")) {
    $patch++
    $candidate = "$major.$minor.$patch"
  }
  return $candidate
}

function Write-Sha256File([string]$FilePath) {
  $hash = (Get-FileHash -LiteralPath $FilePath -Algorithm SHA256).Hash.ToLowerInvariant()
  $leaf = Split-Path -Leaf $FilePath
  $shaFile = "$FilePath.sha256"
  [System.IO.File]::WriteAllText($shaFile, "$hash  $leaf`n", (New-Object System.Text.UTF8Encoding($false)))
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

$releaseRoot = Join-Path $repoRoot ".release"

if (-not [string]::IsNullOrWhiteSpace($Version)) {
  $cleanVer = $Version.Trim().TrimStart('v', 'V')
  Write-Host "Updating version to $cleanVer..." -ForegroundColor Cyan
  Update-VersionFiles -NewVersion $cleanVer
}
elseif ($Bump -ne "none") {
  $currentVer = Get-ConfiguredVersion
  $nextVer = Get-NextVersion -CurrentVersion $currentVer -BumpType $Bump -ReleaseRoot $releaseRoot
  Write-Host "Auto-generated version: $currentVer -> $nextVer ($Bump bump)" -ForegroundColor Cyan
  Update-VersionFiles -NewVersion $nextVer
}

$releaseVersion = Get-ConfiguredVersion
$tagName = "v$releaseVersion"
$outDir = Join-Path $releaseRoot $tagName
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Push-Location $repoRoot
try {
  if ($Quick) {
    Write-Host "Building frontend and release binary (quick mode)..." -ForegroundColor Cyan
    & $pnpmCmd --filter @apiark/desktop build
    if ($LASTEXITCODE -ne 0) { throw "frontend build failed with exit code $LASTEXITCODE" }

    & cargo build --release --features custom-protocol --manifest-path $cargoTomlPath
    if ($LASTEXITCODE -ne 0) { throw "cargo build --release failed with exit code $LASTEXITCODE" }
  }
  else {
    Write-Host "Building desktop app and NSIS installer for $tagName..." -ForegroundColor Cyan
    & $pnpmCmd --filter @apiark/desktop tauri build --bundles nsis
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed with exit code $LASTEXITCODE" }
  }
}
finally {
  Pop-Location
}

$portableSource = Join-Path $repoRoot "apps\desktop\src-tauri\target\release\apiark.exe"
if (-not (Test-Path $portableSource)) {
  throw "Release binary not found at $portableSource"
}

$portableDest = Join-Path $outDir "ApiArk_${releaseVersion}_x64-portable.exe"
Copy-Item -LiteralPath $portableSource -Destination $portableDest -Force
Write-Sha256File -FilePath $portableDest

if (-not $Quick) {
  $nsisDir = Join-Path $repoRoot "apps\desktop\src-tauri\target\release\bundle\nsis"
  $setupSource = Get-ChildItem -Path $nsisDir -Filter "*-setup.exe" -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
  if (-not $setupSource) {
    throw "NSIS installer (*-setup.exe) not found under $nsisDir"
  }

  $setupDest = Join-Path $outDir "ApiArk_${releaseVersion}_x64-setup.exe"
  Copy-Item -LiteralPath $setupSource.FullName -Destination $setupDest -Force
  Write-Sha256File -FilePath $setupDest
}

if ($DeployLocal) {
  $installDir = Join-Path $env:LOCALAPPDATA "ApiArk"
  $installedExe = Join-Path $installDir "apiark.exe"
  if (-not (Test-Path $installDir)) {
    New-Item -ItemType Directory -Force -Path $installDir | Out-Null
  }

  Write-Host "Stopping running ApiArk process (if any)..." -ForegroundColor Cyan
  Stop-Process -Name "apiark" -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500

  if (Test-Path $installedExe) {
    Copy-Item -LiteralPath $installedExe -Destination "$installedExe.bak" -Force
  }
  Copy-Item -LiteralPath $portableDest -Destination $installedExe -Force
  Write-Host "Updated installed binary at $installedExe (user data in $env:USERPROFILE\.apiark preserved)." -ForegroundColor Green
}

Write-Host ""
Write-Host "Release artifacts ready in ${outDir}:" -ForegroundColor Green
Get-ChildItem -Path $outDir | Sort-Object Name | ForEach-Object {
  $mb = [math]::Round($_.Length / 1MB, 2)
  Write-Host ("  - {0} ({1} MB)" -f $_.Name, $mb)
}
