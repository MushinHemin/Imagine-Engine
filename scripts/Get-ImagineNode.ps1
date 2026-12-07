function Get-ImagineNode {
    param([string]$NodePath)
    if ($NodePath) { return (Resolve-Path -LiteralPath $NodePath).Path }
    $onPath = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($onPath) { return $onPath.Source }
    $record = Join-Path $PSScriptRoot '..\.tools\node-path.txt'
    if (Test-Path -LiteralPath $record) {
        $known = (Get-Content -LiteralPath $record -Raw).Trim()
        if (Test-Path -LiteralPath $known -PathType Leaf) { return $known }
    }
    throw 'Node.js 24 was not found. Add Node.js to PATH or supply -NodePath.'
}
