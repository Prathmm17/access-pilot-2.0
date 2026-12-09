<#
.SYNOPSIS
    Reproducible Windows development startup and environment check script for AccessPilot AI 2.0.
#>
[CmdletBinding()]
param(
    [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "=== AccessPilot AI 2.0 - Windows Dev Environment Check ===" -ForegroundColor Cyan

# Tool checks (use npm.cmd on Windows to avoid PowerShell npm.ps1 execution-policy issues)
$gitVersion = (& git --version 2>&1)
$pythonVersion = (& python --version 2>&1)
$nodeVersion = (& node --version 2>&1)
$npmVersion = (& npm.cmd --version 2>&1)

Write-Host "Git:    $gitVersion"
Write-Host "Python: $pythonVersion"
Write-Host "Node:   $nodeVersion"
Write-Host "npm:    $npmVersion"

if (-not (Test-Path ".env")) {
    Write-Host "[WARN] .env not found. Copy .env.example to .env and configure server-side keys before running live services." -ForegroundColor Yellow
} else {
    Write-Host "[PASS] .env present (gitignored)." -ForegroundColor Green
}

$lockTargets = @(
    "frontend\package-lock.json",
    "gateway\package-lock.json",
    "infra\trueforge\package-lock.json",
    "mcp-servers\healthcheck-mcp\package-lock.json",
    "mcp-servers\nexora-hr-mcp\package-lock.json",
    "mcp-servers\nexora-it-access-mcp\package-lock.json",
    "mcp-servers\nexora-ticketing-mcp\package-lock.json",
    "backend\requirements.txt"
)
foreach ($lt in $lockTargets) {
    if (-not (Test-Path $lt)) {
        throw "Missing pinned dependency manifest/lockfile: $lt"
    }
}
Write-Host "[PASS] All 7 npm lockfiles and backend/requirements.txt present." -ForegroundColor Green

if ($CheckOnly) {
    Write-Host "[OK] Environment check completed." -ForegroundColor Green
    exit 0
}

Write-Host "=== AccessPilot AI 2.0 Local Services Launch Guide ===" -ForegroundColor Cyan
Write-Host "Open PowerShell terminals from the repository root:"
Write-Host "  1) powershell -ExecutionPolicy Bypass -File .\scripts\reset-db.ps1 -Force"
Write-Host "  2) powershell -ExecutionPolicy Bypass -File .\scripts\start-backend.ps1"
Write-Host "  3) powershell -ExecutionPolicy Bypass -File .\scripts\start-mcp-servers.ps1"
Write-Host "  4) powershell -ExecutionPolicy Bypass -File .\scripts\start-trueforge.ps1"
Write-Host "  5) powershell -ExecutionPolicy Bypass -File .\scripts\start-gateway.ps1"
Write-Host "Then bootstrap TrueForge + MCP + specialist agents:"
Write-Host "  6) powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-trueforge.ps1"
Write-Host "And launch the Enterprise Mission Control Frontend (http://127.0.0.1:5173):"
Write-Host "  7) powershell -ExecutionPolicy Bypass -File .\scripts\start-frontend.ps1"
