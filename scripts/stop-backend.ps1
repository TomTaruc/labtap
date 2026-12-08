# Cleanly shut down the LabPilot Local Backend via authenticated /shutdown endpoint
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$TokenFile = Join-Path $Root "backend\.labpilot_token"

if (-not (Test-Path $TokenFile)) {
    Write-Warning "Token file not found at $TokenFile. Backend may not have been started yet."
    exit 0
}

$Token = (Get-Content $TokenFile -Raw).Trim()
try {
    $resp = Invoke-RestMethod -Uri "http://127.0.0.1:8765/shutdown" -Method Post -Headers @{ Authorization = "Bearer $Token" } -TimeoutSec 5
    Write-Host "LabPilot backend shutdown initiated: $($resp.status)" -ForegroundColor Green
} catch {
    Write-Warning "Could not reach backend at http://127.0.0.1:8765 (it may already be stopped): $_"
}
