# Start LabPilot Local Backend (127.0.0.1:8765)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $Root "backend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    throw "Backend virtual environment not found. Run scripts\install.ps1 first."
}

Write-Host "Starting LabPilot backend on http://127.0.0.1:8765 ..." -ForegroundColor Cyan
Write-Host "Press Ctrl+C to stop, or run scripts\stop-backend.bat from another terminal."
Set-Location $BackendDir
& $VenvPython -m app.main
