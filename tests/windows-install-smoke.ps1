# Run only on a fresh GitHub-hosted Windows QA job after local --publish never NSIS build.
# A real install changes this runner's HKCU/shortcuts; do not run on a user machine/self-hosted runner.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows' -or
    $env:GITHUB_REF -ne 'refs/heads/qa/native-verification') {
  throw 'Only permitted on the isolated GitHub-hosted Windows QA branch.'
}
function Run-LocalExe([string]$Path, [string]$Arguments) {
  $settings = [System.Diagnostics.ProcessStartInfo]::new()
  $settings.FileName = $Path
  $settings.Arguments = $Arguments
  $settings.UseShellExecute = $false
  $process = [System.Diagnostics.Process]::Start($settings)
  try {
    if (-not $process.WaitForExit(90000)) { throw "Timed out running $Path" }
    if ($process.ExitCode -ne 0) { throw "Exit code $($process.ExitCode) from $Path" }
  } finally { $process.Dispose() }
}
function Get-PdfInstallEntries([string]$Root) {
  @(Get-ItemProperty -Path "$Root\*" -ErrorAction SilentlyContinue |
    Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'PDF Editor*' })
}
function Get-PdfMachineEntries {
  @(Get-PdfInstallEntries 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall') +
    @(Get-PdfInstallEntries 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall')
}
$hkcu = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
if (@(Get-PdfInstallEntries $hkcu).Count -or @(Get-PdfMachineEntries).Count -or
    @(Get-Process -Name 'PDF Editor' -ErrorAction SilentlyContinue).Count) {
  throw 'Existing PDF Editor installation/process detected; do not modify it.'
}
$version = node -p "require('./package.json').version"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$installer = (Resolve-Path "dist/PDF.Editor.Setup.$version.exe").Path
$target = Join-Path $env:RUNNER_TEMP ('pdf-editor-install-' + [Guid]::NewGuid().ToString('N'))
$appAsar = Join-Path $target 'resources\app.asar'
$uninstaller = Join-Path $target 'Uninstall PDF Editor.exe'
if (Test-Path $target) { throw 'QA install destination already exists.' }
try {
  # NSIS requires /D=... last; do not quote that value even if it contains spaces.
  Run-LocalExe $installer "/S /currentuser /D=$target"
  if (-not (Test-Path (Join-Path $target 'PDF Editor.exe') -PathType Leaf) -or
      -not (Test-Path $appAsar -PathType Leaf) -or
      -not (Test-Path $uninstaller -PathType Leaf)) { throw 'Expected installed application files are missing.' }
  if (@(Get-PdfInstallEntries $hkcu).Count -ne 1 -or @(Get-PdfMachineEntries).Count) {
    throw 'Installation was not registered exclusively for this runner user.'
  }
  node scripts/engine-regression.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Could not create and validate the synthetic PDF fixture.' }
  $env:PDF_EDITOR_APP_ROOT = $appAsar
  npm run test:app
  if ($LASTEXITCODE -ne 0) { throw 'Installed ASAR application did not pass the PDF integration smoke.' }
} finally {
  Remove-Item Env:PDF_EDITOR_APP_ROOT -ErrorAction SilentlyContinue
  if (Test-Path $uninstaller -PathType Leaf) {
    # Do not pass _?=; the normal NSIS uninstaller can clean up its own installed exe.
    Run-LocalExe $uninstaller '/S /currentuser'
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
      if (-not (Test-Path $appAsar) -and -not @(Get-PdfInstallEntries $hkcu).Count) { break }
      Start-Sleep -Milliseconds 500
    }
    if ((Test-Path $appAsar) -or @(Get-PdfInstallEntries $hkcu).Count -or @(Get-PdfMachineEntries).Count) {
      throw 'Uninstall cleanup check failed; quarantine this disposable QA job.'
    }
  }
}
Write-Host 'PASS: local per-user installer, installed ASAR opens synthetic PDF, and uninstall cleanup.'
