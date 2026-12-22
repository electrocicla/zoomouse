param(
    [ValidateSet('release', 'debug')]
    [string]$Profile = 'release',
    [switch]$Build,
    [string]$TargetDir,
    [string]$OutputDir,
    [string]$LlvmRoot,
    [string]$R2Bucket = 'zoomouse-assets',
    [string]$R2Prefix = 'releases/windows'
)

$ErrorActionPreference = 'Stop'

$repository = Split-Path $PSScriptRoot -Parent
$tauriConfigPath = Join-Path $repository 'apps/windows/src-tauri/tauri.conf.json'
if (-not (Test-Path -LiteralPath $tauriConfigPath -PathType Leaf)) {
    throw "Missing Tauri config: $tauriConfigPath"
}

$frontendDistIndex = Join-Path $repository 'apps/windows/dist/index.html'
if ($Build) {
    Push-Location $repository
    try {
        & pnpm --filter @zoomouse/windows build
        if ($LASTEXITCODE -ne 0) {
            throw "Frontend build failed for @zoomouse/windows (exit $LASTEXITCODE)."
        }
        $cargoArgs = @('build', '--manifest-path', 'apps/windows/src-tauri/Cargo.toml', '--features', 'custom-protocol')
        if ($Profile -eq 'release') {
            $cargoArgs += '--release'
        }
        if ($TargetDir) {
            $cargoArgs += @('--target-dir', $TargetDir)
        }
        & cargo @cargoArgs
        if ($LASTEXITCODE -ne 0) {
            throw "Cargo build failed for zoomouse-desktop ($Profile, exit $LASTEXITCODE)."
        }
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path -LiteralPath $frontendDistIndex -PathType Leaf)) {
    throw "Missing built frontend bundle at $frontendDistIndex. Run 'pnpm --filter @zoomouse/windows build' and rebuild with '--features custom-protocol' (or pass -Build) so WebView2 embeds the UI instead of connecting to 127.0.0.1:1420."
}

$tauriConfig = Get-Content -LiteralPath $tauriConfigPath -Raw | ConvertFrom-Json
$version = [string]$tauriConfig.version
$cargoTargetBase = if ($TargetDir) { $TargetDir } else { Join-Path $repository 'apps/windows/src-tauri/target' }
$targetDir = Join-Path $cargoTargetBase $Profile
$executablePath = Join-Path $targetDir 'zoomouse-desktop.exe'

if (-not (Test-Path -LiteralPath $executablePath -PathType Leaf)) {
    throw "Missing Windows executable at $executablePath. Build apps/windows ($Profile) with '--features custom-protocol' (or pass -Build) before running package-windows-direct.ps1."
}

# Fail-closed verification: ensure the compiled EXE actually embeds the built frontend bundle
# rather than pointing WebView2 to devUrl (http://127.0.0.1:1420).
$indexHtml = Get-Content -LiteralPath $frontendDistIndex -Raw
$entryMatch = [regex]::Match($indexHtml, 'src="/?(assets/index-[^"]+\.js)"')
if (-not $entryMatch.Success) {
    throw "Could not determine entry JS bundle from $frontendDistIndex."
}
$entryAssetName = [System.IO.Path]::GetFileName($entryMatch.Groups[1].Value)
$exeAscii = [System.Text.Encoding]::ASCII.GetString([System.IO.File]::ReadAllBytes($executablePath))
if (-not $exeAscii.Contains($entryAssetName)) {
    throw "Executable '$executablePath' does not embed frontend asset '$entryAssetName'. It was likely built in dev mode pointing to http://127.0.0.1:1420. Rebuild with '-Build' or '--features custom-protocol'."
}

if (-not $OutputDir) {
    $OutputDir = Join-Path $repository 'dist/direct'
}
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

$stagingDir = Join-Path $OutputDir "portable-staging-$version-x64"
if (Test-Path -LiteralPath $stagingDir) {
    Remove-Item -LiteralPath $stagingDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $stagingDir | Out-Null

# Copy main executable
Copy-Item -LiteralPath $executablePath -Destination (Join-Path $stagingDir 'zoomouse-desktop.exe')

# Copy optional WebView2Loader.dll if present
$webviewDll = Join-Path $targetDir 'WebView2Loader.dll'
if (Test-Path -LiteralPath $webviewDll -PathType Leaf) {
    Copy-Item -LiteralPath $webviewDll -Destination $stagingDir
}

# Copy LLVM gnullvm runtime if built with x86_64-pc-windows-gnullvm
$rustcCmd = Get-Command rustc -ErrorAction SilentlyContinue
if ($rustcCmd) {
    $compilerInfo = (& rustc -vV) -join "`n"
    if ($LASTEXITCODE -eq 0 -and $compilerInfo -match 'host: x86_64-pc-windows-gnullvm') {
        if (-not $LlvmRoot) {
            $objdump = Get-Command llvm-objdump -ErrorAction SilentlyContinue
            if ($objdump) {
                $LlvmRoot = Split-Path (Split-Path $objdump.Source)
            }
        }
        if ($LlvmRoot) {
            $libunwind = Join-Path $LlvmRoot 'x86_64-w64-mingw32/bin/libunwind.dll'
            if (Test-Path -LiteralPath $libunwind -PathType Leaf) {
                Copy-Item -LiteralPath $libunwind -Destination $stagingDir
            }
        }
    }
}

# Copy LAN helper scripts and LICENSE
foreach ($helper in @('Habilitar-LAN.cmd', 'enable-lan-access.ps1')) {
    $helperSrc = Join-Path $PSScriptRoot $helper
    if (-not (Test-Path -LiteralPath $helperSrc -PathType Leaf)) {
        throw "Missing required helper script: $helperSrc"
    }
    Copy-Item -LiteralPath $helperSrc -Destination $stagingDir
}

$licenseSrc = Join-Path $repository 'LICENSE'
if (-not (Test-Path -LiteralPath $licenseSrc -PathType Leaf)) {
    throw "Missing LICENSE file at $licenseSrc"
}
Copy-Item -LiteralPath $licenseSrc -Destination (Join-Path $stagingDir 'LICENSE')

# Write README-DIRECT.txt
$readmeContent = @"
Zoomouse Windows Host v$version (Descarga Directa — 100 % Gratis)
=================================================================

1. EJECUCION PORTABLE
   - Extrae todo el contenido de este ZIP en una carpeta de tu PC.
   - Ejecuta `zoomouse-desktop.exe` (mantén los archivos .dll junto al ejecutable si estan presentes).

2. USO EN RED LOCAL (LAN — GRATIS PARA SIEMPRE)
   - Conecta tu telefono Android y tu PC Windows al mismo Wi-Fi.
   - Si Windows Firewall bloquea el descubrimiento local, ejecuta `Habilitar-LAN.cmd`
     (usa `enable-lan-access.ps1` para abrir solo el perfil de red privada).
   - Toda sesion requiere aprobacion explicita local en tu PC Windows.

3. ACCESO POR INTERNET (ZOOMOUSE PRO)
   - El servidor host de Windows es 100 % gratuito y no tiene cobros dentro de la app.
   - La suscripcion opcional Zoomouse Pro se gestiona desde Android via Google Play Billing.

4. INTEGRIDAD Y SEGURIDAD
   - Verifica el hash SHA-256 de este paquete contra `SHA256SUMS.txt`.
   - Publicador: Luis Camilo Salgado Reyes (Electrocicla)
"@
Set-Content -LiteralPath (Join-Path $stagingDir 'README-DIRECT.txt') -Value $readmeContent -Encoding UTF8

$artifacts = @()

# Copy direct standalone EXE (self-contained with embedded UI + embedded Windows Firewall permission helper)
$standaloneExeName = "Zoomouse-Windows-$version-x64.exe"
$standaloneExePath = Join-Path $OutputDir $standaloneExeName
Copy-Item -LiteralPath $executablePath -Destination $standaloneExePath -Force
$standaloneHash = (Get-FileHash -LiteralPath $standaloneExePath -Algorithm SHA256).Hash.ToLowerInvariant()
$standaloneInfo = Get-Item -LiteralPath $standaloneExePath
$artifacts += [pscustomobject]@{
    kind        = 'standalone-exe'
    filename    = $standaloneExeName
    r2Key       = "releases/$standaloneExeName"
    sizeBytes   = $standaloneInfo.Length
    sha256      = $standaloneHash
    contentType = 'application/vnd.microsoft.portable-executable'
}

# Build portable ZIP
$portableZipName = "Zoomouse-Windows-$version-x64-portable.zip"
$portableZipPath = Join-Path $OutputDir $portableZipName
if (Test-Path -LiteralPath $portableZipPath) {
    Remove-Item -LiteralPath $portableZipPath -Force
}
Compress-Archive -Path (Join-Path $stagingDir '*') -DestinationPath $portableZipPath -Force

$portableHash = (Get-FileHash -LiteralPath $portableZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
$portableInfo = Get-Item -LiteralPath $portableZipPath
$artifacts += [pscustomobject]@{
    kind        = 'portable-zip'
    filename    = $portableZipName
    r2Key       = "releases/$portableZipName"
    sizeBytes   = $portableInfo.Length
    sha256      = $portableHash
    contentType = 'application/zip'
}

# Collect NSIS installer (*-setup.exe) if built
$nsisDir = Join-Path $targetDir 'bundle/nsis'
if (Test-Path -LiteralPath $nsisDir -PathType Container) {
    $nsisInstallers = Get-ChildItem -LiteralPath $nsisDir -Filter '*-setup.exe' -File -ErrorAction SilentlyContinue
    foreach ($installer in $nsisInstallers) {
        $nsisDestName = "Zoomouse-Windows-$version-x64-setup.exe"
        $nsisDestPath = Join-Path $OutputDir $nsisDestName
        Copy-Item -LiteralPath $installer.FullName -Destination $nsisDestPath -Force
        $nsisHash = (Get-FileHash -LiteralPath $nsisDestPath -Algorithm SHA256).Hash.ToLowerInvariant()
        $nsisInfo = Get-Item -LiteralPath $nsisDestPath
        $artifacts += [pscustomobject]@{
            kind        = 'nsis-installer'
            filename    = $nsisDestName
            r2Key       = "$R2Prefix/$version/$nsisDestName"
            sizeBytes   = $nsisInfo.Length
            sha256      = $nsisHash
            contentType = 'application/vnd.microsoft.portable-executable'
        }
        break
    }
}

# Write SHA256SUMS.txt
$shaLines = $artifacts | ForEach-Object { "$($_.sha256)  $($_.filename)" }
$shaPath = Join-Path $OutputDir 'SHA256SUMS.txt'
Set-Content -LiteralPath $shaPath -Value $shaLines -Encoding Ascii

# Write release-manifest.json ready for Cloudflare R2 (zoomouse-assets) upload
$manifest = [pscustomobject]@{
    schemaVersion = 1
    product       = 'Zoomouse'
    platform      = 'windows'
    architecture  = 'x64'
    version       = $version
    publisher     = 'Luis Camilo Salgado Reyes (Electrocicla)'
    pricingModel  = 'free-host'
    r2Bucket      = $R2Bucket
    generatedAt   = (Get-Date).ToUniversalTime().ToString('o')
    checksumsFile = 'SHA256SUMS.txt'
    artifacts     = @($artifacts)
}
$manifestPath = Join-Path $OutputDir 'release-manifest.json'
ConvertTo-Json -InputObject $manifest -Depth 5 | Set-Content -LiteralPath $manifestPath -Encoding UTF8

Write-Output "Windows direct-download artifacts packaged in ${OutputDir}:"
foreach ($item in $artifacts) {
    Write-Output "  - [$($item.kind)] $($item.filename) ($($item.sizeBytes) bytes, SHA-256: $($item.sha256))"
}
Write-Output "R2 upload manifest: $manifestPath"
