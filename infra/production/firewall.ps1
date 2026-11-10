# Keeps the database, the API and the Consoles of every RATION system on this computer to this
# computer: Windows Firewall blocks other devices (on your Wi-Fi or anywhere else) from reaching
# their ports. The Cloudflare Tunnel, Tailscale and this computer's own browser are not affected
# (they connect from this computer itself). Run once, in PowerShell opened as Administrator, from
# the main project folder:
#   powershell -ExecutionPolicy Bypass -File infra\production\firewall.ps1
# To undo:  ... firewall.ps1 -Remove
# server-setup.ps1 runs it too. The ports are the systems' own (scripts/prod.mjs, the test
# system's profile.mjs, Console 2's service/system.mjs); scripts/system/firewall.test.mjs checks
# that every one of them is here.
param([switch]$Remove)

$ErrorActionPreference = "Stop"
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Write-Host "Open PowerShell as Administrator (right-click > Run as administrator) and run this again." -ForegroundColor Red; exit 1 }

$name = "RATION: this computer only"
$ports = @(
  # Production: API, database, shadow database, function inspector, website, Console 1
  56321, 56322, 56320, 8283, 3300, 3400,
  # Test system: API, database, shadow database, function inspector, website, Console
  55321, 55322, 55320, 8183, 3100, 3200,
  # Console 2: production console and service, the test system's service
  3500, 3501, 3601,
  # The developer stack (npm run oss:start): API, database, shadow database, website, console
  54321, 54322, 54320, 3000, 3001
)

Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
if ($Remove) {
  Write-Host "Removed the firewall rule '$name'. Other devices can reach those ports again if a program listens on them."
  exit 0
}

New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Block -Protocol TCP -LocalPort $ports -Profile Any `
  -Description "RATION's database, API and Consoles answer only on this computer; the internet reaches them through the Cloudflare Tunnel or Tailscale." | Out-Null
Write-Host "Done: other devices can no longer reach ports $($ports -join ', ') on this computer." -ForegroundColor Green
Write-Host "Check from your phone on the same Wi-Fi: http://<this computer's IP>:3300 should not open (ipconfig shows the IP)."
