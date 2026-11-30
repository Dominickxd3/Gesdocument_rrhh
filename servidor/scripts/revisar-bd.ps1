# Consultas de solo lectura. El resultado queda en servidor\scripts\salida\ (ignorada en git).
#   powershell -ExecutionPolicy Bypass -File servidor\scripts\revisar-bd.ps1                       -> estructura de las bases de 10.10.1.6
#   powershell -ExecutionPolicy Bypass -File servidor\scripts\revisar-bd.ps1 -Script erp           -> el ERP por el linked server de 10.10.1.6
#   powershell -ExecutionPolicy Bypass -File servidor\scripts\revisar-bd.ps1 -Script erp-directo   -> el ERP conectando directo a 10.10.1.3,8670
#   powershell -ExecutionPolicy Bypass -File servidor\scripts\revisar-bd.ps1 -Script erp-profundo  -> revisión profunda del ERP (relaciones y planilla)
#   powershell -ExecutionPolicy Bypass -File servidor\scripts\revisar-bd.ps1 -Script erp-objetos   -> todos los SP, vistas, funciones y triggers del ERP con su código
# Pide usuario y contraseña en la terminal (la contraseña no se muestra ni se guarda en ningún archivo).
#   (domicilios: powershell -ExecutionPolicy Bypass -File servidor\scripts\revisar-bd.ps1 -Script domicilios)
#   (mi-domicilio: powershell -ExecutionPolicy Bypass -File servidor\scripts\revisar-bd.ps1 -Script mi-domicilio -Dni 12345678)
#   (login-erp: powershell -ExecutionPolicy Bypass -File servidor\scripts\revisar-bd.ps1 -Script login-erp)
param(
  [ValidateSet('bd', 'erp', 'erp-directo', 'erp-profundo', 'erp-objetos', 'domicilios', 'login-erp', 'planilla-erp', 'mi-domicilio')][string]$Script = 'bd',
  [string]$Dni = ''
)
$ErrorActionPreference = 'Stop'
# mi-domicilio: el DNI se pasa al ejecutar (no se guarda en el script, que se sube a git).
if ($Script -eq 'mi-domicilio' -and $Dni -notmatch '^[0-9]{8,12}$') { throw 'Indica el DNI: -Dni 12345678' }
$variables = if ($Dni) { @('-v', "DNI=$Dni") } else { @() }
$carpeta = Join-Path $PSScriptRoot 'salida'
New-Item -ItemType Directory -Force $carpeta | Out-Null
$sql = Join-Path $PSScriptRoot "revisar-$Script.sql"
$servidor = if ($Script -like 'erp-*') { 'tcp:10.10.1.3,8670' } else { 'tcp:10.10.1.6,1433' }
$salida = Join-Path $carpeta $(switch ($Script) { 'bd' { 'estructura-bd.txt' } 'erp' { 'erp.txt' } default { "$Script.txt" } })

$usuario = Read-Host "Usuario de SQL Server en $servidor"
$clave = Read-Host 'Contraseña (no se muestra al escribir)' -AsSecureString
$env:SQLCMDPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($clave))
try {
  Write-Host "Consultando $servidor ... (puede tardar unos minutos)"
  sqlcmd -S $servidor -U $usuario -l 30 -i $sql -o $salida -W -s '|' -f 65001 @variables
  if ($LASTEXITCODE -eq 0) { Write-Host "Listo: $salida" -ForegroundColor Green } else { Write-Host "sqlcmd terminó con error ($LASTEXITCODE). Revisa $salida" -ForegroundColor Red }
} finally {
  Remove-Item Env:SQLCMDPASSWORD -ErrorAction SilentlyContinue
}
