/* =====================================================================================
   19 · Una sola cuenta por persona: ingreso con el ERP y con Google van a la MISMA cuenta.

   - La persona se identifica por su DNI: no puede haber dos usuarios con el mismo DNI.
   - gd.Usuario.GoogleSub: identificador único de la cuenta de Google vinculada (no cambia aunque
     la persona cambie su correo). Una cuenta de Google solo se vincula a un usuario.
   - gd.Usuario.CorreoGoogle: correo de Google con que se vinculó (o que RR. HH. registra antes).
   El vínculo se hace solo en el primer ingreso con Google (ver servidor, módulo sesión).

   ANTES de crear la regla «un usuario por DNI», el apartado A lista los DNI repetidos.
   Si aparece alguno, corrígelo (deja un solo usuario por DNI) y vuelve a ejecutar el script.
   Ejecutar completo en SSMS (F5, sin seleccionar nada) sobre 10.10.1.6. Se puede repetir sin problema.
   ===================================================================================== */
USE GesdocumentRRHH;
GO
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
IF COL_LENGTH('gd.Usuario', 'GoogleSub') IS NULL
  ALTER TABLE gd.Usuario ADD GoogleSub VARCHAR(64) NULL;
GO
IF COL_LENGTH('gd.Usuario', 'CorreoGoogle') IS NULL
  ALTER TABLE gd.Usuario ADD CorreoGoogle NVARCHAR(150) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Usuario_GoogleSub')
  CREATE UNIQUE INDEX UX_Usuario_GoogleSub ON gd.Usuario (GoogleSub) WHERE GoogleSub IS NOT NULL;
GO

/* ------------------------------------------------ A. DNI con más de un usuario (deben corregirse) --- */
SELECT Dni, COUNT(*) AS usuarios, STUFF((SELECT ', ' + u2.UserLogon FROM gd.Usuario u2 WHERE u2.Dni = u.Dni FOR XML PATH('')), 1, 2, '') AS usuarios_con_ese_dni
FROM gd.Usuario u WHERE Dni IS NOT NULL GROUP BY Dni HAVING COUNT(*) > 1;
GO

/* --------------------------------------------- B. Regla: un usuario por DNI (si no hay repetidos) --- */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Usuario_Dni')
   AND NOT EXISTS (SELECT Dni FROM gd.Usuario WHERE Dni IS NOT NULL GROUP BY Dni HAVING COUNT(*) > 1)
  CREATE UNIQUE INDEX UX_Usuario_Dni ON gd.Usuario (Dni) WHERE Dni IS NOT NULL;
GO

/* ------------------------------------------------- C. Usuarios sin DNI (no se pueden fusionar) --- */
-- Un usuario del ERP sin DNI no se puede unir con su cuenta de Google. Complétalo con:
--   UPDATE gd.Usuario SET Dni = '00000000' WHERE UserLogon = 'USUARIO_ERP';
SELECT UserLogon, CodigoRol, Activo FROM gd.Usuario WHERE Dni IS NULL;

/* -------------------------------------- D. Correos repetidos en fichas activas (Google los rechaza) --- */
SELECT LOWER(LTRIM(RTRIM(t.Correo))) AS correo, COUNT(*) AS trabajadores
FROM gd.vw_TrabajadoresActivos a JOIN gd.Trabajador t ON t.Dni = a.Dni
WHERE NULLIF(LTRIM(RTRIM(t.Correo)), '') IS NOT NULL
GROUP BY LOWER(LTRIM(RTRIM(t.Correo))) HAVING COUNT(*) > 1;

/* ------------------------------------------------------------------------------- E. Resumen --- */
SELECT (SELECT COUNT(*) FROM gd.vw_TrabajadoresActivos) AS trabajadores_activos,
       (SELECT COUNT(*) FROM gd.vw_TrabajadoresActivos a JOIN gd.Trabajador t ON t.Dni = a.Dni
         WHERE NULLIF(LTRIM(RTRIM(t.Correo)), '') IS NOT NULL) AS con_correo_en_ficha,
       (SELECT COUNT(*) FROM gd.Usuario WHERE GoogleSub IS NOT NULL) AS cuentas_google_vinculadas,
       CASE WHEN EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Usuario_Dni') THEN 'sí' ELSE 'NO (corrige el apartado A)' END AS un_usuario_por_dni;
GO
