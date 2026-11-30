USE GesdocumentRRHH;
GO
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
IF OBJECT_ID('gd.ArchivoRed','U') IS NULL
CREATE TABLE gd.ArchivoRed (
 Id uniqueidentifier NOT NULL CONSTRAINT PK_ArchivoRed PRIMARY KEY DEFAULT NEWID(),
 Dni varchar(15) NOT NULL,
 Categoria varchar(20) NOT NULL,
 Referencia nvarchar(100) NULL,
 Nombre nvarchar(255) NOT NULL,
 Tipo varchar(100) NOT NULL,
 Ruta nvarchar(500) NOT NULL,
 RutaHash binary(32) NOT NULL CONSTRAINT UQ_ArchivoRed_Ruta UNIQUE,
 HashContenido binary(32) NOT NULL,
 CreadoPor varchar(80) NOT NULL,
 Fecha datetime2(0) NOT NULL DEFAULT SYSDATETIME()
);
GO
IF COL_LENGTH('gd.DocumentoArchivoPlataforma','Ruta') IS NULL
 ALTER TABLE gd.DocumentoArchivoPlataforma ADD Ruta nvarchar(500) NULL;
GO
