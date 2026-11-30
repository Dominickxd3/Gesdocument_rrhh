/* =====================================================================================
   18 · Descansos médicos e incidencias en la base (antes solo vivían en cada navegador).

   - gd.DescansoMedico: avisos de descanso médico, sustentos presentados, revisión de RR. HH.
   - gd.Incidencia: incidencias, actuaciones, memorándum emitido y firma de recepción.
   Cada fila guarda su caso completo en Datos (JSON) y, aparte, Dni y Estado para filtrar y dar permisos.
   Revision evita que dos personas pisen el mismo caso al mismo tiempo.
   Ejecutar completo en SSMS (F5, sin seleccionar nada) sobre 10.10.1.6. Se puede repetir sin problema.
   ===================================================================================== */
USE GesdocumentRRHH;
GO
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
IF OBJECT_ID('gd.DescansoMedico', 'U') IS NULL
CREATE TABLE gd.DescansoMedico (
  Numero     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_DescansoMedico PRIMARY KEY,
  Dni        VARCHAR(15)   NOT NULL,
  Estado     VARCHAR(30)   NOT NULL CONSTRAINT CK_DescansoMedico_Estado
               CHECK (Estado IN ('aviso', 'pendiente_revision', 'observado', 'aprobado', 'rechazado')),
  Datos      NVARCHAR(MAX) NOT NULL,
  Revision   INT           NOT NULL CONSTRAINT DF_DescansoMedico_Revision DEFAULT 1,
  CreadoPor  VARCHAR(80)   NOT NULL,
  Creado     DATETIME2(0)  NOT NULL CONSTRAINT DF_DescansoMedico_Creado DEFAULT SYSDATETIME(),
  Modificado DATETIME2(0)  NOT NULL CONSTRAINT DF_DescansoMedico_Modificado DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DescansoMedico_Dni')
  CREATE INDEX IX_DescansoMedico_Dni ON gd.DescansoMedico (Dni, Estado);
GO
IF OBJECT_ID('gd.Incidencia', 'U') IS NULL
CREATE TABLE gd.Incidencia (
  Numero     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Incidencia PRIMARY KEY,
  Dni        VARCHAR(15)   NOT NULL,
  Estado     VARCHAR(30)   NOT NULL CONSTRAINT CK_Incidencia_Estado
               CHECK (Estado IN ('registrada', 'en_investigacion', 'cerrada', 'memo_emitido', 'memo_firmado')),
  Datos      NVARCHAR(MAX) NOT NULL,
  Revision   INT           NOT NULL CONSTRAINT DF_Incidencia_Revision DEFAULT 1,
  CreadoPor  VARCHAR(80)   NOT NULL,
  Creado     DATETIME2(0)  NOT NULL CONSTRAINT DF_Incidencia_Creado DEFAULT SYSDATETIME(),
  Modificado DATETIME2(0)  NOT NULL CONSTRAINT DF_Incidencia_Modificado DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Incidencia_Dni')
  CREATE INDEX IX_Incidencia_Dni ON gd.Incidencia (Dni, Estado);
GO
SELECT OBJECT_ID('gd.DescansoMedico') AS descansos_tabla, OBJECT_ID('gd.Incidencia') AS incidencias_tabla;
GO
