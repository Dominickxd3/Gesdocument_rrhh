/* =====================================================================================
   Quita de GesdocumentRRHH a los trabajadores INACTIVOS que entraron en la primera carga (30-nov-2026),
   cuando la sincronización todavía traía también a los cesados.

   - Solo borra trabajadores con Activo = 0 que NO tengan nada propio en la plataforma: usuario, documentos, pedidos,
     descansos médicos, incidencias, jefe o contrato registrados. Los que tengan algo se quedan (inactivos).
   - Borra primero sus periodos laborales (gd.TrabajadorPeriodo) y luego el trabajador.
   - No toca el ERP: si algún día se necesitan, se vuelven a traer con erp.solo_activos = 0.
   - Todo en una transacción: o se borra todo lo que corresponde o nada.
   ===================================================================================== */
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
USE GesdocumentRRHH;

SELECT t.Dni
INTO #Quitar
FROM gd.Trabajador t
WHERE t.Activo = 0
  AND NOT EXISTS (SELECT 1 FROM gd.Usuario x            WHERE x.Dni = t.Dni)
  AND NOT EXISTS (SELECT 1 FROM gd.Documento x          WHERE x.Dni = t.Dni)
  AND NOT EXISTS (SELECT 1 FROM gd.PedidoPersonal x     WHERE x.Dni = t.Dni)
  AND NOT EXISTS (SELECT 1 FROM gd.DescansoMedico x     WHERE x.Dni = t.Dni)
  AND NOT EXISTS (SELECT 1 FROM gd.Incidencia x         WHERE x.Dni = t.Dni)
  AND NOT EXISTS (SELECT 1 FROM gd.TrabajadorJefe x     WHERE x.Dni = t.Dni OR x.JefeDni = t.Dni)
  AND NOT EXISTS (SELECT 1 FROM gd.TrabajadorContrato x WHERE x.Dni = t.Dni)
  AND NOT EXISTS (SELECT 1 FROM gd.Trabajador x         WHERE x.JefeDni = t.Dni);

DECLARE @periodos int, @trabajadores int;
BEGIN TRANSACTION;
  DELETE tp FROM gd.TrabajadorPeriodo tp JOIN #Quitar q ON q.Dni = tp.Dni;
  SET @periodos = @@ROWCOUNT;
  DELETE t FROM gd.Trabajador t JOIN #Quitar q ON q.Dni = t.Dni;
  SET @trabajadores = @@ROWCOUNT;
COMMIT TRANSACTION;

SELECT @trabajadores AS trabajadores_quitados, @periodos AS periodos_quitados,
       (SELECT COUNT(*) FROM gd.Trabajador WHERE Activo = 1) AS activos_que_quedan,
       (SELECT COUNT(*) FROM gd.Trabajador WHERE Activo = 0) AS inactivos_que_quedan;
