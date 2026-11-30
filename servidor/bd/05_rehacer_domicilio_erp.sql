/* =====================================================================================
   Una sola vez (30-nov-2026): corrige los domicilios que la primera versión de la sincronización armó mal.
   - ", SAN JUAN DE LURIGANCHO, LIMA, LIMA": el ERP no tiene calle; el distrito solo no es un domicilio.
   - "... Int. URB., ...": en este ERP ese campo es el tipo de zona, no el interior.
   Vacía los domicilios con esas marcas y luego ejecuta gd.sp_SincronizarTrabajadores, que los vuelve
   a armar con el formato correcto (o los deja vacíos si el ERP no tiene la calle, para que Gestión Humana
   los complete).

   No se filtra por ModificadoPor: la plataforma nunca escribe el domicilio (solo correo, teléfono y jefe),
   así que todo domicilio con esas marcas salió de la sincronización, aunque después alguien haya editado
   el correo o el teléfono de ese trabajador (lo que cambia ModificadoPor a 'plataforma').
   ===================================================================================== */
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
USE GesdocumentRRHH;

UPDATE gd.Trabajador
SET Domicilio = NULL
WHERE Domicilio LIKE N', %'
   OR Domicilio LIKE N'% Int. %';

SELECT @@ROWCOUNT AS domicilios_vaciados;

EXEC gd.sp_SincronizarTrabajadores;

SELECT COUNT(*) AS activos,
       COUNT(Domicilio) AS con_domicilio,
       SUM(CASE WHEN Domicilio IS NULL THEN 1 ELSE 0 END) AS sin_domicilio_completar_rrhh
FROM gd.vw_TrabajadoresActivos;
