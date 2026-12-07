$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$path = Join-Path $root 'storage\server-control.json'
if (!(Test-Path -LiteralPath $path)) { Write-Output 'Imagine is stopped.'; exit 0 }
$state = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json
if ($state.nonce -notmatch '^[0-9a-f-]{36}$') { throw 'Invalid Imagine control record.' }
$process = Get-Process -Id $state.pid -ErrorAction SilentlyContinue
if (!$process) { Write-Output 'Imagine is stopped.'; exit 0 }
[IO.File]::WriteAllText((Join-Path $root ('storage\stop-' + $state.nonce)), 'stop')
if ($process.WaitForExit(30000)) { Write-Output 'Imagine stopped.'; exit 0 }
throw 'Imagine is still draining. Check storage\imagine.log.'
