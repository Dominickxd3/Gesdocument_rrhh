/* =====================================================================================
   07 · Papeletas de permiso y boletas reales en la plataforma.

   - LEE (sin escribir nunca) las bases que hoy usan los sistemas de papeletas y de boletas:
       DB_GP_Trabajos_TEST.dbo.TBL_GGHH_PapeletaPermiso  (papeletas)
       BoletaRRHH.dbo.boletas + dbo.trabajadores          (boletas, su detalle y la firma ya hecha)
     Las tres bases están en el mismo servidor (10.10.1.6), por eso se leen directo, sin servidor vinculado.
   - Lo que se apruebe, rechace, firme o registre DESDE ESTA PLATAFORMA se guarda solo en GesdocumentRRHH:
       gd.PapeletaGestion  (aprobación de RR. HH., firma del colaborador, control de salida de Seguridad)
       gd.BoletaFirma      (firma del colaborador en su boleta)
     Así no se toca ninguna fila de las bases actuales.

   Idempotente: se puede volver a ejecutar sin perder datos (solo crea lo que falta y rehace las vistas).
   Al final muestra los estados que usa cada base, para confirmar cómo se interpretan.
   ===================================================================================== */
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
USE GesdocumentRRHH;
GO

/* ---------- 1. Tablas propias ---------- */

-- Decisiones y firmas hechas en la plataforma sobre una papeleta del sistema actual (una fila por papeleta).
IF OBJECT_ID('gd.PapeletaGestion', 'U') IS NULL
CREATE TABLE gd.PapeletaGestion (
  IdPP                   INT            NOT NULL CONSTRAINT PK_PapeletaGestion PRIMARY KEY, -- IdPP de TBL_GGHH_PapeletaPermiso
  Dni                    VARCHAR(15)    NOT NULL,
  Estado                 VARCHAR(20)    NULL CONSTRAINT CK_PapeletaGestion_Estado
                                        CHECK (Estado IN ('aprobada', 'rechazada', 'anulada')),
  ResueltoPor            NVARCHAR(100)  NULL,
  FechaResolucion        DATETIME2(0)   NULL,
  RazonRechazo           NVARCHAR(500)  NULL,
  FirmaColaboradorPng    VARBINARY(MAX) NULL,      -- firma dibujada por el colaborador sobre su papeleta aprobada
  FechaFirmaColaborador  DATETIME2(0)   NULL,
  SalidaHora             TIME(0)        NULL,      -- hora de salida que observó Seguridad
  SalidaRegistradaPor    NVARCHAR(100)  NULL,
  SalidaNota             NVARCHAR(200)  NULL,
  SalidaFechaRegistro    DATETIME2(0)   NULL,
  FechaModificacion      DATETIME2(0)   NOT NULL CONSTRAINT DF_PapeletaGestion_Modificacion DEFAULT SYSDATETIME()
);
GO

-- Firma del colaborador hecha en la plataforma sobre una boleta de BoletaRRHH (una por boleta).
IF OBJECT_ID('gd.BoletaFirma', 'U') IS NULL
CREATE TABLE gd.BoletaFirma (
  IdBoletaRRHH  INT            NOT NULL CONSTRAINT PK_BoletaFirma PRIMARY KEY, -- id de BoletaRRHH.dbo.boletas
  Dni           VARCHAR(15)    NOT NULL,
  FirmaPng      VARBINARY(MAX) NOT NULL,
  FechaFirma    DATETIME2(0)   NOT NULL CONSTRAINT DF_BoletaFirma_Fecha DEFAULT SYSDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('gd.PapeletaGestion') AND name = 'IX_PapeletaGestion_Dni')
  CREATE INDEX IX_PapeletaGestion_Dni ON gd.PapeletaGestion (Dni);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('gd.BoletaFirma') AND name = 'IX_BoletaFirma_Dni')
  CREATE INDEX IX_BoletaFirma_Dni ON gd.BoletaFirma (Dni);
GO

/* ---------- 2. Vistas de solo lectura (SQL Server 2014: cascarón + ALTER) ---------- */

IF OBJECT_ID('gd.vw_PapeletasPermiso', 'V') IS NULL EXEC ('CREATE VIEW gd.vw_PapeletasPermiso AS SELECT 1 AS x');
GO
-- Papeletas del sistema actual + lo que se decidió o firmó en la plataforma (si hay).
ALTER VIEW gd.vw_PapeletasPermiso AS
SELECT p.IdPP,
       p.NumeroPP                                   AS Numero,
       p.FechaEmisionPP                             AS FechaEmision,
       p.FechaPermisoPP                             AS FechaPermiso,
       LTRIM(RTRIM(p.DOIPP))                        AS Dni,
       p.TrabajadorPP                               AS Trabajador,
       p.CargoPP                                    AS Cargo,
       p.AreaPP                                     AS Area,
       CAST(p.MotivoPP AS NVARCHAR(MAX))            AS Motivo,
       p.ConsiderarPP                               AS Considerar,
       tp.NombreTipo                                AS TipoPermiso,
       p.HSalidaPP                                  AS HoraSalida,
       p.HRetornoPP                                 AS HoraRetorno,
       p.TiempoPP                                   AS Tiempo,
       CAST(p.ObservacionesPP AS NVARCHAR(MAX))     AS Observaciones,
       p.FechaVacDesdePP                            AS VacacionesDesde,
       p.FechaVacHastaPP                            AS VacacionesHasta,
       p.EstadoAprobacion                           AS EstadoOrigen,
       p.ActivoPP                                   AS ActivoOrigen,
       p.AprobadoPorJefe,
       p.FechaAprobacionJefe,
       p.AprobadoPorRRHH,
       p.FechaAprobacionRRHH,
       CAST(p.RazonRechazo AS NVARCHAR(MAX))        AS RazonRechazoOrigen,
       g.Estado                                     AS EstadoPlataforma,
       g.ResueltoPor,
       g.FechaResolucion,
       g.RazonRechazo                               AS RazonRechazoPlataforma,
       CAST(CASE WHEN g.FirmaColaboradorPng IS NULL THEN 0 ELSE 1 END AS bit) AS FirmadaPorColaborador,
       g.FechaFirmaColaborador,
       g.SalidaHora,
       g.SalidaRegistradaPor,
       g.SalidaNota,
       g.SalidaFechaRegistro
FROM DB_GP_Trabajos_TEST.dbo.TBL_GGHH_PapeletaPermiso p
LEFT JOIN DB_GP_Trabajos_TEST.dbo.TBL_TIPOS_PERMISO tp ON tp.IdTipoPermiso = p.IdTipoPermiso
LEFT JOIN gd.PapeletaGestion g ON g.IdPP = p.IdPP;
GO

IF OBJECT_ID('gd.vw_BoletasRRHH', 'V') IS NULL EXEC ('CREATE VIEW gd.vw_BoletasRRHH AS SELECT 1 AS x');
GO
-- Boletas del sistema actual (sin el detalle ni la firma, que son pesados) + la firma hecha en la plataforma.
ALTER VIEW gd.vw_BoletasRRHH AS
SELECT b.id                                         AS IdBoleta,
       LTRIM(RTRIM(w.dni))                          AS Dni,
       w.apellido_paterno                           AS ApellidoPaterno,
       w.apellido_materno                           AS ApellidoMaterno,
       w.nombres                                    AS Nombres,
       w.area                                       AS Area,
       w.cargo                                      AS Cargo,
       b.periodo                                    AS Periodo,     -- AAAAMM
       b.anio                                       AS Anio,
       b.mes                                        AS Mes,
       b.estado                                     AS EstadoOrigen, -- PENDIENTE / FIRMADA
       b.fecha_firmado                              AS FechaFirmaOrigen,
       b.email_enviado                              AS EnviadaPorCorreo,
       b.fecha_email                                AS FechaEnvio,
       b.creado_en                                  AS FechaCreacion,
       f.FechaFirma                                 AS FechaFirmaPlataforma
FROM BoletaRRHH.dbo.boletas b
JOIN BoletaRRHH.dbo.trabajadores w ON w.id = b.trabajador_id
LEFT JOIN gd.BoletaFirma f ON f.IdBoletaRRHH = b.id;
GO

IF OBJECT_ID('gd.vw_BoletaDetalleRRHH', 'V') IS NULL EXEC ('CREATE VIEW gd.vw_BoletaDetalleRRHH AS SELECT 1 AS x');
GO
-- Detalle y firma de UNA boleta (se consulta por IdBoleta al abrirla).
ALTER VIEW gd.vw_BoletaDetalleRRHH AS
SELECT b.id                                         AS IdBoleta,
       LTRIM(RTRIM(w.dni))                          AS Dni,
       CAST(b.detalle_json AS NVARCHAR(MAX))        AS DetalleJson,
       CAST(b.firma_png AS NVARCHAR(MAX))           AS FirmaOrigen, -- firma hecha en el sistema actual (texto base64)
       f.FirmaPng                                   AS FirmaPlataforma
FROM BoletaRRHH.dbo.boletas b
JOIN BoletaRRHH.dbo.trabajadores w ON w.id = b.trabajador_id
LEFT JOIN gd.BoletaFirma f ON f.IdBoletaRRHH = b.id;
GO

/* ---------- 3. Comprobación (solo lectura) ---------- */
PRINT '== Estados de papeletas en el sistema actual ==';
SELECT ISNULL(EstadoOrigen, '(vacío)') AS estado, ISNULL(ActivoOrigen, '-') AS activo, COUNT(*) AS papeletas
FROM gd.vw_PapeletasPermiso GROUP BY EstadoOrigen, ActivoOrigen ORDER BY papeletas DESC;

PRINT '== Estados de boletas en el sistema actual ==';
SELECT EstadoOrigen AS estado, COUNT(*) AS boletas, MIN(Periodo) AS desde, MAX(Periodo) AS hasta
FROM gd.vw_BoletasRRHH GROUP BY EstadoOrigen;

PRINT '== Listo: tablas gd.PapeletaGestion y gd.BoletaFirma, vistas gd.vw_PapeletasPermiso, gd.vw_BoletasRRHH y gd.vw_BoletaDetalleRRHH ==';
