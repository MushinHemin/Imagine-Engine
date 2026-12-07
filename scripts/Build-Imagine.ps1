param([string]$NodePath,[switch]$Install)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Get-ImagineNode.ps1')
$nodeExe = Get-ImagineNode -NodePath $NodePath
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location -LiteralPath $root
try {
    if ($Install) {
        $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
        if ($npmCmd) { & $npmCmd.Source ci --no-audit --no-fund }
        else {
            $cli = Join-Path $root '.tools\npm\package\bin\npm-cli.js'
            if (!(Test-Path -LiteralPath $cli)) { throw 'npm is missing. Use Node.js with npm.' }
            & $nodeExe $cli ci --no-audit --no-fund
        }
        if ($LASTEXITCODE) { throw 'npm ci failed.' }
    }
    & $nodeExe 'scripts/build.mjs'
    if ($LASTEXITCODE) { throw 'Imagine build failed.' }
} finally { Pop-Location }
