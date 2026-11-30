USE GesdocumentRRHH;
GO
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
IF COL_LENGTH('gd.PedidoPersonal','IdPublico') IS NULL
 ALTER TABLE gd.PedidoPersonal ADD IdPublico uniqueidentifier NOT NULL CONSTRAINT DF_PedidoPersonal_IdPublico DEFAULT NEWID();
GO
IF COL_LENGTH('gd.ArchivoPersonal','IdPublico') IS NULL
 ALTER TABLE gd.ArchivoPersonal ADD IdPublico uniqueidentifier NOT NULL CONSTRAINT DF_ArchivoPersonal_IdPublico DEFAULT NEWID();
GO
IF COL_LENGTH('gd.ArchivoPersonal','Contenido') IS NULL
 ALTER TABLE gd.ArchivoPersonal ADD Contenido varbinary(max) NULL;
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('gd.PedidoPersonal') AND name='UX_PedidoPersonal_Publico')
 CREATE UNIQUE INDEX UX_PedidoPersonal_Publico ON gd.PedidoPersonal(IdPublico);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('gd.ArchivoPersonal') AND name='UX_ArchivoPersonal_Publico')
 CREATE UNIQUE INDEX UX_ArchivoPersonal_Publico ON gd.ArchivoPersonal(IdPublico);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('gd.PedidoPersonal') AND name='UX_PedidoPersonal_Base')
 CREATE UNIQUE INDEX UX_PedidoPersonal_Base ON gd.PedidoPersonal(Dni,CodigoPedido) WHERE CodigoPedido IS NOT NULL;
GO
