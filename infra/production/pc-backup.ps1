# The owner's PC keeps its own copy of production's backups, made on the cloud server every night.
# Whenever this PC is on, an hourly scheduled task copies what is new over Tailscale, encrypted with
# your password, into the folder you choose (default D:\ration-backups), keeping 30 days. Photos are
# copied only when new or changed. The Business Console warns when this PC has not copied a backup
# for 3 days. See infra\production\README.md, "Backups on your PC".
#
# In PowerShell (not as Administrator), in the project folder:
#   powershell -ExecutionPolicy Bypass -File infra\production\pc-backup.ps1 setup     once: folder, password, key, task
#   powershell -ExecutionPolicy Bypass -File infra\production\pc-backup.ps1 run       copy now (what the task runs)
#   powershell -ExecutionPolicy Bypass -File infra\production\pc-backup.ps1 status    what is copied here
#   powershell -ExecutionPolicy Bypass -File infra\production\pc-backup.ps1 open <name> [-To <folder>]
#                                                         decrypt one backup for a restore (asks the password)
#   powershell -ExecutionPolicy Bypass -File infra\production\pc-backup.ps1 remove    take the task away
#
# The password: you type it here, never in a chat or a file. Windows keeps it for the hourly task in
# its own protected store (only your Windows account on this PC can read it). Write it down and keep it
# with your private copy of secrets.json: without it the copies cannot be opened.
param(
  [Parameter(Position = 0)][ValidateSet("setup", "run", "status", "open", "remove")][string]$Command = "run",
  [Parameter(Position = 1)][string]$Name,
  [string]$To,
  [string]$Server,
  [string]$Folder
)

$ErrorActionPreference = "Stop"
# PowerShell 7 passes an empty argument as "" literally otherwise (ssh-keygen's empty passphrase).
$PSNativeCommandArgumentPassing = "Legacy"
$repo = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$store = Join-Path $env:LOCALAPPDATA "RationMart"
$config = Join-Path $store "backup-pull.json"
$secret = Join-Path $store "backup-password.dpapi"
$taskName = "RationMart backup copy"
$keyFile = Join-Path $env:USERPROFILE ".ssh\rationmart-backup"

function Plain($secure) {
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
function Pull([string[]]$Arguments, [string]$Password) {
  $env:RATION_BACKUP_PASSWORD = $Password
  try {
    Push-Location -LiteralPath $repo
    & node scripts\backup-pull.mjs @Arguments | Out-Host
    return $LASTEXITCODE
  } finally {
    Pop-Location
    Remove-Item Env:\RATION_BACKUP_PASSWORD -ErrorAction SilentlyContinue
  }
}

switch ($Command) {
  "setup" {
    if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
      Write-Host "Windows' OpenSSH client is missing: Settings > Apps > Optional features > Add a feature > OpenSSH Client, then run this again." -ForegroundColor Red; exit 1
    }
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host "Node.js is missing (it runs the copy)." -ForegroundColor Red; exit 1 }
    New-Item -ItemType Directory -Force -Path $store | Out-Null
    $old = if (Test-Path -LiteralPath $config) { Get-Content -LiteralPath $config -Raw | ConvertFrom-Json } else { $null }

    if (-not $Folder) {
      $default = if ($old) { $old.folder } else { "D:\ration-backups" }
      $Folder = Read-Host "Folder for the backups [$default]"
      if (-not $Folder) { $Folder = $default }
    }
    if (-not [IO.Path]::IsPathRooted($Folder)) { Write-Host "Give a full path, for example D:\ration-backups." -ForegroundColor Red; exit 1 }
    if (-not $Server) {
      $default = if ($old) { $old.server } else { "ration-server" }
      $Server = Read-Host "The server's Tailscale name [$default]"
      if (-not $Server) { $Server = $default }
    }
    New-Item -ItemType Directory -Force -Path $Folder | Out-Null

    Write-Host "`n==> The password for the backups (at least 8 characters; typed here only)" -ForegroundColor Green
    $first = Read-Host "Password" -AsSecureString
    $again = Read-Host "Once more" -AsSecureString
    $p1 = Plain $first; $p2 = Plain $again
    if ($p1 -ne $p2) { Write-Host "The two passwords differ. Nothing was changed." -ForegroundColor Red; exit 1 }
    if ($p1.Length -lt 8) { Write-Host "At least 8 characters, please. Nothing was changed." -ForegroundColor Red; exit 1 }

    # The settings (never the password).
    [ordered]@{ server = $Server; user = "ration"; key = $keyFile; folder = $Folder; keepDays = 30 } | ConvertTo-Json | Set-Content -LiteralPath $config -Encoding UTF8
    if (-not (Test-Path -LiteralPath $keyFile)) {
      New-Item -ItemType Directory -Force -Path (Split-Path $keyFile) | Out-Null
      & ssh-keygen -q -t ed25519 -N '""' -C "rationmart-backup" -f $keyFile
      if ($LASTEXITCODE -ne 0) { Write-Host "ssh-keygen failed." -ForegroundColor Red; exit 1 }
    }
    # The folder's key is made from the password (or the password is checked against it).
    if ((Pull @("check") $p1) -ne 0) { exit 1 }
    # Windows keeps the password for the task, readable only by this Windows account on this PC.
    $first | ConvertFrom-SecureString | Set-Content -LiteralPath $secret -Encoding ASCII
    $p1 = $null; $p2 = $null

    Write-Host "`n==> The hourly task '$taskName'" -ForegroundColor Green
    $user = "$env:USERDOMAIN\$env:USERNAME"
    $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" run"
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Hours 1)
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 6)
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $taskName -Description "Copies RationMart's newest backups from the cloud server over Tailscale, encrypted, into $Folder (30 days kept)." -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null

    $pub = (Get-Content -LiteralPath "$keyFile.pub" -Raw).Trim()
    Write-Host "`nDone on this PC. One step on the server (it lets this PC's key fetch backups, nothing else):" -ForegroundColor Green
    Write-Host "  ssh root@$Server `"bash /home/ration/ration/infra/production/linux/server-setup.sh --pc-key '$pub'`""
    Write-Host "Then copy once now to check:  powershell -ExecutionPolicy Bypass -File infra\production\pc-backup.ps1 run"
    Write-Host "The copies are in $Folder; what each run did is in $Folder\pull.log."
  }
  "run" {
    if (-not (Test-Path -LiteralPath $secret)) { Write-Host "Not set up yet: run pc-backup.ps1 setup first." -ForegroundColor Red; exit 1 }
    $secure = Get-Content -LiteralPath $secret | ConvertTo-SecureString
    exit (Pull @("pull") (Plain $secure))
  }
  "status" {
    Push-Location -LiteralPath $repo
    try { & node scripts\backup-pull.mjs status; exit $LASTEXITCODE } finally { Pop-Location }
  }
  "open" {
    if (-not $Name) { Write-Host "Say which backup: pc-backup.ps1 open <name> (status lists them)." -ForegroundColor Red; exit 1 }
    $secure = Read-Host "The backup password" -AsSecureString
    $args2 = @("open", $Name)
    if ($To) { $args2 += @("--to", $To) }
    exit (Pull $args2 (Plain $secure))
  }
  "remove" {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $secret -Force -ErrorAction SilentlyContinue
    Write-Host "Removed the task and the stored password. The copies in the folder are kept (they need the password to open)."
  }
}
