/* Tablas propias para el modelo JSON. Las tablas relacionales originales no se modifican.
   Compatible con SQL Server 2014. Repetible: no reemplaza ni borra registros.
   Si habia registros JSON del script 18, se copian con sus numeros originales.
   Si hay registros relacionales antiguos, se detiene para preparar su conversion completa. */
USE GesdocumentRRHH;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
BEGIN TRY
 IF OBJECT_ID('gd.DescansoMedico','U') IS NOT NULL
    AND COL_LENGTH('gd.DescansoMedico','Datos') IS NULL
    AND EXISTS(SELECT 1 FROM gd.DescansoMedico)
   THROW 50001, 'Hay descansos relacionales anteriores. Preparar su conversion antes de activar las tablas nuevas.', 1;
 IF OBJECT_ID('gd.Incidencia','U') IS NOT NULL
    AND COL_LENGTH('gd.Incidencia','Datos') IS NULL
    AND EXISTS(SELECT 1 FROM gd.Incidencia)
   THROW 50002, 'Hay incidencias relacionales anteriores. Preparar su conversion antes de activar las tablas nuevas.', 1;

 IF OBJECT_ID('gd.DescansoMedicoPlataforma','U') IS NULL
 CREATE TABLE gd.DescansoMedicoPlataforma (
  Numero int IDENTITY(1,1) NOT NULL CONSTRAINT PK_DescansoMedicoPlataforma PRIMARY KEY,
  Dni varchar(15) NOT NULL,
  Estado varchar(30) NOT NULL CONSTRAINT CK_DescansoMedicoPlataforma_Estado CHECK(Estado IN ('aviso','pendiente_revision','observado','aprobado','rechazado')),
  Datos nvarchar(max) NOT NULL,
  Revision int NOT NULL CONSTRAINT DF_DescansoMedicoPlataforma_Revision DEFAULT 1,
  CreadoPor varchar(80) NOT NULL,
  Creado datetime2(0) NOT NULL CONSTRAINT DF_DescansoMedicoPlataforma_Creado DEFAULT SYSDATETIME(),
  Modificado datetime2(0) NOT NULL CONSTRAINT DF_DescansoMedicoPlataforma_Modificado DEFAULT SYSDATETIME()
 );
 IF OBJECT_ID('gd.IncidenciaPlataforma','U') IS NULL
 CREATE TABLE gd.IncidenciaPlataforma (
  Numero int IDENTITY(1,1) NOT NULL CONSTRAINT PK_IncidenciaPlataforma PRIMARY KEY,
  Dni varchar(15) NOT NULL,
  Estado varchar(30) NOT NULL CONSTRAINT CK_IncidenciaPlataforma_Estado CHECK(Estado IN ('registrada','en_investigacion','cerrada','memo_emitido','memo_firmado')),
  Datos nvarchar(max) NOT NULL,
  Revision int NOT NULL CONSTRAINT DF_IncidenciaPlataforma_Revision DEFAULT 1,
  CreadoPor varchar(80) NOT NULL,
  Creado datetime2(0) NOT NULL CONSTRAINT DF_IncidenciaPlataforma_Creado DEFAULT SYSDATETIME(),
  Modificado datetime2(0) NOT NULL CONSTRAINT DF_IncidenciaPlataforma_Modificado DEFAULT SYSDATETIME()
 );
 IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('gd.DescansoMedicoPlataforma') AND name='IX_DescansoMedicoPlataforma_Dni')
  CREATE INDEX IX_DescansoMedicoPlataforma_Dni ON gd.DescansoMedicoPlataforma(Dni,Estado);
 IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('gd.IncidenciaPlataforma') AND name='IX_IncidenciaPlataforma_Dni')
  CREATE INDEX IX_IncidenciaPlataforma_Dni ON gd.IncidenciaPlataforma(Dni,Estado);

 -- SQL dinamico: SQL Server no debe compilar columnas inexistentes del modelo anterior.
 IF COL_LENGTH('gd.DescansoMedico','Datos') IS NOT NULL
 EXEC sp_executesql N'SET IDENTITY_INSERT gd.DescansoMedicoPlataforma ON;
 INSERT gd.DescansoMedicoPlataforma(Numero,Dni,Estado,Datos,Revision,CreadoPor,Creado,Modificado)
 SELECT Numero,Dni,Estado,Datos,Revision,CreadoPor,Creado,Modificado FROM gd.DescansoMedico o
 WHERE NOT EXISTS(SELECT 1 FROM gd.DescansoMedicoPlataforma n WHERE n.Numero=o.Numero);
 SET IDENTITY_INSERT gd.DescansoMedicoPlataforma OFF;';
 IF COL_LENGTH('gd.Incidencia','Datos') IS NOT NULL
 EXEC sp_executesql N'SET IDENTITY_INSERT gd.IncidenciaPlataforma ON;
 INSERT gd.IncidenciaPlataforma(Numero,Dni,Estado,Datos,Revision,CreadoPor,Creado,Modificado)
 SELECT Numero,Dni,Estado,Datos,Revision,CreadoPor,Creado,Modificado FROM gd.Incidencia o
 WHERE NOT EXISTS(SELECT 1 FROM gd.IncidenciaPlataforma n WHERE n.Numero=o.Numero);
 SET IDENTITY_INSERT gd.IncidenciaPlataforma OFF;';
 COMMIT TRANSACTION;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
 THROW;
END CATCH;
SELECT 'Descansos' AS modulo,COUNT(*) AS registros FROM gd.DescansoMedicoPlataforma
UNION ALL SELECT 'Incidencias',COUNT(*) FROM gd.IncidenciaPlataforma;
GO
