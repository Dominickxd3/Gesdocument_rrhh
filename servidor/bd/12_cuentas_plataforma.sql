/* 12. Credenciales de cuentas propias de la plataforma.
   El rol y el estado siguen en gd.Usuario. Nunca se guarda la contraseña en texto plano.
   Las cuentas sin credencial local siguen validándose con el ERP. Repetible sin restablecer claves. */
USE GesdocumentRRHH;
GO
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
IF OBJECT_ID('gd.UsuarioCredencialLocal','U') IS NULL
CREATE TABLE gd.UsuarioCredencialLocal (
 UserLogon varchar(80) NOT NULL CONSTRAINT PK_UsuarioCredencialLocal PRIMARY KEY
   CONSTRAINT FK_UsuarioCredencialLocal_Usuario REFERENCES gd.Usuario(UserLogon),
 ClaveHash varchar(256) NOT NULL,
 FechaCreacion datetime2(0) NOT NULL CONSTRAINT DF_UsuarioCredencialLocal_Creacion DEFAULT SYSDATETIME()
);
GO
