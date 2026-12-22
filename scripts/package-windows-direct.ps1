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

# Resolve WebView2Loader.dll (required when built with GNU/gnullvm dynamic WebView2 loader)
$webviewDll = Join-Path $targetDir 'WebView2Loader.dll'
if (Test-Path -LiteralPath $webviewDll -PathType Leaf) {
    Copy-Item -LiteralPath $webviewDll -Destination $stagingDir
}

# Resolve libunwind.dll when built with x86_64-pc-windows-gnullvm
$libunwind = $null
$rustcCmd = Get-Command rustc -ErrorAction SilentlyContinue
if ($rustcCmd) {
    $compilerInfo = (& rustc -vV) -join "`n"
    if ($LASTEXITCODE -eq 0 -and $compilerInfo -match 'host: x86_64-pc-windows-gnullvm') {
        $rustcBinDir = Split-Path $rustcCmd.Source -Parent
        $candidates = @(
            (Join-Path $rustcBinDir 'libunwind.dll')
        )
        if ($LlvmRoot) {
            $candidates += (Join-Path $LlvmRoot 'x86_64-w64-mingw32/bin/libunwind.dll')
            $candidates += (Join-Path $LlvmRoot 'bin/libunwind.dll')
        }
        $whereLibunwind = Get-Command 'libunwind.dll' -ErrorAction SilentlyContinue
        if ($whereLibunwind) {
            $candidates += $whereLibunwind.Source
        }
        foreach ($candidate in $candidates) {
            if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
                $libunwind = $candidate
                break
            }
        }
        if ($libunwind) {
            Copy-Item -LiteralPath $libunwind -Destination $stagingDir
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

# Inspect zoomouse-desktop.exe PE imports so portable ZIP & standalone launcher fail closed if any required DLL is missing
$peVerifierScript = Join-Path $PSScriptRoot 'verify-pe-imports.mjs'
if (-not (Test-Path -LiteralPath $peVerifierScript -PathType Leaf)) {
    throw "Missing PE import verifier script: $peVerifierScript"
}
$desktopImportsJson = & node $peVerifierScript $executablePath
if ($LASTEXITCODE -ne 0) {
    throw "Failed to inspect PE imports for '$executablePath' (exit $LASTEXITCODE)."
}
$desktopImports = $desktopImportsJson | ConvertFrom-Json
$desktopNonSystem = @($desktopImports.nonSystemImports)
foreach ($requiredDll in $desktopNonSystem) {
    $stagedDllPath = Join-Path $stagingDir $requiredDll
    if (-not (Test-Path -LiteralPath $stagedDllPath -PathType Leaf)) {
        throw "Required non-system DLL '$requiredDll' imported by zoomouse-desktop.exe was not found in portable staging directory '$stagingDir'."
    }
}

# Build self-contained zero-DLL standalone launcher EXE embedding zoomouse-desktop.exe + required runtime DLLs
$standaloneExeName = "Zoomouse-Windows-$version-x64.exe"
$standaloneExePath = Join-Path $OutputDir $standaloneExeName
$launcherManifest = Join-Path $repository 'apps/windows/standalone-launcher/Cargo.toml'
if (-not (Test-Path -LiteralPath $launcherManifest -PathType Leaf)) {
    throw "Missing standalone launcher manifest: $launcherManifest"
}

$emptyEmbedPlaceholder = Join-Path $OutputDir '.empty-embed.bin'
[System.IO.File]::WriteAllBytes($emptyEmbedPlaceholder, [byte[]]@())

$embedWebviewPath = if (Test-Path -LiteralPath $webviewDll -PathType Leaf) { $webviewDll } else { $emptyEmbedPlaceholder }
$embedLibunwindPath = if ($libunwind -and (Test-Path -LiteralPath $libunwind -PathType Leaf)) { $libunwind } else { $emptyEmbedPlaceholder }

# Reuse compiled Tauri icon & version resource archive if present
$resourceLib = Get-ChildItem -Path (Join-Path $targetDir 'build') -Filter 'libresource.a' -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -like '*zoomouse-desktop-*' } |
    Sort-Object LastWriteTimeUtc -Descending |
    Select-Object -First 1

$launcherTargetBase = if ($TargetDir) { Join-Path $TargetDir 'standalone-launcher' } else { Join-Path $repository 'apps/windows/standalone-launcher/target' }
$prevDesktopEnv = $env:ZOOMOUSE_EMBED_DESKTOP_EXE
$prevWebviewEnv = $env:ZOOMOUSE_EMBED_WEBVIEW2_DLL
$prevLibunwindEnv = $env:ZOOMOUSE_EMBED_LIBUNWIND_DLL
$prevResourceEnv = $env:ZOOMOUSE_EMBED_RESOURCE_LIB
$prevRustFlags = $env:RUSTFLAGS
try {
    $env:ZOOMOUSE_EMBED_DESKTOP_EXE = $executablePath
    $env:ZOOMOUSE_EMBED_WEBVIEW2_DLL = $embedWebviewPath
    $env:ZOOMOUSE_EMBED_LIBUNWIND_DLL = $embedLibunwindPath
    # Force static CRT/unwind linking so zoomouse-standalone.exe has zero non-system DLL imports (no libunwind.dll)
    $env:RUSTFLAGS = if ($prevRustFlags) { "$prevRustFlags -C target-feature=+crt-static" } else { '-C target-feature=+crt-static' }
    if ($resourceLib) {
        $env:ZOOMOUSE_EMBED_RESOURCE_LIB = $resourceLib.FullName
    } else {
        Remove-Item Env:ZOOMOUSE_EMBED_RESOURCE_LIB -ErrorAction SilentlyContinue
    }

    Push-Location $repository
    try {
        & cargo build --manifest-path $launcherManifest --release --target-dir $launcherTargetBase
        if ($LASTEXITCODE -ne 0) {
            throw "Cargo build failed for zoomouse-standalone launcher (exit $LASTEXITCODE)."
        }
    } finally {
        Pop-Location
    }
} finally {
    if ($null -eq $prevDesktopEnv) { Remove-Item Env:ZOOMOUSE_EMBED_DESKTOP_EXE -ErrorAction SilentlyContinue } else { $env:ZOOMOUSE_EMBED_DESKTOP_EXE = $prevDesktopEnv }
    if ($null -eq $prevWebviewEnv) { Remove-Item Env:ZOOMOUSE_EMBED_WEBVIEW2_DLL -ErrorAction SilentlyContinue } else { $env:ZOOMOUSE_EMBED_WEBVIEW2_DLL = $prevWebviewEnv }
    if ($null -eq $prevLibunwindEnv) { Remove-Item Env:ZOOMOUSE_EMBED_LIBUNWIND_DLL -ErrorAction SilentlyContinue } else { $env:ZOOMOUSE_EMBED_LIBUNWIND_DLL = $prevLibunwindEnv }
    if ($null -eq $prevResourceEnv) { Remove-Item Env:ZOOMOUSE_EMBED_RESOURCE_LIB -ErrorAction SilentlyContinue } else { $env:ZOOMOUSE_EMBED_RESOURCE_LIB = $prevResourceEnv }
    if ($null -eq $prevRustFlags) { Remove-Item Env:RUSTFLAGS -ErrorAction SilentlyContinue } else { $env:RUSTFLAGS = $prevRustFlags }
    if (Test-Path -LiteralPath $emptyEmbedPlaceholder -PathType Leaf) {
        Remove-Item -LiteralPath $emptyEmbedPlaceholder -Force -ErrorAction SilentlyContinue
    }
}

$launcherBuiltExe = Join-Path (Join-Path $launcherTargetBase 'release') 'zoomouse-standalone.exe'
if (-not (Test-Path -LiteralPath $launcherBuiltExe -PathType Leaf)) {
    throw "Missing built standalone launcher executable at $launcherBuiltExe."
}
Copy-Item -LiteralPath $launcherBuiltExe -Destination $standaloneExePath -Force

# Fail-closed verification: standalone EXE MUST have zero non-system DLL imports
$standaloneAudit = & node $peVerifierScript --forbid-non-system $standaloneExePath
if ($LASTEXITCODE -ne 0) {
    throw "Standalone EXE failed zero-non-system-DLL gate:`n$standaloneAudit"
}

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
