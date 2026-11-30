-- =====================================================================================
-- Solo lectura. Se ejecuta en 10.10.1.6 y mira el ERP a través de su linked server.
-- 1) Linked servers configurados (sin contraseñas) y el que apunta al ERP.
-- 2) En el ERP: versión, bases, tablas con filas, columnas de las tablas de personal,
--    columnas útiles para RR. HH. en cualquier tabla, y vistas/procedimientos relacionados.
-- 3) Cómo leen hoy el ERP papeletas y boletas (sinónimos y definición de sus vistas/SP).
-- No lee datos de personas: solo nombres de objetos, columnas, tipos y conteos.
-- Usa OPENQUERY (no necesita RPC saliente) y catálogos de compatibilidad (sysobjects, sysindexes,
-- syscolumns) para funcionar con cualquier versión del ERP.
-- =====================================================================================
SET NOCOUNT ON;
DECLARE @filtro nvarchar(100) = N'10.10.1.3';   -- destino del ERP

PRINT '== 1. LINKED SERVERS EN ESTE SERVIDOR ==';
SELECT s.name AS linked_server, s.product, s.provider, s.data_source AS destino, s.catalog AS base_por_defecto,
       s.is_data_access_enabled AS lectura, s.is_rpc_out_enabled AS rpc_out,
       CONVERT(varchar(16), s.modify_date, 120) AS modificado
FROM sys.servers s WHERE s.is_linked = 1 ORDER BY s.name;

PRINT '== 1b. MAPEO DE INICIOS DE SESION (quien se conecta como quien; sin contraseñas) ==';
SELECT s.name AS linked_server, ISNULL(p.name, '(todos)') AS login_local,
       CASE l.uses_self_credential WHEN 1 THEN '(mismas credenciales)' ELSE l.remote_name END AS login_remoto
FROM sys.linked_logins l
JOIN sys.servers s ON s.server_id = l.server_id AND s.is_linked = 1
LEFT JOIN sys.server_principals p ON p.principal_id = l.local_principal_id
ORDER BY s.name;

-- ---------------------------------------------------------------- 2. el ERP ---------
DECLARE @ls sysname, @bd sysname, @q nvarchar(max), @sql nvarchar(max), @ok bit;
DECLARE @bases TABLE (ls sysname, bd sysname, estado nvarchar(60), creada datetime);
DECLARE @tablas TABLE (ls sysname, bd sysname, tabla sysname, filas bigint, creada datetime, modificada datetime);
DECLARE @cols TABLE (ls sysname, bd sysname, tabla sysname, n int, columna sysname, tipo sysname, largo int, nulo int);
DECLARE @objs TABLE (ls sysname, bd sysname, tipo varchar(10), objeto sysname, modificado datetime);
DECLARE @vers TABLE (ls sysname, version nvarchar(400));
DECLARE @errores TABLE (ls sysname, bd sysname NULL, paso varchar(40), error nvarchar(2000));

DECLARE cls CURSOR LOCAL FAST_FORWARD FOR
  SELECT name FROM sys.servers WHERE is_linked = 1 AND data_source LIKE N'%' + @filtro + N'%';
OPEN cls;
FETCH NEXT FROM cls INTO @ls;
WHILE @@FETCH_STATUS = 0
BEGIN
  -- Versión y bases del ERP
  BEGIN TRY
    SET @q = N'SELECT CAST(@@VERSION AS nvarchar(400)) AS v';
    SET @sql = N'SELECT ' + QUOTENAME(@ls, '''') + N', v FROM OPENQUERY(' + QUOTENAME(@ls) + N', ''' + REPLACE(@q, '''', '''''') + N''')';
    INSERT INTO @vers EXEC (@sql);
    SET @q = N'SELECT name, CAST(DATABASEPROPERTYEX(name, ''Status'') AS nvarchar(60)) AS estado, crdate FROM master.dbo.sysdatabases WHERE dbid > 4';
    SET @sql = N'SELECT ' + QUOTENAME(@ls, '''') + N', name, estado, crdate FROM OPENQUERY(' + QUOTENAME(@ls) + N', ''' + REPLACE(@q, '''', '''''') + N''')';
    INSERT INTO @bases EXEC (@sql);
  END TRY
  BEGIN CATCH
    INSERT INTO @errores VALUES (@ls, NULL, 'version/bases', ERROR_MESSAGE());
  END CATCH

  DECLARE cbd CURSOR LOCAL FAST_FORWARD FOR SELECT bd FROM @bases WHERE ls = @ls AND estado = N'ONLINE';
  OPEN cbd;
  FETCH NEXT FROM cbd INTO @bd;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    -- Tablas y filas
    BEGIN TRY
      SET @q = N'SELECT o.name, SUM(CASE WHEN i.indid IN (0,1) THEN CAST(i.rows AS bigint) ELSE 0 END) AS filas, MIN(o.crdate) AS creada, MIN(o.refdate) AS modificada
FROM ' + QUOTENAME(@bd) + N'.dbo.sysobjects o JOIN ' + QUOTENAME(@bd) + N'.dbo.sysindexes i ON i.id = o.id
WHERE o.xtype = ''U'' GROUP BY o.name';
      SET @sql = N'SELECT ' + QUOTENAME(@ls, '''') + N', ' + QUOTENAME(@bd, '''') + N', name, filas, creada, modificada FROM OPENQUERY(' + QUOTENAME(@ls) + N', ''' + REPLACE(@q, '''', '''''') + N''')';
      INSERT INTO @tablas EXEC (@sql);
    END TRY
    BEGIN CATCH
      INSERT INTO @errores VALUES (@ls, @bd, 'tablas', ERROR_MESSAGE());
    END CATCH

    -- Columnas: completas para MA00xxxx y, en las demás tablas, solo las que interesan a RR. HH.
    BEGIN TRY
      SET @q = N'SELECT o.name AS tabla, c.colid, c.name AS columna, t.name AS tipo, c.length, c.isnullable
FROM ' + QUOTENAME(@bd) + N'.dbo.sysobjects o
JOIN ' + QUOTENAME(@bd) + N'.dbo.syscolumns c ON c.id = o.id
JOIN ' + QUOTENAME(@bd) + N'.dbo.systypes t ON t.xusertype = c.xusertype
WHERE o.xtype IN (''U'', ''V'') AND (o.name LIKE ''MA00%'' OR o.name LIKE ''%TRAB%'' OR o.name LIKE ''%EMPLE%'' OR o.name LIKE ''%PERSON%''
   OR c.name LIKE ''%dni%'' OR c.name LIKE ''%nrodoc%'' OR c.name LIKE ''%direc%'' OR c.name LIKE ''%domic%''
   OR c.name LIKE ''%ingres%'' OR c.name LIKE ''%cese%'' OR c.name LIKE ''%email%'' OR c.name LIKE ''%correo%''
   OR c.name LIKE ''%telef%'' OR c.name LIKE ''%celul%'' OR c.name LIKE ''%jefe%'' OR c.name LIKE ''%sede%''
   OR c.name LIKE ''%contrat%'' OR c.name LIKE ''%fecnac%'' OR c.name LIKE ''%nacim%'' OR c.name LIKE ''%estciv%'' OR c.name LIKE ''%sexo%'')';
      SET @sql = N'SELECT ' + QUOTENAME(@ls, '''') + N', ' + QUOTENAME(@bd, '''') + N', tabla, colid, columna, tipo, length, isnullable FROM OPENQUERY(' + QUOTENAME(@ls) + N', ''' + REPLACE(@q, '''', '''''') + N''')';
      INSERT INTO @cols EXEC (@sql);
    END TRY
    BEGIN CATCH
      INSERT INTO @errores VALUES (@ls, @bd, 'columnas', ERROR_MESSAGE());
    END CATCH

    -- Vistas, procedimientos y funciones relacionados con personal o planillas
    BEGIN TRY
      SET @q = N'SELECT RTRIM(xtype) AS tipo, name, refdate FROM ' + QUOTENAME(@bd) + N'.dbo.sysobjects
WHERE xtype IN (''V'', ''P'', ''FN'', ''IF'', ''TF'') AND (name LIKE ''%TRAB%'' OR name LIKE ''%EMPLE%'' OR name LIKE ''%PERSON%''
   OR name LIKE ''%PLAN%'' OR name LIKE ''%RRHH%'' OR name LIKE ''%BOLE%'' OR name LIKE ''%USUAR%'' OR name LIKE ''%LOGIN%''
   OR name LIKE ''%CONTRAT%'' OR name LIKE ''%CESE%'' OR name LIKE ''%MA0020%'')';
      SET @sql = N'SELECT ' + QUOTENAME(@ls, '''') + N', ' + QUOTENAME(@bd, '''') + N', tipo, name, refdate FROM OPENQUERY(' + QUOTENAME(@ls) + N', ''' + REPLACE(@q, '''', '''''') + N''')';
      INSERT INTO @objs EXEC (@sql);
    END TRY
    BEGIN CATCH
      INSERT INTO @errores VALUES (@ls, @bd, 'objetos', ERROR_MESSAGE());
    END CATCH

    FETCH NEXT FROM cbd INTO @bd;
  END
  CLOSE cbd;
  DEALLOCATE cbd;
  FETCH NEXT FROM cls INTO @ls;
END
CLOSE cls;
DEALLOCATE cls;

PRINT '== 2. VERSION DEL ERP ==';
SELECT ls AS linked_server, REPLACE(REPLACE(version, CHAR(10), ' '), CHAR(13), ' ') AS version FROM @vers;
PRINT '== 2b. BASES DEL ERP ==';
SELECT b.ls AS linked_server, b.bd AS base, b.estado, CONVERT(varchar(10), b.creada, 120) AS creada,
       COUNT(t.tabla) AS tablas, SUM(CASE WHEN t.filas > 0 THEN 1 ELSE 0 END) AS tablas_con_datos, ISNULL(SUM(t.filas), 0) AS filas_total
FROM @bases b LEFT JOIN @tablas t ON t.ls = b.ls AND t.bd = b.bd
GROUP BY b.ls, b.bd, b.estado, b.creada ORDER BY b.ls, b.bd;
PRINT '== 2c. PREFIJOS DE TABLAS POR BASE (familias de tablas del ERP) ==';
SELECT ls AS linked_server, bd AS base, LEFT(tabla, 4) AS prefijo, COUNT(*) AS tablas, SUM(CASE WHEN filas > 0 THEN 1 ELSE 0 END) AS con_datos, SUM(filas) AS filas
FROM @tablas GROUP BY ls, bd, LEFT(tabla, 4) ORDER BY ls, bd, prefijo;
PRINT '== 2d. TABLAS CON DATOS (filas > 0) ==';
SELECT ls AS linked_server, bd AS base, tabla, filas, CONVERT(varchar(10), creada, 120) AS creada
FROM @tablas WHERE filas > 0 ORDER BY ls, bd, tabla;
PRINT '== 2e. COLUMNAS DE TABLAS DE PERSONAL (MA00xxxx y relacionadas) ==';
SELECT ls AS linked_server, bd AS base, tabla, n, columna, tipo, largo, CASE nulo WHEN 1 THEN 'NULL' ELSE 'NOT NULL' END AS nulo
FROM @cols ORDER BY ls, bd, tabla, n;
PRINT '== 2f. VISTAS, PROCEDIMIENTOS Y FUNCIONES RELACIONADOS ==';
SELECT ls AS linked_server, bd AS base, tipo, objeto, CONVERT(varchar(10), modificado, 120) AS modificado
FROM @objs ORDER BY ls, bd, tipo, objeto;
PRINT '== 2g. ERRORES AL LEER EL ERP (permisos, bases sin acceso) ==';
SELECT ls AS linked_server, bd AS base, paso, error FROM @errores;

-- --------------------------------------- 3. cómo lo usan hoy papeletas y boletas ---------
PRINT '';
PRINT '== 3. SINONIMOS Y DEFINICIONES EN LAS BASES DE PAPELETAS Y BOLETAS ==';
DECLARE @def nvarchar(max), @obj nvarchar(300), @i int;
DECLARE @defs TABLE (bd sysname, objeto nvarchar(300), definicion nvarchar(max));
DECLARE @sins TABLE (bd sysname, sinonimo nvarchar(300), apunta_a nvarchar(1035));
DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT name FROM sys.databases WHERE name IN ('DB_GP_Trabajos_TEST', 'BoletaRRHH');
OPEN c;
FETCH NEXT FROM c INTO @bd;
WHILE @@FETCH_STATUS = 0
BEGIN
  SET @sql = N'SELECT ' + QUOTENAME(@bd, '''') + N', SCHEMA_NAME(schema_id) + ''.'' + name, base_object_name FROM ' + QUOTENAME(@bd) + N'.sys.synonyms';
  INSERT INTO @sins EXEC (@sql);
  SET @sql = N'SELECT ' + QUOTENAME(@bd, '''') + N', SCHEMA_NAME(o.schema_id) + ''.'' + o.name, m.definition
FROM ' + QUOTENAME(@bd) + N'.sys.sql_modules m JOIN ' + QUOTENAME(@bd) + N'.sys.objects o ON o.object_id = m.object_id
WHERE o.name IN (''vw_ERP_TrabajadoresVigentes'', ''vw_ERP_Usuarios'', ''sp_SyncTrabajadoresCache'', ''sp_validar_login_erp'',
                 ''sp_sync_usuarios_erp'', ''usp_Nomina_Sincronizar'')';
  INSERT INTO @defs EXEC (@sql);
  FETCH NEXT FROM c INTO @bd;
END
CLOSE c;
DEALLOCATE c;
SELECT bd AS base, sinonimo, apunta_a FROM @sins ORDER BY bd, sinonimo;

-- Definiciones completas (PRINT por partes: cada PRINT admite 4000 caracteres).
DECLARE d CURSOR LOCAL FAST_FORWARD FOR SELECT bd + '.' + objeto, definicion FROM @defs ORDER BY bd, objeto;
OPEN d;
FETCH NEXT FROM d INTO @obj, @def;
WHILE @@FETCH_STATUS = 0
BEGIN
  PRINT '';
  PRINT '---- ' + @obj + ' ----';
  SET @i = 1;
  WHILE @i <= LEN(@def)
  BEGIN
    PRINT SUBSTRING(@def, @i, 4000);
    SET @i = @i + 4000;
  END
  FETCH NEXT FROM d INTO @obj, @def;
END
CLOSE d;
DEALLOCATE d;
