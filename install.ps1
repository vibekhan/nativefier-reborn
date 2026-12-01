# Nativefier Reborn - Windows One-Line Installer
# Usage: irm https://apps.cloudbox.pk/builder/ | iex

$ErrorActionPreference = 'Stop'

function Write-Step {
    param([string]$Message)
    Write-Host "`n==> $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "    $Message" -ForegroundColor Green
}

function Write-Warn {
    param([string]$Message)
    Write-Host "    $Message" -ForegroundColor Yellow
}

function Write-Err {
    param([string]$Message)
    Write-Host "ERROR: $Message" -ForegroundColor Red
}

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch {
    # Ignore on newer PowerShell/.NET where TLS 1.2/1.3 is default
}

$RepoOwner   = 'vibekhan'
$RepoName    = 'nativefier-reborn'
$Branch      = 'main'
$ZipUrl      = "https://github.com/$RepoOwner/$RepoName/archive/refs/heads/$Branch.zip"
$InstallDir  = Join-Path $env:LOCALAPPDATA 'nativefier-reborn'
$TempRoot    = Join-Path $env:TEMP ("nativefier-reborn-install-" + [Guid]::NewGuid().ToString('N'))
$ZipFile     = Join-Path $TempRoot 'nativefier-reborn.zip'
$ExtractRoot = Join-Path $TempRoot 'extracted'

Write-Host "=============================================" -ForegroundColor Magenta
Write-Host "   Nativefier Reborn Installer (Electron 45) " -ForegroundColor Magenta
Write-Host "=============================================" -ForegroundColor Magenta

# 1. Verify Node.js >= 22.12.0 and npm
Write-Step "Checking Node.js and npm..."
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$npmCmd  = Get-Command npm  -ErrorAction SilentlyContinue

if (-not $nodeCmd -or -not $npmCmd) {
    Write-Err "Node.js (v22.12.0 or newer) and npm are required."
    Write-Host "Download and install Node.js LTS from: https://nodejs.org/" -ForegroundColor Yellow
    return
}

$nodeVersionRaw = (& node -v).Trim()
$nodeVersion = [Version]($nodeVersionRaw.TrimStart('v'))
$minNodeVersion = [Version]'22.12.0'

if ($nodeVersion -lt $minNodeVersion) {
    Write-Err "Node.js $nodeVersionRaw found, but Nativefier Reborn requires Node.js >= v$minNodeVersion."
    Write-Host "Please update Node.js from: https://nodejs.org/" -ForegroundColor Yellow
    return
}

$npmVersionRaw = (& npm -v).Trim()
Write-Ok "Node.js $nodeVersionRaw and npm $npmVersionRaw detected."

# 2. Remove any previous global nativefier installation
Write-Step "Removing any previous global Nativefier installation..."
$prevErrorPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
& npm uninstall -g nativefier 2>$null | Out-Null
$ErrorActionPreference = $prevErrorPref
Write-Ok "Cleanup complete."

# 3. Download latest source archive from GitHub (no Git required)
Write-Step "Downloading latest Nativefier Reborn from GitHub..."
New-Item -ItemType Directory -Path $TempRoot -Force | Out-Null
Invoke-WebRequest -Uri $ZipUrl -OutFile $ZipFile -UseBasicParsing
Write-Ok "Downloaded archive."

# 4. Extract to %LOCALAPPDATA%\nativefier-reborn
Write-Step "Extracting to $InstallDir..."
Expand-Archive -Path $ZipFile -DestinationPath $ExtractRoot -Force
$extractedFolder = Get-ChildItem -Path $ExtractRoot -Directory | Select-Object -First 1
if (-not $extractedFolder) {
    throw "Failed to locate extracted source folder inside archive."
}

if (Test-Path $InstallDir) {
    Remove-Item -Path $InstallDir -Recurse -Force
}
Move-Item -Path $extractedFolder.FullName -Destination $InstallDir
Write-Ok "Extracted to $InstallDir."

# 5. Install dependencies, build, and link globally
Push-Location $InstallDir
try {
    Write-Step "Installing dependencies and building Nativefier Reborn (this may take 1-2 minutes)..."
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) {
        throw "npm install failed with exit code $LASTEXITCODE."
    }

    Write-Step "Linking global 'nativefier' command..."
    & npm link --force --ignore-scripts
    if ($LASTEXITCODE -ne 0) {
        throw "npm link failed with exit code $LASTEXITCODE."
    }
} finally {
    Pop-Location
    Remove-Item -Path $TempRoot -Recurse -Force -ErrorAction SilentlyContinue
}

# 6. Verify installation
Write-Step "Verifying installation..."
$installedBin = Get-Command nativefier -ErrorAction SilentlyContinue
if (-not $installedBin) {
    $npmPrefix = (& npm config get prefix).Trim()
    Write-Warn "'nativefier' was linked, but '$npmPrefix' may not be in your PATH."
    Write-Warn "Restart your terminal or add '$npmPrefix' to your User PATH."
} else {
    $versionOut = (& nativefier --version).Trim()
    Write-Ok "Installed Nativefier Reborn v$versionOut at $($installedBin.Source)"
}

Write-Host "`nDone! Try building an app:" -ForegroundColor Green
Write-Host '  nativefier "web.whatsapp.com"' -ForegroundColor White
