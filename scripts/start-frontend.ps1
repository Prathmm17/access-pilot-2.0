$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $PSScriptRoot
Push-Location $RootDir
try {
  Write-Host "Starting AccessPilot Frontend (Vite dev server on http://127.0.0.1:5173)..."
  npm.cmd --prefix frontend run dev -- --host 127.0.0.1 --port 5173
} finally {
  Pop-Location
}
