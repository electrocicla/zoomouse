$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'artifact-checksums.ps1')
$repository = Split-Path $PSScriptRoot -Parent
$apk = Join-Path $repository 'apps/mobile/android/app/build/outputs/apk/alpha/app-alpha.apk'
if (-not $env:ANDROID_HOME) { throw 'ANDROID_HOME is required for APK verification.' }
$tools = Join-Path $env:ANDROID_HOME 'build-tools/37.0.0'
if (-not (Test-Path -LiteralPath $apk -PathType Leaf)) { throw 'Build the alpha APK before packaging.' }
& (Join-Path $tools 'apksigner.bat') verify --verbose $apk
if ($LASTEXITCODE -ne 0) { throw 'APK signing verification failed.' }
& (Join-Path $tools 'zipalign.exe') -c -P 16 4 $apk
if ($LASTEXITCODE -ne 0) { throw 'APK alignment verification failed.' }
& (Join-Path $PSScriptRoot 'verify-apk-native.ps1') -Apk $apk
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($apk)
try {
    $license = $archive.GetEntry('assets/ZOOMOUSE-LICENSE.txt')
    if ($null -eq $license) { throw 'APK is missing the MIT license.' }
    $reader = [IO.StreamReader]::new($license.Open())
    try { $packagedLicense = $reader.ReadToEnd() } finally { $reader.Dispose() }
    $sourceLicense = [IO.File]::ReadAllText((Join-Path $repository 'LICENSE'))
    if ($packagedLicense -cne $sourceLicense) { throw 'APK license does not match the repository license.' }
} finally { $archive.Dispose() }
$destination = Join-Path $repository 'dist/alpha'
New-Item -ItemType Directory -Force -Path $destination | Out-Null
$version = (Get-Content -LiteralPath (Join-Path $repository 'apps/mobile/package.json') -Raw | ConvertFrom-Json).version
$output = Join-Path $destination "Zoomouse-client-$version-alpha.apk"
Copy-Item -LiteralPath $apk -Destination $output
Write-ArtifactChecksums -Paths @($output) -Destination (Join-Path $destination 'android-checksum.json')
Write-Output "Verified Android alpha packaged at $output. Development certificate; local testing only."
