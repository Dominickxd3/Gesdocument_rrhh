-- =====================================================================================
-- Solo lectura. Se ejecuta DIRECTO en el ERP (10.10.1.3,8670), sin pasar por el linked server.
-- Versión, bases, tablas con filas, columnas de personal y vistas/SP relacionados.
-- No lee datos de personas: solo nombres de objetos, columnas, tipos y conteos.
-- Usa catálogos de compatibilidad (sysobjects, sysindexes, syscolumns) para cualquier versión de SQL Server.
-- =====================================================================================
SET NOCOUNT ON;

PRINT '== 2. VERSION DEL ERP ==';
SELECT REPLACE(REPLACE(CAST(@@VERSION AS nvarchar(400)), CHAR(10), ' '), CHAR(13), ' ') AS version, SUSER_SNAME() AS conectado_como;

DECLARE @bd sysname, @sql nvarchar(max);
DECLARE @bases TABLE (bd sysname, estado nvarchar(60), creada datetime);
DECLARE @tablas TABLE (bd sysname, tabla sysname, filas bigint, creada datetime);
DECLARE @cols TABLE (bd sysname, tabla sysname, n int, columna sysname, tipo sysname, largo int, nulo int);
DECLARE @objs TABLE (bd sysname, tipo varchar(10), objeto sysname, modificado datetime);
DECLARE @errores TABLE (bd sysname, paso varchar(40), error nvarchar(2000));

INSERT INTO @bases
SELECT name, CAST(DATABASEPROPERTYEX(name, 'Status') AS nvarchar(60)), crdate FROM master.dbo.sysdatabases WHERE dbid > 4;

DECLARE cbd CURSOR LOCAL FAST_FORWARD FOR SELECT bd FROM @bases WHERE estado = N'ONLINE';
OPEN cbd;
FETCH NEXT FROM cbd INTO @bd;
WHILE @@FETCH_STATUS = 0
BEGIN
  BEGIN TRY
    SET @sql = N'SELECT ' + QUOTENAME(@bd, '''') + N', o.name, SUM(CASE WHEN i.indid IN (0,1) THEN CAST(i.rows AS bigint) ELSE 0 END), MIN(o.crdate)
FROM ' + QUOTENAME(@bd) + N'.dbo.sysobjects o JOIN ' + QUOTENAME(@bd) + N'.dbo.sysindexes i ON i.id = o.id
WHERE o.xtype = ''U'' GROUP BY o.name';
    INSERT INTO @tablas EXEC (@sql);
  END TRY
  BEGIN CATCH
    INSERT INTO @errores VALUES (@bd, 'tablas', ERROR_MESSAGE());
  END CATCH

  BEGIN TRY
    SET @sql = N'SELECT ' + QUOTENAME(@bd, '''') + N', o.name, c.colid, c.name, t.name, c.length, c.isnullable
FROM ' + QUOTENAME(@bd) + N'.dbo.sysobjects o
JOIN ' + QUOTENAME(@bd) + N'.dbo.syscolumns c ON c.id = o.id
JOIN ' + QUOTENAME(@bd) + N'.dbo.systypes t ON t.xusertype = c.xusertype
WHERE o.xtype IN (''U'', ''V'') AND (o.name LIKE ''MA00%'' OR o.name LIKE ''%TRAB%'' OR o.name LIKE ''%EMPLE%'' OR o.name LIKE ''%PERSON%''
   OR c.name LIKE ''%dni%'' OR c.name LIKE ''%nrodoc%'' OR c.name LIKE ''%direc%'' OR c.name LIKE ''%domic%''
   OR c.name LIKE ''%ingres%'' OR c.name LIKE ''%cese%'' OR c.name LIKE ''%email%'' OR c.name LIKE ''%correo%''
   OR c.name LIKE ''%telef%'' OR c.name LIKE ''%celul%'' OR c.name LIKE ''%jefe%'' OR c.name LIKE ''%sede%''
   OR c.name LIKE ''%contrat%'' OR c.name LIKE ''%fecnac%'' OR c.name LIKE ''%nacim%'' OR c.name LIKE ''%estciv%'' OR c.name LIKE ''%sexo%'')';
    INSERT INTO @cols EXEC (@sql);
  END TRY
  BEGIN CATCH
    INSERT INTO @errores VALUES (@bd, 'columnas', ERROR_MESSAGE());
  END CATCH

  BEGIN TRY
    SET @sql = N'SELECT ' + QUOTENAME(@bd, '''') + N', RTRIM(xtype), name, refdate FROM ' + QUOTENAME(@bd) + N'.dbo.sysobjects
WHERE xtype IN (''V'', ''P'', ''FN'', ''IF'', ''TF'') AND (name LIKE ''%TRAB%'' OR name LIKE ''%EMPLE%'' OR name LIKE ''%PERSON%''
   OR name LIKE ''%PLAN%'' OR name LIKE ''%RRHH%'' OR name LIKE ''%BOLE%'' OR name LIKE ''%USUAR%'' OR name LIKE ''%LOGIN%''
   OR name LIKE ''%CONTRAT%'' OR name LIKE ''%CESE%'' OR name LIKE ''%MA0020%'')';
    INSERT INTO @objs EXEC (@sql);
  END TRY
  BEGIN CATCH
    INSERT INTO @errores VALUES (@bd, 'objetos', ERROR_MESSAGE());
  END CATCH

  FETCH NEXT FROM cbd INTO @bd;
END
CLOSE cbd;
DEALLOCATE cbd;

PRINT '== 2b. BASES DEL ERP ==';
SELECT b.bd AS base, b.estado, CONVERT(varchar(10), b.creada, 120) AS creada,
       COUNT(t.tabla) AS tablas, SUM(CASE WHEN t.filas > 0 THEN 1 ELSE 0 END) AS tablas_con_datos, ISNULL(SUM(t.filas), 0) AS filas_total
FROM @bases b LEFT JOIN @tablas t ON t.bd = b.bd
GROUP BY b.bd, b.estado, b.creada ORDER BY b.bd;
PRINT '== 2c. PREFIJOS DE TABLAS POR BASE (familias de tablas del ERP) ==';
SELECT bd AS base, LEFT(tabla, 4) AS prefijo, COUNT(*) AS tablas, SUM(CASE WHEN filas > 0 THEN 1 ELSE 0 END) AS con_datos, SUM(filas) AS filas
FROM @tablas GROUP BY bd, LEFT(tabla, 4) ORDER BY bd, prefijo;
PRINT '== 2d. TABLAS CON DATOS (filas > 0) ==';
SELECT bd AS base, tabla, filas, CONVERT(varchar(10), creada, 120) AS creada FROM @tablas WHERE filas > 0 ORDER BY bd, tabla;
PRINT '== 2e. COLUMNAS DE TABLAS DE PERSONAL (MA00xxxx y relacionadas) ==';
SELECT bd AS base, tabla, n, columna, tipo, largo, CASE nulo WHEN 1 THEN 'NULL' ELSE 'NOT NULL' END AS nulo
FROM @cols ORDER BY bd, tabla, n;
PRINT '== 2f. VISTAS, PROCEDIMIENTOS Y FUNCIONES RELACIONADOS ==';
SELECT bd AS base, tipo, objeto, CONVERT(varchar(10), modificado, 120) AS modificado FROM @objs ORDER BY bd, tipo, objeto;
PRINT '== 2g. ERRORES (permisos, bases sin acceso) ==';
SELECT bd AS base, paso, error FROM @errores;
