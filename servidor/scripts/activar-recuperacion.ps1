#Requires -RunAsAdministrator
#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$nombre = 'GesdocumentRRHH-API'
$servicio = Get-Service -Name $nombre -ErrorAction Stop
$carpeta = Join-Path $env:ProgramData 'GesdocumentRRHH\recuperacion'
New-Item -ItemType Directory -Path $carpeta -Force | Out-Null
& icacls.exe $carpeta /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'No se pudo proteger el directorio de recuperacion.' }

& sc.exe config $nombre start= delayed-auto
if ($LASTEXITCODE -ne 0) { throw 'No se pudo configurar el inicio automatico.' }
& sc.exe failure $nombre reset= 86400 actions= restart/10000/restart/30000/restart/60000
if ($LASTEXITCODE -ne 0) { throw 'No se pudo configurar la recuperacion.' }
& sc.exe failureflag $nombre 1
if ($LASTEXITCODE -ne 0) { throw 'No se pudo habilitar recuperacion por salida con error.' }

$monitor = @'
$ErrorActionPreference = 'Stop'
$rutaLog = Join-Path $PSScriptRoot 'recuperacion.log'
try {
    $servicio = Get-Service -Name 'GesdocumentRRHH-API' -ErrorAction Stop
    if ($servicio.Status -eq 'Stopped') {
        Start-Service -Name 'GesdocumentRRHH-API' -ErrorAction Stop
        $linea = (Get-Date -Format o) + ' Se solicito iniciar el servicio detenido.'
        if ((Test-Path $rutaLog) -and (Get-Item $rutaLog).Length -gt 1MB) {
            Move-Item -LiteralPath $rutaLog -Destination "$rutaLog.anterior" -Force
        }
        Add-Content -LiteralPath $rutaLog -Value $linea
    }
} catch {
    # No registrar excepciones de la aplicacion ni credenciales.
    Add-Content -LiteralPath $rutaLog -Value ((Get-Date -Format o) + ' No se pudo iniciar el servicio; revisar registros de WinSW y Windows.')
    exit 1
}
'@
$rutaMonitor = Join-Path $carpeta 'comprobar-servicio.ps1'
[IO.File]::WriteAllText($rutaMonitor, $monitor, [Text.UTF8Encoding]::new($false))
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$accion = New-ScheduledTaskAction -Execute $powershell -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$rutaMonitor`""
$disparador = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
$inicio = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'GesdocumentRRHH - Recuperacion automatica' -Action $accion -Trigger @($disparador,$inicio) -Principal $principal -Settings $ajustes -Description 'Inicia la API si esta detenida; no reinicia procesos que esten ejecutandose.' -Force | Out-Null
if ($servicio.Status -eq 'Stopped') { Start-Service -Name $nombre }
Write-Host 'Recuperacion configurada: arranque con Windows, reinicio ante fallos y comprobacion cada minuto sin iniciar sesion.'
Write-Host 'Para mantenimiento: Disable-ScheduledTask -TaskName "GesdocumentRRHH - Recuperacion automatica" antes de detener el servicio.'
Write-Host 'Para reactivar: Enable-ScheduledTask -TaskName "GesdocumentRRHH - Recuperacion automatica".'
Write-Host 'Esta comprobacion no corrige errores de SQL ni detecta un proceso bloqueado que siga en estado Running.'
Get-Service -Name $nombre
& sc.exe qfailure $nombre
