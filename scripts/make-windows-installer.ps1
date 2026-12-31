[CmdletBinding()]
param([string]$OutputDirectory = '')

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$output = if ($OutputDirectory) { [IO.Path]::GetFullPath($OutputDirectory) } else { Join-Path $root 'output/V2.5-实时预览版' }
$portable = Join-Path $output 'CloudNotes-V2.5-Windows-x64免安装版.zip'
if (!(Test-Path -LiteralPath $portable)) { throw "先生成 Windows 免安装包：$portable" }

$work = Join-Path $root ('.verify/windows-installer-build-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $work, $output | Out-Null
try {
  $archive = Join-Path $work 'CloudNotes-Windows.zip'
  $source = Join-Path $PSScriptRoot 'windows-installer/Program.cs'
  Copy-Item -LiteralPath $portable -Destination $archive
  $program = Join-Path $work 'Program.cs'
  Copy-Item -LiteralPath $source -Destination $program
  $programText = [IO.File]::ReadAllText($program, [Text.UTF8Encoding]::new($false))
  [IO.File]::WriteAllText($program, $programText, [Text.UTF8Encoding]::new($true))
  $built = Join-Path $work 'CloudNotesInstaller.exe'
  $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
  if (!(Test-Path -LiteralPath $csc)) { throw "找不到 .NET Framework C# 编译器：$csc" }
  & $csc /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 `
    "/out:$built" "/resource:$archive,CloudNotes-Windows.zip" `
    /r:System.dll /r:System.Core.dll /r:System.Windows.Forms.dll `
    /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
    /r:Microsoft.CSharp.dll $program
  if ($LASTEXITCODE -ne 0) { throw "C# 编译失败，退出码 $LASTEXITCODE" }
  $target = Join-Path $output 'CloudNotes-V2.5-Windows-Setup.exe'
  Copy-Item -LiteralPath $built -Destination $target -Force
  $hash = Get-FileHash -LiteralPath $target -Algorithm SHA256
  "$($hash.Hash)  $(Split-Path $target -Leaf)" | Set-Content -LiteralPath ($target + '.sha256') -Encoding ascii
  Write-Output "Built $target ($((Get-Item $target).Length) bytes)"
}
finally {
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
