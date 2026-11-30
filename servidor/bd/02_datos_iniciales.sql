/* =====================================================================================
   Gesdocument RR. HH. — catálogos iniciales. Se puede ejecutar varias veces (solo agrega lo que falta).
   Los valores de configuración quedan vacíos: los datos reales de la empresa se completan en el servidor,
   no en este archivo (que va a GitHub).
   ===================================================================================== */
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;   -- obligatorio: índices filtrados y procedimientos que los usan (sqlcmd lo trae apagado)
USE GesdocumentRRHH;
GO

MERGE gd.Rol AS d
USING (VALUES
  ('administrador', N'Administrador', N'Todo el sistema, usuarios y configuración'),
  ('rrhh',          N'Gestión Humana', N'Expedientes, documentos, descansos médicos e incidencias'),
  ('seguridad',     N'Seguridad',      N'Control de salidas'),
  ('trabajador',    N'Colaborador',    N'Su propio expediente: firma, observa y sube sus documentos')
) AS o (CodigoRol, Nombre, Descripcion)
ON d.CodigoRol = o.CodigoRol
WHEN NOT MATCHED THEN INSERT (CodigoRol, Nombre, Descripcion) VALUES (o.CodigoRol, o.Nombre, o.Descripcion);
GO

MERGE gd.TipoDocumento AS d
USING (VALUES
  ('induccion',        N'Inducción al personal nuevo',             'ingreso',      1, 1, 1),
  ('confidencialidad', N'Acuerdo de confidencialidad',             'ingreso',      1, 1, 2),
  ('etica',            N'Código de Ética',                         'ingreso',      1, 1, 3),
  ('celulares',        N'Política de uso de celulares',            'ingreso',      1, 1, 4),
  ('vestimenta',       N'Política de vestimenta y aseo',           'ingreso',      1, 1, 5),
  ('antecedentes',     N'DJ de no tener antecedentes policiales',  'ingreso',      1, 1, 6),
  ('croquis',          N'Croquis de domicilio',                    'ingreso',      1, 1, 7),
  ('contrato',         N'Contrato de trabajo',                     'contratacion', 1, 0, 8),
  ('adenda',           N'Adenda al contrato de trabajo',           'contratacion', 0, 0, 9),
  ('reglamento',       N'Cargo de Reglamento Interno',             'normas',       1, 0, 10),
  ('domicilio',        N'Declaración jurada de domicilio',         'personales',   1, 0, 11),
  ('constancia',       N'Constancia de trabajo',                   'constancias',  0, 0, 12)
) AS o (CodigoTipo, Nombre, Categoria, EsRequerido, EsIngreso, Orden)
ON d.CodigoTipo = o.CodigoTipo
WHEN NOT MATCHED THEN INSERT (CodigoTipo, Nombre, Categoria, EsRequerido, EsIngreso, Orden)
  VALUES (o.CodigoTipo, o.Nombre, o.Categoria, o.EsRequerido, o.EsIngreso, o.Orden);
GO

MERGE gd.PedidoBase AS d
USING (VALUES
  ('foto', N'Foto tamaño carné', 'imagen', 1),
  ('cv',   N'Currículum vitae',  'pdf',    2),
  ('dni',  N'DNI (ambas caras)', 'imagen', 3)
) AS o (CodigoPedido, Nombre, Formato, Orden)
ON d.CodigoPedido = o.CodigoPedido
WHEN NOT MATCHED THEN INSERT (CodigoPedido, Nombre, Formato, Orden) VALUES (o.CodigoPedido, o.Nombre, o.Formato, o.Orden);
GO

-- Claves de configuración (vacías). Completar con UPDATE gd.Configuracion SET Valor = N'...' WHERE Clave = '...';
MERGE gd.Configuracion AS d
USING (VALUES
  ('empresa.razon_social',            N'Razón social para los documentos'),
  ('empresa.ruc',                     N'RUC'),
  ('empresa.domicilio',               N'Domicilio fiscal que aparece en contratos y adendas'),
  ('empresa.partida',                 N'Partida o ficha registral'),
  ('empresa.pie_documentos',          N'Dirección y correo al pie de los documentos de ingreso'),
  ('representante.gerente_general',   N'Nombre del Gerente General (firma las constancias)'),
  ('representante.gerente_general_dni', N'DNI del Gerente General'),
  ('representante.gerente_admin',     N'Nombre del Gerente Administrativo (firma contratos)'),
  ('representante.gerente_admin_dni', N'DNI del Gerente Administrativo'),
  ('firma.gerente_general_ruta',      N'Ruta de la imagen de la firma del Gerente General'),
  ('archivos.carpeta_base',           N'Carpeta del servidor donde se guardan los archivos (PDF, fotos, CV, DNI, sustentos)'),
  ('soporte.whatsapp_sistemas',       N'Número de WhatsApp de Sistemas para "¿Olvidaste tu contraseña?"')
) AS o (Clave, Descripcion)
ON d.Clave = o.Clave
WHEN NOT MATCHED THEN INSERT (Clave, Descripcion) VALUES (o.Clave, o.Descripcion);
GO

-- Conexión al ERP (no son secretos: nombre del linked server ya existente en este servidor, base y empresa).
MERGE gd.Configuracion AS d
USING (VALUES
  ('erp.linked_server', N'10.10.1.3,8670', N'Linked server de este servidor que llega al ERP vigente (SQL 2022)'),
  ('erp.base',          N'dbGP_2024_GP',   N'Base del ERP'),
  ('erp.empresa',       N'003',            N'Código de empresa en el ERP (emp_codigo)'),
  ('erp.minimo_trabajadores', N'50',       N'Si el ERP devuelve menos trabajadores, la sincronización no publica nada (protección ante lecturas vacías o parciales)'),
  ('erp.solo_activos',  N'1',              N'1: solo se agregan trabajadores activos (los que ya están se siguen actualizando y quedan inactivos si cesan). 0: también cesados')
) AS o (Clave, Valor, Descripcion)
ON d.Clave = o.Clave
WHEN NOT MATCHED THEN INSERT (Clave, Valor, Descripcion) VALUES (o.Clave, o.Valor, o.Descripcion);
GO

PRINT 'GesdocumentRRHH: catálogos listos.';
GO
