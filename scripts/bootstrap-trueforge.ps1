<#
.SYNOPSIS
    Calls POST /api/gateway/bootstrap to register the healthcheck MCP server,
    configured LLM provider (if credentials exist), and accesspilot-helpdesk agent.
#>
[CmdletBinding()]
param(
    [string]$GatewayUrl = "http://127.0.0.1:8080"
)

$ErrorActionPreference = "Stop"
Write-Host "=== Bootstrapping AccessPilot TrueForge Integration ===" -ForegroundColor Cyan
$res = Invoke-RestMethod -Method Post -Uri "$GatewayUrl/api/gateway/bootstrap"
$res | ConvertTo-Json -Depth 8
