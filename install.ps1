# Installs the DavincheR panel, transitions, effects and LUT. Remove: .\install.ps1 -Uninstall
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$support = "$env:ProgramData\Blackmagic Design\DaVinci Resolve\Support"
$plugin = "$support\Workflow Integration Plugins\com.speedfx.panel"
$trans = "$env:APPDATA\Blackmagic Design\DaVinci Resolve\Support\Fusion\Templates\Edit\Transitions\DavincheR"
$fx = "$env:APPDATA\Blackmagic Design\DaVinci Resolve\Support\Fusion\Templates\Edit\Effects\DavincheR"
$old = ($trans, $fx) -replace 'DavincheR$', 'SpeedFX'
if ($Uninstall) {
    foreach ($d in $old) { if (Test-Path $d) { Remove-Item $d -Recurse -Force } }
    foreach ($d in $plugin, $trans, $fx) { if (Test-Path $d) { Remove-Item $d -Recurse -Force } }
    'DavincheR removed'; return
}
# fuscript is found through the Resolve shortcut in the Start menu
$shell = New-Object -ComObject WScript.Shell
$exe = Get-ChildItem "$env:ProgramData\Microsoft\Windows\Start Menu\Programs" -Recurse -Filter '*.lnk' |
    ForEach-Object { $shell.CreateShortcut($_.FullName).TargetPath } |
    Where-Object { $_ -like '*\Resolve.exe' } | Select-Object -First 1
if (-not $exe) { $exe = "$env:ProgramFiles\Blackmagic Design\DaVinci Resolve\Resolve.exe" }
$fuscript = Join-Path (Split-Path $exe) 'fuscript.exe'
if (-not (Test-Path $fuscript)) { throw "fuscript.exe not found: $fuscript" }
New-Item -ItemType Directory -Force $plugin, $trans, $fx | Out-Null
Copy-Item "$PSScriptRoot\plugin\com.speedfx.panel\*" $plugin -Force
@{ fuscript = $fuscript } | ConvertTo-Json | Out-File "$plugin\config.json" -Encoding utf8
Copy-Item "$PSScriptRoot\templates\Edit\Transitions\SpeedFX\*.setting" $trans -Force
Copy-Item "$PSScriptRoot\templates\Edit\Effects\SpeedFX\*.setting" $fx -Force
$lut = "$support\LUT\SpeedFX"
New-Item -ItemType Directory -Force $lut | Out-Null
Copy-Item "$PSScriptRoot\templates\LUT\SpeedFX\*.cube" $lut -Force
foreach ($d in $old) { if (Test-Path $d) { Remove-Item $d -Recurse -Force } }
# Installed from an administrator console the files would not be writable by the panel's own updater.
foreach ($d in $plugin, $lut) { & icacls $d /grant "$($env:USERNAME):(OI)(CI)M" /T /Q | Out-Null }
'DavincheR installed. Restart DaVinci Resolve.'
