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
    Write-Host "[INFO] .env not found. Copy .env.example to .env before running services in Phase 1+." -ForegroundColor Yellow
}

if ($CheckOnly) {
    Write-Host "[OK] Environment check completed." -ForegroundColor Green
    exit 0
}

if (-not (Test-Path "backend/app/main.py") -and -not (Test-Path "frontend/package.json")) {
    Write-Host "[INFO] Phase 0 skeleton active: backend/ and frontend/ services will be wired in Phases 1-3." -ForegroundColor Yellow
    Write-Host "Use -CheckOnly to verify local prerequisites."
    exit 0
}

Write-Host "[INFO] Starting available services..." -ForegroundColor Cyan
# Phase 1+ service startup hooks will be added here as each service is implemented.
