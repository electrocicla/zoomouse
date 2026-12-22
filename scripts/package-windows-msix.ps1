param(
    [ValidateSet('msix', 'appx', 'both')]
    [string]$Format = 'msix',
    [string]$Publisher,
    [string]$Version,
    [ValidateSet('release', 'debug')]
    [string]$Profile = 'release',
    [string]$TargetDir,
    [string]$OutputDir,
    [string]$MakeAppxPath,
    [switch]$SkipPack
)

$ErrorActionPreference = 'Stop'

$repository = Split-Path $PSScriptRoot -Parent
$tauriConfigPath = Join-Path $repository 'apps/windows/src-tauri/tauri.conf.json'
$manifestTemplatePath = Join-Path $repository 'apps/windows/msix/AppxManifest.xml'
$sourceIconPath = Join-Path $repository 'apps/windows/src-tauri/icons/icon.png'
$licensePath = Join-Path $repository 'LICENSE'

if (-not (Test-Path -LiteralPath $tauriConfigPath -PathType Leaf)) {
    throw "Missing Tauri config: $tauriConfigPath"
}
if (-not (Test-Path -LiteralPath $manifestTemplatePath -PathType Leaf)) {
    throw "Missing MSIX manifest template: $manifestTemplatePath"
}
if (-not (Test-Path -LiteralPath $sourceIconPath -PathType Leaf)) {
    throw "Missing source icon: $sourceIconPath"
}

$tauriConfig = Get-Content -LiteralPath $tauriConfigPath -Raw | ConvertFrom-Json
$baseVersion = [string]$tauriConfig.version
if (-not $Version) {
    $Version = "$baseVersion.0"
}
if ($Version -notmatch '^\d+\.\d+\.\d+\.\d+$') {
    throw "Microsoft Store package Version must be 4-part (Major.Minor.Build.Revision). Got: $Version"
}

$cargoTargetBase = if ($TargetDir) { $TargetDir } else { Join-Path $repository 'apps/windows/src-tauri/target' }
$targetDir = Join-Path $cargoTargetBase $Profile
$executablePath = Join-Path $targetDir 'zoomouse-desktop.exe'
if (-not (Test-Path -LiteralPath $executablePath -PathType Leaf)) {
    throw "Missing built Windows executable at $executablePath. Build apps/windows ($Profile) with '--features custom-protocol' before running package-windows-msix.ps1."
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
$exeAscii = [System.Text.Encoding]::ASCII.GetString([System.IO.File]::ReadAllBytes($executablePath))
if (-not $exeAscii.Contains($entryAssetName)) {
    throw "Executable '$executablePath' does not embed frontend asset '$entryAssetName'. Rebuild with '--features custom-protocol' so WebView2 does not connect to 127.0.0.1:1420."
}

if (-not $OutputDir) {
    $OutputDir = Join-Path $repository 'dist/store'
}
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

$stagingDir = Join-Path $OutputDir "staging-$Version-x64"
if (Test-Path -LiteralPath $stagingDir) {
    Remove-Item -LiteralPath $stagingDir -Recurse -Force
}
$assetsDir = Join-Path $stagingDir 'Assets'
New-Item -ItemType Directory -Force -Path $assetsDir | Out-Null

function New-StoreTilePng {
    param(
        [Parameter(Mandatory)][System.Drawing.Image]$SourceImage,
        [Parameter(Mandatory)][string]$DestinationPath,
        [Parameter(Mandatory)][int]$Width,
        [Parameter(Mandatory)][int]$Height,
        [Parameter(Mandatory)][bool]$FillBackground,
        [double]$PaddingRatio = 0.14
    )

    $bitmap = New-Object System.Drawing.Bitmap($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

        if ($FillBackground) {
            $bgColor = [System.Drawing.ColorTranslator]::FromHtml('#09131C')
            $graphics.Clear($bgColor)
        } else {
            $graphics.Clear([System.Drawing.Color]::Transparent)
        }

        $minDim = [Math]::Min($Width, $Height)
        $targetSize = [int][Math]::Round($minDim * (1.0 - ($PaddingRatio * 2.0)))
        if ($targetSize -lt 1) { $targetSize = $minDim }
        $offsetX = [int][Math]::Floor(($Width - $targetSize) / 2.0)
        $offsetY = [int][Math]::Floor(($Height - $targetSize) / 2.0)

        $destRect = New-Object System.Drawing.Rectangle($offsetX, $offsetY, $targetSize, $targetSize)
        $graphics.DrawImage($SourceImage, $destRect)
        $bitmap.Save($DestinationPath, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
    }
}

Add-Type -AssemblyName System.Drawing
$sourceImage = [System.Drawing.Image]::FromFile($sourceIconPath)
try {
    $tileSpecs = @(
        @{ File = 'StoreLogo.png'; Width = 50; Height = 50; Fill = $true; Pad = 0.12 },
        @{ File = 'Square44x44Logo.png'; Width = 44; Height = 44; Fill = $true; Pad = 0.10 },
        @{ File = 'Square44x44Logo.targetsize-44_altform-unplated.png'; Width = 44; Height = 44; Fill = $false; Pad = 0.06 },
        @{ File = 'Square71x71Logo.png'; Width = 71; Height = 71; Fill = $true; Pad = 0.14 },
        @{ File = 'Square150x150Logo.png'; Width = 150; Height = 150; Fill = $true; Pad = 0.16 },
        @{ File = 'Wide310x150Logo.png'; Width = 310; Height = 150; Fill = $true; Pad = 0.16 },
        @{ File = 'Square310x310Logo.png'; Width = 310; Height = 310; Fill = $true; Pad = 0.18 }
    )
    foreach ($spec in $tileSpecs) {
        $destFile = Join-Path $assetsDir $spec.File
        New-StoreTilePng `
            -SourceImage $sourceImage `
            -DestinationPath $destFile `
            -Width $spec.Width `
            -Height $spec.Height `
            -FillBackground $spec.Fill `
            -PaddingRatio $spec.Pad
    }
} finally {
    $sourceImage.Dispose()
}

# Stage executable, optional WebView2Loader.dll, and LICENSE
Copy-Item -LiteralPath $executablePath -Destination (Join-Path $stagingDir 'zoomouse-desktop.exe')
$webviewDll = Join-Path $targetDir 'WebView2Loader.dll'
if (Test-Path -LiteralPath $webviewDll -PathType Leaf) {
    Copy-Item -LiteralPath $webviewDll -Destination (Join-Path $stagingDir 'WebView2Loader.dll')
}
if (Test-Path -LiteralPath $licensePath -PathType Leaf) {
    Copy-Item -LiteralPath $licensePath -Destination (Join-Path $stagingDir 'LICENSE.txt')
}

# Stage and validate AppxManifest.xml
$stagedManifestPath = Join-Path $stagingDir 'AppxManifest.xml'
$manifestXml = New-Object System.Xml.XmlDocument
$manifestXml.PreserveWhitespace = $true
$manifestXml.Load($manifestTemplatePath)

$nsManager = New-Object System.Xml.XmlNamespaceManager($manifestXml.NameTable)
$nsManager.AddNamespace('appx', 'http://schemas.microsoft.com/appx/manifest/foundation/windows10')

$identityNode = $manifestXml.SelectSingleNode('/appx:Package/appx:Identity', $nsManager)
if (-not $identityNode) {
    throw 'Invalid AppxManifest.xml: missing Package/Identity node.'
}
$identityNode.SetAttribute('Version', $Version)
if ($Publisher) {
    $identityNode.SetAttribute('Publisher', $Publisher)
}

$appNode = $manifestXml.SelectSingleNode('/appx:Package/appx:Applications/appx:Application', $nsManager)
if (-not $appNode -or $appNode.GetAttribute('Executable') -ne 'zoomouse-desktop.exe') {
    throw 'Invalid AppxManifest.xml: Application Executable must be zoomouse-desktop.exe.'
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$xmlWriterSettings = New-Object System.Xml.XmlWriterSettings
$xmlWriterSettings.Encoding = $utf8NoBom
$xmlWriterSettings.Indent = $true
$xmlWriter = [System.Xml.XmlWriter]::Create($stagedManifestPath, $xmlWriterSettings)
try {
    $manifestXml.Save($xmlWriter)
} finally {
    $xmlWriter.Dispose()
}

# Re-parse staged manifest to verify XML well-formedness
$verifyXml = New-Object System.Xml.XmlDocument
$verifyXml.Load($stagedManifestPath)

if ($SkipPack) {
    Write-Output "Staging complete (SkipPack enabled): $stagingDir"
    exit 0
}

function Resolve-MakeAppx {
    param([string]$ExplicitPath)
    if ($ExplicitPath) {
        if (-not (Test-Path -LiteralPath $ExplicitPath -PathType Leaf)) {
            throw "Specified makeappx.exe not found: $ExplicitPath"
        }
        return $ExplicitPath
    }
    $cmd = Get-Command makeappx.exe -ErrorAction SilentlyContinue
    if ($cmd) {
        return $cmd.Source
    }
    $candidates = Get-ChildItem -Path 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\makeappx.exe' -ErrorAction SilentlyContinue |
        Sort-Object {
            $verFolder = Split-Path (Split-Path $_.FullName -Parent) -Leaf
            try { [version]$verFolder } catch { [version]'0.0.0.0' }
        } -Descending
    if ($candidates -and $candidates.Count -gt 0) {
        return $candidates[0].FullName
    }
    throw 'Could not locate makeappx.exe. Install the Windows 10/11 SDK or pass -MakeAppxPath.'
}

$makeAppx = Resolve-MakeAppx -ExplicitPath $MakeAppxPath
$extensions = switch ($Format) {
    'msix' { @('msix') }
    'appx' { @('appx') }
    'both' { @('msix', 'appx') }
}

$producedPackages = @()
foreach ($ext in $extensions) {
    $packageName = "Zoomouse-Windows-$Version-x64.$ext"
    $packagePath = Join-Path $OutputDir $packageName
    & $makeAppx pack /d $stagingDir /p $packagePath /o
    if ($LASTEXITCODE -ne 0) {
        throw "makeappx.exe failed with exit code $LASTEXITCODE while building $packageName"
    }
    $hash = (Get-FileHash -LiteralPath $packagePath -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $packageName" | Set-Content -LiteralPath "$packagePath.sha256" -Encoding Ascii
    $producedPackages += [pscustomobject]@{
        File   = $packageName
        Path   = $packagePath
        Sha256 = $hash
    }
}

$sumLines = $producedPackages | ForEach-Object { "$($_.Sha256)  $($_.File)" }
$sumLines | Set-Content -LiteralPath (Join-Path $OutputDir 'SHA256SUMS.txt') -Encoding Ascii

Write-Output "Microsoft Store package(s) created in ${OutputDir}:"
foreach ($pkg in $producedPackages) {
    Write-Output "  - $($pkg.File) (SHA-256: $($pkg.Sha256))"
}
