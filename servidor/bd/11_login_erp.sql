/* =====================================================================================
   11 · Inicio de sesión con el usuario del ERP.

   - gd.sp_ValidarLoginErp: valida usuario y contraseña contra la tabla de usuarios del ERP (MA001020),
     con la misma regla que usa hoy el sistema de boletas (dbo.sp_validar_login_erp de BoletaRRHH):
       usuario igual, contraseña igual a User_PassBin y SWAcceso = 1.
     Lee el ERP directo por el servidor vinculado de gd.Configuracion (erp.linked_server / erp.base).
     SOLO LEE el ERP: no escribe nada ahí ni en BoletaRRHH. No guarda ni registra la contraseña.
   - Registro de quién entra a la plataforma (gd.Usuario): apartado B, se completa a mano.
   - Apartado C: lista (solo lectura) de los usuarios del ERP habilitados, para saber a quién registrar.

   Ejecutar completo en SSMS (F5, sin seleccionar nada) sobre 10.10.1.6. Se puede repetir sin problema.
   ===================================================================================== */
USE GesdocumentRRHH;
GO
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

/* ----------------------------------------------------------- A. Validación con el ERP --- */
IF OBJECT_ID('gd.sp_ValidarLoginErp', 'P') IS NULL EXEC('CREATE PROCEDURE gd.sp_ValidarLoginErp AS RETURN 0');
GO
ALTER PROCEDURE gd.sp_ValidarLoginErp
  @UserLogon VARCHAR(80),
  @Clave     VARCHAR(50)
AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @ls sysname, @bd sysname, @emp char(3), @sql nvarchar(max);
  EXEC gd.sp_ConfiguracionErp @LinkedServer = @ls OUTPUT, @Base = @bd OUTPUT, @Empresa = @emp OUTPUT;

  -- Misma comparación que el sistema de boletas. Usuario y clave van como parámetros (nunca pegados al texto).
  -- Siempre devuelve una fila: Valido = 1 si coincide, 0 si no.
  SET @sql = N'SELECT CAST(CASE WHEN COUNT(*) > 0 THEN 1 ELSE 0 END AS bit) AS Valido,
         CAST(MAX(LTRIM(RTRIM(User_Fullname))) AS nvarchar(150)) AS NombreCompleto,
         CAST(MAX(LTRIM(RTRIM(User_Email))) AS nvarchar(150)) AS Correo,
         ISNULL(MAX(User_EsAdmin), 0) AS EsAdmin
    FROM ' + QUOTENAME(@ls) + N'.' + QUOTENAME(@bd) + N'.[dbo].[MA001020]
    WHERE RTRIM(User_Logon) = @u
      AND RTRIM(CAST(User_PassBin AS VARCHAR(15))) = @p
      AND ISNULL(SWAcceso, 0) = 1;';
  EXEC sp_executesql @sql, N'@u varchar(80), @p varchar(50)', @u = @UserLogon, @p = @Clave;
END
GO

/* ------------------------------------------- B. Quién entra a la plataforma (gd.Usuario) --- */
-- Agrega una fila por persona. Roles: 'administrador', 'rrhh', 'seguridad', 'trabajador'.
-- El DNI enlaza al usuario con su ficha (gd.Trabajador); puede quedar NULL.
-- Si la persona ya está registrada, se actualizan su rol y su DNI y queda activa.
DECLARE @registrar TABLE (UserLogon varchar(80) PRIMARY KEY, CodigoRol varchar(20) NOT NULL, Dni varchar(15) NULL);
INSERT INTO @registrar (UserLogon, CodigoRol, Dni) VALUES
  ('USUARIO_ERP', 'administrador', NULL)   -- <- cambia por el usuario real del ERP (ver apartado C)
--, ('OTRO_USUARIO', 'rrhh', '00000000')
;
DELETE FROM @registrar WHERE UserLogon = 'USUARIO_ERP'; -- la fila de ejemplo no se registra

IF EXISTS (SELECT 1 FROM @registrar r WHERE NOT EXISTS (SELECT 1 FROM gd.Rol WHERE CodigoRol = r.CodigoRol))
  RAISERROR('Hay un rol que no existe. Usa: administrador, rrhh, seguridad o trabajador.', 16, 1);
ELSE
  MERGE gd.Usuario AS d
  USING @registrar AS o ON d.UserLogon = o.UserLogon
  WHEN MATCHED THEN UPDATE SET CodigoRol = o.CodigoRol, Dni = o.Dni, Activo = 1,
       ModificadoPor = SUSER_SNAME(), FechaModificacion = SYSDATETIME()
  WHEN NOT MATCHED THEN INSERT (UserLogon, CodigoRol, Dni, PuedeVerTodo, CreadoPor)
       VALUES (o.UserLogon, o.CodigoRol, o.Dni, CASE WHEN o.CodigoRol IN ('administrador', 'rrhh') THEN 1 ELSE 0 END, SUSER_SNAME());
GO

/* ------------------------------------------ C. Usuarios del ERP habilitados (solo lectura) --- */
DECLARE @ls sysname, @bd sysname, @emp char(3), @sql nvarchar(max);
EXEC gd.sp_ConfiguracionErp @LinkedServer = @ls OUTPUT, @Base = @bd OUTPUT, @Empresa = @emp OUTPUT;
SET @sql = N'SELECT RTRIM(e.User_Logon) AS usuario_erp, LTRIM(RTRIM(e.User_Fullname)) AS nombre,
       CASE WHEN e.User_EsAdmin = 1 THEN ''si'' ELSE ''no'' END AS admin_en_erp,
       u.CodigoRol AS rol_en_plataforma, u.Activo AS activo_en_plataforma
  FROM ' + QUOTENAME(@ls) + N'.' + QUOTENAME(@bd) + N'.[dbo].[MA001020] e
  LEFT JOIN gd.Usuario u ON u.UserLogon = RTRIM(e.User_Logon) COLLATE DATABASE_DEFAULT
  WHERE ISNULL(e.SWAcceso, 0) = 1
  ORDER BY nombre;';
EXEC sp_executesql @sql;

SELECT CodigoRol AS rol, COUNT(*) AS usuarios, SUM(CASE WHEN Activo = 1 THEN 1 ELSE 0 END) AS activos
FROM gd.Usuario GROUP BY CodigoRol;
SELECT OBJECT_ID('gd.sp_ValidarLoginErp') AS sp_ValidarLoginErp_instalado;
GO
