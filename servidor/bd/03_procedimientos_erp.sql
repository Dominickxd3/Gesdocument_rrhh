/* =====================================================================================
   Gesdocument RR. HH. — integración con el ERP (SQL Server 2014 o superior).

   gd.sp_SincronizarTrabajadores  Copia trabajadores y periodos laborales del ERP a gd.Trabajador / gd.TrabajadorPeriodo.
   gd.sp_CargarPlanilla           Copia las boletas de un periodo de planilla (rpt_BolePagoPlame) a gd.Planilla*.

   Reglas (ver README.md y ERP.md):
   - Solo LEEN el ERP (OPENQUERY y el reporte rpt_BolePagoPlame, que no escribe). Nunca ejecutan smnt_*.
   - Escriben únicamente en GesdocumentRRHH, en una transacción local corta, después de validar.
   - Nunca borran trabajadores: un ausente se cuenta en el registro; la baja la da el cese del ERP.
   - Un solo proceso a la vez por tipo (sp_getapplock); cada ejecución queda en gd.SincronizacionEjecucion.
   - El linked server, la base y la empresa salen de gd.Configuracion y se validan antes de usarlos.
   ===================================================================================== */
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;   -- obligatorio: índices filtrados y procedimientos que los usan (sqlcmd lo trae apagado)
USE GesdocumentRRHH;
GO

/* ------------------------------------------------------------------------------------
   Lee y valida la configuración del ERP. Devuelve el prefijo "[linked].[base]" listo para usar.
   ------------------------------------------------------------------------------------ */
IF OBJECT_ID('gd.sp_ConfiguracionErp', 'P') IS NULL EXEC('CREATE PROCEDURE gd.sp_ConfiguracionErp AS RETURN 0');
GO
ALTER PROCEDURE gd.sp_ConfiguracionErp
  @LinkedServer sysname OUTPUT,
  @Base         sysname OUTPUT,
  @Empresa      char(3) OUTPUT
AS
BEGIN
  SET NOCOUNT ON;
  SET @LinkedServer = (SELECT CAST(Valor AS sysname) FROM gd.Configuracion WHERE Clave = 'erp.linked_server');
  SET @Base         = (SELECT CAST(Valor AS sysname) FROM gd.Configuracion WHERE Clave = 'erp.base');
  SET @Empresa      = (SELECT CAST(Valor AS char(3)) FROM gd.Configuracion WHERE Clave = 'erp.empresa');

  IF @LinkedServer IS NULL OR NOT EXISTS (SELECT 1 FROM sys.servers WHERE name = @LinkedServer AND is_linked = 1)
    THROW 50001, 'El linked server configurado en gd.Configuracion (erp.linked_server) no existe en este servidor.', 1;
  IF @Base IS NULL OR @Base LIKE '%[^A-Za-z0-9_]%'
    THROW 50002, 'La base del ERP (erp.base) está vacía o tiene caracteres no permitidos.', 1;
  IF @Empresa IS NULL OR @Empresa LIKE '%[^0-9]%'
    THROW 50003, 'El código de empresa (erp.empresa) debe ser numérico.', 1;
END
GO

/* ------------------------------------------------------------------------------------
   Trabajadores
   ------------------------------------------------------------------------------------ */
IF OBJECT_ID('gd.sp_SincronizarTrabajadores', 'P') IS NULL EXEC('CREATE PROCEDURE gd.sp_SincronizarTrabajadores AS RETURN 0');
GO
ALTER PROCEDURE gd.sp_SincronizarTrabajadores
  @SoloValidar bit = 0   -- 1: lee y valida, informa qué haría, pero no publica
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  DECLARE @ls sysname, @bd sysname, @emp char(3), @minimo int, @soloActivos bit, @omitidos int = 0, @id int, @lock int,
          @q nvarchar(max), @sql nvarchar(max);
  DECLARE @leidos int = 0, @rechazados int = 0, @duplicados int = 0, @insertados int = 0, @actualizados int = 0,
          @sincambios int = 0, @ausentes int = 0, @ahora datetime2(0) = SYSDATETIME(), @hoy char(8) = CONVERT(char(8), GETDATE(), 112);

  INSERT INTO gd.SincronizacionEjecucion (Proceso, Parametros, Estado)
  VALUES ('trabajadores', CASE WHEN @SoloValidar = 1 THEN N'solo validar' END, 'en_curso');
  SET @id = SCOPE_IDENTITY();

  EXEC @lock = sp_getapplock @Resource = 'gd.sync.trabajadores', @LockMode = 'Exclusive', @LockOwner = 'Session', @LockTimeout = 0;
  IF @lock < 0
  BEGIN
    UPDATE gd.SincronizacionEjecucion SET Estado = 'omitida', Fin = SYSDATETIME(),
           Mensaje = N'Ya hay otra sincronización de trabajadores en curso.' WHERE IdEjecucion = @id;
    SELECT * FROM gd.SincronizacionEjecucion WHERE IdEjecucion = @id;
    RETURN;
  END

  BEGIN TRY
    EXEC gd.sp_ConfiguracionErp @ls OUTPUT, @bd OUTPUT, @emp OUTPUT;
    SELECT @minimo = ISNULL(TRY_CONVERT(int, Valor), 1) FROM gd.Configuracion WHERE Clave = 'erp.minimo_trabajadores';
    SET @minimo = ISNULL(@minimo, 1);
    -- 1 (por defecto): solo se agregan trabajadores activos. Los que ya están en la base se siguen actualizando aunque cesen
    -- (quedan con Activo = 0 y conservan sus documentos).
    SET @soloActivos = ISNULL((SELECT TRY_CONVERT(bit, Valor) FROM gd.Configuracion WHERE Clave = 'erp.solo_activos'), 1);

    /* 1. Extraer del ERP (filtros y joins se ejecutan allá, en una sola consulta) */
    CREATE TABLE #Origen (
      id_traba int NOT NULL, dni varchar(20) NULL, tipdoc varchar(3) NULL,
      apepat nvarchar(100) NULL, apemat nvarchar(100) NULL, nombre nvarchar(100) NULL,
      cargo nvarchar(150) NULL, tipotrab nvarchar(40) NULL, regimen nvarchar(60) NULL, sexo nvarchar(20) NULL,
      fecnac varchar(10) NULL, email nvarchar(150) NULL,
      via nvarchar(60) NULL, vianom nvarchar(150) NULL, nro varchar(20) NULL, nroint varchar(20) NULL, zona nvarchar(100) NULL,
      ubigeo varchar(10) NULL, distrito nvarchar(60) NULL, provincia nvarchar(60) NULL, departamento nvarchar(60) NULL,
      cc_codigo varchar(10) NULL, area nvarchar(150) NULL,
      per_fecini varchar(10) NULL, per_fecret varchar(10) NULL, id_cese int NULL, cese nvarchar(60) NULL, anulado char(1) NULL
    );
    SET @q = N'
WITH UP AS (
  SELECT p.id_traba, p.per_fecini, p.per_fecret, p.id_cese,
         ROW_NUMBER() OVER (PARTITION BY p.id_traba ORDER BY p.id_periodo DESC) AS rn
  FROM {BD}.dbo.MA002012 p WHERE ISNULL(p.st_anulado, ''1'') = ''0''),
UC AS (
  SELECT c.id_traba, c.id_cc,
         ROW_NUMBER() OVER (PARTITION BY c.id_traba ORDER BY
           CASE WHEN ISNULL(NULLIF(RTRIM(c.per_fecini), ''''), ''00000000'') <= ''{HOY}''
                 AND ISNULL(NULLIF(RTRIM(c.per_fecret), ''''), ''20991231'') >= ''{HOY}'' THEN 0 ELSE 1 END,
           c.id_cencos DESC) AS rn
  FROM {BD}.dbo.MA002013 c WHERE ISNULL(c.st_anulado, ''1'') = ''0'')
SELECT t.id_traba, RTRIM(t.tra_nrodni) AS dni, RTRIM(t.tip_docide) AS tipdoc, RTRIM(t.tra_apepat) AS apepat,
       RTRIM(t.tra_apemat) AS apemat, RTRIM(t.tra_nombre) AS nombre, RTRIM(o.ocu_descri) AS cargo, RTRIM(te.tip_descri) AS tipotrab,
       RTRIM(r.reg_descri) AS regimen, RTRIM(sx.sex_descri) AS sexo, RTRIM(t.tra_fecnac) AS fecnac, RTRIM(t.tra_email) AS email,
       RTRIM(ISNULL(v.tab_descri, t.dir_viatip)) AS via, RTRIM(t.dir_vianom) AS vianom, RTRIM(t.dir_nro) AS nro,
       RTRIM(t.dir_nroint) AS nroint, RTRIM(t.dir_zona) AS zona, RTRIM(u.ubi_codigo) AS ubigeo, RTRIM(u.ds_Nombre) AS distrito,
       RTRIM(pv.ds_Nombre) AS provincia, RTRIM(dp.ds_Nombre) AS departamento, RTRIM(cc.CC_Codigo) AS cc_codigo,
       RTRIM(cc.CC_Descri) AS area, RTRIM(x.per_fecini) AS per_fecini, RTRIM(x.per_fecret) AS per_fecret, x.id_cese,
       RTRIM(ce.ces_descri) AS cese, ISNULL(t.st_anulado, ''1'') AS anulado
FROM {BD}.dbo.MA002010 t
LEFT JOIN {BD}.dbo.MA002020 o  ON o.id_ocupac = t.id_ocupac
LEFT JOIN {BD}.dbo.MA002040 te ON te.id_tipemp = t.id_tipemp
LEFT JOIN {BD}.dbo.MA002050 r  ON r.id_regimen = t.id_regimen
LEFT JOIN {BD}.dbo.MA002030 sx ON sx.id_sexo = t.id_sexo
OUTER APPLY (SELECT TOP 1 vv.tab_descri FROM {BD}.dbo.MA002205 vv WHERE vv.tab_codigo = t.dir_viatip ORDER BY vv.id_codigo1) v
LEFT JOIN {BD}.dbo.MA001040 u  ON u.Id_Ubigeo = t.id_ubigeo
OUTER APPLY (SELECT TOP 1 a.ds_Nombre FROM {BD}.dbo.MA001040 a WHERE a.Id_Pais = u.Id_Pais AND a.Id_Depto = u.Id_Depto
             AND a.Id_Prov = u.Id_Prov AND a.Id_Dist = ''00'' ORDER BY a.Id_Ubigeo) pv
OUTER APPLY (SELECT TOP 1 a.ds_Nombre FROM {BD}.dbo.MA001040 a WHERE a.Id_Pais = u.Id_Pais AND a.Id_Depto = u.Id_Depto
             AND a.Id_Prov = ''00'' AND a.Id_Dist = ''00'' ORDER BY a.Id_Ubigeo) dp
LEFT JOIN UP x ON x.id_traba = t.id_traba AND x.rn = 1
LEFT JOIN UC y ON y.id_traba = t.id_traba AND y.rn = 1
LEFT JOIN {BD}.dbo.MA001060 cc ON cc.id_cc = y.id_cc
LEFT JOIN {BD}.dbo.MA002080 ce ON ce.id_cese = x.id_cese
WHERE t.emp_codigo = ''{EMP}''';
    SET @q = REPLACE(REPLACE(REPLACE(@q, N'{BD}', QUOTENAME(@bd)), N'{EMP}', @emp), N'{HOY}', @hoy);
    SET @sql = N'INSERT INTO #Origen SELECT * FROM OPENQUERY(' + QUOTENAME(@ls) + N', ''' + REPLACE(@q, N'''', N'''''') + N''')';
    EXEC (@sql);

    CREATE TABLE #Periodos (id_traba int NOT NULL, id_periodo int NOT NULL, per_fecini varchar(10) NULL, per_fecret varchar(10) NULL,
                            id_cese int NULL, cese nvarchar(60) NULL, anulado char(1) NULL);
    SET @q = N'SELECT p.id_traba, p.id_periodo, RTRIM(p.per_fecini) AS per_fecini, RTRIM(p.per_fecret) AS per_fecret, p.id_cese,
       RTRIM(ce.ces_descri) AS cese, ISNULL(p.st_anulado, ''1'') AS anulado
FROM {BD}.dbo.MA002012 p
JOIN {BD}.dbo.MA002010 t ON t.id_traba = p.id_traba AND t.emp_codigo = ''{EMP}''
LEFT JOIN {BD}.dbo.MA002080 ce ON ce.id_cese = p.id_cese';
    SET @q = REPLACE(REPLACE(@q, N'{BD}', QUOTENAME(@bd)), N'{EMP}', @emp);
    SET @sql = N'INSERT INTO #Periodos SELECT * FROM OPENQUERY(' + QUOTENAME(@ls) + N', ''' + REPLACE(@q, N'''', N'''''') + N''')';
    EXEC (@sql);

    /* 2. Normalizar y validar (fuera de la transacción) */
    SELECT @leidos = COUNT(*) FROM #Origen;

    SELECT o.*,
           LTRIM(RTRIM(o.dni)) AS DniNorm,
           CASE WHEN o.anulado = '0' AND o.id_cese = 1
                 AND ISNULL(NULLIF(o.per_fecret, ''), '20991231') >= @hoy THEN 1 ELSE 0 END AS Vigente
    INTO #Valido
    FROM #Origen o
    WHERE o.anulado = '0'
      AND NULLIF(LTRIM(RTRIM(o.dni)), '') IS NOT NULL
      AND LEN(LTRIM(RTRIM(o.dni))) <= 15
      AND LTRIM(RTRIM(o.dni)) NOT LIKE '%[^0-9A-Za-z]%';
    SET @rechazados = @leidos - (SELECT COUNT(*) FROM #Valido);

    -- Mismo documento con varios id_traba (reingresos o duplicados del ERP): se queda el vigente; si empatan, el más reciente.
    SELECT @duplicados = COUNT(*) FROM (SELECT DniNorm FROM #Valido GROUP BY DniNorm HAVING COUNT(*) > 1) d;
    SELECT * INTO #Fuente
    FROM (SELECT v.*, ROW_NUMBER() OVER (PARTITION BY v.DniNorm ORDER BY v.Vigente DESC, v.id_traba DESC) AS rn FROM #Valido v) z
    WHERE z.rn = 1;

    -- El id_traba elegido no debe estar ya asociado a otro DNI en la copia local (requiere revisión manual).
    IF EXISTS (SELECT 1 FROM #Fuente f JOIN gd.Trabajador t ON t.IdTrabajadorERP = f.id_traba AND t.Dni <> f.DniNorm)
      THROW 50010, 'Un trabajador del ERP cambió de documento: revisar gd.Trabajador antes de sincronizar (IdTrabajadorERP con otro DNI).', 1;

    IF (SELECT COUNT(*) FROM #Fuente) < @minimo
      THROW 50011, 'El ERP devolvió menos trabajadores que el mínimo configurado (erp.minimo_trabajadores). No se publicó nada.', 1;

    -- Datos ya convertidos al formato local
    SELECT f.DniNorm AS Dni, f.id_traba AS IdTrabajadorERP, NULLIF(f.tipdoc, '') AS TipoDocumento,
           ISNULL(f.nombre, N'') AS Nombres, ISNULL(f.apepat, N'') AS ApellidoPaterno, NULLIF(f.apemat, N'') AS ApellidoMaterno,
           NULLIF(f.sexo, N'') AS Sexo, TRY_CONVERT(date, NULLIF(f.fecnac, ''), 112) AS FechaNacimiento,
           NULLIF(f.cargo, N'') AS Cargo, NULLIF(f.tipotrab, N'') AS TipoTrabajador, NULLIF(f.regimen, N'') AS RegimenPensionario,
           NULLIF(f.cc_codigo, '') AS CentroCostoCodigo, NULLIF(f.area, N'') AS Area,
           TRY_CONVERT(date, NULLIF(f.per_fecini, ''), 112) AS FechaIngreso,
           CASE WHEN f.Vigente = 1 THEN NULL ELSE TRY_CONVERT(date, NULLIF(NULLIF(f.per_fecret, ''), '20991231'), 112) END AS FechaCese,
           NULLIF(f.cese, N'') AS MotivoCese, CAST(f.Vigente AS bit) AS Activo,
           -- Sin calle (vianom vacío) no hay dirección: el distrito solo no sirve para contrato ni DJ.
           -- En este ERP dir_nroint guarda el tipo de zona (URB, AAHH, CALLE...), por eso se une con espacios y sin "Int.".
           CASE WHEN NULLIF(LTRIM(RTRIM(f.vianom)), N'') IS NULL THEN NULL ELSE
             LTRIM(RTRIM(ISNULL(NULLIF(LTRIM(RTRIM(f.via)), N'') + N' ', N'') + LTRIM(RTRIM(f.vianom))
               + ISNULL(N' ' + NULLIF(LTRIM(RTRIM(f.nro)), ''), N'') + ISNULL(N' ' + NULLIF(LTRIM(RTRIM(f.nroint)), ''), N'')
               + ISNULL(N' ' + NULLIF(LTRIM(RTRIM(f.zona)), N''), N''))) END AS DireccionErp,
           NULLIF(f.ubigeo, '') AS UbigeoCodigo, NULLIF(f.distrito, N'') AS Distrito,
           NULLIF(f.provincia, N'') AS Provincia, NULLIF(f.departamento, N'') AS Departamento,
           NULLIF(f.email, N'') AS Correo
    INTO #Publicar
    FROM #Fuente f;

    SELECT @insertados = COUNT(*) FROM #Publicar p
    WHERE NOT EXISTS (SELECT 1 FROM gd.Trabajador t WHERE t.Dni = p.Dni) AND (@soloActivos = 0 OR p.Activo = 1);
    SELECT @omitidos = COUNT(*) FROM #Publicar p
    WHERE NOT EXISTS (SELECT 1 FROM gd.Trabajador t WHERE t.Dni = p.Dni) AND @soloActivos = 1 AND p.Activo = 0;
    SELECT @ausentes = COUNT(*) FROM gd.Trabajador t WHERE NOT EXISTS (SELECT 1 FROM #Publicar p WHERE p.Dni = t.Dni);

    IF @SoloValidar = 1
    BEGIN
      SELECT @actualizados = COUNT(*) FROM #Publicar p JOIN gd.Trabajador t ON t.Dni = p.Dni
      WHERE EXISTS (SELECT p.IdTrabajadorERP, p.TipoDocumento, p.Nombres, p.ApellidoPaterno, p.ApellidoMaterno, p.Sexo, p.FechaNacimiento,
                           p.Cargo, p.TipoTrabajador, p.RegimenPensionario, p.CentroCostoCodigo, p.Area, p.FechaIngreso, p.FechaCese,
                           p.MotivoCese, p.Activo, p.DireccionErp, p.UbigeoCodigo, p.Distrito, p.Provincia, p.Departamento
                    EXCEPT
                    SELECT t.IdTrabajadorERP, t.TipoDocumento, t.Nombres, t.ApellidoPaterno, t.ApellidoMaterno, t.Sexo, t.FechaNacimiento,
                           t.Cargo, t.TipoTrabajador, t.RegimenPensionario, t.CentroCostoCodigo, t.Area, t.FechaIngreso, t.FechaCese,
                           t.MotivoCese, t.Activo, t.DireccionErp, t.UbigeoCodigo, t.Distrito, t.Provincia, t.Departamento);
      SET @sincambios = (SELECT COUNT(*) FROM #Publicar p WHERE EXISTS (SELECT 1 FROM gd.Trabajador t WHERE t.Dni = p.Dni)) - @actualizados;
      UPDATE gd.SincronizacionEjecucion
      SET Estado = 'exitosa', Fin = SYSDATETIME(), Leidos = @leidos, Rechazados = @rechazados, Duplicados = @duplicados,
          Insertados = @insertados, Actualizados = @actualizados, SinCambios = @sincambios, Ausentes = @ausentes,
          Mensaje = N'Solo validación: no se publicó nada.'
                    + CASE WHEN @omitidos > 0 THEN N' ' + CAST(@omitidos AS nvarchar(10)) + N' cesados del ERP no se agregarían (solo activos).' ELSE N'' END
      WHERE IdEjecucion = @id;
    END
    ELSE
    BEGIN
      /* 3. Publicar en una transacción local corta */
      BEGIN TRANSACTION;

        UPDATE t
        SET IdTrabajadorERP = p.IdTrabajadorERP, TipoDocumento = p.TipoDocumento, Nombres = p.Nombres,
            ApellidoPaterno = p.ApellidoPaterno, ApellidoMaterno = p.ApellidoMaterno, Sexo = p.Sexo, FechaNacimiento = p.FechaNacimiento,
            Cargo = p.Cargo, TipoTrabajador = p.TipoTrabajador, RegimenPensionario = p.RegimenPensionario,
            CentroCostoCodigo = p.CentroCostoCodigo, Area = p.Area, FechaIngreso = p.FechaIngreso, FechaCese = p.FechaCese,
            MotivoCese = p.MotivoCese, Activo = p.Activo, DireccionErp = p.DireccionErp, UbigeoCodigo = p.UbigeoCodigo,
            Distrito = p.Distrito, Provincia = p.Provincia, Departamento = p.Departamento,
            Correo = ISNULL(t.Correo, p.Correo),
            Domicilio = ISNULL(t.Domicilio, p.DireccionErp + ISNULL(N', ' + p.Distrito, N'') + ISNULL(N', ' + p.Provincia, N'')
                                            + ISNULL(N', ' + p.Departamento, N'')),
            ModificadoPor = 'sync-erp', FechaModificacion = @ahora
        FROM gd.Trabajador t
        JOIN #Publicar p ON p.Dni = t.Dni
        WHERE EXISTS (SELECT p.IdTrabajadorERP, p.TipoDocumento, p.Nombres, p.ApellidoPaterno, p.ApellidoMaterno, p.Sexo, p.FechaNacimiento,
                             p.Cargo, p.TipoTrabajador, p.RegimenPensionario, p.CentroCostoCodigo, p.Area, p.FechaIngreso, p.FechaCese,
                             p.MotivoCese, p.Activo, p.DireccionErp, p.UbigeoCodigo, p.Distrito, p.Provincia, p.Departamento
                      EXCEPT
                      SELECT t.IdTrabajadorERP, t.TipoDocumento, t.Nombres, t.ApellidoPaterno, t.ApellidoMaterno, t.Sexo, t.FechaNacimiento,
                             t.Cargo, t.TipoTrabajador, t.RegimenPensionario, t.CentroCostoCodigo, t.Area, t.FechaIngreso, t.FechaCese,
                             t.MotivoCese, t.Activo, t.DireccionErp, t.UbigeoCodigo, t.Distrito, t.Provincia, t.Departamento)
           OR (t.Correo IS NULL AND p.Correo IS NOT NULL)
           OR (t.Domicilio IS NULL AND p.DireccionErp IS NOT NULL);
        SET @actualizados = @@ROWCOUNT;

        INSERT INTO gd.Trabajador (Dni, IdTrabajadorERP, TipoDocumento, Nombres, ApellidoPaterno, ApellidoMaterno, Sexo, FechaNacimiento,
                                   Cargo, TipoTrabajador, RegimenPensionario, CentroCostoCodigo, Area, FechaIngreso, FechaCese, MotivoCese,
                                   Activo, DireccionErp, UbigeoCodigo, Distrito, Provincia, Departamento, Correo, Domicilio,
                                   FechaSync, ModificadoPor, FechaModificacion)
        SELECT p.Dni, p.IdTrabajadorERP, p.TipoDocumento, p.Nombres, p.ApellidoPaterno, p.ApellidoMaterno, p.Sexo, p.FechaNacimiento,
               p.Cargo, p.TipoTrabajador, p.RegimenPensionario, p.CentroCostoCodigo, p.Area, p.FechaIngreso, p.FechaCese, p.MotivoCese,
               p.Activo, p.DireccionErp, p.UbigeoCodigo, p.Distrito, p.Provincia, p.Departamento, p.Correo,
               p.DireccionErp + ISNULL(N', ' + p.Distrito, N'') + ISNULL(N', ' + p.Provincia, N'') + ISNULL(N', ' + p.Departamento, N''),
               @ahora, 'sync-erp', @ahora
        FROM #Publicar p
        WHERE NOT EXISTS (SELECT 1 FROM gd.Trabajador t WHERE t.Dni = p.Dni)
          AND (@soloActivos = 0 OR p.Activo = 1);
        SET @insertados = @@ROWCOUNT;

        -- Todos los que llegaron del ERP quedan con su fecha de observación, cambien o no.
        UPDATE t SET FechaSync = @ahora FROM gd.Trabajador t JOIN #Publicar p ON p.Dni = t.Dni;

        -- Periodos laborales de los trabajadores publicados
        UPDATE tp
        SET Dni = p.Dni, FechaInicio = TRY_CONVERT(date, NULLIF(o.per_fecini, ''), 112),
            FechaFin = TRY_CONVERT(date, NULLIF(NULLIF(o.per_fecret, ''), '20991231'), 112), IdCese = o.id_cese, MotivoCese = NULLIF(o.cese, N''),
            Anulado = CASE WHEN o.anulado = '0' THEN 0 ELSE 1 END, FechaSync = @ahora
        FROM gd.TrabajadorPeriodo tp
        JOIN #Periodos o ON o.id_traba = tp.IdTrabajadorERP AND o.id_periodo = tp.IdPeriodoERP
        JOIN #Valido v ON v.id_traba = o.id_traba
        JOIN #Publicar p ON p.Dni = v.DniNorm;

        INSERT INTO gd.TrabajadorPeriodo (IdTrabajadorERP, IdPeriodoERP, Dni, FechaInicio, FechaFin, IdCese, MotivoCese, Anulado, FechaSync)
        SELECT o.id_traba, o.id_periodo, p.Dni, TRY_CONVERT(date, NULLIF(o.per_fecini, ''), 112),
               TRY_CONVERT(date, NULLIF(NULLIF(o.per_fecret, ''), '20991231'), 112), o.id_cese, NULLIF(o.cese, N''),
               CASE WHEN o.anulado = '0' THEN 0 ELSE 1 END, @ahora
        FROM #Periodos o
        JOIN #Valido v ON v.id_traba = o.id_traba          -- todos los registros del ERP con ese documento (reingresos)
        JOIN #Publicar p ON p.Dni = v.DniNorm
        WHERE EXISTS (SELECT 1 FROM gd.Trabajador x WHERE x.Dni = p.Dni)   -- solo de trabajadores que están en la base
          AND NOT EXISTS (SELECT 1 FROM gd.TrabajadorPeriodo tp WHERE tp.IdTrabajadorERP = o.id_traba AND tp.IdPeriodoERP = o.id_periodo);

      COMMIT TRANSACTION;

      SET @sincambios = (SELECT COUNT(*) FROM #Publicar p JOIN gd.Trabajador t ON t.Dni = p.Dni) - @insertados - @actualizados;
      UPDATE gd.SincronizacionEjecucion
      SET Estado = 'exitosa', Fin = SYSDATETIME(), Leidos = @leidos, Rechazados = @rechazados, Duplicados = @duplicados,
          Insertados = @insertados, Actualizados = @actualizados, SinCambios = @sincambios, Ausentes = @ausentes,
          Mensaje = CASE WHEN @omitidos > 0 THEN CAST(@omitidos AS nvarchar(10)) + N' cesados del ERP no se agregaron (solo activos).' END
      WHERE IdEjecucion = @id;
    END
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    UPDATE gd.SincronizacionEjecucion
    SET Estado = 'fallida', Fin = SYSDATETIME(), Leidos = @leidos, Rechazados = @rechazados, Duplicados = @duplicados,
        Mensaje = LEFT(ERROR_MESSAGE(), 2000)
    WHERE IdEjecucion = @id;
    EXEC sp_releaseapplock @Resource = 'gd.sync.trabajadores', @LockOwner = 'Session';
    SELECT * FROM gd.SincronizacionEjecucion WHERE IdEjecucion = @id;
    RETURN 1;
  END CATCH

  EXEC sp_releaseapplock @Resource = 'gd.sync.trabajadores', @LockOwner = 'Session';
  SELECT * FROM gd.SincronizacionEjecucion WHERE IdEjecucion = @id;
  RETURN 0;
END
GO

/* ------------------------------------------------------------------------------------
   Planilla de un periodo (todas las boletas de ese periodo, tal como las calcula el ERP)
   Ejemplo: EXEC gd.sp_CargarPlanilla @AnoMes = '202611', @Correlativo = '01', @IdRemuneracion = 1;
   ------------------------------------------------------------------------------------ */
IF OBJECT_ID('gd.sp_CargarPlanilla', 'P') IS NULL EXEC('CREATE PROCEDURE gd.sp_CargarPlanilla AS RETURN 0');
GO
ALTER PROCEDURE gd.sp_CargarPlanilla
  @AnoMes         char(6),
  @Correlativo    char(2),
  @IdRemuneracion int = 1
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  DECLARE @ls sysname, @bd sysname, @emp char(3), @id int, @lock int, @q nvarchar(max), @sql nvarchar(max),
          @periodo int, @filas int = 0, @trab int = 0, @recurso nvarchar(255);

  IF @AnoMes LIKE '%[^0-9]%' OR LEN(@AnoMes) <> 6 OR @Correlativo LIKE '%[^0-9]%' OR LEN(@Correlativo) <> 2
    THROW 50020, 'AnoMes debe ser AAAAMM y Correlativo dos dígitos.', 1;

  INSERT INTO gd.SincronizacionEjecucion (Proceso, Parametros, Estado)
  VALUES ('planilla', N'AnoMes=' + @AnoMes + N' Correlativo=' + @Correlativo + N' Remuneracion=' + CAST(@IdRemuneracion AS nvarchar(10)), 'en_curso');
  SET @id = SCOPE_IDENTITY();

  SET @recurso = N'gd.sync.planilla.' + @AnoMes + N'.' + @Correlativo + N'.' + CAST(@IdRemuneracion AS nvarchar(10));
  EXEC @lock = sp_getapplock @Resource = @recurso, @LockMode = 'Exclusive', @LockOwner = 'Session', @LockTimeout = 0;
  IF @lock < 0
  BEGIN
    UPDATE gd.SincronizacionEjecucion SET Estado = 'omitida', Fin = SYSDATETIME(),
           Mensaje = N'Ya se está cargando este periodo.' WHERE IdEjecucion = @id;
    SELECT * FROM gd.SincronizacionEjecucion WHERE IdEjecucion = @id;
    RETURN;
  END

  BEGIN TRY
    EXEC gd.sp_ConfiguracionErp @ls OUTPUT, @bd OUTPUT, @emp OUTPUT;

    /* 1. Periodo del ERP (MA002101) */
    CREATE TABLE #Periodo (id_periodo int, rem_fecini varchar(10), rem_fecfin varchar(10), st_anulado char(1), rem_descri nvarchar(60));
    SET @q = N'SELECT a.id_periodo, RTRIM(a.rem_fecini) AS rem_fecini, RTRIM(a.rem_fecfin) AS rem_fecfin,
       ISNULL(a.st_anulado, ''0'') AS st_anulado, RTRIM(r.rem_descri) AS rem_descri
FROM {BD}.dbo.MA002101 a LEFT JOIN {BD}.dbo.MA002100 r ON r.id_remune = a.id_remune
WHERE a.emp_codigo = ''{EMP}'' AND a.id_remune = {REM} AND a.rem_anomes = ''{AM}'' AND a.rem_correl = ''{CO}''';
    SET @q = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(@q, N'{BD}', QUOTENAME(@bd)), N'{EMP}', @emp),
             N'{REM}', CAST(@IdRemuneracion AS nvarchar(10))), N'{AM}', @AnoMes), N'{CO}', @Correlativo);
    SET @sql = N'INSERT INTO #Periodo SELECT * FROM OPENQUERY(' + QUOTENAME(@ls) + N', ''' + REPLACE(@q, N'''', N'''''') + N''')';
    EXEC (@sql);
    IF (SELECT COUNT(*) FROM #Periodo WHERE st_anulado = '0') <> 1
      THROW 50021, 'El periodo no existe en el ERP, está anulado o está repetido.', 1;
    SELECT @periodo = id_periodo FROM #Periodo WHERE st_anulado = '0';

    /* 2. Boletas calculadas por el ERP (rpt_BolePagoPlame solo lee; es lo mismo que usa BoletaRRHH) */
    CREATE TABLE #Boleta (
      id_periodo int, emp_codigo varchar(20), emp_descri nvarchar(200), emp_ruc varchar(20), emp_dirfis nvarchar(250),
      id_remune int, rem_codigo varchar(20), rem_descri nvarchar(150), rem_anomes varchar(6), rem_correl varchar(2),
      rem_fecini varchar(10), rem_fecfin varchar(10), id_traba int, tra_codigo varchar(20), tra_apepat nvarchar(100),
      tra_apemat nvarchar(100), tra_nombre nvarchar(100), tra_nrodni varchar(11), SdoBasico decimal(18,2), SdoBasFam decimal(18,2),
      DiaBasico decimal(18,2), id_tipemp int, tip_codigo varchar(20), tip_descri nvarchar(100), id_ocupac int, ocu_codigo varchar(20),
      ocu_descri nvarchar(150), id_regimen int, reg_codigo varchar(20), reg_descri nvarchar(100), reg_fecins varchar(10),
      tra_nroafp varchar(30), id_dias int, Tipo varchar(20), Stip varchar(40), id_concep int, con_codigo varchar(20),
      con_descri nvarchar(150), Ingresos decimal(18,2), Descuentos decimal(18,2), Neto decimal(18,2), Horas decimal(8,2),
      hor_descri nvarchar(150), per_fecini varchar(10), per_fecret varchar(10), Est_Emple varchar(5), tra_nroipss varchar(30),
      cc_codigo varchar(20), cc_descri nvarchar(150), totDias int, totHoras decimal(8,2), totDiasFalta int, todDiasDMedi int,
      totHorasSob decimal(8,2), totMinuto int, totMinutoSob int
    );
    SET @sql = N'INSERT INTO #Boleta EXEC ' + QUOTENAME(@ls) + N'.' + QUOTENAME(@bd) + N'.dbo.rpt_BolePagoPlame'
             + N' @Tipo = ''01'', @id_remune = ' + CAST(@IdRemuneracion AS nvarchar(10))
             + N', @tra_tsel = ''Tod'', @id_traba = 0, @cen_tsel = ''Tod'', @id_cencos = 0, @per_TSel = ''Ran'''
             + N', @per_codigo = ''' + @AnoMes + N'/' + @Correlativo + N''', @emp_codigo = ''' + @emp + N''', @user_id = NULL';
    EXEC (@sql);

    SELECT @filas = COUNT(*), @trab = COUNT(DISTINCT LTRIM(RTRIM(tra_nrodni))) FROM #Boleta;
    IF @filas = 0
      THROW 50022, 'El ERP no devolvió boletas para ese periodo. No se cambió nada.', 1;
    IF EXISTS (SELECT 1 FROM #Boleta WHERE NULLIF(LTRIM(RTRIM(tra_nrodni)), '') IS NULL)
      THROW 50023, 'Hay boletas sin documento del trabajador. Revisar en el ERP antes de cargar.', 1;
    IF EXISTS (SELECT 1 FROM #Boleta WHERE id_periodo <> @periodo)
      THROW 50024, 'El ERP devolvió líneas de otro periodo. No se cambió nada.', 1;

    /* 3. Publicar: reemplaza la copia de ese periodo en una transacción local */
    BEGIN TRANSACTION;
      DELETE FROM gd.PlanillaDetalle WHERE IdPeriodoERP = @periodo;
      DELETE FROM gd.PlanillaTrabajador WHERE IdPeriodoERP = @periodo;

      IF EXISTS (SELECT 1 FROM gd.PlanillaPeriodo WHERE IdPeriodoERP = @periodo)
        UPDATE gd.PlanillaPeriodo
        SET TipoRemuneracion = (SELECT rem_descri FROM #Periodo WHERE st_anulado = '0'),
            FechaInicio = (SELECT TRY_CONVERT(date, NULLIF(rem_fecini, ''), 112) FROM #Periodo WHERE st_anulado = '0'),
            FechaFin = (SELECT TRY_CONVERT(date, NULLIF(rem_fecfin, ''), 112) FROM #Periodo WHERE st_anulado = '0'),
            Trabajadores = @trab, Lineas = @filas, CargadoPor = SUSER_SNAME(), FechaCarga = SYSDATETIME(), IdEjecucion = @id
        WHERE IdPeriodoERP = @periodo;
      ELSE
        INSERT INTO gd.PlanillaPeriodo (IdPeriodoERP, Empresa, IdRemuneracion, TipoRemuneracion, AnoMes, Correlativo, FechaInicio, FechaFin,
                                        Trabajadores, Lineas, CargadoPor, FechaCarga, IdEjecucion)
        SELECT @periodo, @emp, @IdRemuneracion, rem_descri, @AnoMes, @Correlativo,
               TRY_CONVERT(date, NULLIF(rem_fecini, ''), 112), TRY_CONVERT(date, NULLIF(rem_fecfin, ''), 112),
               @trab, @filas, SUSER_SNAME(), SYSDATETIME(), @id
        FROM #Periodo WHERE st_anulado = '0';

      INSERT INTO gd.PlanillaTrabajador (IdPeriodoERP, Dni, IdTrabajadorERP, Trabajador, Cargo, TipoTrabajador, RegimenPensionario, Cuspp,
                                         CentroCosto, FechaIngreso, FechaCese, SueldoBasico, SueldoBasicoFamiliar, DiasLaborados,
                                         HorasLaboradas, DiasFalta, DiasDescansoMedico, HorasSobretiempo, TotalIngresos, TotalDescuentos,
                                         TotalAportesTrabajador, TotalAportesEmpleador)
      SELECT @periodo, LTRIM(RTRIM(b.tra_nrodni)), MAX(b.id_traba),
             MAX(LTRIM(RTRIM(b.tra_apepat)) + N' ' + LTRIM(RTRIM(b.tra_apemat)) + N', ' + LTRIM(RTRIM(b.tra_nombre))),
             MAX(b.ocu_descri), MAX(b.tip_descri), MAX(b.reg_descri), MAX(NULLIF(b.tra_nroafp, '')), MAX(b.cc_descri),
             MAX(TRY_CONVERT(date, NULLIF(b.per_fecini, ''), 112)), MAX(TRY_CONVERT(date, NULLIF(b.per_fecret, ''), 112)),
             MAX(b.SdoBasico), MAX(b.SdoBasFam), MAX(b.totDias), MAX(b.totHoras), MAX(b.totDiasFalta), MAX(b.todDiasDMedi), MAX(b.totHorasSob),
             ISNULL(SUM(CASE WHEN b.Stip LIKE '01%' THEN b.Ingresos END), 0),
             ISNULL(SUM(CASE WHEN b.Stip LIKE '02%' THEN b.Descuentos END), 0),
             ISNULL(SUM(CASE WHEN b.Stip LIKE '03%' THEN b.Descuentos END), 0),
             ISNULL(SUM(CASE WHEN b.Stip LIKE '04%' THEN ISNULL(b.Descuentos, 0) + ISNULL(b.Ingresos, 0) END), 0)
      FROM #Boleta b
      GROUP BY LTRIM(RTRIM(b.tra_nrodni));

      INSERT INTO gd.PlanillaDetalle (IdPeriodoERP, Dni, Seccion, TipoLinea, CodigoConcepto, Concepto, Ingresos, Descuentos, Neto, Horas, DetalleHoras)
      SELECT @periodo, LTRIM(RTRIM(b.tra_nrodni)), ISNULL(b.Stip, ''), b.Tipo, b.con_codigo, b.con_descri,
             b.Ingresos, b.Descuentos, b.Neto, b.Horas, b.hor_descri
      FROM #Boleta b;
    COMMIT TRANSACTION;

    UPDATE gd.SincronizacionEjecucion
    SET Estado = 'exitosa', Fin = SYSDATETIME(), Leidos = @filas, Insertados = @trab,
        Mensaje = N'Periodo ERP ' + CAST(@periodo AS nvarchar(10)) + N' cargado (queda sin publicar hasta que RR. HH. lo publique).'
    WHERE IdEjecucion = @id;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    UPDATE gd.SincronizacionEjecucion SET Estado = 'fallida', Fin = SYSDATETIME(), Leidos = @filas, Mensaje = LEFT(ERROR_MESSAGE(), 2000)
    WHERE IdEjecucion = @id;
    EXEC sp_releaseapplock @Resource = @recurso, @LockOwner = 'Session';
    SELECT * FROM gd.SincronizacionEjecucion WHERE IdEjecucion = @id;
    RETURN 1;
  END CATCH

  EXEC sp_releaseapplock @Resource = @recurso, @LockOwner = 'Session';
  SELECT * FROM gd.SincronizacionEjecucion WHERE IdEjecucion = @id;
  RETURN 0;
END
GO

/* ------------------------------------------------------------------------------------
   Trabajadores activos (lo que deben ver las pantallas y consultas del día a día)
   ------------------------------------------------------------------------------------ */
IF OBJECT_ID('gd.vw_TrabajadoresActivos', 'V') IS NULL EXEC('CREATE VIEW gd.vw_TrabajadoresActivos AS SELECT 1 AS x');
GO
ALTER VIEW gd.vw_TrabajadoresActivos
AS
SELECT t.Dni, t.IdTrabajadorERP, t.Nombres, t.ApellidoPaterno, t.ApellidoMaterno,
       LTRIM(RTRIM(t.ApellidoPaterno + N' ' + ISNULL(t.ApellidoMaterno, N''))) + N', ' + t.Nombres AS NombreCompleto,
       t.Cargo, t.TipoTrabajador, t.Area, t.CentroCostoCodigo, t.FechaIngreso, t.RegimenPensionario,
       t.Domicilio, t.Distrito, t.Correo, t.Telefono, t.Sede, t.JefeDni, t.FechaSync
FROM gd.Trabajador t
WHERE t.Activo = 1;
GO

PRINT 'GesdocumentRRHH: procedimientos de integración con el ERP listos.';
GO
