/* =====================================================================================
   Gesdocument RR. HH. — creación de la base de datos (SQL Server 2014 o superior)

   - Crea la base GesdocumentRRHH y el esquema gd. No toca DB_GP_Trabajos_TEST ni BoletaRRHH.
   - Se puede ejecutar varias veces: solo crea lo que falta (no borra ni modifica lo existente).
   - Archivos (PDF, fotos, CV, DNI, sustentos, evidencias): en una carpeta del servidor; aquí solo la ruta.
   - Firmas y croquis: dentro de la base (VARBINARY, PNG), como en boletas.
   - Datos con forma variable (datos del contrato o de la adenda): NVARCHAR(MAX) con JSON que lee la aplicación
     (SQL Server 2014 no tiene OPENJSON; la base no necesita consultarlos por dentro).
   ===================================================================================== */
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;   -- obligatorio: índices filtrados y procedimientos que los usan (sqlcmd lo trae apagado)
SET XACT_ABORT ON;
GO

IF DB_ID('GesdocumentRRHH') IS NULL
  CREATE DATABASE GesdocumentRRHH;
GO
USE GesdocumentRRHH;
GO
IF SCHEMA_ID('gd') IS NULL EXEC('CREATE SCHEMA gd AUTHORIZATION dbo');
GO

/* ------------------------------------------------------------------ Configuración --- */
-- Datos de la empresa, representantes, ruta de la carpeta de archivos, firma del gerente, etc.
-- (los datos reales van aquí y no en el código).
IF OBJECT_ID('gd.Configuracion', 'U') IS NULL
CREATE TABLE gd.Configuracion (
  Clave            VARCHAR(80)    NOT NULL CONSTRAINT PK_Configuracion PRIMARY KEY,
  Valor            NVARCHAR(MAX)  NULL,
  Descripcion      NVARCHAR(255)  NULL,
  ModificadoPor    VARCHAR(80)    NULL,
  FechaModificacion DATETIME2(0)  NOT NULL CONSTRAINT DF_Configuracion_Fecha DEFAULT SYSDATETIME()
);
GO

/* ------------------------------------------------------------- Usuarios y roles --- */
IF OBJECT_ID('gd.Rol', 'U') IS NULL
CREATE TABLE gd.Rol (
  CodigoRol   VARCHAR(20)   NOT NULL CONSTRAINT PK_Rol PRIMARY KEY,   -- trabajador, rrhh, administrador, seguridad
  Nombre      NVARCHAR(60)  NOT NULL,
  Descripcion NVARCHAR(255) NULL,
  Activo      BIT           NOT NULL CONSTRAINT DF_Rol_Activo DEFAULT 1
);
GO

-- El inicio de sesión se valida contra el usuario del ERP (como boletas y papeletas).
-- Aquí solo se guarda el rol en esta aplicación y qué puede ver.
IF OBJECT_ID('gd.Usuario', 'U') IS NULL
CREATE TABLE gd.Usuario (
  UserLogon      VARCHAR(80)   NOT NULL CONSTRAINT PK_Usuario PRIMARY KEY, -- usuario del ERP
  Dni            VARCHAR(15)   NULL,          -- enlaza con gd.Trabajador (el colaborador ve su propio expediente)
  NombreCompleto NVARCHAR(150) NULL,
  Correo         NVARCHAR(150) NULL,
  CodigoRol      VARCHAR(20)   NOT NULL CONSTRAINT FK_Usuario_Rol REFERENCES gd.Rol (CodigoRol),
  PuedeVerTodo   BIT           NOT NULL CONSTRAINT DF_Usuario_VerTodo DEFAULT 0,
  AreaVisible    NVARCHAR(120) NULL,          -- si no ve todo: solo esta área
  Activo         BIT           NOT NULL CONSTRAINT DF_Usuario_Activo DEFAULT 1,
  UltimoAcceso   DATETIME2(0)  NULL,
  CreadoPor      VARCHAR(80)   NULL,
  FechaCreacion  DATETIME2(0)  NOT NULL CONSTRAINT DF_Usuario_Creacion DEFAULT SYSDATETIME(),
  ModificadoPor  VARCHAR(80)   NULL,
  FechaModificacion DATETIME2(0) NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Usuario_Dni')
  CREATE INDEX IX_Usuario_Dni ON gd.Usuario (Dni);
GO

/* ------------------------------------------------------------------ Trabajadores --- */
-- Copia propia de los trabajadores del ERP (dbGP_2024_GP, empresa 003), cargada por gd.sp_SincronizarTrabajadores.
-- Columnas "ERP": las reescribe la sincronización. Columnas "RR. HH.": las completa Gestión Humana y la sincronización
-- no las pisa (Correo y Domicilio solo se llenan desde el ERP si están vacías).
IF OBJECT_ID('gd.Trabajador', 'U') IS NULL
CREATE TABLE gd.Trabajador (
  Dni                VARCHAR(15)   NOT NULL CONSTRAINT PK_Trabajador PRIMARY KEY,
  IdTrabajadorERP    INT           NULL,     -- ERP MA002010.id_traba
  TipoDocumento      VARCHAR(3)    NULL,     -- ERP tip_docide (tabla SUNAT 03)
  Nombres            NVARCHAR(100) NOT NULL, -- ERP
  ApellidoPaterno    NVARCHAR(100) NOT NULL, -- ERP
  ApellidoMaterno    NVARCHAR(100) NULL,     -- ERP
  Sexo               NVARCHAR(20)  NULL,     -- ERP MA002030
  FechaNacimiento    DATE          NULL,     -- ERP
  Cargo              NVARCHAR(150) NULL,     -- ERP MA002020 (ocupación)
  TipoTrabajador     NVARCHAR(40)  NULL,     -- ERP MA002040 (empleado, obrero, eventual)
  RegimenPensionario NVARCHAR(60)  NULL,     -- ERP MA002050
  CentroCostoCodigo  VARCHAR(10)   NULL,     -- ERP MA001060 vigente
  Area               NVARCHAR(150) NULL,     -- ERP MA001060 vigente (descripción)
  FechaIngreso       DATE          NULL,     -- ERP último periodo laboral (MA002012)
  FechaCese          DATE          NULL,     -- ERP
  MotivoCese         NVARCHAR(60)  NULL,     -- ERP MA002080 ("Activo" si sigue)
  Activo             BIT           NOT NULL CONSTRAINT DF_Trabajador_Activo DEFAULT 1, -- ERP: periodo vigente con id_cese = 1
  DireccionErp       NVARCHAR(300) NULL,     -- ERP: vía, número, interior y zona
  UbigeoCodigo       VARCHAR(10)   NULL,     -- ERP MA001040
  Distrito           NVARCHAR(60)  NULL,     -- ERP
  Provincia          NVARCHAR(60)  NULL,     -- ERP
  Departamento       NVARCHAR(60)  NULL,     -- ERP
  Correo             NVARCHAR(150) NULL,     -- RR. HH. (se llena con el del ERP solo si está vacío)
  Telefono           VARCHAR(30)   NULL,     -- RR. HH. (no está en el ERP)
  Domicilio          NVARCHAR(300) NULL,     -- RR. HH. (se llena con el del ERP solo si está vacío); lo usan contrato y DJ
  Sede               NVARCHAR(100) NULL,     -- RR. HH. (no está en el ERP)
  JefeDni            VARCHAR(15)   NULL,     -- RR. HH. (no está en el ERP)
  FechaSync          DATETIME2(0)  NULL,     -- última carga del ERP en la que apareció
  ModificadoPor      VARCHAR(80)   NULL,
  FechaModificacion  DATETIME2(0)  NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('gd.Trabajador') AND name = 'IX_Trabajador_Area')
  CREATE INDEX IX_Trabajador_Area ON gd.Trabajador (Area, Activo);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('gd.Trabajador') AND name = 'UX_Trabajador_IdErp')
  CREATE UNIQUE INDEX UX_Trabajador_IdErp ON gd.Trabajador (IdTrabajadorERP) WHERE IdTrabajadorERP IS NOT NULL;
GO

-- Periodos laborales del ERP (MA002012): ingresos, ceses y reingresos.
IF OBJECT_ID('gd.TrabajadorPeriodo', 'U') IS NULL
CREATE TABLE gd.TrabajadorPeriodo (
  IdTrabajadorERP INT          NOT NULL,
  IdPeriodoERP    INT          NOT NULL,   -- MA002012.id_periodo (propio del periodo laboral, no de planilla)
  Dni             VARCHAR(15)  NOT NULL CONSTRAINT FK_TrabajadorPeriodo_Trabajador REFERENCES gd.Trabajador (Dni),
  FechaInicio     DATE         NULL,
  FechaFin        DATE         NULL,
  IdCese          INT          NULL,       -- 1 = Activo
  MotivoCese      NVARCHAR(60) NULL,
  Anulado         BIT          NOT NULL,
  FechaSync       DATETIME2(0) NOT NULL,
  CONSTRAINT PK_TrabajadorPeriodo PRIMARY KEY (IdTrabajadorERP, IdPeriodoERP)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('gd.TrabajadorPeriodo') AND name = 'IX_TrabajadorPeriodo_Dni')
  CREATE INDEX IX_TrabajadorPeriodo_Dni ON gd.TrabajadorPeriodo (Dni, FechaInicio);
GO

IF OBJECT_ID('gd.TrabajadorJefe', 'U') IS NULL
CREATE TABLE gd.TrabajadorJefe (
  IdTrabajadorJefe INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_TrabajadorJefe PRIMARY KEY,
  Dni           VARCHAR(15)  NOT NULL CONSTRAINT FK_TrabajadorJefe_Trabajador REFERENCES gd.Trabajador (Dni),
  JefeDni       VARCHAR(15)  NOT NULL,
  Desde         DATE         NOT NULL,
  RegistradoPor VARCHAR(80)  NULL,
  FechaRegistro DATETIME2(0) NOT NULL CONSTRAINT DF_TrabajadorJefe_Fecha DEFAULT SYSDATETIME()
);
GO

-- Contrato vigente (lo usan la adenda y la constancia).
IF OBJECT_ID('gd.TrabajadorContrato', 'U') IS NULL
CREATE TABLE gd.TrabajadorContrato (
  Dni                  VARCHAR(15)   NOT NULL CONSTRAINT PK_TrabajadorContrato PRIMARY KEY
                                     CONSTRAINT FK_TrabajadorContrato_Trabajador REFERENCES gd.Trabajador (Dni),
  Modalidad            VARCHAR(30)   NOT NULL CONSTRAINT CK_TrabajadorContrato_Modalidad
                                     CHECK (Modalidad IN ('incremento_actividad', 'plazo_fijo', 'indeterminado')),
  Fecha                DATE          NOT NULL,
  Cargo                NVARCHAR(150) NOT NULL,
  Remuneracion         DECIMAL(10,2) NOT NULL,
  ClausulaRemuneracion VARCHAR(10)   NOT NULL CONSTRAINT CK_TrabajadorContrato_Clausula
                                     CHECK (ClausulaRemuneracion IN ('tercera', 'cuarta', 'sexta')),
  ModificadoPor        VARCHAR(80)   NULL,
  FechaModificacion    DATETIME2(0)  NOT NULL CONSTRAINT DF_TrabajadorContrato_Fecha DEFAULT SYSDATETIME()
);
GO

/* -------------------------------------------------------------------- Documentos --- */
IF OBJECT_ID('gd.TipoDocumento', 'U') IS NULL
CREATE TABLE gd.TipoDocumento (
  CodigoTipo  VARCHAR(30)   NOT NULL CONSTRAINT PK_TipoDocumento PRIMARY KEY,
  Nombre      NVARCHAR(120) NOT NULL,
  Categoria   VARCHAR(20)   NOT NULL,   -- ingreso, contratacion, normas, personales, constancias
  EsRequerido BIT           NOT NULL CONSTRAINT DF_TipoDocumento_Requerido DEFAULT 0,
  EsIngreso   BIT           NOT NULL CONSTRAINT DF_TipoDocumento_Ingreso DEFAULT 0,
  Orden       INT           NOT NULL CONSTRAINT DF_TipoDocumento_Orden DEFAULT 0,
  Activo      BIT           NOT NULL CONSTRAINT DF_TipoDocumento_Activo DEFAULT 1
);
GO

-- Un documento del expediente. El número que ve el usuario es IdDocumento.
IF OBJECT_ID('gd.Documento', 'U') IS NULL
CREATE TABLE gd.Documento (
  IdDocumento   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Documento PRIMARY KEY,
  Dni           VARCHAR(15)    NOT NULL CONSTRAINT FK_Documento_Trabajador REFERENCES gd.Trabajador (Dni),
  CodigoTipo    VARCHAR(30)    NOT NULL CONSTRAINT FK_Documento_Tipo REFERENCES gd.TipoDocumento (CodigoTipo),
  Version       INT            NOT NULL CONSTRAINT DF_Documento_Version DEFAULT 1,
  Estado        VARCHAR(20)    NOT NULL CONSTRAINT CK_Documento_Estado
                               CHECK (Estado IN ('preparacion', 'pendiente_firma', 'observado', 'firmado')),
  Origen        VARCHAR(10)    NOT NULL CONSTRAINT CK_Documento_Origen CHECK (Origen IN ('plantilla', 'archivo')),
  ArchivoNombre NVARCHAR(255)  NULL,      -- si Origen = archivo
  ArchivoRuta   NVARCHAR(500)  NULL,
  DatosJson     NVARCHAR(MAX)  NULL,      -- datos del contrato o de la adenda (como los arma la aplicación)
  RutaPdfFirmado NVARCHAR(500) NULL,      -- PDF generado al firmar
  FechaFirma    DATETIME2(0)   NULL,
  CreadoPor     VARCHAR(80)    NOT NULL,
  FechaCreacion DATETIME2(0)   NOT NULL CONSTRAINT DF_Documento_Creacion DEFAULT SYSDATETIME(),
  ModificadoPor VARCHAR(80)    NULL,
  FechaModificacion DATETIME2(0) NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Documento_Dni')
  CREATE INDEX IX_Documento_Dni ON gd.Documento (Dni, CodigoTipo) INCLUDE (Estado, Version);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Documento_Estado')
  CREATE INDEX IX_Documento_Estado ON gd.Documento (Estado) INCLUDE (Dni, CodigoTipo);
GO

-- Copia de cada versión anterior (cuando RR. HH. corrige, queda lo que se había enviado).
IF OBJECT_ID('gd.DocumentoVersion', 'U') IS NULL
CREATE TABLE gd.DocumentoVersion (
  IdDocumento   INT           NOT NULL CONSTRAINT FK_DocumentoVersion_Documento REFERENCES gd.Documento (IdDocumento),
  Version       INT           NOT NULL,
  Origen        VARCHAR(10)   NOT NULL,
  ArchivoNombre NVARCHAR(255) NULL,
  ArchivoRuta   NVARCHAR(500) NULL,
  DatosJson     NVARCHAR(MAX) NULL,
  Motivo        NVARCHAR(1000) NULL,     -- por qué se reemplazó
  ReemplazadaPor VARCHAR(80)  NOT NULL,
  FechaReemplazo DATETIME2(0) NOT NULL CONSTRAINT DF_DocumentoVersion_Fecha DEFAULT SYSDATETIME(),
  CONSTRAINT PK_DocumentoVersion PRIMARY KEY (IdDocumento, Version)
);
GO

-- Historial: creado, enviado, observado, corregido, retirado, firmado.
IF OBJECT_ID('gd.DocumentoEvento', 'U') IS NULL
CREATE TABLE gd.DocumentoEvento (
  IdEvento    BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_DocumentoEvento PRIMARY KEY,
  IdDocumento INT            NOT NULL CONSTRAINT FK_DocumentoEvento_Documento REFERENCES gd.Documento (IdDocumento),
  Accion      VARCHAR(20)    NOT NULL CONSTRAINT CK_DocumentoEvento_Accion
                             CHECK (Accion IN ('creado', 'enviado', 'observado', 'corregido', 'retirado', 'firmado')),
  Version     INT            NOT NULL,
  Usuario     NVARCHAR(150)  NOT NULL,
  Nota        NVARCHAR(1000) NULL,
  Ip          VARCHAR(45)    NULL,
  UserAgent   NVARCHAR(300)  NULL,
  Fecha       DATETIME2(0)   NOT NULL CONSTRAINT DF_DocumentoEvento_Fecha DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DocumentoEvento_Documento')
  CREATE INDEX IX_DocumentoEvento_Documento ON gd.DocumentoEvento (IdDocumento, Fecha);
GO

-- Firma electrónica del colaborador (una por documento firmado) y, en el croquis, el dibujo y las referencias.
IF OBJECT_ID('gd.DocumentoFirma', 'U') IS NULL
CREATE TABLE gd.DocumentoFirma (
  IdDocumento        INT            NOT NULL CONSTRAINT PK_DocumentoFirma PRIMARY KEY
                                    CONSTRAINT FK_DocumentoFirma_Documento REFERENCES gd.Documento (IdDocumento),
  Version            INT            NOT NULL,
  Dni                VARCHAR(15)    NOT NULL,
  FirmaPng           VARBINARY(MAX) NOT NULL,
  CroquisPng         VARBINARY(MAX) NULL,
  CroquisReferencias NVARCHAR(1000) NULL,
  AceptoLectura      BIT            NOT NULL,   -- "Leí el documento y estoy de acuerdo"
  Ip                 VARCHAR(45)    NULL,
  UserAgent          NVARCHAR(300)  NULL,
  FechaFirma         DATETIME2(0)   NOT NULL CONSTRAINT DF_DocumentoFirma_Fecha DEFAULT SYSDATETIME()
);
GO

/* ------------------------------------------------------- Documentos personales --- */
-- Lo que se pide siempre a todo colaborador (foto, CV, DNI). RR. HH. puede cambiarlo o quitarlo por colaborador.
IF OBJECT_ID('gd.PedidoBase', 'U') IS NULL
CREATE TABLE gd.PedidoBase (
  CodigoPedido VARCHAR(20)   NOT NULL CONSTRAINT PK_PedidoBase PRIMARY KEY,
  Nombre       NVARCHAR(120) NOT NULL,
  Formato      VARCHAR(10)   NOT NULL CONSTRAINT CK_PedidoBase_Formato CHECK (Formato IN ('pdf', 'imagen')),
  Orden        INT           NOT NULL CONSTRAINT DF_PedidoBase_Orden DEFAULT 0,
  Activo       BIT           NOT NULL CONSTRAINT DF_PedidoBase_Activo DEFAULT 1
);
GO

-- Pedido a un colaborador: los base (copiados de gd.PedidoBase) y los que RR. HH. pide después.
IF OBJECT_ID('gd.PedidoPersonal', 'U') IS NULL
CREATE TABLE gd.PedidoPersonal (
  IdPedido      INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PedidoPersonal PRIMARY KEY,
  Dni           VARCHAR(15)    NOT NULL CONSTRAINT FK_PedidoPersonal_Trabajador REFERENCES gd.Trabajador (Dni),
  CodigoPedido  VARCHAR(20)    NULL CONSTRAINT FK_PedidoPersonal_Base REFERENCES gd.PedidoBase (CodigoPedido),
  Nombre        NVARCHAR(120)  NOT NULL,
  Formato       VARCHAR(10)    NOT NULL CONSTRAINT CK_PedidoPersonal_Formato CHECK (Formato IN ('pdf', 'imagen')),
  Nota          NVARCHAR(500)  NULL,
  Cancelado     BIT            NOT NULL CONSTRAINT DF_PedidoPersonal_Cancelado DEFAULT 0,
  PedidoPor     VARCHAR(80)    NULL,
  FechaPedido   DATETIME2(0)   NOT NULL CONSTRAINT DF_PedidoPersonal_Fecha DEFAULT SYSDATETIME(),
  ModificadoPor VARCHAR(80)    NULL,
  FechaModificacion DATETIME2(0) NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PedidoPersonal_Dni')
  CREATE INDEX IX_PedidoPersonal_Dni ON gd.PedidoPersonal (Dni, Cancelado);
GO

-- Archivo que sube el colaborador para un pedido (si lo cambia, el anterior queda con Eliminado = 1).
IF OBJECT_ID('gd.ArchivoPersonal', 'U') IS NULL
CREATE TABLE gd.ArchivoPersonal (
  IdArchivo      INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ArchivoPersonal PRIMARY KEY,
  IdPedido       INT           NOT NULL CONSTRAINT FK_ArchivoPersonal_Pedido REFERENCES gd.PedidoPersonal (IdPedido),
  NombreOriginal NVARCHAR(255) NOT NULL,
  Ruta           NVARCHAR(500) NOT NULL,
  TipoMime       VARCHAR(100)  NULL,
  TamanoKB       INT           NULL,
  SubidoPor      VARCHAR(80)   NOT NULL,
  FechaSubida    DATETIME2(0)  NOT NULL CONSTRAINT DF_ArchivoPersonal_Fecha DEFAULT SYSDATETIME(),
  Eliminado      BIT           NOT NULL CONSTRAINT DF_ArchivoPersonal_Eliminado DEFAULT 0,
  EliminadoPor   VARCHAR(80)   NULL,
  FechaEliminado DATETIME2(0)  NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ArchivoPersonal_Pedido')
  CREATE INDEX IX_ArchivoPersonal_Pedido ON gd.ArchivoPersonal (IdPedido, Eliminado);
GO

/* ------------------------------------------------------------ Descansos médicos --- */
IF OBJECT_ID('gd.DescansoMedico', 'U') IS NULL
CREATE TABLE gd.DescansoMedico (
  IdDescanso       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_DescansoMedico PRIMARY KEY,
  Dni              VARCHAR(15)    NOT NULL CONSTRAINT FK_DescansoMedico_Trabajador REFERENCES gd.Trabajador (Dni),
  Tipo             VARCHAR(15)    NOT NULL CONSTRAINT CK_DescansoMedico_Tipo CHECK (Tipo IN ('enfermedad', 'accidente')),
  Inicio           DATE           NOT NULL,
  Fin              DATE           NOT NULL,
  CentroMedico     NVARCHAR(200)  NULL,
  Diagnostico      NVARCHAR(500)  NULL,
  Verificado       BIT            NOT NULL CONSTRAINT DF_DescansoMedico_Verificado DEFAULT 0,
  PlazoSustento    DATE           NULL,     -- hasta cuándo puede entregar los documentos
  ReconocidoInicio DATE           NULL,
  ReconocidoFin    DATE           NULL,
  Estado           VARCHAR(20)    NOT NULL CONSTRAINT CK_DescansoMedico_Estado
                                  CHECK (Estado IN ('aviso', 'pendiente_revision', 'observado', 'aprobado', 'rechazado')),
  CreadoPor        VARCHAR(80)    NOT NULL,
  FechaCreacion    DATETIME2(0)   NOT NULL CONSTRAINT DF_DescansoMedico_Creacion DEFAULT SYSDATETIME(),
  ModificadoPor    VARCHAR(80)    NULL,
  FechaModificacion DATETIME2(0)  NULL,
  CONSTRAINT CK_DescansoMedico_Fechas CHECK (Fin >= Inicio)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DescansoMedico_Dni')
  CREATE INDEX IX_DescansoMedico_Dni ON gd.DescansoMedico (Dni, Inicio);
GO

IF OBJECT_ID('gd.DescansoSustento', 'U') IS NULL
CREATE TABLE gd.DescansoSustento (
  IdSustento     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_DescansoSustento PRIMARY KEY,
  IdDescanso     INT           NOT NULL CONSTRAINT FK_DescansoSustento_Descanso REFERENCES gd.DescansoMedico (IdDescanso),
  Tipo           VARCHAR(15)   NOT NULL CONSTRAINT CK_DescansoSustento_Tipo CHECK (Tipo IN ('certificado', 'constancia')),
  NombreOriginal NVARCHAR(255) NOT NULL,
  Ruta           NVARCHAR(500) NOT NULL,
  SubidoPor      VARCHAR(80)   NOT NULL,
  FechaSubida    DATETIME2(0)  NOT NULL CONSTRAINT DF_DescansoSustento_Fecha DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID('gd.DescansoEvento', 'U') IS NULL
CREATE TABLE gd.DescansoEvento (
  IdEvento   BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_DescansoEvento PRIMARY KEY,
  IdDescanso INT            NOT NULL CONSTRAINT FK_DescansoEvento_Descanso REFERENCES gd.DescansoMedico (IdDescanso),
  Accion     VARCHAR(20)    NOT NULL CONSTRAINT CK_DescansoEvento_Accion
                            CHECK (Accion IN ('aviso', 'sustento', 'verificado', 'observado', 'aprobado', 'rechazado')),
  Usuario    NVARCHAR(150)  NOT NULL,
  Nota       NVARCHAR(1000) NULL,
  Fecha      DATETIME2(0)   NOT NULL CONSTRAINT DF_DescansoEvento_Fecha DEFAULT SYSDATETIME()
);
GO

/* ------------------------------------------------- Incidencias y memorándums --- */
IF OBJECT_ID('gd.Incidencia', 'U') IS NULL
CREATE TABLE gd.Incidencia (
  IdIncidencia  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Incidencia PRIMARY KEY,
  Dni           VARCHAR(15)    NOT NULL CONSTRAINT FK_Incidencia_Trabajador REFERENCES gd.Trabajador (Dni),
  Fecha         DATE           NOT NULL,
  Asunto        NVARCHAR(200)  NOT NULL,
  Descripcion   NVARCHAR(MAX)  NOT NULL,
  ReportadoPor  NVARCHAR(150)  NOT NULL,
  Estado        VARCHAR(20)    NOT NULL CONSTRAINT CK_Incidencia_Estado
                               CHECK (Estado IN ('registrada', 'en_investigacion', 'cerrada', 'memo_emitido', 'memo_firmado')),
  CreadoPor     VARCHAR(80)    NOT NULL,
  FechaCreacion DATETIME2(0)   NOT NULL CONSTRAINT DF_Incidencia_Creacion DEFAULT SYSDATETIME(),
  ModificadoPor VARCHAR(80)    NULL,
  FechaModificacion DATETIME2(0) NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Incidencia_Dni')
  CREATE INDEX IX_Incidencia_Dni ON gd.Incidencia (Dni, Fecha);
GO

IF OBJECT_ID('gd.IncidenciaEvidencia', 'U') IS NULL
CREATE TABLE gd.IncidenciaEvidencia (
  IdEvidencia    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_IncidenciaEvidencia PRIMARY KEY,
  IdIncidencia   INT           NOT NULL CONSTRAINT FK_IncidenciaEvidencia_Incidencia REFERENCES gd.Incidencia (IdIncidencia),
  NombreOriginal NVARCHAR(255) NOT NULL,
  Ruta           NVARCHAR(500) NOT NULL,
  SubidoPor      VARCHAR(80)   NOT NULL,
  FechaSubida    DATETIME2(0)  NOT NULL CONSTRAINT DF_IncidenciaEvidencia_Fecha DEFAULT SYSDATETIME()
);
GO

-- Registro, explicación del trabajador, actuaciones, conclusión, cierre, memo, recepción y firma.
IF OBJECT_ID('gd.IncidenciaActuacion', 'U') IS NULL
CREATE TABLE gd.IncidenciaActuacion (
  IdActuacion  BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_IncidenciaActuacion PRIMARY KEY,
  IdIncidencia INT           NOT NULL CONSTRAINT FK_IncidenciaActuacion_Incidencia REFERENCES gd.Incidencia (IdIncidencia),
  Tipo         VARCHAR(20)   NOT NULL CONSTRAINT CK_IncidenciaActuacion_Tipo
                             CHECK (Tipo IN ('registro', 'explicacion', 'actuacion', 'conclusion', 'cierre', 'memo', 'recepcion', 'firma')),
  Usuario      NVARCHAR(150) NOT NULL,
  Texto        NVARCHAR(MAX) NULL,
  Fecha        DATETIME2(0)  NOT NULL CONSTRAINT DF_IncidenciaActuacion_Fecha DEFAULT SYSDATETIME()
);
GO

-- Carta de imputación (memorándum) emitida para una incidencia, con la firma de recepción del colaborador.
IF OBJECT_ID('gd.Memorandum', 'U') IS NULL
CREATE TABLE gd.Memorandum (
  IdIncidencia   INT            NOT NULL CONSTRAINT PK_Memorandum PRIMARY KEY
                                CONSTRAINT FK_Memorandum_Incidencia REFERENCES gd.Incidencia (IdIncidencia),
  Modelo         VARCHAR(40)    NOT NULL,   -- uno de los 21 modelos (tardanza, falta_injustificada, ...)
  Texto          NVARCHAR(MAX)  NOT NULL,
  PlazoDias      INT            NOT NULL,
  EmitidoPor     VARCHAR(80)    NOT NULL,
  FechaEmision   DATETIME2(0)   NOT NULL CONSTRAINT DF_Memorandum_Emision DEFAULT SYSDATETIME(),
  FechaRecepcion DATETIME2(0)   NULL,
  FirmaPng       VARBINARY(MAX) NULL,
  FechaFirma     DATETIME2(0)   NULL,
  RutaPdf        NVARCHAR(500)  NULL
);
GO

/* -------------------------------------------------------------------- Planilla --- */
-- Copia de las boletas que calcula el ERP (rpt_BolePagoPlame, la misma fuente que BoletaRRHH).
-- La plataforma no recalcula la planilla: solo muestra lo que devuelve el ERP para cada periodo.
IF OBJECT_ID('gd.PlanillaPeriodo', 'U') IS NULL
CREATE TABLE gd.PlanillaPeriodo (
  IdPeriodoERP     INT           NOT NULL CONSTRAINT PK_PlanillaPeriodo PRIMARY KEY, -- MA002101.id_periodo
  Empresa          CHAR(3)       NOT NULL,
  IdRemuneracion   INT           NOT NULL,   -- MA002100: 1 mensual empleados, 3 semanal obreros, 4/9 vacaciones, 5/10 gratificación, 6 CTS...
  TipoRemuneracion NVARCHAR(60)  NULL,
  AnoMes           CHAR(6)       NOT NULL,
  Correlativo      CHAR(2)       NOT NULL,   -- número de semana, quincena o mes dentro del año
  FechaInicio      DATE          NULL,
  FechaFin         DATE          NULL,
  Trabajadores     INT           NOT NULL CONSTRAINT DF_PlanillaPeriodo_Trab DEFAULT 0,
  Lineas           INT           NOT NULL CONSTRAINT DF_PlanillaPeriodo_Lineas DEFAULT 0,
  Publicado        BIT           NOT NULL CONSTRAINT DF_PlanillaPeriodo_Publicado DEFAULT 0, -- el trabajador solo ve periodos publicados
  PublicadoPor     VARCHAR(80)   NULL,
  FechaPublicacion DATETIME2(0)  NULL,
  CargadoPor       VARCHAR(128)  NOT NULL,
  FechaCarga       DATETIME2(0)  NOT NULL,
  IdEjecucion      INT           NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('gd.PlanillaPeriodo') AND name = 'UX_PlanillaPeriodo_Codigo')
  CREATE UNIQUE INDEX UX_PlanillaPeriodo_Codigo ON gd.PlanillaPeriodo (Empresa, IdRemuneracion, AnoMes, Correlativo);
GO

-- Cabecera de la boleta de cada trabajador en el periodo (datos tal como estaban en ese periodo).
IF OBJECT_ID('gd.PlanillaTrabajador', 'U') IS NULL
CREATE TABLE gd.PlanillaTrabajador (
  IdPeriodoERP        INT           NOT NULL CONSTRAINT FK_PlanillaTrabajador_Periodo REFERENCES gd.PlanillaPeriodo (IdPeriodoERP),
  Dni                 VARCHAR(15)   NOT NULL,  -- sin FK: la boleta se conserva aunque el trabajador no esté en la copia local
  IdTrabajadorERP     INT           NOT NULL,
  Trabajador          NVARCHAR(300) NOT NULL,
  Cargo               NVARCHAR(150) NULL,
  TipoTrabajador      NVARCHAR(100) NULL,
  RegimenPensionario  NVARCHAR(100) NULL,
  Cuspp               VARCHAR(30)   NULL,
  CentroCosto         NVARCHAR(150) NULL,
  FechaIngreso        DATE          NULL,
  FechaCese           DATE          NULL,
  SueldoBasico        DECIMAL(18,2) NULL,
  SueldoBasicoFamiliar DECIMAL(18,2) NULL,
  DiasLaborados       INT           NULL,
  HorasLaboradas      DECIMAL(8,2)  NULL,
  DiasFalta           INT           NULL,
  DiasDescansoMedico  INT           NULL,
  HorasSobretiempo    DECIMAL(8,2)  NULL,
  TotalIngresos       DECIMAL(18,2) NOT NULL,
  TotalDescuentos     DECIMAL(18,2) NOT NULL,
  TotalAportesTrabajador DECIMAL(18,2) NOT NULL,
  TotalAportesEmpleador  DECIMAL(18,2) NOT NULL,
  CONSTRAINT PK_PlanillaTrabajador PRIMARY KEY (IdPeriodoERP, Dni)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('gd.PlanillaTrabajador') AND name = 'IX_PlanillaTrabajador_Dni')
  CREATE INDEX IX_PlanillaTrabajador_Dni ON gd.PlanillaTrabajador (Dni, IdPeriodoERP);
GO

-- Líneas de la boleta: ingresos, descuentos, aportes del trabajador y del empleador (columnas del ERP sin reinterpretar).
IF OBJECT_ID('gd.PlanillaDetalle', 'U') IS NULL
CREATE TABLE gd.PlanillaDetalle (
  IdDetalle      BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PlanillaDetalle PRIMARY KEY,
  IdPeriodoERP   INT           NOT NULL,
  Dni            VARCHAR(15)   NOT NULL,
  Seccion        VARCHAR(40)   NOT NULL,   -- '01 Ingresos', '02 Descuentos', '03 Aportes del Trabajador', '04 Aportes del Empleador'
  TipoLinea      VARCHAR(20)   NULL,       -- columna Tipo del ERP
  CodigoConcepto VARCHAR(20)   NULL,
  Concepto       NVARCHAR(150) NULL,
  Ingresos       DECIMAL(18,2) NULL,
  Descuentos     DECIMAL(18,2) NULL,
  Neto           DECIMAL(18,2) NULL,
  Horas          DECIMAL(8,2)  NULL,
  DetalleHoras   NVARCHAR(150) NULL,
  CONSTRAINT FK_PlanillaDetalle_Trabajador FOREIGN KEY (IdPeriodoERP, Dni) REFERENCES gd.PlanillaTrabajador (IdPeriodoERP, Dni)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('gd.PlanillaDetalle') AND name = 'IX_PlanillaDetalle_Boleta')
  CREATE INDEX IX_PlanillaDetalle_Boleta ON gd.PlanillaDetalle (IdPeriodoERP, Dni) INCLUDE (Seccion, CodigoConcepto);
GO

/* ------------------------------------------------------ Registro de sincronizaciones --- */
IF OBJECT_ID('gd.SincronizacionEjecucion', 'U') IS NULL
CREATE TABLE gd.SincronizacionEjecucion (
  IdEjecucion  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SincronizacionEjecucion PRIMARY KEY,
  Proceso      VARCHAR(40)    NOT NULL,  -- trabajadores, planilla
  Parametros   NVARCHAR(200)  NULL,
  Inicio       DATETIME2(0)   NOT NULL CONSTRAINT DF_SincronizacionEjecucion_Inicio DEFAULT SYSDATETIME(),
  Fin          DATETIME2(0)   NULL,
  Estado       VARCHAR(15)    NOT NULL CONSTRAINT CK_SincronizacionEjecucion_Estado
                              CHECK (Estado IN ('en_curso', 'exitosa', 'fallida', 'omitida')),
  Leidos       INT            NULL,
  Rechazados   INT            NULL,
  Duplicados   INT            NULL,
  Insertados   INT            NULL,
  Actualizados INT            NULL,
  SinCambios   INT            NULL,
  Ausentes     INT            NULL,      -- están en la copia local pero no llegaron del ERP (no se dan de baja)
  Mensaje      NVARCHAR(2000) NULL,
  EjecutadoPor VARCHAR(128)   NOT NULL CONSTRAINT DF_SincronizacionEjecucion_Usuario DEFAULT SUSER_SNAME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('gd.SincronizacionEjecucion') AND name = 'IX_SincronizacionEjecucion_Proceso')
  CREATE INDEX IX_SincronizacionEjecucion_Proceso ON gd.SincronizacionEjecucion (Proceso, Inicio);
GO

/* ------------------------------------------------------- Notificaciones y auditoría --- */
IF OBJECT_ID('gd.Notificacion', 'U') IS NULL
CREATE TABLE gd.Notificacion (
  IdNotificacion BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Notificacion PRIMARY KEY,
  UserLogon      VARCHAR(80)    NOT NULL,
  Titulo         NVARCHAR(200)  NOT NULL,
  Mensaje        NVARCHAR(1000) NULL,
  Url            NVARCHAR(300)  NULL,
  Leida          BIT            NOT NULL CONSTRAINT DF_Notificacion_Leida DEFAULT 0,
  FechaCreacion  DATETIME2(0)   NOT NULL CONSTRAINT DF_Notificacion_Fecha DEFAULT SYSDATETIME(),
  FechaLeida     DATETIME2(0)   NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Notificacion_Usuario')
  CREATE INDEX IX_Notificacion_Usuario ON gd.Notificacion (UserLogon, Leida, FechaCreacion);
GO

IF OBJECT_ID('gd.Auditoria', 'U') IS NULL
CREATE TABLE gd.Auditoria (
  IdAuditoria BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Auditoria PRIMARY KEY,
  Usuario     VARCHAR(80)    NULL,
  Accion      VARCHAR(60)    NOT NULL,   -- login, ver_documento, descargar_pdf, subir_archivo, ...
  Entidad     VARCHAR(60)    NULL,
  EntidadId   VARCHAR(40)    NULL,
  Detalle     NVARCHAR(MAX)  NULL,
  Ip          VARCHAR(45)    NULL,
  UserAgent   NVARCHAR(300)  NULL,
  Fecha       DATETIME2(0)   NOT NULL CONSTRAINT DF_Auditoria_Fecha DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Auditoria_Fecha')
  CREATE INDEX IX_Auditoria_Fecha ON gd.Auditoria (Fecha) INCLUDE (Usuario, Accion, Entidad);
GO

PRINT 'GesdocumentRRHH: estructura lista.';
GO
