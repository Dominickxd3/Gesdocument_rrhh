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
$etapa = 'leer y descifrar token local'
try {
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($rutaToken), $null, [Security.Cryptography.DataProtectionScope]::LocalMachine)
    $tokenDuck = [Text.Encoding]::UTF8.GetString($bytes).Trim()
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $direccion = 'https://www.duckdns.org/update?domains=documentosgp&token=' + [Uri]::EscapeDataString($tokenDuck) + '&txt=' + [Uri]::EscapeDataString($Valor)
    $etapa = 'conectar con DuckDNS por HTTPS'
    $respuesta = Invoke-WebRequest -Uri $direccion -UseBasicParsing -TimeoutSec 45
    $etapa = 'interpretar respuesta de DuckDNS'
    # Windows PowerShell puede entregar Content como byte[] si no hay Content-Type.
    $contenido = if ($respuesta.Content -is [byte[]]) {
        [Text.Encoding]::UTF8.GetString($respuesta.Content).Trim()
    } else { ([string]$respuesta.Content).Trim() }
    if ($contenido -eq 'KO') {
        $etapa = 'DuckDNS devolvio KO: token rechazado o dominio no asociado a esa cuenta'
        throw 'Respuesta KO'
    }
    if ($contenido -ne 'OK') {
        $etapa = 'DuckDNS devolvio una respuesta distinta de OK/KO'
        throw 'Respuesta inesperada'
    }
} catch {
    # No imprimir excepciones HTTP: podrian incluir el token en la URL.
    $tipo = $_.Exception.GetType().Name
    $estadoHttp = ''
    if ($_.Exception -is [Net.WebException]) {
        $estadoHttp = ' Estado de red: ' + $_.Exception.Status
        if ($_.Exception.Response -is [Net.HttpWebResponse]) {
            $estadoHttp += ' HTTP: ' + [int]$_.Exception.Response.StatusCode
        }
    }
    [Console]::Error.WriteLine("Fallo en etapa: $etapa. Tipo: $tipo.$estadoHttp")
    exit 1
} finally {
    if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
    $tokenDuck = $null
    $direccion = $null
}
# Win-acme comprueba la propagacion DNS antes de pedir la validacion a la CA.
# El TXT se conserva hasta el proximo desafio; no se modifica la direccion IP.
Write-Output 'TXT actualizado para documentosgp.duckdns.org.'
