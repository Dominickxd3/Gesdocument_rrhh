-- Solo lectura: estructura de las bases (tablas, columnas, llaves, uso y objetos que las usan).
-- No lee datos de personas: solo nombres de tablas/columnas y conteos de filas.
SET NOCOUNT ON;

DECLARE @bases TABLE (nombre sysname);
INSERT INTO @bases VALUES ('DB_GP_Trabajos_TEST'), ('BoletaRRHH');

DECLARE @bd sysname, @sql nvarchar(max);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT nombre FROM @bases;
OPEN c;
FETCH NEXT FROM c INTO @bd;
WHILE @@FETCH_STATUS = 0
BEGIN
  PRINT '';
  PRINT '################ BASE: ' + @bd + ' ################';

  SET @sql = N'USE ' + QUOTENAME(@bd) + N';
PRINT ''== TABLAS (filas, creada, modificada, ultima lectura/escritura desde el ultimo reinicio) ==='';
SELECT s.name + ''.'' + t.name AS tabla,
       SUM(CASE WHEN p.index_id IN (0,1) THEN p.rows ELSE 0 END) AS filas,
       CONVERT(varchar(10), t.create_date, 120) AS creada,
       CONVERT(varchar(10), t.modify_date, 120) AS modificada,
       CONVERT(varchar(16), MAX(COALESCE(u.last_user_seek, u.last_user_scan, u.last_user_lookup)), 120) AS ultima_lectura,
       CONVERT(varchar(16), MAX(u.last_user_update), 120) AS ultima_escritura
FROM sys.tables t
JOIN sys.schemas s ON s.schema_id = t.schema_id
JOIN sys.partitions p ON p.object_id = t.object_id
LEFT JOIN sys.dm_db_index_usage_stats u ON u.object_id = t.object_id AND u.database_id = DB_ID()
GROUP BY s.name, t.name, t.create_date, t.modify_date
ORDER BY s.name, t.name;

PRINT ''== COLUMNAS ==='';
SELECT s.name + ''.'' + t.name AS tabla, c.column_id AS n, c.name AS columna,
       ty.name + CASE WHEN ty.name IN (''varchar'',''char'',''varbinary'') THEN ''('' + CASE WHEN c.max_length = -1 THEN ''max'' ELSE CAST(c.max_length AS varchar) END + '')''
                      WHEN ty.name IN (''nvarchar'',''nchar'') THEN ''('' + CASE WHEN c.max_length = -1 THEN ''max'' ELSE CAST(c.max_length/2 AS varchar) END + '')''
                      WHEN ty.name IN (''decimal'',''numeric'') THEN ''('' + CAST(c.precision AS varchar) + '','' + CAST(c.scale AS varchar) + '')'' ELSE '''' END AS tipo,
       CASE WHEN c.is_nullable = 1 THEN ''NULL'' ELSE ''NOT NULL'' END AS nulo,
       CASE WHEN c.is_identity = 1 THEN ''IDENTITY'' ELSE '''' END AS identidad,
       CASE WHEN EXISTS (SELECT 1 FROM sys.index_columns ic JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
                         WHERE i.is_primary_key = 1 AND ic.object_id = c.object_id AND ic.column_id = c.column_id) THEN ''PK'' ELSE '''' END AS pk
FROM sys.tables t
JOIN sys.schemas s ON s.schema_id = t.schema_id
JOIN sys.columns c ON c.object_id = t.object_id
JOIN sys.types ty ON ty.user_type_id = c.user_type_id
ORDER BY s.name, t.name, c.column_id;

PRINT ''== LLAVES FORANEAS ==='';
SELECT OBJECT_SCHEMA_NAME(fk.parent_object_id) + ''.'' + OBJECT_NAME(fk.parent_object_id) AS tabla,
       COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS columna,
       OBJECT_SCHEMA_NAME(fk.referenced_object_id) + ''.'' + OBJECT_NAME(fk.referenced_object_id) AS referencia,
       COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS columna_ref
FROM sys.foreign_keys fk
JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
ORDER BY 1, 2;

PRINT ''== VISTAS, PROCEDIMIENTOS Y FUNCIONES, Y LAS TABLAS QUE USAN ==='';
SELECT o.type_desc AS tipo, SCHEMA_NAME(o.schema_id) + ''.'' + o.name AS objeto,
       CONVERT(varchar(10), o.modify_date, 120) AS modificado,
       ISNULL(d.referenced_schema_name + ''.'', '''') + d.referenced_entity_name AS usa
FROM sys.objects o
LEFT JOIN sys.sql_expression_dependencies d ON d.referencing_id = o.object_id
WHERE o.type IN (''V'',''P'',''FN'',''IF'',''TF'',''TR'')
ORDER BY o.type_desc, objeto, usa;';

  EXEC sp_executesql @sql;
  FETCH NEXT FROM c INTO @bd;
END
CLOSE c;
DEALLOCATE c;

PRINT '';
PRINT '== INFORMACION DEL SERVIDOR ==';
SELECT @@VERSION AS version, CONVERT(varchar(16), sqlserver_start_time, 120) AS iniciado_desde FROM sys.dm_os_sys_info;
