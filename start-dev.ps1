param(
  [int]$BackendPort = 8080,
  [int]$FrontendPort = 5173,
  [switch]$StopExisting = $false
)

$ErrorActionPreference = 'Stop'

function Stop-ListeningProcessByPort {
  param([int]$Port)
  $connections = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if (-not $connections) {
    Write-Host "No listening process on port $Port"
    return
  }
  $processIds = $connections | Select-Object -ExpandProperty OwningProcess -Unique
  foreach ($processId in $processIds) {
    try {
      Stop-Process -Id $processId -Force -ErrorAction Stop
      Write-Host "Stopped process $processId on port $Port"
    } catch {
      Write-Host "Failed to stop process $processId on port ${Port}: $($_.Exception.Message)"
    }
  }
}

function Test-PortListening {
  param([int]$Port)
  $connections = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  return $null -ne $connections
}

function Get-NextAvailablePort {
  param(
    [int]$StartPort,
    [int[]]$ReservedPorts = @(),
    [int]$MaxSteps = 100
  )
  $candidate = $StartPort
  for ($i = 0; $i -le $MaxSteps; $i++) {
    if (($ReservedPorts -contains $candidate) -or (Test-PortListening -Port $candidate)) {
      $candidate++
      continue
    }
    return $candidate
  }
  throw "Could not find an available port after checking $MaxSteps ports from $StartPort"
}

$MinJavaVersion = 17

function Get-JdkMajorVersion {
  param([string]$JdkHome)
  if (-not $JdkHome -or -not (Test-Path (Join-Path $JdkHome 'bin\java.exe'))) { return 0 }
  $releaseFile = Join-Path $JdkHome 'release'
  if (-not (Test-Path $releaseFile)) { return 0 }
  $line = Get-Content $releaseFile | Where-Object { $_ -match '^JAVA_VERSION="' } | Select-Object -First 1
  if ($line -match '"(1\.)?(\d+)') { return [int]$Matches[2] }
  return 0
}

function Resolve-JavaHome {
  if ((Get-JdkMajorVersion $env:JAVA_HOME) -ge $MinJavaVersion) { return $env:JAVA_HOME }

  $roots = @(
    'C:\Program Files\Java', 'C:\Program Files\Eclipse Adoptium', 'C:\Program Files\Microsoft',
    'C:\Program Files\Zulu', 'C:\Program Files\Amazon Corretto', 'C:\Program Files\Semeru',
    (Join-Path $env:USERPROFILE '.jdks'), $env:USERPROFILE
  )
  $candidates = foreach ($root in $roots) {
    if ($root -and (Test-Path $root)) {
      Get-ChildItem $root -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(jdk|java|openjdk|temurin|zulu|corretto|microsoft|semeru)' }
    }
  }
  $best = $candidates |
    ForEach-Object { [pscustomobject]@{ Path = $_.FullName; Major = Get-JdkMajorVersion $_.FullName } } |
    Where-Object { $_.Major -ge $MinJavaVersion } |
    Sort-Object Major -Descending | Select-Object -First 1
  if ($best) { return $best.Path }
  return $null
}

$javaHome = Resolve-JavaHome
if (-not $javaHome) {
  throw "JDK $MinJavaVersion or newer is required (current JAVA_HOME: '$env:JAVA_HOME'). Install JDK $MinJavaVersion+ and set JAVA_HOME."
}
$env:JAVA_HOME = $javaHome
$env:PATH = "$(Join-Path $javaHome 'bin');$env:PATH"

$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir  = Join-Path $scriptRoot 'backend'
$frontendDir = Join-Path $scriptRoot 'frontend'

if (-not (Test-Path $backendDir))  { throw "Backend directory not found: $backendDir" }
if (-not (Test-Path $frontendDir)) { throw "Frontend directory not found: $frontendDir" }

if ($StopExisting) {
  Stop-ListeningProcessByPort -Port $BackendPort
  Stop-ListeningProcessByPort -Port $FrontendPort
}

$requestedBackendPort  = $BackendPort
$requestedFrontendPort = $FrontendPort

$BackendPort  = Get-NextAvailablePort -StartPort $BackendPort
$FrontendPort = Get-NextAvailablePort -StartPort $FrontendPort -ReservedPorts @($BackendPort)

if ($BackendPort  -ne $requestedBackendPort)  { Write-Host "Backend port $requestedBackendPort is occupied. Switched to $BackendPort" }
if ($FrontendPort -ne $requestedFrontendPort) { Write-Host "Frontend port $requestedFrontendPort is occupied. Switched to $FrontendPort" }

Write-Host ""
Write-Host "=== Lightning Memory Master - Dev Start ===" -ForegroundColor Cyan
Write-Host "  Backend   : http://localhost:$BackendPort" -ForegroundColor Green
Write-Host "  Frontend  : http://localhost:$FrontendPort" -ForegroundColor Green
Write-Host "  H2 Console: http://localhost:$BackendPort/h2-console" -ForegroundColor DarkGray
Write-Host "  JAVA_HOME : $javaHome" -ForegroundColor DarkGray
Write-Host "  Data dir  : $(if ($env:APP_DATA_DIR) { $env:APP_DATA_DIR } else { Join-Path $backendDir 'data' })" -ForegroundColor DarkGray
Write-Host "  HTTP proxy: $(if ($env:APP_HTTP_PROXY) { $env:APP_HTTP_PROXY } else { '(none, configure it on the history page network proxy settings, or set APP_HTTP_PROXY)' })" -ForegroundColor DarkGray
Write-Host ""

# --- Start backend ---
$backendJob = Start-Job -Name 'lmm-backend' -ScriptBlock {
  param([string]$Dir, [int]$Port, [int]$UiPort)
  Set-Location $Dir
  $env:SERVER_PORT = $Port.ToString()
  if (-not $env:APP_DATA_DIR) { $env:APP_DATA_DIR = Join-Path $Dir 'data' }
  & (Join-Path $Dir 'mvnw.cmd') spring-boot:run "-Dspring-boot.run.jvmArguments=-Dserver.port=$Port -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8" 2>&1 | ForEach-Object { $_.ToString() }
} -ArgumentList $backendDir, $BackendPort, $FrontendPort

# --- Wait for backend ---
Write-Host "Waiting for backend on port $BackendPort..." -ForegroundColor Yellow
$maxWait = 120
$waited  = 0
$ready   = $false

while ($waited -lt $maxWait) {
  Receive-Job -Job $backendJob -ErrorAction SilentlyContinue | ForEach-Object {
    Write-Host "[backend] $_"
  }
  if (Test-PortListening -Port $BackendPort) { $ready = $true; break }
  Start-Sleep -Seconds 1
  $waited++
  if ($waited % 10 -eq 0) {
    Write-Host "  still waiting... ($waited s)" -ForegroundColor DarkGray
  }
}

if (-not $ready) {
  Write-Host "Backend did not start within $maxWait seconds. Starting frontend anyway." -ForegroundColor Yellow
} else {
  Write-Host "Backend ready after $waited s." -ForegroundColor Green
}

# --- Start frontend ---
$frontendJob = Start-Job -Name 'lmm-frontend' -ScriptBlock {
  param([string]$Dir, [int]$ApiPort, [int]$Port)
  Set-Location $Dir
  $env:VITE_API_TARGET = "http://localhost:$ApiPort"
  $env:PORT = $Port.ToString()
  & npm run dev -- --host 0.0.0.0 --port $Port 2>&1 | ForEach-Object { $_.ToString() }
} -ArgumentList $frontendDir, $BackendPort, $FrontendPort

Write-Host ""
Write-Host "Both services started. Press Ctrl+C to stop." -ForegroundColor Cyan
Write-Host "  To stop without Ctrl+C: .\stop-dev.ps1" -ForegroundColor DarkGray
Write-Host ""

$backendStopReported  = $false
$frontendStopReported = $false

try {
  while ($true) {
    $hadOutput = $false

    Receive-Job -Job $backendJob -ErrorAction SilentlyContinue | ForEach-Object {
      $hadOutput = $true
      Write-Host "[backend] $_"
    }

    Receive-Job -Job $frontendJob -ErrorAction SilentlyContinue | ForEach-Object {
      $hadOutput = $true
      Write-Host "[frontend] $_"
    }

    $backendDone  = $backendJob.State  -in @('Completed', 'Failed', 'Stopped')
    $frontendDone = $frontendJob.State -in @('Completed', 'Failed', 'Stopped')

    if ($backendDone -and -not $backendStopReported) {
      $backendStopReported = $true
      Write-Host ""
      Write-Host "[!] Backend process stopped unexpectedly. Check output above." -ForegroundColor Red
    }
    if ($frontendDone -and -not $frontendStopReported) {
      $frontendStopReported = $true
      Write-Host ""
      Write-Host "[!] Frontend process stopped unexpectedly." -ForegroundColor Red
    }

    if ($backendDone -and $frontendDone) { break }

    if (-not $hadOutput) { Start-Sleep -Milliseconds 250 }
  }
}
finally {
  Write-Host ""
  Write-Host "Process states: backend=$($backendJob.State), frontend=$($frontendJob.State)" -ForegroundColor DarkGray

  if ($backendJob.State -notin @('Completed', 'Failed', 'Stopped')) {
    Stop-Job -Job $backendJob -Force -ErrorAction SilentlyContinue
  }
  if ($frontendJob.State -notin @('Completed', 'Failed', 'Stopped')) {
    Stop-Job -Job $frontendJob -Force -ErrorAction SilentlyContinue
  }

  Remove-Job -Job $backendJob, $frontendJob -Force -ErrorAction SilentlyContinue
  Write-Host "Services stopped." -ForegroundColor Yellow
}
