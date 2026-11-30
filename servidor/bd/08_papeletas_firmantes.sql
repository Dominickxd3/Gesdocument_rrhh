/* =====================================================================================
   08 · Quién creó y quién aprobó cada papeleta (nombres para las firmas de la papeleta).

   - V°B° Jefe Inmediato: quien REGISTRÓ la papeleta (el jefe inmediato). Se toma, en este orden, de:
       1) AprobadoPorJefe (si el sistema actual lo llenó),
       2) la acción CREAR de esa papeleta en la auditoría del sistema actual (TBL_AUDITORIA: nombre y usuario),
       3) el usuario creador (IdUsuarioCreador → TBL_USUARIOS).
   - V°B° Gestión Humana: quien APROBÓ en RR. HH. AprobadoPorRRHH guarda el usuario (p. ej. su logon);
     el nombre completo se toma de TBL_USUARIOS_ERP_APP (o TBL_USUARIOS), si existe.

   Solo LEE el sistema de papeletas actual; solo cambia la vista gd.vw_PapeletasPermiso de GesdocumentRRHH.
   Idempotente. Al final muestra de dónde salió el nombre (cantidades, sin datos de personas).
   ===================================================================================== */
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
USE GesdocumentRRHH;
GO

IF OBJECT_ID('gd.vw_PapeletasPermiso', 'V') IS NULL EXEC ('CREATE VIEW gd.vw_PapeletasPermiso AS SELECT 1 AS x');
GO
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
       -- Quién registró la papeleta (jefe inmediato) y de dónde salió el dato.
       COALESCE(NULLIF(LTRIM(RTRIM(p.AprobadoPorJefe)), ''),
                NULLIF(LTRIM(RTRIM(au.NombreUsuario)), ''), NULLIF(LTRIM(RTRIM(au.Usuario)), ''),
                NULLIF(LTRIM(RTRIM(uc.NombreCompleto)), ''), NULLIF(LTRIM(RTRIM(uc.Usuario)), '')) AS CreadoPor,
       CASE WHEN NULLIF(LTRIM(RTRIM(p.AprobadoPorJefe)), '') IS NOT NULL THEN 'aprobado_por_jefe'
            WHEN COALESCE(NULLIF(LTRIM(RTRIM(au.NombreUsuario)), ''), NULLIF(LTRIM(RTRIM(au.Usuario)), '')) IS NOT NULL THEN 'auditoria'
            WHEN uc.IdUsuario IS NOT NULL THEN 'usuario_creador'
            ELSE 'sin_dato' END                     AS CreadoPorOrigen,
       -- Nombre completo de quien aprobó en RR. HH. (AprobadoPorRRHH guarda el usuario).
       COALESCE(NULLIF(LTRIM(RTRIM(ue.NombreCompleto)), ''), NULLIF(LTRIM(RTRIM(ua.NombreCompleto)), ''),
                NULLIF(LTRIM(RTRIM(p.AprobadoPorRRHH)), '')) AS AprobadoPorRRHHNombre,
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
OUTER APPLY (SELECT TOP 1 a.Usuario, a.NombreUsuario
             FROM DB_GP_Trabajos_TEST.dbo.TBL_AUDITORIA a
             WHERE a.IdRegistro = p.IdPP AND a.Tabla = 'TBL_GGHH_PapeletaPermiso' AND a.Accion = 'CREAR'
             ORDER BY a.FechaHora, a.IdAuditoria) au
LEFT JOIN DB_GP_Trabajos_TEST.dbo.TBL_USUARIOS uc ON uc.IdUsuario = p.IdUsuarioCreador
OUTER APPLY (SELECT TOP 1 e.NombreCompleto FROM DB_GP_Trabajos_TEST.dbo.TBL_USUARIOS_ERP_APP e
             WHERE e.UserLogon = p.AprobadoPorRRHH) ue
OUTER APPLY (SELECT TOP 1 u.NombreCompleto FROM DB_GP_Trabajos_TEST.dbo.TBL_USUARIOS u
             WHERE u.Usuario = p.AprobadoPorRRHH) ua
LEFT JOIN gd.PapeletaGestion g ON g.IdPP = p.IdPP;
GO

/* ---------- Comprobación (solo cantidades) ---------- */
PRINT '== De dónde sale quién registró la papeleta (V°B° Jefe Inmediato) ==';
SELECT CreadoPorOrigen AS origen, COUNT(*) AS papeletas FROM gd.vw_PapeletasPermiso GROUP BY CreadoPorOrigen ORDER BY papeletas DESC;

PRINT '== Aprobadas por RR. HH.: con nombre completo / solo con usuario ==';
SELECT SUM(CASE WHEN AprobadoPorRRHH IS NOT NULL AND AprobadoPorRRHHNombre <> AprobadoPorRRHH THEN 1 ELSE 0 END) AS con_nombre_completo,
       SUM(CASE WHEN AprobadoPorRRHH IS NOT NULL AND AprobadoPorRRHHNombre = AprobadoPorRRHH THEN 1 ELSE 0 END) AS solo_usuario
FROM gd.vw_PapeletasPermiso;

PRINT '== Acciones que registra la auditoría sobre papeletas (para confirmar que la primera es la creación) ==';
SELECT TOP 10 a.Tabla, a.Accion, COUNT(*) AS veces
FROM DB_GP_Trabajos_TEST.dbo.TBL_AUDITORIA a
WHERE a.Tabla LIKE '%Papeleta%'
GROUP BY a.Tabla, a.Accion ORDER BY veces DESC;

PRINT '== Listo: la vista gd.vw_PapeletasPermiso ya tiene CreadoPor y AprobadoPorRRHHNombre ==';
SELECT COL_LENGTH('gd.vw_PapeletasPermiso', 'CreadoPor') AS tiene_CreadoPor; -- debe salir un número, no NULL
