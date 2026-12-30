param(
  [string]$ElectronVersion = '44.11.5',
  [string]$TargetDir = '',
  [string]$ZipPath = ''
)

$ErrorActionPreference = 'Stop'
$sourceDir = Join-Path $PSScriptRoot 'electron'
foreach ($name in 'main.js', 'preload.js', 'package.json') {
  if (-not (Test-Path -LiteralPath (Join-Path $sourceDir $name))) {
    throw "Missing helper source: $name"
  }
}

if (-not $TargetDir) {
  $TargetDir = Join-Path $env:LOCALAPPDATA 'Programs\PinkWhalePet'
}
$TargetDir = [System.IO.Path]::GetFullPath($TargetDir)
$exePath = Join-Path $TargetDir 'PinkWhalePet.exe'

if (-not (Test-Path -LiteralPath $exePath)) {
  if (-not $ZipPath) {
    $ZipPath = Join-Path $env:TEMP "pink-whale-electron\electron-v$ElectronVersion-win32-x64.zip"
  }
  if (-not (Test-Path -LiteralPath $ZipPath)) {
    $cacheDir = Split-Path -Parent $ZipPath
    New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
    $url = "https://github.com/electron/electron/releases/download/v$ElectronVersion/electron-v$ElectronVersion-win32-x64.zip"
    Write-Host "Downloading Electron $ElectronVersion to $ZipPath ..."
    Invoke-WebRequest -Uri $url -OutFile $ZipPath -UseBasicParsing
  }

  $staging = Join-Path (Split-Path -Parent $ZipPath) 'extract'
  if (Test-Path -LiteralPath $staging) {
    Remove-Item -LiteralPath $staging -Recurse -Force
  }
  Write-Host "Extracting Electron runtime ..."
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::ExtractToDirectory($ZipPath, $staging)

  if (Test-Path -LiteralPath $TargetDir) {
    # Only the dedicated PinkWhalePet install directory is replaced here.
    Remove-Item -LiteralPath $TargetDir -Recurse -Force
  }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $TargetDir) | Out-Null
  Move-Item -LiteralPath $staging -Destination $TargetDir
  $electronExe = Join-Path $TargetDir 'electron.exe'
  if (-not (Test-Path -LiteralPath $electronExe)) {
    throw "Electron archive did not contain electron.exe"
  }
  Move-Item -LiteralPath $electronExe -Destination $exePath
}

$appDir = Join-Path $TargetDir 'resources\app'
New-Item -ItemType Directory -Force -Path $appDir | Out-Null
foreach ($name in 'main.js', 'preload.js', 'package.json') {
  Copy-Item -LiteralPath (Join-Path $sourceDir $name) -Destination (Join-Path $appDir $name) -Force
}
Set-Content -LiteralPath (Join-Path $appDir 'VERSION') -Value "Electron $ElectronVersion" -Encoding ascii

Write-Host "Pink Whale Pet Windows helper installed:"
Write-Host "  $exePath"
