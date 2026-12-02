#Requires -RunAsAdministrator
#Requires -Version 5.1
<#
  Tiempo real a través de IIS: los avisos (/api/actualizaciones y /api/documentos/eventos) viajan por una
  conexión abierta. Con la configuración por defecto, ARR guarda la respuesta en un búfer y la compresión
  dinámica la retiene, así que los cambios llegan tarde a las pantallas.

  Este script (se puede repetir sin problema):
    1. Respalda la configuración de IIS.
    2. Quita el búfer de respuesta del proxy ARR (responseBufferLimit = 0).
    3. Desactiva la compresión dinámica solo para /api en el web.config del sitio
       (cliente\public\web.config, que Vite copia a dist, y cliente\dist\web.config), con copia previa.
  No toca bindings, certificados, el servicio de la API ni las páginas del cliente.
#>
$ErrorActionPreference = 'Stop'
Import-Module WebAdministration -ErrorAction Stop
$raiz = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$marca = Get-Date -Format 'yyyyMMdd-HHmmss'

# 1) Respaldo de la configuración de IIS
Backup-WebConfiguration -Name "GesdocumentRRHH-tiempo-real-$marca"
Write-Host "Respaldo de IIS: GesdocumentRRHH-tiempo-real-$marca"

# 2) ARR sin búfer: cada aviso se reenvía apenas sale de la API
Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name responseBufferLimit -Value 0
$limite = (Get-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name responseBufferLimit).Value
if ($limite -ne 0) { throw "No se pudo quitar el búfer de ARR (responseBufferLimit = $limite)." }
Write-Host 'ARR: búfer de respuesta desactivado (responseBufferLimit = 0).'

# 3) Sin compresión dinámica en /api (la compresión también retiene los avisos)
$archivos = @((Join-Path $raiz 'cliente\public\web.config'), (Join-Path $raiz 'cliente\dist\web.config')) | Where-Object { Test-Path $_ }
if (!$archivos) { throw 'No se encontró cliente\public\web.config ni cliente\dist\web.config.' }
foreach ($ruta in $archivos) {
    [xml]$xml = Get-Content -LiteralPath $ruta -Raw -Encoding UTF8
    $existente = $xml.configuration.SelectSingleNode("location[@path='api']/system.webServer/urlCompression")
    if ($existente -and $existente.GetAttribute('doDynamicCompression') -eq 'false') {
        Write-Host "Sin cambios (ya estaba): $ruta"
        continue
    }
    Copy-Item -LiteralPath $ruta -Destination "$ruta.respaldo-$marca"
    $ubicacion = $xml.configuration.SelectSingleNode("location[@path='api']")
    if (!$ubicacion) {
        $ubicacion = $xml.CreateElement('location')
        $ubicacion.SetAttribute('path', 'api')
        [void]$xml.configuration.AppendChild($ubicacion)
    }
    $web = $ubicacion.SelectSingleNode('system.webServer')
    if (!$web) { $web = $xml.CreateElement('system.webServer'); [void]$ubicacion.AppendChild($web) }
    $compresion = $web.SelectSingleNode('urlCompression')
    if (!$compresion) { $compresion = $xml.CreateElement('urlCompression'); [void]$web.AppendChild($compresion) }
    $compresion.SetAttribute('doDynamicCompression', 'false')
    $ajustes = New-Object System.Xml.XmlWriterSettings
    $ajustes.Indent = $true
    $ajustes.Encoding = New-Object System.Text.UTF8Encoding($false)
    $escritor = [System.Xml.XmlWriter]::Create($ruta, $ajustes)
    try { $xml.Save($escritor) } finally { $escritor.Close() }
    Write-Host "Compresión dinámica desactivada para /api: $ruta (copia: $ruta.respaldo-$marca)"
}
Write-Host 'Listo. No hace falta reiniciar la API; IIS aplica el cambio al momento.' -ForegroundColor Green
