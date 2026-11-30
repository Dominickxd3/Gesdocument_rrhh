#Requires -Version 5.1
param(
    [Parameter(Mandatory=$true,Position=0)][ValidateSet('create')][string]$Accion,
    [Parameter(Mandatory=$true,Position=1)][string]$Identificador,
    [Parameter(Mandatory=$true,Position=2)][string]$Registro,
    [Parameter(Mandatory=$true,Position=3)][string]$Valor
)
$ErrorActionPreference = 'Stop'
if ($Identificador -ne 'documentosgp.duckdns.org' -or $Registro.TrimEnd('.') -ne '_acme-challenge.documentosgp.duckdns.org') {
    throw 'Este script solo autoriza documentosgp.duckdns.org.'
}
Add-Type -AssemblyName System.Security
$rutaToken = Join-Path $env:ProgramData 'GesdocumentRRHH\duckdns\token.bin'
try {
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($rutaToken), $null, [Security.Cryptography.DataProtectionScope]::LocalMachine)
    $tokenDuck = [Text.Encoding]::UTF8.GetString($bytes)
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $direccion = 'https://www.duckdns.org/update?domains=documentosgp&token=' + [Uri]::EscapeDataString($tokenDuck) + '&txt=' + [Uri]::EscapeDataString($Valor)
    $respuesta = Invoke-WebRequest -Uri $direccion -UseBasicParsing -TimeoutSec 45
    if ($respuesta.Content.Trim() -ne 'OK') { throw 'DuckDNS no confirmo la actualizacion.' }
} catch {
    # No imprimir excepciones HTTP: podrian incluir el token en la URL.
    Write-Error 'Fallo la actualizacion TXT de DuckDNS. Comprueba el token, sus permisos y la conexion a Internet.'
    exit 1
} finally {
    if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
    $tokenDuck = $null
    $direccion = $null
}
# Win-acme comprueba la propagacion DNS antes de pedir la validacion a la CA.
# El TXT se conserva hasta el proximo desafio; no se modifica la direccion IP.
Write-Output 'TXT actualizado para documentosgp.duckdns.org.'
