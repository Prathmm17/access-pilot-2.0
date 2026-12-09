<#
.SYNOPSIS
    Starts the FastAPI Nexora Enterprise Backend (127.0.0.1:8000).
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

if (Test-Path ".env") {
    Get-Content ".env" | ForEach-Object {
        if ($_ -match '^\s*([^#=\s]+)\s*=\s*(.*)$') {
            $k = $matches[1].Trim()
            $v = $matches[2].Trim()
            if (-not [Environment]::GetEnvironmentVariable($k)) {
                [Environment]::SetEnvironmentVariable($k, $v, "Process")
            }
        }
    }
}

$backendHost = if ($env:BACKEND_HOST) { $env:BACKEND_HOST } else { "127.0.0.1" }
$backendPort = if ($env:BACKEND_PORT) { $env:BACKEND_PORT } else { "8000" }

Write-Host "=== Starting Nexora Enterprise Backend on http://${backendHost}:${backendPort} ===" -ForegroundColor Cyan
$env:PYTHONPATH = Join-Path $RepoRoot "backend"
& python -m uvicorn app.main:app --host $backendHost --port $backendPort
