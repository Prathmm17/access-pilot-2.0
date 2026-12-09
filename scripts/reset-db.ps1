<#
.SYNOPSIS
    Reproducible Windows synthetic SQLite database reset script for AccessPilot AI 2.0.
    Restricted to local synthetic development/test environments only.
#>
[CmdletBinding()]
param(
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "=== AccessPilot AI 2.0 - Synthetic Database Reset ===" -ForegroundColor Cyan

if ($env:APP_ENV -and $env:APP_ENV.ToLower() -notin @("development", "test")) {
    throw "Refusing database reset when APP_ENV=$($env:APP_ENV). Restricted to development/test only."
}

if (-not (Test-Path "backend/alembic.ini")) {
    Write-Host "[INFO] backend/alembic.ini not found." -ForegroundColor Yellow
    exit 0
}

$dbFiles = Get-ChildItem -Path "backend/*" -Include "*.db", "*.db-wal", "*.db-shm", "*.db-journal", "*.sqlite", "*.sqlite-wal", "*.sqlite-shm", "*.sqlite-journal", "*.sqlite3", "*.sqlite3-wal", "*.sqlite3-shm", "*.sqlite3-journal" -File -ErrorAction SilentlyContinue
if ($dbFiles -and -not $Force) {
    Write-Host "[INFO] Existing SQLite file(s) found. Re-run with -Force to delete and re-seed." -ForegroundColor Yellow
    exit 1
}

foreach ($db in $dbFiles) {
    Remove-Item -Force $db.FullName
    Write-Host "Removed $($db.Name)"
}

$env:PYTHONPATH = Join-Path $RepoRoot "backend"
& python -m alembic -c backend/alembic.ini upgrade head
if ($LASTEXITCODE -ne 0) { throw "Alembic upgrade failed." }

if (Test-Path "backend/scripts/seed.py") {
    & python backend/scripts/seed.py
    if ($LASTEXITCODE -ne 0) { throw "Synthetic seed script failed." }
}

Write-Host "[PASS] Synthetic database reset complete." -ForegroundColor Green
