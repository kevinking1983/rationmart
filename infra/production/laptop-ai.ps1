# Lets the cloud server use the AI on this laptop (Ollama) over Tailscale, and nothing else reach it.
# Run once, in PowerShell opened as Administrator, in the project folder:
#   powershell -ExecutionPolicy Bypass -File infra\production\laptop-ai.ps1
# To undo:  ... laptop-ai.ps1 -Remove
#
# What it does:
#   1. Ollama listens on the network too (OLLAMA_HOST=0.0.0.0:11434 for your Windows account), not only on
#      this laptop. Quit Ollama (tray icon > Quit) and open it again afterwards.
#   2. Windows Firewall: port 11434 answers only to your Tailscale network (100.64.0.0/10, fd7a:115c:a1e0::/48);
#      your Wi-Fi and the internet are blocked.
#   3. It prints the line for the server's production.env: OLLAMA_URL=http://<this laptop's Tailscale IP>:11434
# While the laptop is off or asleep, the server hides the customers' AI buttons by itself (a fixed rule,
# Console > Settings > Cloud server) and shows them again when the laptop answers.
param([switch]$Remove)

$ErrorActionPreference = "Stop"
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Write-Host "Open PowerShell as Administrator (right-click > Run as administrator) and run this again." -ForegroundColor Red; exit 1 }

$allow = "RationMart: Ollama for the cloud server (Tailscale only)"
$block = "RationMart: Ollama not from Wi-Fi or the internet"
Get-NetFirewallRule -DisplayName $allow -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Get-NetFirewallRule -DisplayName $block -ErrorAction SilentlyContinue | Remove-NetFirewallRule

if ($Remove) {
  [Environment]::SetEnvironmentVariable("OLLAMA_HOST", $null, "User")
  Write-Host "Removed: Ollama listens on this laptop only again (after you quit and reopen it), and the firewall rules are gone."
  exit 0
}

[Environment]::SetEnvironmentVariable("OLLAMA_HOST", "0.0.0.0:11434", "User")
New-NetFirewallRule -DisplayName $allow -Direction Inbound -Action Allow -Protocol TCP -LocalPort 11434 -RemoteAddress "100.64.0.0/10", "fd7a:115c:a1e0::/48" -Profile Any | Out-Null
# A block rule wins over any allow rule Ollama's installer may have made: everything outside Tailscale.
New-NetFirewallRule -DisplayName $block -Direction Inbound -Action Block -Protocol TCP -LocalPort 11434 `
  -RemoteAddress "0.0.0.0-100.63.255.255", "100.128.0.0-255.255.255.255", "::-fd7a:115c:a1df:ffff:ffff:ffff:ffff:ffff", "fd7a:115c:a1e1::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff" -Profile Any | Out-Null

$ts = Get-Command tailscale -ErrorAction SilentlyContinue
if (-not $ts -and (Test-Path "C:\Program Files\Tailscale\tailscale.exe")) { $ts = "C:\Program Files\Tailscale\tailscale.exe" }
$ip = if ($ts) { (& $ts ip -4 2>$null | Select-Object -First 1) } else { $null }

Write-Host "`nDone. Now:" -ForegroundColor Green
Write-Host "  1. Quit Ollama (the llama icon by the clock > Quit) and open it again, so it listens for the server."
if ($ip) {
  Write-Host "  2. In the server's infra/production/production.env:  OLLAMA_URL=http://$($ip):11434"
} else {
  Write-Host "  2. Tailscale is not running here: open it, then run this again to see the server's OLLAMA_URL line."
}
Write-Host "  3. On the server: npm run prod -- start, then npm run prod -- ai-check (it should say the laptop's AI answers)."
