param(
  [switch]$SkipBuild,
  [string]$Version
)

$ErrorActionPreference = "Stop"
$appDir = Split-Path -Parent $PSScriptRoot
$manifest = Join-Path $appDir "Cargo.toml"
$manifestText = Get-Content -Raw -LiteralPath $manifest
if (-not $Version) {
  if ($manifestText -match '(?m)^version\s*=\s*"([^"]+)"') {
    $Version = $Matches[1]
  } else {
    throw "无法从 Cargo.toml 读取版本号"
  }
}

if (-not $SkipBuild) {
  $repoRoot = Split-Path -Parent (Split-Path -Parent $appDir)
  Push-Location $repoRoot
  try {
    & npm run build:desktop-ui
    if ($LASTEXITCODE -ne 0) {
      throw "npm run build:desktop-ui 失败，退出码 $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }

  Push-Location $appDir
  try {
    & cargo build --release --manifest-path $manifest
    if ($LASTEXITCODE -ne 0) {
      throw "cargo build --release 失败，退出码 $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }
}

$sourceExe = Join-Path $appDir "target\release\nasdaq100-desktop.exe"
if (-not (Test-Path -LiteralPath $sourceExe)) {
  throw "未找到已构建的桌面程序：$sourceExe"
}

$dist = Join-Path $appDir "dist"
New-Item -ItemType Directory -Force -Path $dist | Out-Null
Get-ChildItem -LiteralPath $dist -File -ErrorAction SilentlyContinue | Remove-Item -Force

$makensis = @(
  (Get-Command makensis.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -ErrorAction SilentlyContinue),
  (Join-Path ${env:ProgramFiles(x86)} "NSIS\makensis.exe"),
  (Join-Path $env:ProgramFiles "NSIS\makensis.exe")
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $makensis) {
  throw "未找到 makensis.exe，请先安装 NSIS"
}

$installerDir = Join-Path $appDir "installer"
Push-Location $installerDir
try {
  & $makensis "/DVERSION=$Version" "installer.nsi"
  if ($LASTEXITCODE -ne 0) {
    throw "makensis 失败，退出码 $LASTEXITCODE"
  }
} finally {
  Pop-Location
}

$installer = Join-Path $dist "Nasdaq100-Desktop-Setup-$Version.exe"
if (-not (Test-Path -LiteralPath $installer)) {
  throw "未生成安装包：$installer"
}

$hash = [Convert]::ToBase64String(
  ([System.Security.Cryptography.SHA512]::Create()).ComputeHash(
    [System.IO.File]::ReadAllBytes($installer)
  )
)
$size = (Get-Item -LiteralPath $installer).Length
$fileName = [System.IO.Path]::GetFileName($installer)
$releaseDate = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
$yaml = @"
version: $Version
path: v$Version/$fileName
files:
  - url: v$Version/$fileName
    sha512: $hash
    size: $size
releaseDate: '$releaseDate'
"@
$latestYml = Join-Path $dist "latest.yml"
[System.IO.File]::WriteAllText($latestYml, $yaml + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))

Write-Host "installer: $installer"
Write-Host "latest.yml: $latestYml"
