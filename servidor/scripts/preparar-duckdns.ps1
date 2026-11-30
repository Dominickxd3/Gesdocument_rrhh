#Requires -RunAsAdministrator
#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$carpeta = Join-Path $env:ProgramData 'GesdocumentRRHH\duckdns'
New-Item -ItemType Directory -Path $carpeta -Force | Out-Null
# Solo administradores y SYSTEM; el token cifrado nunca entra al repositorio.
& icacls.exe $carpeta /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron proteger los permisos de la carpeta.' }
$seguro = Read-Host 'Token de DuckDNS (entrada oculta)' -AsSecureString
$puntero = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
try {
    $texto = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($puntero).Trim()
    if ($texto -notmatch '^[a-fA-F0-9-]{36}$') { throw 'El formato del token no es valido.' }
    $bytes = [Text.Encoding]::UTF8.GetBytes($texto)
    $cifrado = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, [Security.Cryptography.DataProtectionScope]::LocalMachine)
    [IO.File]::WriteAllBytes((Join-Path $carpeta 'token.bin'), $cifrado)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($puntero)
    if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
    $texto = $null
    $seguro.Dispose()
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'validar-duckdns.ps1') -Destination (Join-Path $carpeta 'validar-duckdns.ps1') -Force
Write-Host "Listo: token protegido y script permanente en $carpeta. No borres esta carpeta: la renovacion la utiliza."
