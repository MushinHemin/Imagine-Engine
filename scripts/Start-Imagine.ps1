param([switch]$Background, [string]$NodePath)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Get-ImagineNode.ps1')
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$nodeExe = Get-ImagineNode -NodePath $NodePath
$runDir = Join-Path $root 'storage'
$control = Join-Path $runDir 'server-control.json'
if (!(Test-Path -LiteralPath (Join-Path $root 'apps\web\dist\index.html'))) {
    throw 'Web build is missing. Run scripts\Build-Imagine.ps1.'
}
if (!$Background) {
    Push-Location -LiteralPath $root
    try { & $nodeExe '--env-file-if-exists=.env' 'scripts/run.mjs' }
    finally { Pop-Location }
    exit $LASTEXITCODE
}
if (Test-Path -LiteralPath $control) {
    $previous = Get-Content -LiteralPath $control -Raw | ConvertFrom-Json
    if (Get-Process -Id $previous.pid -ErrorAction SilentlyContinue) { throw 'Imagine is already running.' }
}
$helper = Start-Process -FilePath $nodeExe -ArgumentList @('--env-file-if-exists=.env','scripts/run.mjs') -WorkingDirectory $root -WindowStyle Hidden -PassThru
for ($attempt = 0; $attempt -lt 40; $attempt++) {
    Start-Sleep -Milliseconds 250
    if ($helper.HasExited) { throw "Imagine process exited. Review storage\imagine.log." }
    if (Test-Path -LiteralPath $control) {
        $state = Get-Content -LiteralPath $control -Raw | ConvertFrom-Json
        if ($state.pid -eq $helper.Id) {
            try {
                $health = Invoke-RestMethod -TimeoutSec 1 -Uri "http://127.0.0.1:$($state.port)/api/health"
                if ($health.status -eq 'ok') { Write-Output "Imagine http://127.0.0.1:$($state.port)"; exit 0 }
            } catch { }
        }
    }
}
throw 'Imagine process did not report healthy within 10 seconds.'
