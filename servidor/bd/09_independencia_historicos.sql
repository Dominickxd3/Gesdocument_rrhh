/* 09. Copia única de históricos. Tras aplicarlo, las vistas no dependen de las otras bases.
   Ejecutar después de 07 y 08. No modifica los sistemas de origen. No sobrescribe históricos al repetir. */
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
USE GesdocumentRRHH;
GO
BEGIN TRANSACTION;
IF OBJECT_ID('gd.PapeletaLocal','U') IS NULL
BEGIN
 SELECT IdPP,Numero,FechaEmision,FechaPermiso,Dni,Trabajador,Cargo,Area,Motivo,Considerar,TipoPermiso,HoraSalida,HoraRetorno,Tiempo,Observaciones,VacacionesDesde,VacacionesHasta,EstadoOrigen,ActivoOrigen,AprobadoPorJefe,FechaAprobacionJefe,AprobadoPorRRHH,FechaAprobacionRRHH,RazonRechazoOrigen,CreadoPor,CreadoPorOrigen,AprobadoPorRRHHNombre, CAST(1 AS bit) AS SoloConsulta INTO gd.PapeletaLocal FROM gd.vw_PapeletasPermiso;
 ALTER TABLE gd.PapeletaLocal ADD CONSTRAINT PK_PapeletaLocal PRIMARY KEY(IdPP);
 DECLARE @pp bigint=(SELECT ISNULL(MAX(IdPP),0)+1 FROM gd.PapeletaLocal);
 EXEC('CREATE SEQUENCE gd.SeqPapeleta AS int START WITH '+@pp+' INCREMENT BY 1');
 DECLARE @num bigint=(SELECT ISNULL(MAX(Numero),0)+1 FROM gd.PapeletaLocal);
 EXEC('CREATE SEQUENCE gd.SeqNumeroPapeleta AS int START WITH '+@num+' INCREMENT BY 1');
END;
IF OBJECT_ID('gd.BoletaLocal','U') IS NULL
BEGIN
 SELECT b.IdBoleta,b.Dni,b.ApellidoPaterno,b.ApellidoMaterno,b.Nombres,b.Area,b.Cargo,b.Periodo,b.Anio,b.Mes,
 b.EstadoOrigen,b.FechaFirmaOrigen,b.EnviadaPorCorreo,b.FechaEnvio,b.FechaCreacion,d.DetalleJson,d.FirmaOrigen,
 CAST(NULL AS int) AS IdPeriodoERP
 INTO gd.BoletaLocal FROM gd.vw_BoletasRRHH b JOIN gd.vw_BoletaDetalleRRHH d ON d.IdBoleta=b.IdBoleta;
 ALTER TABLE gd.BoletaLocal ADD CONSTRAINT PK_BoletaLocal PRIMARY KEY(IdBoleta);
 CREATE UNIQUE INDEX UX_BoletaLocal_PeriodoDni ON gd.BoletaLocal(IdPeriodoERP,Dni) WHERE IdPeriodoERP IS NOT NULL;
 DECLARE @b bigint=(SELECT ISNULL(MAX(IdBoleta),0)+1 FROM gd.BoletaLocal);
 EXEC('CREATE SEQUENCE gd.SeqBoleta AS int START WITH '+@b+' INCREMENT BY 1');
 IF (SELECT COUNT(*) FROM gd.BoletaLocal WHERE EstadoOrigen='FIRMADA') <> (SELECT COUNT(*) FROM BoletaRRHH.dbo.boletas WHERE estado='FIRMADA')
 THROW 51001,'La copia de firmas no coincide con el origen',1;
END;
COMMIT;
GO
ALTER VIEW gd.vw_PapeletasPermiso AS
SELECT p.IdPP,p.Numero,p.FechaEmision,p.FechaPermiso,p.Dni,p.Trabajador,p.Cargo,p.Area,p.Motivo,p.Considerar,p.TipoPermiso,p.HoraSalida,p.HoraRetorno,p.Tiempo,p.Observaciones,p.VacacionesDesde,p.VacacionesHasta,p.EstadoOrigen,p.ActivoOrigen,p.AprobadoPorJefe,p.FechaAprobacionJefe,p.AprobadoPorRRHH,p.FechaAprobacionRRHH,p.RazonRechazoOrigen,p.CreadoPor,p.CreadoPorOrigen,p.AprobadoPorRRHHNombre,p.SoloConsulta,
 g.Estado AS EstadoPlataforma,g.ResueltoPor,g.FechaResolucion,g.RazonRechazo AS RazonRechazoPlataforma,
 CAST(CASE WHEN g.FirmaColaboradorPng IS NULL THEN 0 ELSE 1 END AS bit) AS FirmadaPorColaborador,
 g.FechaFirmaColaborador,g.SalidaHora,g.SalidaRegistradaPor,g.SalidaNota,g.SalidaFechaRegistro
FROM gd.PapeletaLocal p LEFT JOIN gd.PapeletaGestion g ON g.IdPP=p.IdPP;
GO
ALTER VIEW gd.vw_BoletasRRHH AS
SELECT b.IdBoleta,b.Dni,b.ApellidoPaterno,b.ApellidoMaterno,b.Nombres,b.Area,b.Cargo,b.Periodo,b.Anio,b.Mes,
 b.EstadoOrigen,b.FechaFirmaOrigen,b.EnviadaPorCorreo,b.FechaEnvio,b.FechaCreacion,f.FechaFirma AS FechaFirmaPlataforma
FROM gd.BoletaLocal b LEFT JOIN gd.BoletaFirma f ON f.IdBoletaRRHH=b.IdBoleta;
GO
ALTER VIEW gd.vw_BoletaDetalleRRHH AS
SELECT b.IdBoleta,b.Dni,b.DetalleJson,b.FirmaOrigen,f.FirmaPng AS FirmaPlataforma
FROM gd.BoletaLocal b LEFT JOIN gd.BoletaFirma f ON f.IdBoletaRRHH=b.IdBoleta;
GO
SELECT COUNT(*) AS historicas FROM gd.PapeletaLocal WHERE SoloConsulta=1;
SELECT COUNT(*) AS boletas, SUM(CASE WHEN EstadoOrigen='FIRMADA' AND NULLIF(FirmaOrigen,'') IS NOT NULL THEN 1 ELSE 0 END) AS firmas_conservadas FROM gd.BoletaLocal;
