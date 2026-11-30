/* =====================================================================================
   16 · Documentos firmados que RR. HH. anula.

   Agrega el estado 'anulado' a gd.DocumentoPlataforma. Un documento anulado no se borra:
   conserva su firma y su historial (con el motivo), y el requisito vuelve a faltar en el expediente.
   Ejecutar completo en SSMS (F5, sin seleccionar nada) sobre 10.10.1.6. Se puede repetir sin problema.
   ===================================================================================== */
USE GesdocumentRRHH;
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_DocumentoPlataforma_Estado' AND definition NOT LIKE '%anulado%')
  ALTER TABLE gd.DocumentoPlataforma DROP CONSTRAINT CK_DocumentoPlataforma_Estado;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_DocumentoPlataforma_Estado')
  ALTER TABLE gd.DocumentoPlataforma ADD CONSTRAINT CK_DocumentoPlataforma_Estado
    CHECK (Estado IN ('preparacion', 'pendiente_firma', 'observado', 'firmado', 'anulado'));
GO
SELECT definition AS estados_permitidos FROM sys.check_constraints WHERE name = 'CK_DocumentoPlataforma_Estado';
GO
