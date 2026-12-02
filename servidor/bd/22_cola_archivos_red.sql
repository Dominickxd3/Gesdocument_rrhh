/* Cola de copias en la carpeta de red (\\10.10.1.1\...\PLANILLA).
   Si la carpeta de red no responde, la copia queda aquí y el servidor la reintenta sola
   (también después de reiniciarse). El administrador la ve en «Copias en la red».
   Compatible con SQL Server 2014. Repetible: solo crea lo que falta; no modifica ni borra datos existentes. */
USE GesdocumentRRHH;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
BEGIN TRY
 IF OBJECT_ID('gd.ArchivoRedPendiente','U') IS NULL
 CREATE TABLE gd.ArchivoRedPendiente (
  Id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_ArchivoRedPendiente PRIMARY KEY,
  Tipo varchar(20) NOT NULL CONSTRAINT CK_ArchivoRedPendiente_Tipo CHECK(Tipo IN ('boleta','boleta-anulada','papeleta','documento','archivo')),
  Referencia nvarchar(100) NOT NULL,
  Descripcion nvarchar(300) NOT NULL,
  Usuario varchar(80) NOT NULL,
  Contenido varbinary(max) NULL,      -- solo si el archivo vino del navegador (adjunto o PDF tal como se ve)
  Metadatos nvarchar(max) NULL,       -- carpeta, DNI, nombre y tipo del archivo (JSON)
  Estado varchar(15) NOT NULL CONSTRAINT DF_ArchivoRedPendiente_Estado DEFAULT 'pendiente'
   CONSTRAINT CK_ArchivoRedPendiente_Estado CHECK(Estado IN ('pendiente','hecho','descartado')),
  Intentos int NOT NULL CONSTRAINT DF_ArchivoRedPendiente_Intentos DEFAULT 0,
  UltimoError nvarchar(500) NULL,
  ProximoIntento datetime2(0) NOT NULL CONSTRAINT DF_ArchivoRedPendiente_Proximo DEFAULT SYSDATETIME(),
  Creado datetime2(0) NOT NULL CONSTRAINT DF_ArchivoRedPendiente_Creado DEFAULT SYSDATETIME(),
  Completado datetime2(0) NULL
 );
 IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('gd.ArchivoRedPendiente') AND name='IX_ArchivoRedPendiente_Estado')
  CREATE INDEX IX_ArchivoRedPendiente_Estado ON gd.ArchivoRedPendiente(Estado,ProximoIntento);
 IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('gd.ArchivoRedPendiente') AND name='IX_ArchivoRedPendiente_Referencia')
  CREATE INDEX IX_ArchivoRedPendiente_Referencia ON gd.ArchivoRedPendiente(Tipo,Referencia,Estado);
 COMMIT TRANSACTION;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
 THROW;
END CATCH;
GO
SELECT 'gd.ArchivoRedPendiente lista' AS Resultado,
       (SELECT COUNT(*) FROM gd.ArchivoRedPendiente WHERE Estado='pendiente') AS CopiasPendientes;
