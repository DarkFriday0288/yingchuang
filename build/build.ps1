param([switch]$Stage)
$ErrorActionPreference='Stop'
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    $root=(Get-Location).Path
    $env:TEMP=Join-Path $root 'tmp'
    $env:TMP=$env:TEMP
    $env:TMPDIR=$env:TEMP
    New-Item -ItemType Directory -Force -Path $env:TEMP,"$root\成品" | Out-Null
    $compiler="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    $files=Get-ChildItem -File -LiteralPath .\src\web | ForEach-Object { "/resource:$($_.FullName),web.$($_.Name)" }
    $refs=@("/r:System.Runtime.dll","/r:System.Runtime.WindowsRuntime.dll","/r:System.Runtime.InteropServices.WindowsRuntime.dll","/r:$env:windir\System32\WinMetadata\Windows.Foundation.winmd","/r:$env:windir\System32\WinMetadata\Windows.Devices.winmd","/r:$env:windir\System32\WinMetadata\Windows.Security.winmd","/r:$env:windir\System32\WinMetadata\Windows.Networking.winmd")
    $output=if($Stage) { 'tmp\更新.exe' } else { '成品\映窗.exe' }
    & $compiler /utf8output /nologo /target:winexe /codepage:65001 /platform:anycpu /optimize+ /r:System.Security.dll /r:System.Web.Extensions.dll /win32icon:src\icon.ico "/out:$output" $refs $files src\*.cs
    if ($LASTEXITCODE) { throw 'Compilation failed' }
    Get-Item -LiteralPath $output | Select-Object FullName,Length
} finally { Pop-Location }
