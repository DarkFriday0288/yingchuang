$ErrorActionPreference='Stop'
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
  $root=(Get-Location).Path
  $env:TMPDIR=$env:TEMP=$env:TMP=Join-Path $root 'tmp'
  New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
  $compiler="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
  $web=Get-ChildItem -File -LiteralPath src\web | ForEach-Object { "/resource:$($_.FullName),web.$($_.Name)" }
  $src=Get-ChildItem -File -LiteralPath src -Filter '*.cs' | Where-Object Name -ne 'Hotspot.cs' | ForEach-Object { $_.FullName }
  # The test server contains no real hotspot implementation.
  $refs=@("/r:System.Runtime.dll","/r:System.Runtime.WindowsRuntime.dll","/r:System.Runtime.InteropServices.WindowsRuntime.dll","/r:$env:windir\System32\WinMetadata\Windows.Foundation.winmd","/r:$env:windir\System32\WinMetadata\Windows.Networking.winmd")
  & $compiler /utf8output /nologo /target:winexe /codepage:65001 /platform:anycpu /optimize+ /r:System.Security.dll /r:System.Web.Extensions.dll "/out:tmp\background-test.exe" $refs $web $src tests\SimulatedHotspot.cs
  if($LASTEXITCODE){throw 'Unable to compile the simulated hotspot'}
  node .\tests\background.cjs
  if($LASTEXITCODE){throw 'Hotspot lifetime test failed'}
} finally { Pop-Location }
