# Called by the scheduled tasks that server-setup.ps1 creates. Makes sure Docker Desktop is running,
# then runs one test-env command in the repository. Output goes to infra\test-env\.logs\server.log.
#   server-run.ps1 start    after Windows signs in: start everything (always, even if stopped before)
#   server-run.ps1 watch    every 10 minutes: restart what is down, unless stopped on purpose
#   server-run.ps1 backup   every night: database and photos, copied to BACKUP_COPY_DIR
param([Parameter(Mandatory = $true)][ValidateSet("start", "watch", "backup")] [string]$Command)

$ErrorActionPreference = "Continue"
$repo = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$logs = Join-Path $PSScriptRoot ".logs"
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$log = Join-Path $logs "server.log"
function Log($line) { Add-Content -Path $log -Encoding UTF8 -Value "$(Get-Date -Format s) [$Command] $line" }

# A stopped environment stays stopped until someone starts it (only the sign-in start overrides).
if ($Command -eq "watch" -and (Test-Path (Join-Path $PSScriptRoot ".workdir\stopped-on-purpose"))) { exit 0 }

# Docker Desktop: start it if needed and wait up to 5 minutes for the engine.
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  $desktop = Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe"
  if (Test-Path $desktop) { Log "starting Docker Desktop"; Start-Process $desktop }
  $ready = $false
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 5
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
  }
  if (-not $ready) { Log "Docker did not start within 5 minutes"; exit 1 }
}

Set-Location $repo
Log "test-env $Command"
# node directly: npm and PowerShell can swallow the "--" before the command.
& node scripts\test-env.mjs $Command 2>&1 | Out-File -FilePath $log -Append -Encoding UTF8
Log "finished with exit code $LASTEXITCODE"
# After the sign-in start, lock the screen: RATION keeps running, but nobody at the PC can use the account.
if ($Command -eq "start") { rundll32.exe user32.dll,LockWorkStation }
