# Gives the PC's memory back when an AI run in Ubuntu (WSL) ends (dot-sourced by ai\finetune\local\overnight.ps1,
# ai\bakeoff\bakeoff.ps1 and ai\overnight.ps1). After the 5-hour customer run (26 Nov 2026) the WSL machine, which
# Ubuntu and Docker Desktop share, kept its memory reserved: with 1.9 GB free Ollama could not load even the plain
# model ("failed to allocate CUDA_Host buffer") until WSL was shut down. So a run ends by stopping Ubuntu and, when
# Docker Desktop (the test system) is not running, shutting WSL down too. Ubuntu starts again by itself the next
# time a script or you use it.

function Test-DockerRunning {
  return [bool](Get-Process -Name "Docker Desktop", "com.docker.backend" -ErrorAction SilentlyContinue)
}

function Stop-Ubuntu([string]$Distro) {
  Write-Host "Stopping Ubuntu ($Distro) so its memory goes back to Windows..." -ForegroundColor Cyan
  wsl --terminate $Distro | Out-Null
  if (Test-DockerRunning) {
    # wsl --shutdown would stop Docker Desktop's WSL too, and the test system with it.
    Write-Host "Docker Desktop is running (the test system), so WSL stays on and may keep some memory. When you no longer need the test system, quit Docker Desktop and run: wsl --shutdown" -ForegroundColor Yellow
  } else {
    wsl --shutdown | Out-Null
    Write-Host "WSL is shut down: its memory is free for Ollama again." -ForegroundColor Green
  }
}
