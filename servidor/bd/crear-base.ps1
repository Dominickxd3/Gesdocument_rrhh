# Crea la base GesdocumentRRHH en 10.10.1.6 (01_crear_base.sql, 02_datos_iniciales.sql y 03_procedimientos_erp.sql).
#   powershell -ExecutionPolicy Bypass -File servidor\bd\crear-base.ps1
# Solo crea lo que falta: no borra ni modifica tablas existentes, ni toca DB_GP_Trabajos_TEST o BoletaRRHH.
# sqlcmd pide la contraseña en la terminal (no se guarda en ningún archivo).
$ErrorActionPreference = 'Stop'
$salida = Join-Path $PSScriptRoot '..\scripts\salida'
New-Item -ItemType Directory -Force $salida | Out-Null
$registro = Join-Path $salida 'crear-base.txt'
$usuario = Read-Host 'Usuario de SQL Server'
$clave = Read-Host 'Contraseña' -AsSecureString
$env:SQLCMDPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($clave))
try {
  foreach ($archivo in '01_crear_base.sql', '02_datos_iniciales.sql', '03_procedimientos_erp.sql') {
    Write-Host "Ejecutando $archivo..."
    sqlcmd -S 'tcp:10.10.1.6,1433' -U $usuario -l 30 -b -I -i (Join-Path $PSScriptRoot $archivo) -f 65001 | Tee-Object -FilePath $registro -Append
    if ($LASTEXITCODE -ne 0) { throw "Falló $archivo (revisa $registro)" }
  }
  Write-Host 'Base GesdocumentRRHH lista.' -ForegroundColor Green
} finally {
  Remove-Item Env:SQLCMDPASSWORD -ErrorAction SilentlyContinue
}
