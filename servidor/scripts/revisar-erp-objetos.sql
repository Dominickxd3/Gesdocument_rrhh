-- =====================================================================================
-- TODOS los procedimientos, vistas, funciones y triggers del ERP, con su código completo.
-- Se ejecuta directo en 10.10.1.3,8670. Solo lectura. Base: dbGP_2024_GP (cambiar @base para otra).
--   I. Inventario: tipo, creado, modificado, tamaño del código y, para procedimientos,
--      cuántas veces y cuándo se ejecutaron desde el último reinicio del servidor.
--   II. Código completo de cada objeto (PRINT por partes de 4000 caracteres).
-- No lee datos de ninguna tabla.
-- =====================================================================================
SET NOCOUNT ON;
DECLARE @base sysname = N'dbGP_2024_GP';
DECLARE @sql nvarchar(max);
IF DB_ID(@base) IS NULL BEGIN PRINT 'No existe la base ' + @base; RETURN; END

DECLARE @objs TABLE (objeto nvarchar(300), tipo varchar(5), creado datetime, modificado datetime,
                     caracteres int, ejecuciones bigint NULL, ultima_ejecucion datetime NULL, definicion nvarchar(max));
SET @sql = N'USE ' + QUOTENAME(@base) + N';
SELECT SCHEMA_NAME(o.schema_id) + ''.'' + o.name, RTRIM(o.type), o.create_date, o.modify_date,
       LEN(m.definition), ps.execution_count, ps.last_execution_time, m.definition
FROM sys.objects o
JOIN sys.sql_modules m ON m.object_id = o.object_id
LEFT JOIN (SELECT object_id, SUM(execution_count) AS execution_count, MAX(last_execution_time) AS last_execution_time
           FROM sys.dm_exec_procedure_stats WHERE database_id = DB_ID() GROUP BY object_id) ps ON ps.object_id = o.object_id
WHERE o.is_ms_shipped = 0';
INSERT INTO @objs EXEC sp_executesql @sql;

PRINT '== I. INVENTARIO (objeto|tipo|creado|modificado|caracteres|ejecuciones|ultima_ejecucion) ==';
SELECT objeto, tipo, CONVERT(varchar(10), creado, 120) AS creado, CONVERT(varchar(10), modificado, 120) AS modificado,
       caracteres, ejecuciones, CONVERT(varchar(16), ultima_ejecucion, 120) AS ultima_ejecucion
FROM @objs ORDER BY tipo, objeto;

PRINT '== I2. RESUMEN POR TIPO ==';
SELECT tipo, COUNT(*) AS objetos, SUM(caracteres) AS caracteres,
       SUM(CASE WHEN ejecuciones > 0 THEN 1 ELSE 0 END) AS ejecutados_desde_reinicio
FROM @objs GROUP BY tipo ORDER BY tipo;

PRINT '';
PRINT '== II. CODIGO COMPLETO ==';
DECLARE @obj nvarchar(300), @tipo varchar(5), @def nvarchar(max), @i int;
DECLARE d CURSOR LOCAL FAST_FORWARD FOR SELECT objeto, tipo, definicion FROM @objs ORDER BY tipo, objeto;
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
