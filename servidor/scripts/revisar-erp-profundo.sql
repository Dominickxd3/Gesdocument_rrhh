-- =====================================================================================
-- Revisión PROFUNDA del ERP. Se ejecuta directo en 10.10.1.3,8670. Solo lectura.
-- Base: dbGP_2024_GP (la que usan papeletas y boletas). Para otra, cambiar @base.
--
-- Saca todo lo necesario para deducir cómo se conecta cada tabla:
--   A. Tablas (sin las temporales) con filas, clave primaria y uso desde el último reinicio
--   B. Todas sus columnas
--   C. Llaves foráneas declaradas      D. Índices (claves únicas que delatan relaciones)
--   E. Qué tablas usa cada vista, procedimiento, función y trigger
--   F. Código completo de los objetos de personal y planilla
--   G. Contenido de los catálogos de planilla (códigos y descripciones: conceptos, ceses,
--      regímenes, tipos de trabajador...). No lee tablas con datos de personas.
-- =====================================================================================
SET NOCOUNT ON;
DECLARE @base sysname = N'dbGP_2024_GP';
DECLARE @sql nvarchar(max);

IF DB_ID(@base) IS NULL BEGIN PRINT 'No existe la base ' + @base; RETURN; END

PRINT '== 0. SERVIDOR ==';
SELECT REPLACE(REPLACE(CAST(@@VERSION AS nvarchar(300)), CHAR(10), ' '), CHAR(13), ' ') AS version,
       CONVERT(varchar(16), sqlserver_start_time, 120) AS iniciado_desde, @base AS base
FROM sys.dm_os_sys_info;

-- Todo lo siguiente corre dentro de la base elegida.
SET @sql = N'USE ' + QUOTENAME(@base) + N';

-- Tablas que no son temporales ni copias
IF OBJECT_ID(''tempdb..#t'') IS NOT NULL DROP TABLE #t;
SELECT t.object_id, s.name AS esquema, t.name AS tabla
INTO #t
FROM sys.tables t JOIN sys.schemas s ON s.schema_id = t.schema_id
WHERE t.name NOT LIKE ''tmp%'' AND t.name NOT LIKE ''TMP%'' AND t.name NOT LIKE ''xxx%''
  AND t.name NOT LIKE ''%[_]bck%'' AND t.name NOT LIKE ''%backup%'';

PRINT ''== A. TABLAS (filas, clave primaria, creada, modificada, ultima lectura/escritura) =='';
SELECT x.tabla,
       (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = x.object_id AND p.index_id IN (0,1)) AS filas,
       ISNULL(STUFF((SELECT '','' + c.name FROM sys.indexes i
                     JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
                     JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
                     WHERE i.object_id = x.object_id AND i.is_primary_key = 1 ORDER BY ic.key_ordinal
                     FOR XML PATH('''')), 1, 1, ''''), ''(sin PK)'') AS clave_primaria,
       CONVERT(varchar(10), o.create_date, 120) AS creada,
       CONVERT(varchar(10), o.modify_date, 120) AS modificada,
       CONVERT(varchar(10), (SELECT MAX(v) FROM (VALUES (u.ls),(u.lc),(u.lk)) a(v)), 120) AS ultima_lectura,
       CONVERT(varchar(10), u.lu, 120) AS ultima_escritura
FROM #t x
JOIN sys.objects o ON o.object_id = x.object_id
OUTER APPLY (SELECT MAX(last_user_seek) ls, MAX(last_user_scan) lc, MAX(last_user_lookup) lk, MAX(last_user_update) lu
             FROM sys.dm_db_index_usage_stats WHERE database_id = DB_ID() AND object_id = x.object_id) u
ORDER BY x.tabla;

PRINT ''== B. COLUMNAS (tabla|n|columna|tipo|nulo|identidad) =='';
SELECT x.tabla, c.column_id AS n, c.name AS columna,
       ty.name + CASE WHEN ty.name IN (''varchar'',''char'',''varbinary'',''binary'') THEN ''('' + CASE WHEN c.max_length = -1 THEN ''max'' ELSE CAST(c.max_length AS varchar) END + '')''
                      WHEN ty.name IN (''nvarchar'',''nchar'') THEN ''('' + CASE WHEN c.max_length = -1 THEN ''max'' ELSE CAST(c.max_length/2 AS varchar) END + '')''
                      WHEN ty.name IN (''decimal'',''numeric'') THEN ''('' + CAST(c.precision AS varchar) + '','' + CAST(c.scale AS varchar) + '')'' ELSE '''' END AS tipo,
       CASE WHEN c.is_nullable = 1 THEN ''NULL'' ELSE ''NOT NULL'' END AS nulo,
       CASE WHEN c.is_identity = 1 THEN ''IDENTITY'' ELSE '''' END AS identidad
FROM #t x JOIN sys.columns c ON c.object_id = x.object_id
JOIN sys.types ty ON ty.user_type_id = c.user_type_id
ORDER BY x.tabla, c.column_id;

PRINT ''== C. LLAVES FORANEAS DECLARADAS =='';
SELECT OBJECT_NAME(fk.parent_object_id) AS tabla, COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS columna,
       OBJECT_NAME(fk.referenced_object_id) AS referencia, COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS columna_ref
FROM sys.foreign_keys fk JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
ORDER BY 1, 2;

PRINT ''== D. INDICES (tabla|indice|tipo|unico|columnas) =='';
SELECT x.tabla, i.name AS indice, i.type_desc AS tipo, CASE WHEN i.is_unique = 1 THEN ''UNICO'' ELSE '''' END AS unico,
       STUFF((SELECT '','' + c.name FROM sys.index_columns ic JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
              WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 0 ORDER BY ic.key_ordinal
              FOR XML PATH('''')), 1, 1, '''') AS columnas
FROM #t x JOIN sys.indexes i ON i.object_id = x.object_id
WHERE i.index_id > 0 AND i.is_hypothetical = 0
ORDER BY x.tabla, i.index_id;

PRINT ''== E. DEPENDENCIAS (objeto|tipo|modificado|usa) =='';
SELECT o.name AS objeto, RTRIM(o.type) AS tipo, CONVERT(varchar(10), o.modify_date, 120) AS modificado,
       ISNULL(d.referenced_database_name + ''.'', '''') + d.referenced_entity_name AS usa
FROM sys.objects o
JOIN sys.sql_expression_dependencies d ON d.referencing_id = o.object_id
WHERE o.type IN (''V'',''P'',''FN'',''IF'',''TF'',''TR'') AND o.is_ms_shipped = 0
ORDER BY o.name, usa;

PRINT ''== E2. TRIGGERS (tabla|trigger|deshabilitado) =='';
SELECT OBJECT_NAME(tr.parent_id) AS tabla, tr.name AS [trigger], tr.is_disabled AS deshabilitado
FROM sys.triggers tr WHERE tr.parent_class = 1 ORDER BY 1, 2;
';
EXEC sp_executesql @sql;

-- F. Código completo de los objetos de personal y planilla (PRINT por partes de 4000 caracteres).
PRINT '';
PRINT '== F. CODIGO DE OBJETOS DE PERSONAL Y PLANILLA ==';
DECLARE @defs TABLE (objeto nvarchar(300), tipo varchar(5), definicion nvarchar(max));
SET @sql = N'USE ' + QUOTENAME(@base) + N';
SELECT o.name, RTRIM(o.type), m.definition
FROM sys.sql_modules m JOIN sys.objects o ON o.object_id = m.object_id
WHERE o.is_ms_shipped = 0 AND (
      o.name LIKE ''%RH%'' OR o.name LIKE ''%RRHH%'' OR o.name LIKE ''%Planill%'' OR o.name LIKE ''%Bole%''
   OR o.name LIKE ''%Personal%'' OR o.name LIKE ''%Trabaj%'' OR o.name LIKE ''%GH[_]%'' OR o.name LIKE ''%Login%''
   OR o.name LIKE ''%Usuario%'' OR o.name LIKE ''%Contrat%'' OR o.name LIKE ''%Cese%'' OR o.name LIKE ''%Vacac%''
   OR o.name LIKE ''%CTS%'' OR o.name LIKE ''%Grati%'' OR o.name LIKE ''%Asisten%'' OR o.name LIKE ''%Marca%''
   OR m.definition LIKE ''%MA002010%'' OR m.definition LIKE ''%RH00%'')';
INSERT INTO @defs EXEC sp_executesql @sql;
SELECT objeto, tipo, LEN(definicion) AS caracteres FROM @defs ORDER BY objeto;

DECLARE @obj nvarchar(300), @tipo varchar(5), @def nvarchar(max), @i int;
DECLARE d CURSOR LOCAL FAST_FORWARD FOR SELECT objeto, tipo, definicion FROM @defs ORDER BY objeto;
OPEN d;
FETCH NEXT FROM d INTO @obj, @tipo, @def;
WHILE @@FETCH_STATUS = 0
BEGIN
  PRINT '';
  PRINT '---- ' + @obj + ' (' + @tipo + ') ----';
  SET @i = 1;
  WHILE @i <= LEN(@def)
  BEGIN
    PRINT SUBSTRING(@def, @i, 4000);
    SET @i = @i + 4000;
  END
  FETCH NEXT FROM d INTO @obj, @tipo, @def;
END
CLOSE d;
DEALLOCATE d;

-- G. Catálogos de planilla y personal (solo códigos y descripciones).
PRINT '';
PRINT '== G. CATALOGOS ==';
DECLARE @cat TABLE (tabla sysname, consulta nvarchar(max));
INSERT INTO @cat VALUES
 ('MA002020 ocupaciones',          N'SELECT id_ocupac, ocu_codigo, ocu_descri, st_anulado FROM dbo.MA002020'),
 ('MA002030 sexo',                 N'SELECT id_sexo, sex_codigo, sex_descri FROM dbo.MA002030'),
 ('MA002040 tipo de trabajador',   N'SELECT id_tipemp, tip_codigo, tip_descri, tip_Sigla, st_anulado FROM dbo.MA002040'),
 ('MA002050 regimen pensionario',  N'SELECT id_regimen, reg_codigo, reg_descri, reg_afpnet, st_anulado FROM dbo.MA002050'),
 ('MA002060 conceptos de planilla',N'SELECT id_concep, con_codigo, con_descri, con_ingdes, con_signo, con_tiprem, tab_codigo, st_anulado FROM dbo.MA002060'),
 ('MA002064 afectaciones',         N'SELECT id_afecta, afe_codigo, afe_descri FROM dbo.MA002064'),
 ('MA002070 obligaciones/aportes', N'SELECT id_obliga, obl_codigo, obl_descri, tab_codigo, Cal_Tipo, st_anulado FROM dbo.MA002070'),
 ('MA002080 motivos de cese',      N'SELECT id_cese, ces_codigo, ces_descri, st_anulado FROM dbo.MA002080'),
 ('MA002090 baja de derechohabiente', N'SELECT id_parbaja, baj_codigo, baj_descri FROM dbo.MA002090'),
 ('MA002100 tipos de remuneracion',N'SELECT id_remune, rem_codigo, rem_descri, rem_usos, rem_nrodia, id_tipemp, rem_sigla, st_anulado FROM dbo.MA002100'),
 ('MA002110 parentesco',           N'SELECT id_paren, par_codigo, par_descri FROM dbo.MA002110'),
 ('MA002120 tipos de hora',        N'SELECT id_hora, hor_codigo, hor_descri, hor_factor, id_concep FROM dbo.MA002120'),
 ('MA001060 centros de costo (areas)', N'SELECT id_cc, Emp_Codigo, CC_Codigo, cls_CenCos, CC_Descri, st_anulado FROM dbo.MA001060'),
 ('MA001061 clases de centro de costo', N'SELECT Cls_CenCos, Cls_Descri FROM dbo.MA001061'),
 ('MA000000 diccionario de tablas', N'SELECT Tabla_Nombre, Tabla_Descri, Tabla_Estado FROM dbo.MA000000'),
 ('MA000002 diccionario de campos', N'SELECT NomTabla, CamNombre, CamTipo, CamDescri, CamTablaOri FROM dbo.MA000002'),
 ('MA001010 empresas',             N'SELECT TOP 50 * FROM dbo.MA001010'),
 ('MA002201..MA002224 tablas SUNAT (primeras filas)', N'SELECT ''MA002201'' t, tab_codigo, tab_descri FROM dbo.MA002201 UNION ALL SELECT ''MA002204'', tab_codigo, tab_descri FROM dbo.MA002204 UNION ALL SELECT ''MA002207'', tab_codigo, tab_descri FROM (SELECT TOP 15 * FROM dbo.MA002207) x UNION ALL SELECT ''MA002210'', tab_codigo, tab_descri FROM (SELECT TOP 15 * FROM dbo.MA002210) y UNION ALL SELECT ''MA002222'', tab_codigo, tab_descri FROM dbo.MA002222');

DECLARE @nom sysname, @q nvarchar(max);
DECLARE g CURSOR LOCAL FAST_FORWARD FOR SELECT tabla, consulta FROM @cat;
OPEN g;
FETCH NEXT FROM g INTO @nom, @q;
WHILE @@FETCH_STATUS = 0
BEGIN
  PRINT '';
  PRINT '---- ' + @nom + ' ----';
  SET @sql = N'USE ' + QUOTENAME(@base) + N'; ' + @q;
  BEGIN TRY
    EXEC sp_executesql @sql;
  END TRY
  BEGIN CATCH
    PRINT 'No se pudo leer: ' + ERROR_MESSAGE();
  END CATCH
  FETCH NEXT FROM g INTO @nom, @q;
END
CLOSE g;
DEALLOCATE g;
