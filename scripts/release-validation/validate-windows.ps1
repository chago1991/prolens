# Copyright (c) Freelens Authors. All rights reserved.
# Licensed under MIT License. See LICENSE in root directory for more information.
#
# Validates a Windows installer of ProLens: Authenticode signatures and
# timestamps, a silent per-user install, metadata, the first launch,
# uninstall, reinstall and, given a previous installer, an upgrade.
#
#   validate-windows.ps1 -Installer ProLens-<v>-windows-x64.exe [-ExpectSigned] [-PreviousInstaller <exe>]

param(
  [Parameter(Mandatory = $true)][string]$Installer,
  [switch]$ExpectSigned,
  [string]$PreviousInstaller = "",
  [int]$StartupTimeout = 90,
  [int]$DebugPort = 9333
)

$ErrorActionPreference = "Stop"
$script:failures = 0
$installDir = Join-Path $env:LOCALAPPDATA "Programs\ProLens"
$exe = Join-Path $installDir "ProLens.exe"
$shortcut = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\ProLens.lnk"

function Pass($m) { Write-Host "PASS: $m" }
function Note($m) { Write-Host "NOTE: $m" }
function Fail($m) {
  Write-Host "FAIL: $m"
  if ($env:GITHUB_ACTIONS) { Write-Host "::error::$m" }
  $script:failures++
}

function Test-Signature($file, $label) {
  $s = Get-AuthenticodeSignature -LiteralPath $file
  if (-not $ExpectSigned) { return $s.Status -eq "Valid" }
  if ($s.Status -ne "Valid") { Fail "$label is not validly signed ($($s.Status))"; return $false }
  if (-not $s.TimeStamperCertificate) { Fail "$label signature has no timestamp"; return $false }
  return $true
}

function Get-UninstallEntry {
  Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like "ProLens*" } | Select-Object -First 1
}

function Install($file) {
  # /currentuser installs per user, which needs no elevation.
  $p = Start-Process -FilePath $file -ArgumentList "/S", "/currentuser" -Wait -PassThru
  if ($p.ExitCode -ne 0) { Fail "installer $([IO.Path]::GetFileName($file)) exited with $($p.ExitCode)"; return $false }
  if (-not (Test-Path $exe)) { Fail "ProLens.exe is missing after install"; return $false }
  return $true
}

function Uninstall {
  $entry = Get-UninstallEntry
  if (-not $entry) { Fail "no uninstall entry"; return }
  $uninstaller = ($entry.UninstallString -replace '^"([^"]+)".*$', '$1')
  Start-Process -FilePath $uninstaller -ArgumentList "/S", "/currentuser" -Wait | Out-Null
  # The uninstaller copies itself to a temporary folder and returns early.
  $deadline = (Get-Date).AddSeconds(60)
  while ((Test-Path $exe) -and (Get-Date) -lt $deadline) { Start-Sleep -Seconds 2 }
  if (Test-Path $exe) { Fail "ProLens.exe is still there after uninstall" } else { Pass "uninstall removes the application" }
  if (Get-UninstallEntry) { Fail "uninstall entry is still registered" } else { Pass "uninstall entry removed" }
  if (Test-Path $shortcut) { Fail "Start menu shortcut is still there" } else { Pass "Start menu shortcut removed" }
}

function Stop-ProLens {
  Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($installDir, [StringComparison]::OrdinalIgnoreCase) } |
    Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}

function Test-Launch {
  $profile = Join-Path ([IO.Path]::GetTempPath()) ("prolens-" + [Guid]::NewGuid())
  New-Item -ItemType Directory -Path $profile | Out-Null
  # The application sets its own profile path; this variable moves it.
  $env:FREELENS_INTEGRATION_TESTING_DIR = $profile
  $p = Start-Process -FilePath $exe -ArgumentList "--remote-debugging-port=$DebugPort" -PassThru
  Remove-Item Env:FREELENS_INTEGRATION_TESTING_DIR
  $deadline = (Get-Date).AddSeconds($StartupTimeout)
  $found = $false
  while ((Get-Date) -lt $deadline -and -not $p.HasExited) {
    try {
      $pages = Invoke-RestMethod -Uri "http://127.0.0.1:$DebugPort/json/list" -TimeoutSec 2
      if ($pages | Where-Object { $_.url -like "https://renderer.*" }) { $found = $true; break }
    } catch { }
    Start-Sleep -Seconds 2
  }
  if ($found -and -not $p.HasExited) { Pass "ProLens starts and opens its main window" }
  else { Fail "ProLens did not open its main window within ${StartupTimeout}s" }
  Stop-ProLens
  Remove-Item -Recurse -Force $profile -ErrorAction SilentlyContinue
}

# Checksum
$sumFile = "$Installer.sha256"
if (Test-Path $sumFile) {
  $expected = (Get-Content $sumFile -Raw).Split(" ")[0].Trim()
  $actual = (Get-FileHash -Algorithm SHA256 $Installer).Hash.ToLower()
  if ($expected -eq $actual) { Pass "checksum of the installer" } else { Fail "checksum of the installer does not match" }
}

# Installer signature
if ($ExpectSigned) {
  if (Test-Signature $Installer "installer") {
    $s = Get-AuthenticodeSignature -LiteralPath $Installer
    Pass "installer signed by $($s.SignerCertificate.Subject), timestamped"
  }
} else {
  Note "signing not expected: SmartScreen will warn about an unknown publisher"
}

# Upgrade from the previous release
if ($PreviousInstaller -and (Test-Path $PreviousInstaller)) {
  if (Install $PreviousInstaller) {
    $old = (Get-Item $exe).VersionInfo.ProductVersion
    if (Install $Installer) {
      $new = (Get-Item $exe).VersionInfo.ProductVersion
      Pass "upgrade from $old to $new"
      Test-Launch
    }
    Uninstall
  }
} else {
  Note "no previous installer given: upgrade not tested"
}

# Clean install
if (Install $Installer) {
  Pass "silent per-user install"
  $info = (Get-Item $exe).VersionInfo
  foreach ($field in "ProductName", "ProductVersion", "CompanyName", "LegalCopyright", "FileDescription") {
    if ($info.$field) { Pass "ProLens.exe $field = $($info.$field)" } else { Fail "ProLens.exe has no $field" }
  }
  $entry = Get-UninstallEntry
  if ($entry -and $entry.Publisher -and $entry.DisplayVersion) {
    Pass "uninstall entry: $($entry.DisplayName) $($entry.DisplayVersion) by $($entry.Publisher)"
  } else { Fail "uninstall entry is missing a name, version or publisher" }
  if (Test-Path $shortcut) { Pass "Start menu shortcut" } else { Fail "no Start menu shortcut" }

  if ($ExpectSigned) {
    # node-pty's ConPTY keeps Microsoft's signature; it is checked like the rest.
    # The uninstaller is generated inside the installer by NSIS, so it is only
    # signed when electron-builder signs (a PFX); see docs/CODE-SIGNING.md.
    $files = Get-ChildItem $installDir -Recurse -File -Include *.exe, *.dll, *.node
    $uninstaller = $files | Where-Object { $_.Name -like "Uninstall *.exe" }
    $unsigned = @($files | Where-Object { $_.Name -notlike "Uninstall *.exe" } |
        Where-Object { -not (Test-Signature $_.FullName $_.Name) })
    if ($unsigned.Count -eq 0) { Pass "every executable and library is signed and timestamped" }
    foreach ($u in $uninstaller) {
      if ((Get-AuthenticodeSignature -LiteralPath $u.FullName).Status -eq "Valid") { Pass "uninstaller is signed" }
      else { Note "uninstaller $($u.Name) is not signed" }
    }
  }

  Test-Launch
  Uninstall

  # Reinstall after uninstall
  if (Install $Installer) {
    Pass "reinstall after uninstall"
    Test-Launch
    Uninstall
  }
}

if ($script:failures -gt 0) { Write-Host "$($script:failures) check(s) failed"; exit 1 }
Write-Host "All checks passed"
