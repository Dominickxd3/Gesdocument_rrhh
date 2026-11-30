/* =====================================================================================
   Crea o actualiza una cuenta propia de la plataforma (usuario + contraseña), sin pasar por el ERP.
   Se ejecuta desde la carpeta del proyecto:
     node servidor\scripts\crear-cuenta.cjs
   Pide el usuario, el nombre, el rol y la contraseña (no se muestra al escribir).
   La contraseña NUNCA se guarda ni se muestra: en la base queda solo su cifrado (scrypt con sal),
   igual que lo verifica el servidor (servidor/src/modulos/sesion/infraestructura/claves-locales.ts).
   Usa la conexión de servidor/.env (no se sube a git).
   ===================================================================================== */
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { randomBytes, scryptSync } = require('node:crypto');
const sql = require(path.join(__dirname, '..', 'node_modules', 'mssql'));

const ROLES = ['administrador', 'rrhh', 'seguridad', 'trabajador'];

/** Lee servidor/.env (clave=valor). */
function leerEnv() {
  const archivo = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(archivo)) throw new Error('No existe servidor/.env');
  const env = {};
  for (const linea of fs.readFileSync(archivo, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(linea);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

/** Pregunta en la terminal; con `oculto`, no muestra lo que se escribe. */
function preguntar(texto, oculto = false) {
  return new Promise((listo) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (oculto) {
      rl._writeToOutput = (s) => {
        if (s.includes(texto)) rl.output.write(texto);
        else if (s === '\r\n' || s === '\n') rl.output.write(s);
      };
    }
    rl.question(texto, (r) => {
      rl.close();
      if (oculto) process.stdout.write('\n');
      listo(r);
    });
  });
}

/** Mismo formato que protegerClave del servidor: scrypt$sal$hash. */
function protegerClave(clave) {
  const sal = randomBytes(16).toString('hex');
  return `scrypt$${sal}$${scryptSync(clave, sal, 64).toString('hex')}`;
}

async function principal() {
  const usuario = (await preguntar('Usuario (ej.: admin): ')).trim();
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(usuario)) throw new Error('Usuario no válido (3 a 40 letras, números, punto, guion).');
  const nombre = (await preguntar('Nombre que se mostrará (ej.: Administrador): ')).trim() || usuario;
  const rol = (await preguntar(`Rol (${ROLES.join(', ')}): `)).trim().toLowerCase();
  if (!ROLES.includes(rol)) throw new Error('Rol no válido.');
  const clave = await preguntar('Contraseña (no se muestra): ', true);
  if (clave.length < 8 || clave.length > 50) throw new Error('La contraseña debe tener entre 8 y 50 caracteres.');
  if (clave !== (await preguntar('Repite la contraseña: ', true))) throw new Error('Las contraseñas no coinciden.');

  const env = leerEnv();
  const pool = await new sql.ConnectionPool({
    server: env.BD_SERVIDOR,
    port: Number(env.BD_PUERTO || 1433),
    database: env.BD_NOMBRE || 'GesdocumentRRHH',
    user: env.BD_USUARIO,
    password: env.BD_CLAVE,
    options: { encrypt: false, trustServerCertificate: true },
  }).connect();
  try {
    await pool
      .request()
      .input('usuario', sql.VarChar(80), usuario)
      .input('nombre', sql.NVarChar(150), nombre)
      .input('rol', sql.VarChar(20), rol)
      .input('hash', sql.VarChar(256), protegerClave(clave))
      .query(`
        SET XACT_ABORT ON; BEGIN TRANSACTION;
        IF EXISTS (SELECT 1 FROM gd.Usuario WHERE UserLogon = @usuario)
          UPDATE gd.Usuario SET NombreCompleto = @nombre, CodigoRol = @rol, Activo = 1,
                 PuedeVerTodo = CASE WHEN @rol IN ('administrador', 'rrhh') THEN 1 ELSE 0 END,
                 ModificadoPor = 'crear-cuenta', FechaModificacion = SYSDATETIME()
          WHERE UserLogon = @usuario;
        ELSE
          INSERT INTO gd.Usuario (UserLogon, NombreCompleto, CodigoRol, PuedeVerTodo, CreadoPor)
          VALUES (@usuario, @nombre, @rol, CASE WHEN @rol IN ('administrador', 'rrhh') THEN 1 ELSE 0 END, 'crear-cuenta');
        IF EXISTS (SELECT 1 FROM gd.UsuarioCredencialLocal WHERE UserLogon = @usuario)
          UPDATE gd.UsuarioCredencialLocal SET ClaveHash = @hash WHERE UserLogon = @usuario;
        ELSE
          INSERT INTO gd.UsuarioCredencialLocal (UserLogon, ClaveHash) VALUES (@usuario, @hash);
        COMMIT;`);
    console.log(`Listo: la cuenta «${usuario}» (${rol}) quedó activa con su contraseña.`);
  } finally {
    await pool.close();
  }
}

principal().catch((e) => {
  console.error('No se creó la cuenta:', e.message);
  process.exit(1);
});
