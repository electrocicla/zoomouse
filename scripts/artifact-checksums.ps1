function Write-ArtifactChecksums {
    param(
        [Parameter(Mandatory)][string[]]$Paths,
        [Parameter(Mandatory)][string]$Destination
    )

    $records = foreach ($artifactPath in $Paths) {
        $stream = [System.IO.File]::OpenRead($artifactPath)
        $algorithm = [System.Security.Cryptography.SHA256]::Create()
        try {
            $digest = [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
            [pscustomobject]@{ file = [System.IO.Path]::GetFileName($artifactPath); sha256 = $digest }
        } finally {
            $algorithm.Dispose()
            $stream.Dispose()
        }
    }
    ConvertTo-Json -InputObject @($records) | Set-Content -LiteralPath $Destination
}
