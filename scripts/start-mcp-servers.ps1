<#
.SYNOPSIS
    Launch the three Nexora domain MCP servers (HR, IT Access, Ticketing) on localhost for AccessPilot AI 2.0.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$servers = @(
    @{ Name = "nexora-hr-mcp"; Path = (Join-Path $RepoRoot "mcp-servers\nexora-hr-mcp"); Port = 8793 },
    @{ Name = "nexora-it-access-mcp"; Path = (Join-Path $RepoRoot "mcp-servers\nexora-it-access-mcp"); Port = 8794 },
    @{ Name = "nexora-ticketing-mcp"; Path = (Join-Path $RepoRoot "mcp-servers\nexora-ticketing-mcp"); Port = 8795 }
)

$procs = @()
foreach ($srv in $servers) {
    Write-Host "[START] $($srv.Name) on 127.0.0.1:$($srv.Port)..." -ForegroundColor Cyan
    $p = Start-Process -FilePath "npm.cmd" -ArgumentList @("--prefix", $srv.Path, "run", "start") -PassThru -NoNewWindow
    $procs += $p
}

Write-Host "[OK] All three Nexora MCP servers started (PIDs: $($procs.Id -join ', ')). Press Ctrl+C to stop." -ForegroundColor Green
try {
    Wait-Process -Id $procs.Id
} finally {
    foreach ($p in $procs) {
        if (-not $p.HasExited) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        }
    }
}
