# Makes this Windows computer RATION's always-on server. Run once, in PowerShell opened as
# Administrator, from the main project folder:
#   powershell -ExecutionPolicy Bypass -File infra\production\server-setup.ps1
# To undo the scheduled tasks:  ... server-setup.ps1 -Remove
# The tasks act on the active system (npm run switch -- <name>; production when nothing else was
# chosen), and on production too once it stays on. They replace older RATION tasks of the same
# names. See infra\production\README.md for the steps around it (Docker Desktop, sign-in, backups
# copy, alerts).
param([switch]$Remove)

$ErrorActionPreference = "Stop"
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Write-Host "Open PowerShell as Administrator (right-click > Run as administrator) and run this again." -ForegroundColor Red; exit 1 }

$runner = Join-Path $PSScriptRoot "server-run.ps1"
$user = "$env:USERDOMAIN\$env:USERNAME"
$names = "RATION start", "RATION watch", "RATION backup"

if ($Remove) {
  foreach ($n in $names) { Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue }
  Write-Host "Removed the RATION scheduled tasks. Power and update settings were left as they are."
  exit 0
}

Write-Host "`n==> Never sleep while plugged in (the screen may still turn off)" -ForegroundColor Green
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /change monitor-timeout-ac 10
# Closing the laptop lid while plugged in does nothing (keeps serving).
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT

Write-Host "`n==> Windows Update restarts only at night (active hours 07:00 to 23:00)" -ForegroundColor Green
$wu = "HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings"
New-Item -Path $wu -Force | Out-Null
Set-ItemProperty -Path $wu -Name ActiveHoursStart -Value 7 -Type DWord
Set-ItemProperty -Path $wu -Name ActiveHoursEnd -Value 23 -Type DWord

Write-Host "`n==> The database, API and Consoles answer only on this computer (Windows Firewall)" -ForegroundColor Green
& (Join-Path $PSScriptRoot "firewall.ps1")

Write-Host "`n==> Scheduled tasks" -ForegroundColor Green
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
# The script's path is quoted: the project folder may contain spaces.
function Action($cmd) { New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File `"$runner`" $cmd" }

$atLogon = New-ScheduledTaskTrigger -AtLogOn -User $user
$atLogon.Delay = "PT2M"
Register-ScheduledTask -TaskName "RATION start" -Description "Starts the active RATION system after Windows signs in." -Action (Action "start") -Trigger $atLogon -Settings $settings -Principal $principal -Force | Out-Null

$every10 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(10) -RepetitionInterval (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName "RATION watch" -Description "Every 10 minutes: restarts parts of the active RATION system that are down (not if stopped on purpose)." -Action (Action "watch") -Trigger $every10 -Settings $settings -Principal $principal -Force | Out-Null

$nightly = New-ScheduledTaskTrigger -Daily -At 3:30am
Register-ScheduledTask -TaskName "RATION backup" -Description "Every night: database and photos backup of the active RATION system, copied to BACKUP_COPY_DIR." -Action (Action "backup") -Trigger $nightly -Settings $settings -Principal $principal -Force | Out-Null

Write-Host "  RATION start   - 2 minutes after you sign in"
Write-Host "  RATION watch   - every 10 minutes"
Write-Host "  RATION backup  - every night at 03:30"
Write-Host "  They act on the active system: node scripts\systems.mjs active"
Write-Host "`nDone. Still to do by hand (infra\production\README.md, 'Running it as the server'):" -ForegroundColor Green
Write-Host "  1. Docker Desktop > Settings > General > tick 'Start Docker Desktop when you sign in'."
Write-Host "  2. Sign in automatically after a restart (Sysinternals Autologon), so the tasks run."
Write-Host "  3. BACKUP_COPY_DIR in infra\production\production.env (e.g. a Google Drive folder)."
Write-Host "  4. An outside 'is it up?' check with phone alerts (UptimeRobot)."
Write-Host "Logs: infra\production\.logs\server.log (one line per system and task; an attached part keeps its own output in its own log), and each system's watch.log"
