# The base-model bake-off, one night of it (ai/README.md, "The bake-off"). In PowerShell, in D:\r:
#   powershell -ExecutionPolicy Bypass -File ai\bakeoff\bakeoff.ps1 [-TuneUntil 03:30] [-Until 06:45] [-Limit 60] [-Only qwen3.5-2b]
# 1. Stops Ollama (it holds the GPU's memory) and fine-tunes the next candidates in Ubuntu until -TuneUntil.
# 2. Starts Ollama, pulls each candidate's plain model and installs every new fine-tuned file as bakeoff-<name>.
# 3. Measures the candidates through Ollama until -Until (-Limit: test cases per job, eval.ts's first).
# 4. Writes the report: ~/ration-ai/bakeoff/report.md in Ubuntu. Run it again the next nights: it carries on.
# After the fine-tuning and at the end it stops Ubuntu (and WSL, when Docker Desktop is not running), so its memory goes
# back to Windows for Ollama (ai\wsl.ps1). Each job's winner is picked on its English test cases (English decides, for now).
param([string]$TuneUntil = "03:30", [string]$Until = "06:45", [int]$Limit = 0, [string]$Only = "", [string]$Distro = "Ubuntu-24.04")
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Add-Type -Namespace Ration -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
[void][Ration.Power]::SetThreadExecutionState([uint32]"0x80000001")
# Forward slashes: wsl.exe hands the path to Ubuntu's shell, which would eat backslashes ("D:\r" became "D:r").
$wslRepo = wsl -d $Distro -- wslpath -a ("$repo" -replace "\\", "/")
if (-not $wslRepo) { Write-Host "Ubuntu ($Distro) could not find $repo. Is it installed? (wsl --list --verbose)" -ForegroundColor Red; exit 1 }
$wslRepo = "$wslRepo".Trim()
# Every candidate's training copy goes into Ubuntu's disk and its plain and tuned models into Ollama's folder
# (about 100 GB in all); a full drive broke Ubuntu's disk once, so a night stops early instead (ai\disk.ps1).
. (Join-Path $repo "ai\disk.ps1")
. (Join-Path $repo "ai\wsl.ps1")
$needs = Add-Need @{} (Get-UbuntuDrive $Distro) 60
$needs = Add-Need $needs (Get-OllamaDrive) 40
Assert-FreeSpace $needs "the bake-off"
$py = "~/ration-ai/venv/bin/python -m ai.bakeoff.run"
$only = $(if ($Only) { "--only $Only" } else { "" })
$limit = $(if ($Limit -gt 0) { "--limit $Limit" } else { "" })

Write-Host "Stopping Ollama so the GPU's memory is free..." -ForegroundColor Cyan
Get-Process -Name "ollama*" -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 3
wsl -d $Distro -- bash -lc "cd '$wslRepo' && $py tune --until $TuneUntil $only"
# The fine-tuning's memory goes back to Windows before Ollama loads the models (Ubuntu starts again for the next steps).
Stop-Ubuntu $Distro

Write-Host "Starting Ollama again..." -ForegroundColor Cyan
$app = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama app.exe"
if (Test-Path $app) { Start-Process $app } else { Start-Process "ollama" -ArgumentList "serve" -WindowStyle Hidden }
Start-Sleep -Seconds 8
$plan = wsl -d $Distro -- bash -lc "cd '$wslRepo' && $py install-plan"
foreach ($line in $plan) {
  $f = $line -split "`t"
  if ($f.Count -lt 4) { continue }
  if ($Only -and $f[0] -ne $Only) { continue }
  Write-Host "Pulling $($f[2]) ..." -ForegroundColor Cyan
  ollama pull $f[2]
  if ($f[1] -and (Test-Path $f[1]) -and -not ((ollama list) -match [regex]::Escape($f[3]))) {
    Push-Location $repo
    node scripts\ai\install-tuned-model.mjs $f[1] --name $f[3] --base $f[2]
    Pop-Location
  }
}
wsl -d $Distro -- bash -lc "cd '$wslRepo' && $py measure --until $Until --ollama auto $limit $only && $py report"
Stop-Ubuntu $Distro
[void][Ration.Power]::SetThreadExecutionState([uint32]"0x80000000")
