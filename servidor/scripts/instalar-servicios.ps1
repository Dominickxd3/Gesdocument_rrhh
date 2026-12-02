#Requires -RunAsAdministrator
#Requires -Version 5.1
[CmdletBinding()]
param(
    [ValidateRange(1024,65535)][int]$PuertoApi = 3210,
    [ValidateRange(1024,65535)][int]$PuertoCliente = 8088,
    [ValidatePattern('^[a-zA-Z0-9_-]+$')][string]$SitioExistente = ''
)

$ErrorActionPreference = 'Stop'
$raizProyecto = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$carpetaServidor = Join-Path $raizProyecto 'servidor'
$carpetaCliente = Join-Path $raizProyecto 'cliente\dist'
$nombreServicio = 'GesdocumentRRHH-API'
$nombreSitio = 'GesdocumentRRHH'
if ($SitioExistente) { $nombreSitio = $SitioExistente }
$carpetaServicio = Join-Path $env:ProgramData 'GesdocumentRRHH\servicio'

function Comprobar-Puerto([int]$Puerto) {
    $prueba = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Puerto)
    try { $prueba.Start() }
    catch { throw "El puerto $Puerto no esta disponible. No se detuvo ningun proceso." }
    finally { $prueba.Stop() }
}

function Ejecutar-Wrapper([string]$Accion) {
    & $script:wrapper $Accion
    if ($LASTEXITCODE -ne 0) { throw "WinSW fallo al ejecutar $Accion (codigo $LASTEXITCODE)." }
}

if ($PuertoApi -eq $PuertoCliente) { throw 'La API y el cliente deben usar puertos distintos.' }
if (Get-Service -Name $nombreServicio -ErrorAction SilentlyContinue) {
    throw 'El servicio ya existe. Para reiniciarlo usa Restart-Service GesdocumentRRHH-API. No se modifico su configuracion.'
}
$node = (Get-Command node.exe -ErrorAction Stop).Source
if (!(Test-Path (Join-Path $carpetaServidor 'dist\main.js'))) { throw 'Falta compilar el servidor: npm run build --prefix servidor' }
if (!(Test-Path (Join-Path $carpetaCliente 'index.html'))) { throw 'Falta compilar el cliente: npm run build --prefix cliente' }
$rutaEnv = Join-Path $carpetaServidor '.env'
if (!(Test-Path $rutaEnv)) { throw 'Falta servidor\.env.' }
$textoEnv = [IO.File]::ReadAllText($rutaEnv)
if ($textoEnv -notmatch "(?m)^PUERTO\s*=\s*$PuertoApi\s*$") { throw "Configura PUERTO=$PuertoApi en servidor\.env antes de continuar." }
if ($textoEnv -notmatch '(?m)^SESION_SECRETO\s*=\s*\S.{31,}$') { throw 'Configura SESION_SECRETO con al menos 32 caracteres.' }
Comprobar-Puerto $PuertoApi
if (!$SitioExistente) { Comprobar-Puerto $PuertoCliente }

Import-Module WebAdministration -ErrorAction Stop
if ($SitioExistente) {
    if (!(Test-Path "IIS:\Sites\$nombreSitio")) { throw "No existe el sitio $nombreSitio." }
    $sitio = Get-Website -Name $nombreSitio
    $rutaActual = [Environment]::ExpandEnvironmentVariables($sitio.PhysicalPath).TrimEnd('\')
    if ($rutaActual -ne $raizProyecto.TrimEnd('\') -and $rutaActual -ne $carpetaCliente.TrimEnd('\')) {
        throw 'El sitio indicado apunta a otra aplicacion. No se modifico.'
    }
    $bindingPrueba = @(Get-WebBinding -Name $nombreSitio -Protocol http | Where-Object {
        $_.bindingInformation -match '^([0-9.]+|\*):\d+:$'
    } | Select-Object -First 1)
    if (!$bindingPrueba.Count) { throw 'Para verificar localmente el sitio existente, conserva su binding HTTP por IP sin hostname.' }
    $partesBinding = $bindingPrueba[0].bindingInformation.Split(':')
    $ipPrueba = $partesBinding[0]
    if ($ipPrueba -eq '*' -or $ipPrueba -eq '0.0.0.0') { $ipPrueba = '127.0.0.1' }
    if ([int]$partesBinding[1] -eq $PuertoApi) { throw 'El backend no puede usar el puerto del sitio IIS.' }
    $urlPrueba = 'http://' + $ipPrueba + ':' + $partesBinding[1]
} else {
    if (Test-Path "IIS:\Sites\$nombreSitio") { throw "Ya existe el sitio IIS $nombreSitio. Usa -SitioExistente para conservarlo." }
    if (Test-Path "IIS:\AppPools\$nombreSitio") { throw "Ya existe el pool IIS $nombreSitio. No se modifico." }
    $urlPrueba = "http://127.0.0.1:$PuertoCliente"
}
$modulos = @(Get-WebGlobalModule | Select-Object -ExpandProperty Name)
if ($modulos -notcontains 'RewriteModule' -or $modulos -notcontains 'ApplicationRequestRouting') {
    throw 'IIS necesita URL Rewrite 2.1 y Application Request Routing 3. Instala ambos desde iis.net y repite este comando. Aun no se creo el servicio.'
}
# No publicar el directorio del repositorio: IIS solo sirve cliente\dist.
if (Get-Website | Where-Object { $_.Name -ne $SitioExistente -and $_.PhysicalPath.TrimEnd('\') -eq $raizProyecto.TrimEnd('\') }) {
    throw 'Hay un sitio IIS apuntando a la raiz del repositorio. Corrige su ruta fisica antes de continuar.'
}

New-Item -ItemType Directory -Path $carpetaServicio -Force | Out-Null
& icacls.exe $carpetaServicio /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-20:(OI)(CI)RX' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron configurar los permisos del directorio del servicio.' }
$carpetaLogs = Join-Path $carpetaServicio 'logs'
New-Item -ItemType Directory -Path $carpetaLogs -Force | Out-Null
& icacls.exe $carpetaLogs /grant:r '*S-1-5-20:(OI)(CI)M' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron habilitar los registros para NetworkService.' }
$nombreBackup = 'GesdocumentRRHH-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
Backup-WebConfiguration -Name $nombreBackup
foreach ($rutaConfig in @((Join-Path $carpetaCliente 'web.config'), (Join-Path $raizProyecto 'cliente\public\web.config'))) {
    if (Test-Path $rutaConfig) {
        $prefijoBackup = if ($rutaConfig -like '*\dist\*') { 'dist' } else { 'public' }
        Copy-Item -LiteralPath $rutaConfig -Destination (Join-Path $carpetaServicio "$nombreBackup-$prefijoBackup.config")
    }
}
$script:wrapper = Join-Path $carpetaServicio 'GesdocumentRRHH-API.exe'
if (!(Test-Path $wrapper)) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    # Version estable fijada; descarga exclusivamente desde el proyecto oficial.
    Invoke-WebRequest 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe' -OutFile "$wrapper.descarga" -UseBasicParsing
    $cabecera = [IO.File]::ReadAllBytes("$wrapper.descarga")
    if ($cabecera.Length -lt 100000 -or $cabecera[0] -ne 77 -or $cabecera[1] -ne 90) { throw 'La descarga de WinSW no es un ejecutable valido.' }
    Move-Item -LiteralPath "$wrapper.descarga" -Destination $wrapper -Force
}
$nodeXml = [Security.SecurityElement]::Escape($node)
$servidorXml = [Security.SecurityElement]::Escape($carpetaServidor)
$logsXml = [Security.SecurityElement]::Escape((Join-Path $carpetaServicio 'logs'))
$xmlServicio = @"
<service>
  <id>$nombreServicio</id>
  <name>Gesdocument RRHH - API</name>
  <description>Backend de Gestion Documental RRHH. API local en el puerto $PuertoApi.</description>
  <executable>$nodeXml</executable>
  <arguments>dist/main.js</arguments>
  <workingdirectory>$servidorXml</workingdirectory>
  <env name="NODE_ENV" value="production" />
  <startmode>Automatic</startmode>
  <delayedAutoStart>true</delayedAutoStart>
  <onfailure action="restart" delay="10 sec" />
  <onfailure action="restart" delay="30 sec" />
  <onfailure action="restart" delay="60 sec" />
  <logpath>$logsXml</logpath>
  <log mode="roll-by-size"><sizeThreshold>10240</sizeThreshold><keepFiles>5</keepFiles></log>
  <stoptimeout>20 sec</stoptimeout>
</service>
"@
[IO.File]::WriteAllText((Join-Path $carpetaServicio 'GesdocumentRRHH-API.xml'), $xmlServicio, [Text.UTF8Encoding]::new($false))
Ejecutar-Wrapper 'install'
# Sin contrasenas guardadas en XML: usa la identidad de red del equipo.
& sc.exe config $nombreServicio obj= 'NT AUTHORITY\NetworkService'
if ($LASTEXITCODE -ne 0) { throw 'No se pudo configurar NetworkService. El servicio esta instalado, pero no se inicio.' }
Ejecutar-Wrapper 'start'
$activo = $false
for ($intento = 0; $intento -lt 20; $intento++) {
    try {
        $respuesta = Invoke-RestMethod "http://127.0.0.1:$PuertoApi/api/salud" -TimeoutSec 2
        if ($respuesta.estado -eq 'activo') { $activo = $true; break }
    } catch { Start-Sleep -Seconds 1 }
}
if (!$activo) { throw "El backend no respondio. Revisa los registros en $carpetaServicio\logs. El sitio IIS aun no se creo." }

$webConfig = @"
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <system.webServer>
    <directoryBrowse enabled="false" />
    <rewrite><rules>
      <clear />
      <rule name="API local" stopProcessing="true">
        <match url="^api(?:/(.*))?$" />
        <action type="Rewrite" url="http://127.0.0.1:$PuertoApi/api/{R:1}" appendQueryString="true" />
      </rule>
      <rule name="Rutas React" stopProcessing="true">
        <match url=".*" />
        <conditions logicalGrouping="MatchAll">
          <add input="{REQUEST_FILENAME}" matchType="IsFile" negate="true" />
          <add input="{REQUEST_FILENAME}" matchType="IsDirectory" negate="true" />
        </conditions>
        <action type="Rewrite" url="/index.html" />
      </rule>
    </rules></rewrite>
  </system.webServer>
  <!-- Tiempo real: sin compresion dinamica en /api (retendria los avisos). -->
  <location path="api"><system.webServer><urlCompression doDynamicCompression="false" /></system.webServer></location>
</configuration>
"@
# ARR necesita proxy para reenviar /api. No se cambian bindings existentes.
Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name enabled -Value $true
# Tiempo real: sin bufer en ARR, para que los avisos lleguen al instante.
Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name responseBufferLimit -Value 0
[IO.File]::WriteAllText((Join-Path $carpetaCliente 'web.config'), $webConfig, [Text.UTF8Encoding]::new($false))
# Vite copiara esta configuracion a dist en las siguientes compilaciones.
[IO.File]::WriteAllText((Join-Path $raizProyecto 'cliente\public\web.config'), $webConfig, [Text.UTF8Encoding]::new($false))
if ($SitioExistente) {
    # Conservar todos los bindings HTTP/HTTPS y certificados del sitio existente.
    Set-ItemProperty "IIS:\Sites\$nombreSitio" -Name physicalPath -Value $carpetaCliente
    $poolActual = (Get-Website -Name $nombreSitio).ApplicationPool
    Set-ItemProperty "IIS:\AppPools\$poolActual" -Name autoStart -Value $true
} else {
    New-WebAppPool -Name $nombreSitio | Out-Null
    Set-ItemProperty "IIS:\AppPools\$nombreSitio" -Name managedRuntimeVersion -Value ''
    Set-ItemProperty "IIS:\AppPools\$nombreSitio" -Name autoStart -Value $true
    New-Website -Name $nombreSitio -PhysicalPath $carpetaCliente -ApplicationPool $nombreSitio -IPAddress '127.0.0.1' -Port $PuertoCliente | Out-Null
}
Set-ItemProperty "IIS:\Sites\$nombreSitio" -Name serverAutoStart -Value $true
Set-Service W3SVC -StartupType Automatic
Start-Service W3SVC
if ((Get-Website -Name $nombreSitio).State -ne 'Started') { Start-Website -Name $nombreSitio }
$pagina = Invoke-WebRequest "$urlPrueba/iniciar-sesion" -UseBasicParsing -TimeoutSec 15
$apiIis = Invoke-RestMethod "$urlPrueba/api/salud" -TimeoutSec 15
if ($pagina.StatusCode -ne 200 -or $apiIis.estado -ne 'activo') { throw 'Revisa el sitio IIS: fallo la verificacion final.' }
Write-Host "Listo: API automatica ($PuertoApi), rutas React y proxy /api verificados en $urlPrueba."
Write-Host "Logs: $carpetaServicio\logs"
Write-Host 'Pendiente: HTTPS/dominio y permisos de lectura/escritura en la carpeta compartida para la cuenta del servicio.'
Write-Host 'NetworkService accede a la red como la cuenta del equipo DOMINIO\SERVIDOR$. Si usas otra cuenta, configurala en services.msc > Gesdocument RRHH - API > Iniciar sesion.'
Write-Host 'Se guardo tambien cliente\public\web.config para conservar la configuracion al recompilar.'
