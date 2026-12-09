<#
.SYNOPSIS
    Starts the server-side AccessPilot TrueForge Gateway (127.0.0.1:8080).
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

$tsxCli = Join-Path $RepoRoot "gateway\node_modules\tsx\dist\cli.mjs"
$entry = Join-Path $RepoRoot "gateway\src\server.ts"
if (-not (Test-Path $tsxCli)) {
    throw "Gateway dependencies not installed. Run: npm.cmd --prefix gateway install"
}

Write-Host "=== Starting AccessPilot Gateway ===" -ForegroundColor Cyan
& node $tsxCli $entry
