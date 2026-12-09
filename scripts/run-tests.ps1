<#
.SYNOPSIS
    Reproducible Windows test and repository hygiene runner for AccessPilot AI 2.0.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "=== AccessPilot AI 2.0 - Verification & Test Suite ===" -ForegroundColor Cyan

$requiredDirs = @(
    "frontend", "backend", "gateway", "mcp-servers", "agent-config",
    "skills", "tests", "evaluation", "scripts", "docs",
    "docs/reference", "docs/verification", "infra"
)

foreach ($dir in $requiredDirs) {
    if (-not (Test-Path $dir -PathType Container)) {
        throw "Missing required directory: $dir"
    }
}
Write-Host "[PASS] Required monorepo directories exist." -ForegroundColor Green

$requiredFiles = @(
    "README.md", "PROJECT_SPEC.md", "ARCHITECTURE.md", "DEVELOPMENT_ROADMAP.md",
    "SECURITY.md", "TEST_PLAN.md", "CHANGELOG.md", "PROJECT_STATUS.md",
    ".env.example", ".gitignore", ".gitattributes", "GEMINI.md",
    ".github/workflows/ci.yml",
    "docs/reference/MISSING_REFERENCES.md", "docs/reference/TRUEFORGE_REFERENCE.md"
)

foreach ($file in $requiredFiles) {
    if (-not (Test-Path $file -PathType Leaf)) {
        throw "Missing required file: $file"
    }
}
Write-Host "[PASS] Required governance and documentation files exist." -ForegroundColor Green

$geminiBytes = (Get-Item "GEMINI.md").Length
if ($geminiBytes -gt 24000) {
    throw "GEMINI.md exceeds 24000-byte Antigravity rule limit ($geminiBytes bytes)."
}
Write-Host "[PASS] GEMINI.md size is within 24,000-byte limit ($geminiBytes bytes)." -ForegroundColor Green

# Check for tracked secret or database files
$trackedFiles = & git ls-files
$forbiddenEnv = $trackedFiles | Where-Object {
    ($_ -match '(^|/)\.env($|\.)') -and ($_ -notmatch '(^|/)\.env\.example$')
}
if ($forbiddenEnv) {
    throw "Forbidden .env artifact tracked in git: $($forbiddenEnv -join ', ')"
}

$forbiddenDb = $trackedFiles | Where-Object {
    $_ -match '\.(db|sqlite|sqlite3)(-(wal|shm|journal))?$'
}
if ($forbiddenDb) {
    throw "Forbidden SQLite artifact tracked in git: $($forbiddenDb -join ', ')"
}
Write-Host "[PASS] No .env or SQLite artifacts tracked in Git." -ForegroundColor Green

# Check .env.example for forbidden VITE_ secret variables
$viteSecrets = Select-String -Path ".env.example" -Pattern '^VITE_.*(SECRET|KEY|TOKEN|PASSWORD)='
if ($viteSecrets) {
    throw "Forbidden secret-like VITE_* variable found in .env.example!"
}
Write-Host "[PASS] No secret-like VITE_* variables in .env.example." -ForegroundColor Green

# Run Phase 1+ test suites automatically when configured
if (Test-Path "backend/requirements.txt") {
    Write-Host "[INFO] Running pytest for backend..." -ForegroundColor Cyan
    $env:PYTHONPATH = Join-Path $RepoRoot "backend"
    & python -m pytest backend/tests
    if ($LASTEXITCODE -ne 0) { throw "Backend pytest failed." }
} else {
    Write-Host "[SKIP] backend/requirements.txt not yet present (Phase 1)." -ForegroundColor DarkGray
}

foreach ($mcpDir in @(
    "mcp-servers/healthcheck-mcp",
    "mcp-servers/nexora-hr-mcp",
    "mcp-servers/nexora-it-access-mcp",
    "mcp-servers/nexora-ticketing-mcp"
)) {
    if (Test-Path "$mcpDir/package.json") {
        Write-Host "[INFO] Running $mcpDir typecheck..." -ForegroundColor Cyan
        & npm.cmd --prefix $mcpDir run typecheck
        if ($LASTEXITCODE -ne 0) { throw "$mcpDir typecheck failed." }
    }
}

if (Test-Path "gateway/package.json") {
    Write-Host "[INFO] Running gateway typecheck, build, and tests..." -ForegroundColor Cyan
    & npm.cmd --prefix gateway run typecheck
    if ($LASTEXITCODE -ne 0) { throw "Gateway typecheck failed." }
    & npm.cmd --prefix gateway run build
    if ($LASTEXITCODE -ne 0) { throw "Gateway build failed." }
    & npm.cmd --prefix gateway test
    if ($LASTEXITCODE -ne 0) { throw "Gateway tests failed." }
} else {
    Write-Host "[SKIP] gateway/package.json not yet present (Phase 1)." -ForegroundColor DarkGray
}

if (Test-Path "frontend/package.json") {
    Write-Host "[INFO] Running frontend lint, unit tests, and production build..." -ForegroundColor Cyan
    & npm.cmd --prefix frontend run lint
    if ($LASTEXITCODE -ne 0) { throw "Frontend lint failed." }
    & npm.cmd --prefix frontend run test
    if ($LASTEXITCODE -ne 0) { throw "Frontend unit tests failed." }
    & npm.cmd --prefix frontend run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed." }
} else {
    Write-Host "[SKIP] frontend/package.json not yet present (Phase 3)." -ForegroundColor DarkGray
}

Write-Host "=== All active checks passed ===" -ForegroundColor Green
