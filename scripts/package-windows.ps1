param([string]$LlvmRoot)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'artifact-checksums.ps1')
$repository = Split-Path $PSScriptRoot -Parent
$nativeOutput = Join-Path $repository 'apps/windows/src-tauri/target/debug'
$version = (Get-Content -LiteralPath (Join-Path $repository 'apps/windows/src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json).version
$destination = Join-Path $repository "dist/alpha/windows-$version"
$executable = Join-Path $nativeOutput 'zoomouse-desktop.exe'
if (-not (Test-Path -LiteralPath $executable -PathType Leaf)) {
    throw 'Build the Windows executable before packaging.'
}

$frontendDistIndex = Join-Path $repository 'apps/windows/dist/index.html'
if (-not (Test-Path -LiteralPath $frontendDistIndex -PathType Leaf)) {
    throw "Missing built frontend bundle at $frontendDistIndex. Run 'pnpm --filter @zoomouse/windows build' before packaging."
}
$indexHtml = Get-Content -LiteralPath $frontendDistIndex -Raw
$entryMatch = [regex]::Match($indexHtml, 'src="/?(assets/index-[^"]+\.js)"')
if (-not $entryMatch.Success) {
    throw "Could not determine entry JS bundle from $frontendDistIndex."
}
$entryAssetName = [System.IO.Path]::GetFileName($entryMatch.Groups[1].Value)
$exeAscii = [System.Text.Encoding]::ASCII.GetString([System.IO.File]::ReadAllBytes($executable))
if (-not $exeAscii.Contains($entryAssetName)) {
    throw "Executable '$executable' does not embed frontend asset '$entryAssetName'. Rebuild with '--features custom-protocol' so WebView2 does not connect to 127.0.0.1:1420."
}

# GNU LLVM builds require their runtime beside the executable. MSVC builds do
# not. Resolve from an explicit toolchain root or the installed LLVM tools.
$compiler = (& rustc -vV) -join "`n"
if ($LASTEXITCODE -ne 0) { throw 'Cannot determine the Rust build target.' }
$runtimeFiles = @()
if ($compiler -match 'host: x86_64-pc-windows-gnullvm') {
    if (-not $LlvmRoot) {
        $LlvmRoot = Split-Path (Split-Path (Get-Command llvm-objdump -ErrorAction Stop).Source)
    }
    $runtimeFiles += Join-Path $LlvmRoot 'x86_64-w64-mingw32/bin/libunwind.dll'
    $runtimeFiles += Join-Path $LlvmRoot 'LICENSE.TXT'
}
$runtimeFiles += Join-Path $nativeOutput 'WebView2Loader.dll'
foreach ($file in $runtimeFiles) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing runtime file: $file" }
}

New-Item -ItemType Directory -Force -Path $destination | Out-Null
$output = Join-Path $destination "Zoomouse-server-$version-alpha.exe"
Copy-Item -LiteralPath $executable -Destination $output
foreach ($file in $runtimeFiles) { Copy-Item -LiteralPath $file -Destination $destination }
$dlls = @($runtimeFiles | Where-Object { [System.IO.Path]::GetExtension($_) -eq '.dll' } | ForEach-Object { Join-Path $destination ([System.IO.Path]::GetFileName($_)) })
Copy-Item -LiteralPath (Join-Path $repository 'docs/LIVE-LAN.md') -Destination (Join-Path $destination 'README.md')
Copy-Item -LiteralPath (Join-Path $repository 'docs/LAN-V4-PROTOCOL.md') -Destination $destination
Copy-Item -LiteralPath (Join-Path $repository 'LICENSE') -Destination (Join-Path $destination 'ZOOMOUSE-LICENSE.txt')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'enable-lan-access.ps1') -Destination $destination
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Habilitar-LAN.cmd') -Destination $destination
$helpers = @('enable-lan-access.ps1','Habilitar-LAN.cmd') | ForEach-Object { Join-Path $destination $_ }
Write-ArtifactChecksums -Paths (@($output) + $dlls + $helpers) -Destination (Join-Path $destination 'windows-checksums.json')
$archive = Join-Path $repository "dist/Zoomouse-Windows-$version-alpha.zip"
$documents = @('README.md','LAN-V4-PROTOCOL.md','ZOOMOUSE-LICENSE.txt','windows-checksums.json') | ForEach-Object { Join-Path $destination $_ }
$runtimePaths = @($runtimeFiles | ForEach-Object { Join-Path $destination ([IO.Path]::GetFileName($_)) })
Compress-Archive -LiteralPath (@($output) + $runtimePaths + $helpers + $documents) -DestinationPath $archive -Force
Write-ArtifactChecksums -Paths @($archive) -Destination (Join-Path $repository 'dist/alpha/windows-archive-checksum.json')
Write-Output "Windows alpha packaged at $destination. Keep the DLL files beside the executable."
Write-Output "Portable Windows archive: $archive"
