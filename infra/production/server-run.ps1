# Called by the scheduled tasks that server-setup.ps1 creates. Runs one command on the systems that
# should be running (the active system, and production when it stays on; see scripts/systems.mjs).
# Output goes to infra\production\.logs\server.log; an attached part's own output goes to its own
# log (scripts/system/systems.mjs), so nothing about a part stays in this folder.
#   server-run.ps1 start    after Windows signs in: start them (always, even if stopped before)
#   server-run.ps1 watch    every 10 minutes: restart what is down, unless stopped on purpose
#   server-run.ps1 backup   every night: database and photos, copied to BACKUP_COPY_DIR
param([Parameter(Mandatory = $true)][ValidateSet("start", "watch", "backup")] [string]$Command)

$ErrorActionPreference = "Continue"
$repo = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$logs = Join-Path $PSScriptRoot ".logs"
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$log = Join-Path $logs "server.log"
function Log($line) { Add-Content -LiteralPath $log -Encoding UTF8 -Value "$(Get-Date -Format s) [$Command] $line" }

# Docker Desktop: start it if needed and wait up to 5 minutes for the engine. The 10-minute check
# leaves that to each system: a system stopped on purpose needs no Docker, and one that is down
# starts Docker Desktop itself when it starts again.
if ($Command -ne "watch") {
  docker info *> $null
  if ($LASTEXITCODE -ne 0) {
    $desktop = Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe"
    if (Test-Path -LiteralPath $desktop) { Log "starting Docker Desktop"; Start-Process -FilePath $desktop }
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
      Start-Sleep -Seconds 5
      docker info *> $null
      if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    }
    if (-not $ready) { Log "Docker did not start within 5 minutes"; exit 1 }
  }
}

Set-Location -LiteralPath $repo
Log "systems $Command"
# node directly: npm and PowerShell can swallow the "--" before the command.
& node scripts\systems.mjs $Command 2>&1 | Out-File -LiteralPath $log -Append -Encoding UTF8
$code = $LASTEXITCODE
Log "finished with exit code $code"
# After the sign-in start, lock the screen: RATION keeps running, but nobody at the PC can use the account.
if ($Command -eq "start") { rundll32.exe user32.dll,LockWorkStation }
exit $code
