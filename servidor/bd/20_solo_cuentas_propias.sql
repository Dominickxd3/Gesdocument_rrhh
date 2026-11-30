/* =====================================================================================
   20 · Ingreso solo con Google (y cuentas propias): el ERP deja de dar acceso.

   Quedan ACTIVOS:
     - Las cuentas propias (con contraseña de la plataforma, creadas con servidor/scripts/crear-cuenta.cjs).
     - Toda cuenta ya vinculada a una cuenta de Google (GoogleSub), aunque haya nacido en el ERP
       (p. ej. un usuario del ERP que ya entró con su Google: sigue con su rol).
     - Los colaboradores creados al entrar con Google.
   Se DESACTIVAN (Activo = 0, no se borra nada) los usuarios que solo entraban con usuario y contraseña del ERP.

   Complemento en el servidor: INGRESO_SOLO_GOOGLE=1 en servidor/.env (el ERP ya no valida contraseñas).
   Requiere el script 19 (columna GoogleSub). Ejecutar completo en SSMS (F5) sobre 10.10.1.6. Se puede repetir.
   ===================================================================================== */
USE GesdocumentRRHH;
GO
-- Comprobaciones: si falta algo, se avisa y NO se ejecuta nada de lo que sigue (NOEXEC).
IF COL_LENGTH('gd.Usuario', 'GoogleSub') IS NULL
BEGIN
  RAISERROR('Primero ejecuta el script 19_cuenta_google.sql.', 16, 1);
  SET NOEXEC ON;
END
ELSE IF NOT EXISTS (SELECT 1 FROM gd.UsuarioCredencialLocal c JOIN gd.Usuario u ON u.UserLogon = c.UserLogon
                    WHERE u.Activo = 1 AND u.CodigoRol = 'administrador')
BEGIN
  RAISERROR('Primero crea la cuenta de administrador con crear-cuenta.cjs: si no, nadie podría entrar como administrador.', 16, 1);
  SET NOEXEC ON;
END
GO

-- 1) Reactiva las cuentas vinculadas a Google que desactivó la versión anterior de este script.
UPDATE gd.Usuario
SET Activo = 1, ModificadoPor = 'solo-google', FechaModificacion = SYSDATETIME()
WHERE Activo = 0 AND ModificadoPor = 'solo-cuentas-propias' AND GoogleSub IS NOT NULL;
SELECT @@ROWCOUNT AS cuentas_google_reactivadas;
GO

-- 2) Desactiva a quienes solo entraban con el ERP: sin contraseña propia, sin Google vinculado y no creados por Google.
UPDATE u
SET Activo = 0, ModificadoPor = 'solo-cuentas-propias', FechaModificacion = SYSDATETIME()
FROM gd.Usuario u
WHERE u.Activo = 1
  AND NOT EXISTS (SELECT 1 FROM gd.UsuarioCredencialLocal c WHERE c.UserLogon = u.UserLogon)
  AND u.GoogleSub IS NULL
  AND (u.CreadoPor IS NULL OR u.CreadoPor <> 'google');
SELECT @@ROWCOUNT AS usuarios_solo_erp_sin_acceso;
GO

-- 3) Quién quedó activo y cómo entra.
SELECT u.UserLogon AS usuario, u.CodigoRol AS rol, u.CorreoGoogle,
       CASE WHEN c.UserLogon IS NOT NULL THEN 'cuenta propia'
            WHEN u.GoogleSub IS NOT NULL OR u.CreadoPor = 'google' THEN 'Google' END AS ingreso
FROM gd.Usuario u
LEFT JOIN gd.UsuarioCredencialLocal c ON c.UserLogon = u.UserLogon
WHERE u.Activo = 1
ORDER BY ingreso, usuario;
GO
SET NOEXEC OFF;
GO
