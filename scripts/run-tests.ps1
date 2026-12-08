# Run full LabPilot QA suite: Backend Pytest + Extension Typecheck/Lint/Build/Vitest + Playwright E2E
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "`n[1/3] Backend syntax checks and Pytest..." -ForegroundColor Cyan
Push-Location (Join-Path $Root "backend")
& .\.venv\Scripts\python.exe -m compileall -q app tests
& .\.venv\Scripts\pytest.exe -v
Pop-Location

Write-Host "`n[2/3] Extension typecheck, lint, build, manifest validation, and Vitest..." -ForegroundColor Cyan
Push-Location (Join-Path $Root "extension")
& npm run typecheck
& npm run lint
& npm run build
& npm run validate:manifest
& npm test
Pop-Location

Write-Host "`n[3/3] Playwright Real Chrome E2E Suite..." -ForegroundColor Cyan
Push-Location (Join-Path $Root "e2e")
& npm run test:e2e
Pop-Location

Write-Host "`nAll automated LabPilot checks PASSED." -ForegroundColor Green
