param([Parameter(Mandatory = $true)][string]$Apk)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Apk).Path)
$count = 0
try {
    foreach ($entry in $archive.Entries) {
        if ($entry.FullName -notmatch '^lib/(arm64-v8a|x86_64)/[^/]+\.so$') { continue }
        if ($entry.Length -gt 128MB -or $entry.Length -lt 64) { throw "Invalid ELF size: $($entry.FullName)" }
        $stream = $entry.Open()
        $memory = New-Object System.IO.MemoryStream
        try { $stream.CopyTo($memory); $bytes = $memory.ToArray() }
        finally { $stream.Dispose(); $memory.Dispose() }
        if ($bytes[0] -ne 127 -or $bytes[1] -ne 69 -or $bytes[2] -ne 76 -or $bytes[3] -ne 70 -or $bytes[4] -ne 2 -or $bytes[5] -ne 1) { throw "Expected little-endian ELF64: $($entry.FullName)" }
        $table = [BitConverter]::ToUInt64($bytes, 32)
        $stride = [BitConverter]::ToUInt16($bytes, 54)
        $headers = [BitConverter]::ToUInt16($bytes, 56)
        if ($stride -lt 56 -or $headers -gt 256 -or $table + $stride * $headers -gt $bytes.Length) { throw "Invalid ELF program headers: $($entry.FullName)" }
        $loads = 0
        for ($index = 0; $index -lt $headers; $index++) {
            $offset = [int]($table + $index * $stride)
            if ([BitConverter]::ToUInt32($bytes, $offset) -ne 1) { continue }
            $loads++
            $alignment = [BitConverter]::ToUInt64($bytes, $offset + 48)
            $fileOffset = [BitConverter]::ToUInt64($bytes, $offset + 8)
            $virtualAddress = [BitConverter]::ToUInt64($bytes, $offset + 16)
            if ($alignment -lt 16384 -or ($fileOffset % 16384) -ne ($virtualAddress % 16384)) { throw "ELF is not 16KB-compatible: $($entry.FullName)" }
        }
        if ($loads -eq 0) { throw "ELF has no load segments: $($entry.FullName)" }
        $count++
    }
    if ($count -eq 0) { throw 'No supported native libraries found in APK.' }
} finally { $archive.Dispose() }
Write-Output "Verified 16KB ELF load alignment for $count native libraries."
