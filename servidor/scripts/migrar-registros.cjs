// Ejecutar desde cualquier carpeta: node servidor/scripts/migrar-registros.cjs
// Solo aplica la migracion 21; no ejecuta importaciones de otros sistemas.
const fs = require('node:fs');
const path = require('node:path');
const sql = require('mssql');
const env = require('dotenv').parse(fs.readFileSync(path.join(__dirname, '..', '.env')));
async function migrar() {
  if (env.BD_NOMBRE !== 'GesdocumentRRHH') throw new Error('BD_NOMBRE debe ser GesdocumentRRHH.');
  const pool = new sql.ConnectionPool({
    server: env.BD_SERVIDOR, port: Number(env.BD_PUERTO || 1433), database: env.BD_NOMBRE,
    user: env.BD_USUARIO, password: env.BD_CLAVE,
    options: { encrypt: false, trustServerCertificate: true }, requestTimeout: 120000,
  });
  try {
    await pool.connect();
    const script = fs.readFileSync(path.join(__dirname, '..', 'bd', '21_registros_plataforma.sql'), 'utf8');
    for (const lote of script.split(/^\s*GO\s*\r?$/mi).filter(s => s.trim())) {
      const resultado = await pool.request().batch(lote);
      for (const filas of resultado.recordsets || []) if (filas.length) console.table(filas);
    }
    console.log('Migracion 21 completada. Tablas originales conservadas.');
  } finally { await pool.close(); }
}
migrar().catch(error => { console.error('No se completo la migracion:', error.message); process.exitCode = 1; });
