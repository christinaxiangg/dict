# Stop the local Hanzi Dictionary server started by start-dict.ps1 or `npm run dev`.
$ErrorActionPreference = 'SilentlyContinue'

$ports = @(5173, 5174, 5175)
$stopped = 0
$skipped = 0

foreach ($port in $ports) {
    $connections = Get-NetTCPConnection -LocalPort $port -State Listen
    if (-not $connections) {
        continue
    }

    $ids = $connections | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($procId in $ids) {
        $proc = Get-Process -Id $procId
        if (-not $proc) {
            continue
        }

        $commandLine = (Get-CimInstance Win32_Process -Filter "ProcessId=$procId").CommandLine
        $isDictServer =
            ($commandLine -and ($commandLine -match 'http\.server' -or $commandLine -match 'vite')) -or
            ($proc.ProcessName -match '^(python|pythonw|node)$')

        if (-not $isDictServer) {
            Write-Host "Skipping PID $procId on port $port (not recognized as the dictionary server)."
            $skipped++
            continue
        }

        Stop-Process -Id $procId -Force
        Write-Host "Stopped dictionary server on port $port (PID $procId, $($proc.ProcessName))."
        $stopped++
    }
}

if ($stopped -eq 0 -and $skipped -eq 0) {
    Write-Host 'No local dictionary server is running.'
}
