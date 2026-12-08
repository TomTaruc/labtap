# Run Local Skillable / Cengage Lab Simulator on http://127.0.0.1:4173
$Root = Split-Path -Parent $PSScriptRoot
$SimScript = Join-Path $Root "simulator\server.mjs"
Write-Host "Starting LabPilot Lab Simulator at http://127.0.0.1:4173/?page=3 ..." -ForegroundColor Cyan
& node $SimScript
