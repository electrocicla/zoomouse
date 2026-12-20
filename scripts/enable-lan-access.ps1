param([string]$Program)

$ErrorActionPreference = 'Stop'
$validExePattern = '^(?i)(zoomouse-desktop\.exe|Zoomouse-Windows-\d+\.\d+\.\d+-x64(-portable|-setup)?\.exe|Zoomouse-server-\d+\.\d+\.\d+(-alpha)?\.exe)$'
if (-not $Program) {
    $candidates = @(Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.exe' -File | Where-Object { $_.Name -match $validExePattern })
    if ($candidates.Count -ne 1) { throw 'Indica el EXE exacto de Zoomouse con -Program.' }
    $Program = $candidates[0].FullName
}
$resolved = (Resolve-Path -LiteralPath $Program).Path
if ([IO.Path]::GetFileName($resolved) -notmatch $validExePattern -or $resolved -match '["`$\r\n]') {
    throw 'Solo se admite un ejecutable local oficial de Zoomouse.'
}
$identity = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    # Windows owns the elevation prompt. This child configures rules only;
    # the server never runs with administrator privileges.
    $child = Start-Process -FilePath 'powershell.exe' -Verb RunAs -WindowStyle Hidden -PassThru -Wait -ArgumentList @(
        '-NoProfile', '-File', ('"' + $PSCommandPath + '"'), '-Program', ('"' + $resolved + '"')
    )
    if ($child.ExitCode -ne 0) { throw "No se pudo configurar el acceso LAN (código $($child.ExitCode))." }
    exit 0
}

$hash = [Security.Cryptography.SHA256]::Create()
try { $key = ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($resolved.ToUpperInvariant())))).Replace('-', '').Substring(0, 16) }
finally { $hash.Dispose() }
$specifications = @(
    @{ Protocol = 'TCP'; Port = 53337; Purpose = 'control cifrado' },
    @{ Protocol = 'UDP'; Port = 53338; Purpose = 'descubrimiento' },
    @{ Protocol = 'UDP'; Port = 5353; Purpose = 'mDNS' }
)
$names = @()
foreach ($spec in $specifications) {
    $name = "Zoomouse-LAN-$key-$($spec.Protocol)-$($spec.Port)"
    $parameters = @{
        Name = $name; DisplayName = "Zoomouse LAN - $($spec.Purpose) ($($spec.Port))"
        Group = 'Zoomouse LAN'; Program = $resolved; Direction = 'Inbound'
        Action = 'Allow'; Enabled = 'True'; Profile = 'Any'
        Protocol = $spec.Protocol; LocalPort = $spec.Port
        RemoteAddress = 'LocalSubnet'; EdgeTraversalPolicy = 'Block'
        PolicyStore = 'PersistentStore'
    }
    if (Get-NetFirewallRule -Name $name -PolicyStore PersistentStore -ErrorAction SilentlyContinue) {
        $update = $parameters.Clone(); $update.Remove('Group'); $update.Remove('DisplayName')
        Set-NetFirewallRule @update | Out-Null
    } else { New-NetFirewallRule @parameters | Out-Null }
    $names += $name
}
$receipt = [pscustomobject]@{ program = $resolved; configured = $true; remoteAddress = 'LocalSubnet'; rules = $names }
try {
    $receipt | ConvertTo-Json | Set-Content -LiteralPath (Join-Path (Split-Path $resolved -Parent) 'lan-access.json') -Encoding UTF8
} catch {
    # Ignore receipt write errors when the executable runs from a read-only folder.
}
$receipt | ConvertTo-Json
