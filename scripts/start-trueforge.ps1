<#
.SYNOPSIS
    Starts the pinned local TrueForge runtime (127.0.0.1:8790, SQLite standalone mode).
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$tfCli = Join-Path $RepoRoot "infra\trueforge\node_modules\@truefoundry\trueforge\dist\cli.js"
if (-not (Test-Path $tfCli)) {
    throw "TrueForge runtime is not installed. Run: npm.cmd --prefix infra/trueforge install"
}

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

New-Item -ItemType Directory -Force -Path (Join-Path $RepoRoot "data") | Out-Null

if (-not $env:HOST) { $env:HOST = "127.0.0.1" }
if (-not $env:PORT) { $env:PORT = "8790" }
if (-not $env:SQLITE_PATH) { $env:SQLITE_PATH = Join-Path $RepoRoot "data\trueforge.sqlite" }
if (-not $env:OUTBOUND_URL_ALLOWED_HOSTS) { $env:OUTBOUND_URL_ALLOWED_HOSTS = '["127.0.0.1","localhost"]' }

Write-Host "=== Starting TrueForge v0.188.0 on http://$($env:HOST):$($env:PORT) ===" -ForegroundColor Cyan
Write-Host "SQLite Path: $($env:SQLITE_PATH)"
& node $tfCli
