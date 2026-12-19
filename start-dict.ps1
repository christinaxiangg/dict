# One-click launcher for the local Hanzi Dictionary app.
# Starts a static server for web/dist (if needed) and opens the default browser.
param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'

$root = 'C:\workspace\dict'
$dist = Join-Path $root 'web\dist'
$port = 5173
$url = "http://127.0.0.1:$port/#/"

if (-not (Test-Path (Join-Path $dist 'index.html'))) {
    Write-Host 'Build output not found. Building the web app...'
    Push-Location (Join-Path $root 'web')
    try {
        npm run build | Out-Host
    } finally {
        Pop-Location
    }
}

$listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if (-not $listener) {
    $python = (Get-Command python -ErrorAction SilentlyContinue).Source
    if (-not $python) {
        throw 'Python was not found in PATH.'
    }
    $args = @('-m', 'http.server', "$port", '--bind', '127.0.0.1', '--directory', $dist)
    Start-Process -FilePath $python -ArgumentList $args -WindowStyle Hidden | Out-Null

    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 250
        if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
            $ready = $true
            break
        }
    }
    if (-not $ready) {
        throw 'Local server did not start on port 5173.'
    }
}

if (-not $NoBrowser) {
    Start-Process $url
}

Write-Host "Hanzi Dictionary ready: $url"
