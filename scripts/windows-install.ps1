[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$bundle = Split-Path -Parent $MyInvocation.MyCommand.Path
$archive = Join-Path $bundle 'CloudNotes-V2.5-Windows-x64免安装版.zip'
if (!(Test-Path -LiteralPath $archive)) { $archive = Join-Path $bundle 'CloudNotes-Windows.zip' }
if (!(Test-Path -LiteralPath $archive)) { throw "找不到 Windows 发布包：$archive" }

$installRoot = if ($env:CLOUDNOTES_INSTALL_ROOT) {
  [IO.Path]::GetFullPath($env:CLOUDNOTES_INSTALL_ROOT)
} else {
  Join-Path $env:LOCALAPPDATA 'CloudNotes'
}
$skipShell = $env:CLOUDNOTES_SKIP_SHELL -eq '1'
$temp = Join-Path $env:TEMP ('CloudNotes-install-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $temp, $installRoot | Out-Null
try {
  Expand-Archive -LiteralPath $archive -DestinationPath $temp -Force
  Get-ChildItem -LiteralPath $temp -Force | Copy-Item -Destination $installRoot -Recurse -Force
} finally {
  Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}

$launcher = Join-Path $installRoot '启动CloudNotes.cmd'
if (!(Test-Path -LiteralPath $launcher)) { throw '安装包缺少启动CloudNotes.cmd' }
$uninstaller = Join-Path $installRoot '卸载 CloudNotes.ps1'
$uninstallScript = @'
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
if ((Read-Host '请输入 UNINSTALL 以确认卸载，应用数据会保留') -ne 'UNINSTALL') { exit 1 }
$stash = Join-Path $env:TEMP ('CloudNotes-data-' + [guid]::NewGuid().ToString('N'))
$data = Join-Path $root 'data'
if (Test-Path -LiteralPath $data) { Move-Item -LiteralPath $data -Destination $stash }
$cleanup = Join-Path $env:TEMP ('CloudNotes-remove-' + [guid]::NewGuid().ToString('N') + '.ps1')
$safeRoot = $root.Replace("'", "''")
$safeStash = $stash.Replace("'", "''")
$safeCleanup = $cleanup.Replace("'", "''")
@"
Start-Sleep -Seconds 1
Remove-Item -LiteralPath '$safeRoot' -Recurse -Force -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath '$safeStash') {
  New-Item -ItemType Directory -Force -Path '$safeRoot' | Out-Null
  Move-Item -LiteralPath '$safeStash' -Destination (Join-Path '$safeRoot' 'data')
}
Remove-Item -LiteralPath '$safeCleanup' -Force -ErrorAction SilentlyContinue
"@ | Set-Content -LiteralPath $cleanup -Encoding utf8
Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $cleanup) -WindowStyle Hidden
'@ 
[IO.File]::WriteAllText($uninstaller, $uninstallScript, [Text.UTF8Encoding]::new($false))

if (!$skipShell) {
  $shell = New-Object -ComObject WScript.Shell
  $icon = Join-Path $installRoot 'CloudNotes.ico'
  $desktop = [Environment]::GetFolderPath('Desktop')
  $programs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\CloudNotes'
  New-Item -ItemType Directory -Force -Path $programs | Out-Null
  foreach ($shortcut in @(
      @{ Path = Join-Path $desktop 'CloudNotes.lnk'; Target = $launcher },
      @{ Path = Join-Path $programs 'CloudNotes.lnk'; Target = $launcher },
      @{ Path = Join-Path $programs '卸载 CloudNotes.lnk'; Target = 'powershell.exe'; Args = "-NoProfile -ExecutionPolicy Bypass -File `"$uninstaller`"" }
    )) {
    $link = $shell.CreateShortcut($shortcut.Path)
    $link.TargetPath = $shortcut.Target
    if ($shortcut.Args) { $link.Arguments = $shortcut.Args }
    $link.WorkingDirectory = $installRoot
    if (Test-Path -LiteralPath $icon) { $link.IconLocation = "$icon,0" }
    $link.Description = 'CloudNotes 文档、计划、协作与电子书'
    $link.Save()
  }
  $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CloudNotes'
  New-Item -Path $key -Force | Out-Null
  New-ItemProperty -Path $key -Name DisplayName -Value 'CloudNotes' -PropertyType String -Force | Out-Null
  New-ItemProperty -Path $key -Name DisplayVersion -Value '2.5.0' -PropertyType String -Force | Out-Null
  New-ItemProperty -Path $key -Name Publisher -Value 'CloudNotes' -PropertyType String -Force | Out-Null
  New-ItemProperty -Path $key -Name InstallLocation -Value $installRoot -PropertyType String -Force | Out-Null
  New-ItemProperty -Path $key -Name UninstallString -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$uninstaller`"" -PropertyType String -Force | Out-Null
}
Write-Output "CloudNotes 已安装到 $installRoot"
