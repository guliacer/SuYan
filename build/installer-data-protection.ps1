param(
  [Parameter(Mandatory)][ValidateSet('protect', 'restore')][string]$Mode,
  [Parameter(Mandatory)][string]$Journal,
  [string]$InstallRoot,
  [string]$PreviousInstall,
  [string]$PreviousPerUserInstall
)

$ErrorActionPreference = 'Stop'
$protectedNames = @('data', 'logs')
$bundledComponents = @('ffmpeg', 'nsfw-runtime')

function Get-LocalInstallPath([string]$candidate) {
  if ($candidate -notmatch '^[A-Za-z]:\\') { throw 'Expected a local absolute installation path.' }
  $full = [IO.Path]::GetFullPath($candidate).TrimEnd('\')
  if ($full.Length -le 2) { throw 'A drive root cannot be migrated by the installer.' }
  return $full
}

function Assert-OrdinaryDirectory([string]$folder) {
  $candidate = [IO.DirectoryInfo]::new($folder)
  while ($null -ne $candidate) {
    if ($candidate.Exists -and ($candidate.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw ('Redirected directory requires a manual backup: ' + $candidate.FullName)
    }
    $candidate = $candidate.Parent
  }
}

function Restore-ProtectedData([string[]]$roots, [string]$destinationRoot) {
  foreach ($root in $roots) {
    $root = Get-LocalInstallPath $root
    $restoreRoot = if ($destinationRoot) { Get-LocalInstallPath $destinationRoot } else { $root }
    $backup = $root + '.suyan-upgrade-data'
    if (![IO.Directory]::Exists($backup)) { continue }
    Assert-OrdinaryDirectory $backup
    Assert-OrdinaryDirectory $root
    Assert-OrdinaryDirectory $restoreRoot
    [IO.Directory]::CreateDirectory($restoreRoot) | Out-Null
    foreach ($name in $protectedNames) {
      $held = Join-Path $backup $name
      if (![IO.Directory]::Exists($held)) { continue }
      Assert-OrdinaryDirectory $held
      $target = Join-Path $restoreRoot $name
      if ([IO.Directory]::Exists($target)) {
        Assert-OrdinaryDirectory $target
        if ($name -ne 'data') {
          throw ('Cannot merge a folder created during the upgrade. Original files are in ' + $backup)
        }
        $targetComponents = Join-Path $target 'components'
        Assert-OrdinaryDirectory $targetComponents
        foreach ($entry in [IO.Directory]::EnumerateFileSystemEntries($target)) {
          if ($entry -ine $targetComponents -or ![IO.Directory]::Exists($entry)) { throw ('The original data is in ' + $backup) }
        }
        if ([IO.Directory]::Exists($targetComponents)) {
          foreach ($entry in [IO.Directory]::EnumerateFileSystemEntries($targetComponents)) {
            if ([IO.Path]::GetFileName($entry) -notin $bundledComponents -or ![IO.Directory]::Exists($entry)) {
              throw ('An unexpected component folder was created. The original data is in ' + $backup)
            }
            Assert-OrdinaryDirectory $entry
          }
        }
        $heldComponents = Join-Path $held 'components'
        Assert-OrdinaryDirectory $heldComponents
        foreach ($component in $bundledComponents) {
          $incoming = Join-Path $targetComponents $component
          $existing = Join-Path $heldComponents $component
          if ([IO.Directory]::Exists($incoming) -and ![IO.Directory]::Exists($existing) -and ![IO.File]::Exists($existing)) {
            [IO.Directory]::CreateDirectory($heldComponents) | Out-Null
            [IO.Directory]::Move($incoming, $existing)
          }
        }
        $bundle = Join-Path $backup 'installer-components'
        [IO.Directory]::Move($target, $bundle)
        try { [IO.Directory]::Move($held, $target) }
        catch { [IO.Directory]::Move($bundle, $target); throw }
        # This directory holds only the files just extracted by this installer.
        [IO.Directory]::Delete($bundle, $true)
      } else { [IO.Directory]::Move($held, $target) }
    }
    [IO.Directory]::Delete($backup)
  }
  [IO.File]::Delete($Journal)
}

try {
  if ($Mode -eq 'restore') {
    if ([IO.File]::Exists($Journal)) { Restore-ProtectedData -roots ([IO.File]::ReadAllLines($Journal)) -destinationRoot $InstallRoot }
    exit 0
  }
  $roots = @($PreviousInstall, $PreviousPerUserInstall, $InstallRoot) |
    Where-Object { $_ -and [IO.Directory]::Exists($_) } |
    ForEach-Object { Get-LocalInstallPath $_ } | Select-Object -Unique
  $roots = @($roots | Where-Object {
    $root = $_
    $hasData = @($protectedNames | Where-Object { [IO.Directory]::Exists((Join-Path $root $_)) }).Count -gt 0
    $hasData -and ($root -ieq $PreviousInstall -or $root -ieq $PreviousPerUserInstall -or [IO.File]::Exists((Join-Path $root '素言.exe')))
  })
  if ($roots.Count -eq 0) { exit 0 }
  $parentTargets = @($roots) + @(Get-LocalInstallPath $InstallRoot)
  foreach ($root in $roots) {
    Assert-OrdinaryDirectory $root
    $backup = $root + '.suyan-upgrade-data'
    if ([IO.File]::Exists($backup) -or [IO.Directory]::Exists($backup)) { throw ('Existing upgrade backup: ' + $backup) }
    foreach ($other in $parentTargets) {
      if ($other.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase) -or
          $root.StartsWith($other + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'The old and new install folders cannot contain each other.' }
    }
    foreach ($name in $protectedNames) { Assert-OrdinaryDirectory (Join-Path $root $name) }
  }
  foreach ($process in [Diagnostics.Process]::GetProcessesByName('素言')) {
    try { $exePath = $process.MainModule.FileName } catch { continue }
    if ($roots -icontains [IO.Path]::GetDirectoryName($exePath)) { throw '请退出旧版本的素言，再运行安装器。' }
  }
  $createdBackups = New-Object System.Collections.Generic.List[string]
  [IO.File]::WriteAllLines($Journal, [string[]]$roots)
  try {
    foreach ($root in $roots) {
      $backup = $root + '.suyan-upgrade-data'
      [IO.Directory]::CreateDirectory($backup) | Out-Null
      $createdBackups.Add($root)
      foreach ($name in $protectedNames) {
        $folder = Join-Path $root $name
        if ([IO.Directory]::Exists($folder)) { [IO.Directory]::Move($folder, (Join-Path $backup $name)) }
      }
    }
  } catch {
    Restore-ProtectedData -roots ($createdBackups.ToArray()) -destinationRoot $null
    throw
  }
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
