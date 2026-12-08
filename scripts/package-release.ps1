# Package clean LabPilot release ZIP (includes production unpacked extension/dist, excludes secrets/venvs/node_modules)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$OutZip = Join-Path $Root "LabPilot-v1.0.0.zip"
$Staging = Join-Path $env:TEMP ("labpilot_pkg_" + [Guid]::NewGuid().ToString("N"))

New-Item -ItemType Directory -Path $Staging | Out-Null

try {
    # Copy top-level files
    Copy-Item (Join-Path $Root "README.md") $Staging

    # Copy docs, scripts, simulator
    Copy-Item (Join-Path $Root "docs") $Staging -Recurse
    Copy-Item (Join-Path $Root "scripts") $Staging -Recurse
    Copy-Item (Join-Path $Root "simulator") $Staging -Recurse

    # Copy extension (excluding node_modules)
    $ExtDest = Join-Path $Staging "extension"
    New-Item -ItemType Directory -Path $ExtDest | Out-Null
    Get-ChildItem (Join-Path $Root "extension") | Where-Object { $_.Name -ne "node_modules" } | ForEach-Object {
        Copy-Item $_.FullName $ExtDest -Recurse
    }

    # Copy backend (excluding .venv, data, .labpilot_token, .env, __pycache__, .pytest_cache)
    $BackDest = Join-Path $Staging "backend"
    New-Item -ItemType Directory -Path $BackDest | Out-Null
    Get-ChildItem (Join-Path $Root "backend") | Where-Object {
        $_.Name -notin @(".venv", "data", ".labpilot_token", ".env", "__pycache__", ".pytest_cache")
    } | ForEach-Object {
        Copy-Item $_.FullName $BackDest -Recurse
    }
    Get-ChildItem $BackDest -Recurse -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

    # Copy e2e (excluding node_modules and test-results)
    $E2eDest = Join-Path $Staging "e2e"
    New-Item -ItemType Directory -Path $E2eDest | Out-Null
    Get-ChildItem (Join-Path $Root "e2e") | Where-Object { $_.Name -notin @("node_modules", "test-results") } | ForEach-Object {
        Copy-Item $_.FullName $E2eDest -Recurse
    }

    if (Test-Path $OutZip) { Remove-Item $OutZip -Force }
    Compress-Archive -Path (Join-Path $Staging "*") -DestinationPath $OutZip -CompressionLevel Optimal
    $sizeKb = [Math]::Round((Get-Item $OutZip).Length / 1KB, 1)
    Write-Host "Packaged release ZIP: $OutZip ($sizeKb KB)" -ForegroundColor Green
} finally {
    if (Test-Path $Staging) { Remove-Item $Staging -Recurse -Force -ErrorAction SilentlyContinue }
}
