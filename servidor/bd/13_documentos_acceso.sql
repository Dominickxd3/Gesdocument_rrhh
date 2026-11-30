/* 13. Expedientes con identificador público y documentos persistentes.
   No importa datos de prueba del navegador ni modifica documentos anteriores. */
USE GesdocumentRRHH;
GO
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
IF OBJECT_ID('gd.ExpedientePublico','U') IS NULL
CREATE TABLE gd.ExpedientePublico (
 Id uniqueidentifier NOT NULL CONSTRAINT DF_ExpedientePublico_Id DEFAULT NEWID() CONSTRAINT PK_ExpedientePublico PRIMARY KEY,
 Dni varchar(15) NOT NULL CONSTRAINT UQ_ExpedientePublico_Dni UNIQUE CONSTRAINT FK_ExpedientePublico_Trabajador REFERENCES gd.Trabajador(Dni)
);
GO
INSERT INTO gd.ExpedientePublico(Dni) SELECT t.Dni FROM gd.Trabajador t
WHERE NOT EXISTS(SELECT 1 FROM gd.ExpedientePublico e WHERE e.Dni=t.Dni);
GO
IF OBJECT_ID('gd.DocumentoPlataforma','U') IS NULL
CREATE TABLE gd.DocumentoPlataforma (
 Id uniqueidentifier NOT NULL CONSTRAINT PK_DocumentoPlataforma PRIMARY KEY,
 Numero int IDENTITY(1,1) NOT NULL CONSTRAINT UQ_DocumentoPlataforma_Numero UNIQUE,
 Dni varchar(15) NOT NULL CONSTRAINT FK_DocumentoPlataforma_Trabajador REFERENCES gd.Trabajador(Dni),
 Estado varchar(20) NOT NULL CONSTRAINT CK_DocumentoPlataforma_Estado CHECK(Estado IN ('preparacion','pendiente_firma','observado','firmado')),
 Datos nvarchar(max) NOT NULL,
 Revision int NOT NULL CONSTRAINT DF_DocumentoPlataforma_Revision DEFAULT 1,
 Eliminado bit NOT NULL CONSTRAINT DF_DocumentoPlataforma_Eliminado DEFAULT 0,
 Modificado datetime2(0) NOT NULL CONSTRAINT DF_DocumentoPlataforma_Modificado DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('gd.DocumentoPlataforma') AND name='IX_DocumentoPlataforma_Propietario')
 CREATE INDEX IX_DocumentoPlataforma_Propietario ON gd.DocumentoPlataforma(Dni,Estado,Eliminado);
GO
IF OBJECT_ID('gd.DocumentoArchivoPlataforma','U') IS NULL
CREATE TABLE gd.DocumentoArchivoPlataforma (
 IdDocumento uniqueidentifier NOT NULL CONSTRAINT FK_DocumentoArchivoPlataforma_Documento REFERENCES gd.DocumentoPlataforma(Id),
 Version int NOT NULL,
 Nombre nvarchar(260) NOT NULL,
 Tipo varchar(100) NOT NULL,
 Archivo varbinary(max) NOT NULL,
 CONSTRAINT PK_DocumentoArchivoPlataforma PRIMARY KEY(IdDocumento,Version)
);
GO
