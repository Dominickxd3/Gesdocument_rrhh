import { verificarClave } from './claves-locales';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import * as sql from 'mssql';
import { ServicioBaseDatos } from '../../base-datos/base-datos.service';
import type { FilaUsuario, RepositorioSesion, ResultadoErp, VinculoGoogle } from '../dominio/sesion';

/**
 * Sesión en SQL Server. La validación la hace gd.sp_ValidarLoginErp (script 11), que solo LEE el ERP;
 * el rol sale de gd.Usuario. Lo único que se escribe es gd.Usuario.UltimoAcceso.
 */
@Injectable()
export class RepositorioSesionSql implements RepositorioSesion {
  constructor(private readonly bd: ServicioBaseDatos) {}

  async validarLocal(usuario: string, clave: string): Promise<boolean | null> {
    const {recordset}=await (await this.bd.consulta()).input('usuario',sql.VarChar(80),usuario)
      .query<{ClaveHash:string}>(`IF OBJECT_ID('gd.UsuarioCredencialLocal','U') IS NOT NULL
        SELECT ClaveHash FROM gd.UsuarioCredencialLocal WHERE UserLogon=@usuario;`);
    if(!recordset?.[0]) return null;
    return verificarClave(clave,recordset[0].ClaveHash);
  }

  async validarEnErp(usuario: string, clave: string): Promise<ResultadoErp> {
    const consulta = await this.bd.consulta();
    const { recordset: existe } = await consulta.query<{ id: number | null }>(`SELECT OBJECT_ID('gd.sp_ValidarLoginErp') AS id;`);
    if (!existe[0]?.id) {
      throw new ServiceUnavailableException('Falta instalar en la base la validación con el ERP (script 11_login_erp.sql).');
    }
    const { recordset } = await (await this.bd.consulta())
      .input('UserLogon', sql.VarChar(80), usuario)
      .input('Clave', sql.VarChar(50), clave)
      .execute<{ Valido: boolean | number; NombreCompleto: string | null; Correo: string | null }>('gd.sp_ValidarLoginErp');
    const fila = recordset[0];
    return {
      valido: !!fila && Number(fila.Valido) === 1,
      nombre: fila?.NombreCompleto?.trim() || null,
      correo: fila?.Correo?.trim() || null,
    };
  }

  async buscarUsuario(usuario: string): Promise<FilaUsuario | null> {
    const { recordset } = await (await this.bd.consulta()).input('usuario', sql.VarChar(80), usuario).query<FilaUsuario>(`
      SELECT u.UserLogon, u.Dni, u.NombreCompleto, u.Correo, u.CodigoRol, u.Activo,
             LTRIM(RTRIM(CONCAT(t.Nombres, ' ', t.ApellidoPaterno, ' ', t.ApellidoMaterno))) AS NombresTrabajador,
             t.Cargo AS CargoTrabajador, t.Correo AS CorreoTrabajador, t.Sede AS SedeTrabajador
      FROM gd.Usuario u
      LEFT JOIN gd.Trabajador t ON t.Dni = u.Dni
      WHERE u.UserLogon = @usuario;`);
    return recordset[0] ?? null;
  }

  async usuarioPorGoogle(sub: string, correo: string): Promise<VinculoGoogle> {
    const consulta = await this.bd.consulta();
    const { recordset: col } = await consulta.query<{ largo: number | null }>(`SELECT COL_LENGTH('gd.Usuario', 'GoogleSub') AS largo;`);
    if (!col[0]?.largo) throw new ServiceUnavailableException('Falta preparar la base para el ingreso con Google (script 19_cuenta_google.sql).');
    // Orden: 1) cuenta de Google ya vinculada; 2) usuario con ese correo; 3) ficha de un trabajador activo con ese correo
    // (por su DNI se une al usuario que ya tenga, p. ej. el del ERP, o se crea uno con rol «trabajador»).
    // Si el correo o el DNI se repiten, no se adivina: se rechaza para que RR. HH. lo corrija.
    const { recordset } = await (await this.bd.consulta())
      .input('sub', sql.VarChar(64), sub)
      .input('correo', sql.NVarChar(150), correo)
      .query<{ UserLogon: string | null; Motivo: string | null }>(`
        SET XACT_ABORT ON; BEGIN TRANSACTION;
        DECLARE @logon varchar(80) = NULL, @motivo varchar(30) = NULL, @dni varchar(15) = NULL, @n int;
        SELECT @logon = UserLogon FROM gd.Usuario WITH (UPDLOCK, HOLDLOCK) WHERE GoogleSub = @sub;
        IF @logon IS NULL
        BEGIN
          SELECT @n = COUNT(*) FROM gd.Usuario WITH (UPDLOCK, HOLDLOCK)
          WHERE LOWER(LTRIM(RTRIM(CorreoGoogle))) = @correo OR LOWER(LTRIM(RTRIM(Correo))) = @correo;
          IF @n > 1 SET @motivo = 'correo_repetido';
          ELSE IF @n = 1 SELECT @logon = UserLogon FROM gd.Usuario
            WHERE LOWER(LTRIM(RTRIM(CorreoGoogle))) = @correo OR LOWER(LTRIM(RTRIM(Correo))) = @correo;
        END
        IF @logon IS NULL AND @motivo IS NULL
        BEGIN
          SELECT @n = COUNT(*) FROM gd.vw_TrabajadoresActivos a JOIN gd.Trabajador t ON t.Dni = a.Dni WHERE LOWER(LTRIM(RTRIM(t.Correo))) = @correo;
          IF @n > 1 SET @motivo = 'correo_repetido';
          ELSE IF @n = 0 SET @motivo = 'no_registrado';
          ELSE
          BEGIN
            SELECT @dni = t.Dni FROM gd.vw_TrabajadoresActivos a JOIN gd.Trabajador t ON t.Dni = a.Dni WHERE LOWER(LTRIM(RTRIM(t.Correo))) = @correo;
            SELECT @n = COUNT(*) FROM gd.Usuario WITH (UPDLOCK, HOLDLOCK) WHERE Dni = @dni;
            IF @n > 1 SET @motivo = 'dni_repetido';
            ELSE IF @n = 1 SELECT @logon = UserLogon FROM gd.Usuario WHERE Dni = @dni;
            ELSE
            BEGIN
              SET @logon = CASE WHEN EXISTS (SELECT 1 FROM gd.Usuario WHERE UserLogon = LEFT(@correo, 80)) THEN 'G' + @dni ELSE LEFT(@correo, 80) END;
              INSERT INTO gd.Usuario (UserLogon, Dni, Correo, CodigoRol, PuedeVerTodo, CreadoPor) VALUES (@logon, @dni, @correo, 'trabajador', 0, 'google');
            END
          END
        END
        -- Una cuenta de la plataforma tiene una sola cuenta de Google vinculada.
        IF @logon IS NOT NULL AND EXISTS (SELECT 1 FROM gd.Usuario WHERE UserLogon = @logon AND GoogleSub IS NOT NULL AND GoogleSub <> @sub)
        BEGIN SET @motivo = 'otra_google'; SET @logon = NULL; END
        IF @logon IS NOT NULL
          UPDATE gd.Usuario SET GoogleSub = @sub, CorreoGoogle = @correo WHERE UserLogon = @logon AND GoogleSub IS NULL;
        COMMIT;
        SELECT @logon AS UserLogon, @motivo AS Motivo;`);
    const r = recordset[0];
    if (!r?.UserLogon) return { fila: null, motivo: (r?.Motivo as VinculoGoogle['motivo']) ?? 'no_registrado' };
    return { fila: await this.buscarUsuario(r.UserLogon), motivo: null };
  }

  async registrarAcceso(usuario: string): Promise<void> {
    await (await this.bd.consulta())
      .input('usuario', sql.VarChar(80), usuario)
      .query(`UPDATE gd.Usuario SET UltimoAcceso = SYSDATETIME() WHERE UserLogon = @usuario;`);
  }
}
