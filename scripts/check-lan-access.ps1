param([string]$Program = $env:ZOOMOUSE_LAN_PROGRAM, [switch]$Library)

$ErrorActionPreference = 'Stop'

# Read the active policy, not the installer receipt or rules for an older EXE.
function Test-ZoomouseLanPolicy {
    param([object[]]$Rules, [string]$Program, [int]$ActiveProfiles, [int]$EnabledProfiles, [int]$BlockedProfiles = 0)
    $missing = @()
    $blocked = ($ActiveProfiles -band $EnabledProfiles -band $BlockedProfiles) -ne 0
    foreach ($spec in @(@{Protocol=6;Port='53337';Label='TCP 53337'}, @{Protocol=17;Port='53338';Label='UDP 53338'}, @{Protocol=17;Port='5353';Label='UDP 5353'})) {
        $allowedProfiles = 0
        foreach ($rule in $Rules) {
            if (-not $rule.Enabled -or $rule.Direction -ne 1 -or ($rule.Profiles -band $ActiveProfiles -band $EnabledProfiles) -eq 0) { continue }
            $exactProgram = $rule.ApplicationName -ieq $Program
            $globalBlock = $rule.Action -eq 0 -and (-not $rule.ApplicationName -or $rule.ApplicationName -eq '*') -and -not $rule.ServiceName
            if (-not $exactProgram -and -not $globalBlock) { continue }
            if ($rule.Protocol -ne $spec.Protocol -and $rule.Protocol -ne 256) { continue }
            $ports = @(([string]$rule.LocalPorts) -split ',')
            $matchesPort = $ports.Count -eq 0 -or $ports -contains '' -or $ports -contains '*' -or $ports -contains $spec.Port
            foreach ($range in $ports) {
                if ($range -match '^(\d+)-(\d+)$' -and [int]$spec.Port -ge [int]$Matches[1] -and [int]$spec.Port -le [int]$Matches[2]) { $matchesPort = $true }
            }
            if (-not $matchesPort) { continue }
            if ($rule.Action -eq 0) { $blocked = $true; continue }
            # Only our exact LocalSubnet allowance is considered configured.
            if ($rule.Action -eq 1 -and $rule.RemoteAddresses -ieq 'LocalSubnet' -and -not $rule.ServiceName -and (-not $rule.LocalAddresses -or $rule.LocalAddresses -eq '*')) {
                $allowedProfiles = $allowedProfiles -bor $rule.Profiles
            }
        }
        $requiredProfiles = $ActiveProfiles -band $EnabledProfiles
        if (($allowedProfiles -band $requiredProfiles) -ne $requiredProfiles) { $missing += $spec.Label }
    }
    $state = if ($blocked) { 'blocked' } elseif ($missing.Count) { 'required' } else { 'configured' }
    $message = switch ($state) {
        'blocked' { 'Una política de bloqueo afecta a este EXE. Revisa Windows Firewall.' }
        'required' { 'Este EXE no tiene todos los permisos LAN. Configúralos también después de actualizar o mover Zoomouse.' }
        default { 'Permisos del EXE actual configurados para la subred local.' }
    }
    [pscustomobject]@{ state=$state; program=$Program; missing=@($missing); message=$message }
}

if (-not $Library) {
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    try {
        $resolved = (Resolve-Path -LiteralPath $Program).Path
        $policy = New-Object -ComObject HNetCfg.FwPolicy2
        $profiles = [int]$policy.CurrentProfileTypes
        $enabled = 0
        $blocked = 0
        foreach ($profile in @(1,2,4)) {
            if ($policy.FirewallEnabled($profile)) { $enabled = $enabled -bor $profile }
            if ($policy.BlockAllInboundTraffic($profile)) { $blocked = $blocked -bor $profile }
        }
        if ($policy.LocalPolicyModifyState -ne 0) { $blocked = 7 }
        Test-ZoomouseLanPolicy -Rules @($policy.Rules) -Program $resolved -ActiveProfiles $profiles -EnabledProfiles $enabled -BlockedProfiles $blocked | ConvertTo-Json -Compress
    } catch {
        [pscustomobject]@{state='unavailable';program=$Program;missing=@();message='No se pudo consultar Windows Firewall. Usa Habilitar-LAN y vuelve a comprobar.'} | ConvertTo-Json -Compress
    }
}
