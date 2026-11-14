#requires -Version 5.1
[CmdletBinding()]
param(
    [switch] $Claude,
    [switch] $Codex,
    [switch] $Amp,
    [switch] $WhatIf,
    [switch] $Update,
    [string[]] $Skill,
    [switch] $Remove
)

$ErrorActionPreference = 'Stop'
$arguments = @((Join-Path $PSScriptRoot 'setup-ai-skills.mjs'))
if ($Claude) { $arguments += @('--agent', 'claude-code') }
if ($Codex) { $arguments += @('--agent', 'codex') }
if ($Amp) { $arguments += @('--agent', 'amp') }
if ($WhatIf) { $arguments += '--dry-run' }
if ($Update) { $arguments += '--update' }
if ($Remove -and -not $Skill) {
    Write-Host 'Removal requires -Skill with explicit names.'
    exit 2
}
foreach ($name in $Skill) {
    if ($Remove) { $arguments += @('--remove', $name) }
    else { $arguments += @('--skill', $name) }
}
& node @arguments
exit $LASTEXITCODE
