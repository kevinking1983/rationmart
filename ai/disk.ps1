# Free space checks before a long AI run (dot-sourced by ai\finetune\local\overnight.ps1 and ai\bakeoff\bakeoff.ps1).
# Ubuntu's disk is one file (ext4.vhdx) that can live on any drive (the owner moved it to D: on 26 Nov 2026), and a full
# drive broke that file mid-write once (26 Nov 2026), so the runs check the drive it is really on, and Ollama's.

function Get-UbuntuDrive([string]$Name) {
  $key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Lxss"
  $base = Get-ChildItem $key -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath } |
    Where-Object { $_.DistributionName -eq $Name } | Select-Object -First 1 | ForEach-Object { $_.BasePath }
  if ($base) {
    $letter = ("$base" -replace '^\\\\\?\\', '').Substring(0, 1)
    if ($letter -match '^[A-Za-z]$') { return $letter.ToUpper() }
  }
  return "C"
}

function Get-OllamaDrive {
  $dir = $env:OLLAMA_MODELS
  if (-not $dir) { $dir = [Environment]::GetEnvironmentVariable("OLLAMA_MODELS", "User") }
  if ($dir -and ($dir.Substring(0, 1) -match '^[A-Za-z]$')) { return $dir.Substring(0, 1).ToUpper() }
  return $env:SystemDrive.Substring(0, 1).ToUpper()   # Ollama's default: the user's folder
}

# Stops the run (exit 1) when a drive has less free space than the run needs. $Needs: drive letter -> GB.
function Assert-FreeSpace([hashtable]$Needs, [string]$What) {
  $short = @()
  foreach ($d in $Needs.Keys) {
    $free = [math]::Round((Get-PSDrive $d).Free / 1GB)
    if ($free -lt $Needs[$d]) { $short += "${d}: has only $free GB free; $What needs about $($Needs[$d]) GB there." }
  }
  if ($short.Count) { $short | ForEach-Object { Write-Host $_ -ForegroundColor Red }; Write-Host "Free some space and run it again." -ForegroundColor Red; exit 1 }
}

# Several needs on one drive add up.
function Add-Need([hashtable]$Needs, [string]$Drive, [int]$GB) {
  if ($Needs.ContainsKey($Drive)) { $Needs[$Drive] += $GB } else { $Needs[$Drive] = $GB }
  return $Needs
}
