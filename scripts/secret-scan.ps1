<#
.SYNOPSIS
    Phase 8 repository & frontend-bundle secret, artifact, and evaluation-isolation scanner.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "=== AccessPilot AI 2.0 - Security & Secret Scan ===" -ForegroundColor Cyan

$failures = @()

# 1. Verify forbidden files (.env, SQLite DBs) are not tracked by git
$tracked = & git ls-files
foreach ($file in $tracked) {
    if ($file -match '(^|/)\.env(\.|$)' -and $file -notmatch '\.example$') {
        $failures += "Tracked .env file: $file"
    }
    if ($file -match '\.(db|sqlite|sqlite3)$') {
        $failures += "Tracked SQLite database file: $file"
    }
}

# 2. Scan all workspace source/config files (excluding node_modules, dist, .git, .venv, tests) for hardcoded secrets
$sourceFiles = Get-ChildItem -Path $RepoRoot -Recurse -File -ErrorAction SilentlyContinue | Where-Object {
    $full = $_.FullName
    ($full -notmatch '\\(node_modules|\.git|\.venv|dist|__pycache__|\.pytest_cache|data)\\') -and
    ($_.Name -notmatch '^\.env') -and
    ($_.Extension -in @('.py', '.ts', '.tsx', '.js', '.jsx', '.ps1', '.json', '.yml', '.yaml', '.toml', '.md'))
}

$secretPatterns = @(
    @{ Name = "Google API Key"; Regex = 'AIzaSy[A-Za-z0-9_-]{20,}' },
    @{ Name = "Private Key Block"; Regex = '-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----' },
    @{ Name = "OpenAI Key"; Regex = '\bsk-[A-Za-z0-9]{32,}\b' }
)

foreach ($fileObj in $sourceFiles) {
    $rel = $fileObj.FullName.Substring($RepoRoot.Length + 1).Replace('\', '/')
    $content = Get-Content -Path $fileObj.FullName -Raw -ErrorAction SilentlyContinue
    if ([string]::IsNullOrEmpty($content)) { continue }
    foreach ($pat in $secretPatterns) {
        if ($content -match $pat.Regex) {
            if ($rel -notmatch '(tests/|test_|phase-0|secret-scan\.ps1)') {
                $failures += "$($pat.Name) match in workspace file: $rel"
            }
        }
    }
}

# 3. Scan frontend/src and built frontend/dist for leaked backend secrets or demo admin passwords
$frontendTargets = @()
if (Test-Path "frontend/src") {
    $frontendTargets += Get-ChildItem -Path "frontend/src" -Recurse -File | ForEach-Object { $_.FullName }
}
if (Test-Path "frontend/dist") {
    $frontendTargets += Get-ChildItem -Path "frontend/dist" -Recurse -File | ForEach-Object { $_.FullName }
}

$frontendForbidden = @(
    'AIzaSy[A-Za-z0-9_-]{10,}',
    'GEMINI_API_KEY',
    'JWT_SECRET_KEY',
    'INTERNAL_SERVICE_TOKEN',
    'dev_scenarios\.json',
    'heldout_scenarios\.json',
    'DEV-ACC-001',
    'EVAL-ACC-001'
)

foreach ($fpath in $frontendTargets) {
    $txt = Get-Content -Path $fpath -Raw -ErrorAction SilentlyContinue
    if ([string]::IsNullOrEmpty($txt)) { continue }
    foreach ($rx in $frontendForbidden) {
        if ($txt -match $rx) {
            $failures += "Forbidden token/pattern '$rx' found in frontend artifact: $fpath"
        }
    }
}

if ($failures.Count -gt 0) {
    Write-Host "[FAIL] Security/secret scan found $($failures.Count) issue(s):" -ForegroundColor Red
    $failures | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
    exit 1
}

Write-Host "[PASS] Zero leaked secrets, tracked .env/SQLite DBs, or frontend leaks detected ($($tracked.Count) git-tracked + $($sourceFiles.Count) source files + $($frontendTargets.Count) frontend artifacts scanned)." -ForegroundColor Green
exit 0
