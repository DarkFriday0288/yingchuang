param([switch]$Stage)
$ErrorActionPreference='Stop'
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    $root=(Get-Location).Path
    $tmp=Join-Path $root 'tmp'
    $env:TEMP=$env:TMP=$env:TMPDIR=$tmp
    New-Item -ItemType Directory -Path $tmp -Force | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $out=Join-Path $root '成品'
    $exe=if($Stage){Join-Path $tmp '更新.exe'}else{Join-Path $out '映窗.exe'}
    $version=([version](Get-Item -LiteralPath $exe).VersionInfo.FileVersion).ToString(3)
    $guide=Join-Path $out '使用说明.txt'
    if(!(Get-Content -LiteralPath $guide -Encoding UTF8 -TotalCount 1).StartsWith("映窗 $version ")){
        throw 'Version mismatch between executable and user guide'
    }
    # Never recursively package a working directory or its user settings.
    $files=[ordered]@{
        '映窗.exe'=$exe
        '使用说明.txt'=$guide
        'LICENSE'=Join-Path $root 'LICENSE'
        'NOTICE'=Join-Path $root 'NOTICE'
    }
    foreach($leaf in @('manifest.json','service.js','icon.png')){
        $files["网页原片扩展/$leaf"]=Join-Path $out "网页原片扩展\$leaf"
    }
    $pending=Join-Path $tmp ("pack-"+[Guid]::NewGuid().ToString('N')+'.zip')
    $zip=[IO.Compression.ZipFile]::Open($pending,'Create',[Text.Encoding]::UTF8)
    try{
        foreach($item in $files.GetEnumerator()){
            if((Get-Item -LiteralPath $item.Value).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected link'}
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$item.Value,$item.Key,'Optimal')
        }
    }finally{$zip.Dispose()}
    $zip=[IO.Compression.ZipFile]::OpenRead($pending)
    try{
        if($zip.Entries.Count -ne $files.Count){throw 'Unexpected entries'}
        foreach($item in $files.GetEnumerator()){
            $entry=$zip.GetEntry($item.Key)
            if(!$entry){throw "Missing entry $($item.Key)"}
            $inputStream=$entry.Open()
            try{$hash=(Get-FileHash -InputStream $inputStream -Algorithm SHA256).Hash}finally{$inputStream.Dispose()}
            if($hash -ne (Get-FileHash -LiteralPath $item.Value).Hash){throw "Checksum mismatch $($item.Key)"}
        }
    }finally{$zip.Dispose()}
    $folder=if($Stage){$tmp}else{$out}
    $target=Join-Path $folder "YingChuang-$version-Windows.zip"
    if(Test-Path -LiteralPath $target){
        [IO.File]::Replace($pending,$target,(Join-Path $tmp ([Guid]::NewGuid().ToString('N')+'.zip.bak')))
    }else{[IO.File]::Move($pending,$target)}
    Get-FileHash -LiteralPath $target | Format-List Path,Hash
} finally {Pop-Location}
