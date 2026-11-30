/* =====================================================================================
   17 · Anular la firma de una boleta (error en la boleta) y reenviarla al colaborador.

   La firma anulada no se pierde: se copia a gd.BoletaFirmaAnulada con el motivo, quién y cuándo.
   Luego la boleta queda pendiente y se publica de nuevo para que el colaborador la firme otra vez.
   Ejecutar completo en SSMS (F5, sin seleccionar nada) sobre 10.10.1.6. Se puede repetir sin problema.
   ===================================================================================== */
USE GesdocumentRRHH;
GO
IF OBJECT_ID('gd.BoletaFirmaAnulada', 'U') IS NULL
CREATE TABLE gd.BoletaFirmaAnulada (
  IdAnulacion     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_BoletaFirmaAnulada PRIMARY KEY,
  IdBoleta        INT            NOT NULL,
  Dni             VARCHAR(15)    NOT NULL,
  FirmaPlataforma VARBINARY(MAX) NULL,   -- firma hecha en esta plataforma (PNG)
  FirmaOrigen     NVARCHAR(MAX)  NULL,   -- firma del sistema de boletas anterior (texto base64)
  FechaFirma      DATETIME2(0)   NULL,
  Motivo          NVARCHAR(500)  NOT NULL,
  AnuladaPor      VARCHAR(80)    NOT NULL,
  FechaAnulacion  DATETIME2(0)   NOT NULL CONSTRAINT DF_BoletaFirmaAnulada_Fecha DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_BoletaFirmaAnulada_Boleta')
  CREATE INDEX IX_BoletaFirmaAnulada_Boleta ON gd.BoletaFirmaAnulada (IdBoleta);
GO
SELECT OBJECT_ID('gd.BoletaFirmaAnulada') AS tabla_creada, COUNT(*) AS anulaciones FROM gd.BoletaFirmaAnulada;
GO
