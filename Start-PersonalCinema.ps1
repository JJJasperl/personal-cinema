$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

# 1. Start local portable Jellyfin if present and not listening on port 8096
$jellyfinExe = Join-Path $PSScriptRoot 'jellyfin\jellyfin.exe'
if ((Test-Path -LiteralPath $jellyfinExe) -and !(Get-NetTCPConnection -LocalPort 8096 -State Listen -ErrorAction SilentlyContinue)) {
    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '.\Start-Cinema.ps1'
    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep 1
        try {
            if ((Invoke-RestMethod 'http://127.0.0.1:8096/health').Trim() -eq 'Healthy') { break }
        } catch {}
    }
}

# 2. Build Personal Cinema if dist output is missing
$serverEntry = Join-Path $PSScriptRoot 'dist\server\index.js'
$webIndex = Join-Path $PSScriptRoot 'web\dist\index.html'
if (!(Test-Path -LiteralPath $serverEntry) -or !(Test-Path -LiteralPath $webIndex)) {
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Personal Cinema build failed.' }
}

# 3. Start Personal Cinema Web UI server if not already listening
$port = 8098
$localCfg = Join-Path $PSScriptRoot 'config.local.json'
if (Test-Path -LiteralPath $localCfg) {
    try {
        $parsed = (Get-Content -Raw -LiteralPath $localCfg) -replace '^\uFEFF','' | ConvertFrom-Json
        if ($parsed.port) { $port = [int]$parsed.port }
    } catch {}
}

if (!(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) {
    Start-Process node.exe -WindowStyle Hidden -WorkingDirectory $PSScriptRoot -ArgumentList 'dist\server\index.js'
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            Invoke-RestMethod "http://127.0.0.1:$port/api/health" | Out-Null
            break
        } catch {}
    }
}

Start-Process "http://127.0.0.1:$port/"
