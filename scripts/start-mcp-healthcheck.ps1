<#
.SYNOPSIS
    Starts the read-only AccessPilot Phase 1 MCP health-check server (127.0.0.1:8792/mcp).
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$tsxCli = Join-Path $RepoRoot "mcp-servers\healthcheck-mcp\node_modules\tsx\dist\cli.mjs"
$entry = Join-Path $RepoRoot "mcp-servers\healthcheck-mcp\src\server.ts"
if (-not (Test-Path $tsxCli)) {
    throw "MCP healthcheck server dependencies not installed. Run: npm.cmd --prefix mcp-servers/healthcheck-mcp install"
}

if (-not $env:MCP_HEALTHCHECK_HOST) { $env:MCP_HEALTHCHECK_HOST = "127.0.0.1" }
if (-not $env:MCP_HEALTHCHECK_PORT) { $env:MCP_HEALTHCHECK_PORT = "8792" }

Write-Host "=== Starting AccessPilot Healthcheck MCP on http://$($env:MCP_HEALTHCHECK_HOST):$($env:MCP_HEALTHCHECK_PORT)/mcp ===" -ForegroundColor Cyan
& node $tsxCli $entry
