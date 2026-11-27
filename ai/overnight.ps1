# One night of the AI workshop (ai/README.md, "Every night"), from Windows. In PowerShell, in D:\r:
#   powershell -ExecutionPolicy Bypass -File ai\overnight.ps1 [-Until 06:30]
# Keeps Windows awake, runs ai/overnight.sh inside Ubuntu (WSL). CPU only: Ollama and the AI features
# keep running. For the base-model bake-off (GPU) use ai\bakeoff\bakeoff.ps1 on another night. At the end it stops
# Ubuntu (and WSL, when Docker Desktop is not running), so its memory goes back to Windows (ai\wsl.ps1).
param([string]$Until = "06:30", [string]$Distro = "Ubuntu-24.04")
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "wsl.ps1")
Add-Type -Namespace Ration -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
[void][Ration.Power]::SetThreadExecutionState([uint32]"0x80000001")   # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
# Forward slashes: wsl.exe hands the path to Ubuntu's shell, which would eat backslashes ("D:\r" became "D:r").
$wslDir = wsl -d $Distro -- wslpath -a ("$PSScriptRoot" -replace "\\", "/")
if (-not $wslDir) { Write-Host "Ubuntu ($Distro) could not find $PSScriptRoot. Is it installed? (wsl --list --verbose)" -ForegroundColor Red; exit 1 }
$wslDir = "$wslDir".Trim()
wsl -d $Distro -- bash -lc "bash '$wslDir/overnight.sh' $Until"
Write-Host "Done. The morning report is in Ubuntu: ~/ration-ai/reports/ (from Windows: \\wsl$\$Distro\home\<your Ubuntu name>\ration-ai\reports)."
Stop-Ubuntu $Distro
[void][Ration.Power]::SetThreadExecutionState([uint32]"0x80000000")
