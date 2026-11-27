# Fine-tune the local model on this PC's own GPU overnight (README, "On your PC").
# In PowerShell (not as Administrator), in D:\r:
#   powershell -ExecutionPolicy Bypass -File ai\finetune\local\overnight.ps1            a whole run (6 to 10 hours)
#   powershell -ExecutionPolicy Bypass -File ai\finetune\local\overnight.ps1 -Trial     a 30-minute check first
#   powershell -ExecutionPolicy Bypass -File ai\finetune\local\overnight.ps1 -Customer  the customer app's AI only (3 to 5 hours)
#      (shopping assistant, AI search, shopping list to cart: local/customer.json). The new model is kept only if it is
#      not worse than the plain one in English on any of the three and better in English overall (English decides, for
#      now; the other languages are measured, not counted), and is installed as "ration-customer"
#      ("ration-assistant" stays the name of the full model). -Customer -Trial checks it in about 20 minutes.
# What it does: stops Ollama (it holds the GPU's memory), keeps Windows awake while it runs (not the screen),
# runs ai/finetune/local/run.sh inside Ubuntu, stops Ubuntu (and WSL, when Docker Desktop is not running) so its memory
# goes back to Windows (ai\wsl.ps1), starts Ollama again, and, if a new model file was made,
# installs it in Ollama as "ration-assistant" (your AI cards keep using qwen3.5:4b until you switch them).
#   -Base gemma4:e4b   the plain Ollama model whose prompt format the new file copies, when ~/ration-ft/settings.json
#                      trains another model than Qwen 3.5 4B (its MODEL_ID); the default is qwen3.5:4b
param([switch]$Trial, [switch]$Customer, [string]$Distro = "Ubuntu-24.04", [string]$Base = "qwen3.5:4b")
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path

# Keep Windows awake while this script runs (released when it ends). Closing a laptop's lid still follows
# the lid setting: keep the lid open, or set "When I close the lid" to "Do nothing" when plugged in.
Add-Type -Namespace Ration -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
[void][Ration.Power]::SetThreadExecutionState([uint32]"0x80000001")   # ES_CONTINUOUS | ES_SYSTEM_REQUIRED

# Making the model file writes about 20 GB into Ubuntu's disk for a while, and installing it copies a few GB into
# Ollama's folder. A full drive broke Ubuntu's disk mid-write on the owner's PC (26 Nov 2026), so the run stops early
# instead, checking the drives they are really on (ai\disk.ps1).
. (Join-Path $repo "ai\disk.ps1")
. (Join-Path $repo "ai\wsl.ps1")
$needs = Add-Need @{} (Get-UbuntuDrive $Distro) 30
$needs = Add-Need $needs (Get-OllamaDrive) 10
Assert-FreeSpace $needs "this run"

$power = Get-CimInstance -ClassName BatteryStatus -Namespace root/wmi -ErrorAction SilentlyContinue | Select-Object -First 1
if ($power -and -not $power.PowerOnline) { Write-Host "The laptop is on battery: plug it in before a long run." -ForegroundColor Yellow }

Write-Host "Stopping Ollama so the GPU's memory is free (the AI features on this PC pause until it is back)..." -ForegroundColor Cyan
Get-Process -Name "ollama*" -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 3

# Forward slashes: wsl.exe hands the path to Ubuntu's shell, which would eat backslashes ("D:\r" became "D:r").
$wslDir = wsl -d $Distro -- wslpath -a ("$PSScriptRoot" -replace "\\", "/")
if (-not $wslDir) { Write-Host "Ubuntu ($Distro) could not find $PSScriptRoot. Is it installed? (wsl --list --verbose)" -ForegroundColor Red; exit 1 }
$wslDir = "$wslDir".Trim()
$mode = ""
if ($Trial) { $mode = "--trial" }
if ($Customer) { $mode = "$mode --customer".Trim() }
$started = Get-Date
Write-Host "Started $($started.ToString('HH:mm')). The log is in Ubuntu: ~/ration-ft/runs/ (newest file). You can close this window only by stopping the run." -ForegroundColor Cyan
wsl -d $Distro -- bash -lc "bash '$wslDir/run.sh' $mode"
$code = $LASTEXITCODE
Write-Host ("Finished after {0:N1} hours." -f ((Get-Date) - $started).TotalHours)
# Ubuntu keeps the training's memory until it is stopped; Ollama needs it to load the model (26 Nov 2026).
Stop-Ubuntu $Distro

Write-Host "Starting Ollama again..." -ForegroundColor Cyan
$app = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama app.exe"
if (Test-Path $app) { Start-Process $app } else { Start-Process "ollama" -ArgumentList "serve" -WindowStyle Hidden }
Start-Sleep -Seconds 8

$name = $(if ($Customer) { "ration-customer" } else { "ration-assistant" })
if ($Trial) { $name = "$name-trial" }
# The customer-only model is tested on, and set on the cards of, its three features only.
$only = @()
if ($Customer) { $only = @("--features", "assistant,smart_search,list_to_cart") }
$gguf = "D:\ollama-models\$name-q4_k_m.gguf"
if ($code -eq 0 -and (Test-Path $gguf) -and ((Get-Item $gguf).LastWriteTime -gt $started)) {
  Write-Host "Installing the new model in Ollama as '$name' (it sends one test request per feature)..." -ForegroundColor Cyan
  Push-Location $repo
  node scripts\ai\install-tuned-model.mjs $gguf --name $name --base $Base @only
  Pop-Location
  if ($Trial) { Write-Host "Trial done: everything works. Remove the trial model with: ollama rm $name" -ForegroundColor Green }
  else { Write-Host "Done. Next: set Local model = $name on the AI cards it lists (test system first)." -ForegroundColor Green }
} elseif ($code -eq 0 -and $Trial) {
  Write-Host "Trial done: installing, measuring and training all work on this PC (a 10-minute training is not expected to beat the plain model). Start the whole run tonight." -ForegroundColor Green
} elseif ($code -eq 0) {
  Write-Host "Done, with no new model file: the plain model is kept (the end of the log says why)." -ForegroundColor Green
} else {
  Write-Host "The run stopped with an error (the end of the log says what). Run this again: it carries on from the last save." -ForegroundColor Red
}
[void][Ration.Power]::SetThreadExecutionState([uint32]"0x80000000")   # ES_CONTINUOUS: back to normal
