# One-time setup on the Windows PC for fine-tuning on its own GPU (README, "On your PC").
# Run in PowerShell as Administrator, in D:\r:
#   powershell -ExecutionPolicy Bypass -File ai\finetune\local\setup-windows.ps1
# It checks the NVIDIA card, gives Ubuntu (WSL) enough memory, and installs Ubuntu 24.04 if it is missing.
$ErrorActionPreference = "Stop"

Write-Host "1. NVIDIA card" -ForegroundColor Cyan
$smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if (-not $smi) {
  Write-Host "nvidia-smi was not found: install the latest NVIDIA driver (nvidia.com > Drivers, or the GeForce app), restart, and run this again." -ForegroundColor Red
  exit 1
}
& nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader

Write-Host "`n2. Memory for Ubuntu (WSL)" -ForegroundColor Cyan
# By default WSL gets half of the PC's memory (8 GB of 16). Loading the model needs more for a few minutes,
# so Ubuntu may use up to 12 GB plus 16 GB of swap on the disk. Windows keeps the rest.
$cfg = Join-Path $env:USERPROFILE ".wslconfig"
$want = "[wsl2]`r`nmemory=12GB`r`nswap=16GB`r`n"
if (Test-Path $cfg) {
  $now = Get-Content $cfg -Raw
  if ($now -match "(?m)^\s*memory\s*=") {
    Write-Host "$cfg already sets memory; left as it is:"; Write-Host $now
  } else {
    Copy-Item $cfg "$cfg.before-ration" -Force
    if ($now -match "(?m)^\[wsl2\]") { $now = $now -replace "(?m)^\[wsl2\]\s*", "[wsl2]`r`nmemory=12GB`r`nswap=16GB`r`n" } else { $now = $want + $now }
    Set-Content $cfg $now -NoNewline
    Write-Host "Added memory=12GB and swap=16GB to $cfg (the old file is $cfg.before-ration)."
  }
} else {
  Set-Content $cfg $want -NoNewline
  Write-Host "Wrote $cfg (memory=12GB, swap=16GB)."
}

Write-Host "`n3. Ubuntu 24.04" -ForegroundColor Cyan
$list = (wsl --list --quiet 2>$null) -replace "`0", ""
if ($list -match "Ubuntu-24.04") {
  Write-Host "Ubuntu-24.04 is installed."
  wsl --shutdown   # so the new memory setting applies at its next start
} else {
  wsl --install -d Ubuntu-24.04
  Write-Host "`nIf Windows asks for a restart, restart now." -ForegroundColor Yellow
}

Write-Host "`nNext:" -ForegroundColor Green
Write-Host "  a) Open 'Ubuntu 24.04' from the Start menu once and choose a user name and password (any; it is only for Ubuntu)."
Write-Host "  b) In that Ubuntu window:  bash /mnt/d/r/ai/finetune/local/setup-ubuntu.sh"
