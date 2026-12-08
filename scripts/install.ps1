# LabPilot One-Click Windows Installer
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "=== LabPilot Installation ===" -ForegroundColor Cyan

# 1. Verify Python 3.11+ and Node.js
$pyVer = & python --version 2>&1
if ($LASTEXITCODE -ne 0) { throw "Python 3.11+ is required on PATH." }
$nodeVer = & node -v 2>&1
if ($LASTEXITCODE -ne 0) { throw "Node.js 20+ is required on PATH." }
Write-Host "Found $pyVer and Node $nodeVer"

# 2. Setup Python Backend Virtual Environment
$BackendDir = Join-Path $Root "backend"
Push-Location $BackendDir
if (-not (Test-Path ".venv")) {
    Write-Host "Creating Python virtual environment..."
    & python -m venv .venv
}
Write-Host "Installing backend dependencies..."
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\pip.exe install -r requirements.txt
Pop-Location

# 3. Install Extension Dependencies & Build Unpacked Production Extension
$ExtDir = Join-Path $Root "extension"
Push-Location $ExtDir
Write-Host "Installing extension dependencies..."
& npm install
Write-Host "Building production unpacked extension..."
& npm run build
& npm run validate:manifest
Pop-Location

Write-Host ""
Write-Host "Installation complete!" -ForegroundColor Green
Write-Host "Next steps:"
Write-Host "  1. Run scripts\start-backend.bat to start the local CV/OCR backend on 127.0.0.1:8765."
Write-Host "  2. Open chrome://extensions, enable Developer Mode, click Load unpacked."
Write-Host "  3. Select: $ExtDir\dist"
Write-Host "  4. Copy your local token from $BackendDir\.labpilot_token into LabPilot Settings."
