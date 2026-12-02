import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as sql from 'mssql';
import { ServicioBaseDatos } from '../../base-datos/base-datos.service';
import { ServicioTiempoReal } from '../../tiempo-real/tiempo-real.module';
import { DOMICILIO, TEXTO_SIMPLE, limpiarTexto, validarCaracteres } from '../../base-datos/formato';

/** Ficha que recibe la aplicación (mismos nombres que el tipo Trabajador del cliente). */
export interface TrabajadorApi {
  dni: string;
  idExpediente: string;
  nombre: string; // "APELLIDOS, NOMBRES", como en el ERP
  area: string;
  cargo: string;
  tipoTrabajador: string | null;
  regimenPensionario: string | null;
  correo: string;
  telefono: string;
  sede: string;
  fechaIngreso: string; // AAAA-MM-DD
  jefe: string; // nombre del jefe ("APELLIDOS, NOMBRES") si está registrado
  jefeDni: string;
  historialJefes: { jefe: string; desde: string }[];
  domicilio: string;
  /** Rol en la plataforma (gd.Usuario por DNI); sin usuario todavía: trabajador. */
  rol: string;
  contrato: { modalidad: string; fecha: string; cargo: string; remuneracion: number | null; clausulaRemuneracion: string; asignacionFamiliar: boolean | null; fuenteRemuneracion: string | null };
}

export interface Sincronizacion {
  idEjecucion: number;
  estado: string;
  inicio: string;
  fin: string | null;
  leidos: number | null;
  insertados: number | null;
  actualizados: number | null;
  sinCambios: number | null;
  mensaje: string | null;
}

export interface CambiosContacto {
  correo?: string;
  telefono?: string;
  /** DNI del jefe inmediato; vacío lo quita. */
  jefeDni?: string;
  /**
   * Domicilio real (lo mantiene RR. HH. en la plataforma). La sincronización con el ERP solo lo llena
   * si está vacío, así que lo corregido aquí nunca se pisa.
   */
  domicilio?: string;
  /** El propio colaborador: solo puede registrar su domicilio si aún no tiene uno (después lo cambia RR. HH.). */
  soloSiVacio?: boolean;
  /** Sede donde trabaja (RR. HH.); Seguridad controla las salidas de su sede. Vacío la quita. */
  sede?: string;
}

const fecha = (valor: Date | null) => (valor ? valor.toISOString().slice(0, 10) : '');
const DOCUMENTO = /^[0-9A-Za-z]{6,15}$/;
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TELEFONO = /^[0-9+\s-]{6,20}$/;

@Injectable()
export class ServicioTrabajadores {
  constructor(private readonly bd: ServicioBaseDatos, private readonly tiempo: ServicioTiempoReal) {}

  /** Trabajadores activos (copia local del ERP, gd.vw_TrabajadoresActivos) con su historial de jefes. */
  async listarActivos(dni: string | null = null): Promise<TrabajadorApi[]> {
    const resultado = await (await this.bd.consulta()).input('dni',sql.VarChar(15),dni).query(`
      SELECT e.Id AS ExpedienteId, a.Dni, a.NombreCompleto, a.Area, a.Cargo, a.TipoTrabajador, a.RegimenPensionario, a.Correo, a.Telefono,
             a.Sede, a.FechaIngreso, a.Domicilio, a.JefeDni, us.CodigoRol AS RolPlataforma,
             c.Modalidad AS ContratoModalidad, c.Fecha AS ContratoFecha, c.Cargo AS ContratoCargo,
             c.Remuneracion AS ContratoRemuneracion, c.ClausulaRemuneracion,
             nom.SueldoBasico, nom.AnoMes AS PeriodoSueldo,
             CASE WHEN nom.IdPeriodoERP IS NULL THEN NULL ELSE CASE WHEN EXISTS (
               SELECT 1 FROM gd.PlanillaDetalle d WHERE d.IdPeriodoERP=nom.IdPeriodoERP AND d.Dni=a.Dni
               AND d.Seccion LIKE '01%' AND d.Concepto LIKE '%ASIGNACION FAMILIAR%' AND d.Ingresos>0
             ) THEN 1 ELSE 0 END END AS AsignacionFamiliar,
             j.ApellidoPaterno + ISNULL(N' ' + j.ApellidoMaterno, N'') + N', ' + j.Nombres AS Jefe
      FROM gd.vw_TrabajadoresActivos a
      JOIN gd.ExpedientePublico e ON e.Dni=a.Dni
      LEFT JOIN gd.Trabajador j ON j.Dni = a.JefeDni
      OUTER APPLY (SELECT TOP 1 u.CodigoRol FROM gd.Usuario u WHERE u.Dni = a.Dni ORDER BY u.Activo DESC) us
      LEFT JOIN gd.TrabajadorContrato c ON c.Dni = a.Dni
      OUTER APPLY (SELECT TOP 1 pt.SueldoBasico, pp.AnoMes, pt.IdPeriodoERP
        FROM gd.PlanillaTrabajador pt JOIN gd.PlanillaPeriodo pp ON pp.IdPeriodoERP=pt.IdPeriodoERP
        WHERE pt.Dni=a.Dni AND pp.IdRemuneracion=1 AND pt.SueldoBasico>0
        ORDER BY pp.AnoMes DESC, pp.FechaFin DESC, pp.IdPeriodoERP DESC) nom
      WHERE (@dni IS NULL OR a.Dni=@dni)
      ORDER BY a.NombreCompleto;

      SELECT h.Dni, h.Desde, j.ApellidoPaterno + ISNULL(N' ' + j.ApellidoMaterno, N'') + N', ' + j.Nombres AS Jefe
      FROM gd.TrabajadorJefe h
      JOIN gd.vw_TrabajadoresActivos a ON a.Dni = h.Dni
      LEFT JOIN gd.Trabajador j ON j.Dni = h.JefeDni
      WHERE (@dni IS NULL OR h.Dni=@dni)
      ORDER BY h.Dni, h.Desde, h.IdTrabajadorJefe;`);

    const conjuntos = resultado.recordsets as sql.IRecordSet<Record<string, any>>[];
    const historial = new Map<string, { jefe: string; desde: string }[]>();
    for (const h of conjuntos[1] ?? []) {
      const lista = historial.get(h.Dni) ?? [];
      lista.push({ jefe: h.Jefe ?? '', desde: fecha(h.Desde) });
      historial.set(h.Dni, lista);
    }

    return conjuntos[0].map((f) => ({
      dni: f.Dni,
      idExpediente: String(f.ExpedienteId).toLowerCase(),
      nombre: f.NombreCompleto,
      area: f.Area ?? '',
      cargo: f.Cargo ?? '',
      tipoTrabajador: f.TipoTrabajador,
      regimenPensionario: f.RegimenPensionario,
      correo: f.Correo ?? '',
      telefono: f.Telefono ?? '',
      sede: f.Sede ?? '',
      fechaIngreso: fecha(f.FechaIngreso),
      jefe: f.Jefe ?? '',
      jefeDni: f.JefeDni ?? '',
      historialJefes: historial.get(f.Dni) ?? [],
      domicilio: f.Domicilio ?? '',
      rol: f.RolPlataforma ?? 'trabajador',
      contrato: {
        modalidad: f.ContratoModalidad ?? 'incremento_actividad',
        fecha: fecha(f.ContratoFecha),
        cargo: (f.ContratoCargo || f.Cargo || '').trim(),
        remuneracion: f.ContratoRemuneracion ?? f.SueldoBasico ?? null,
        clausulaRemuneracion: f.ClausulaRemuneracion ?? 'sexta',
        asignacionFamiliar: f.AsignacionFamiliar == null ? null : !!f.AsignacionFamiliar,
        fuenteRemuneracion: f.ContratoRemuneracion != null ? 'Contrato registrado' : f.PeriodoSueldo ? 'Planilla ERP ' + f.PeriodoSueldo : null,
      },
    }));
  }

  /**
   * Datos que mantiene Gestión Humana o el propio trabajador (no vienen del ERP): correo, teléfono y jefe inmediato.
   * Un cambio de jefe queda en gd.TrabajadorJefe (RF02). Lo no enviado no se cambia.
   */
  async actualizarContacto(dni: string, cambios: CambiosContacto, usuario: string): Promise<void> {
    // Lo que no es texto no se cambia. Se quitan invisibles y espacios de más (de copiar y pegar).
    const texto = (v: unknown) => (typeof v === 'string' ? limpiarTexto(v, false) : null);
    const correo = texto(cambios.correo);
    const telefono = texto(cambios.telefono);
    const jefeDni = texto(cambios.jefeDni);
    const domicilio = texto(cambios.domicilio);
    const sede = texto(cambios.sede);
    if (sede && sede.length > 100) throw new BadRequestException('La sede admite hasta 100 caracteres.');
    if (sede) validarCaracteres(sede, TEXTO_SIMPLE, 'Sede no válida: usa solo letras, números, espacios y . , ( ) / -');
    if (domicilio && (domicilio.length < 8 || domicilio.length > 300 || domicilio.startsWith(','))) {
      throw new BadRequestException('Domicilio no válido: escribe la calle, el número y el distrito (hasta 300 caracteres).');
    }
    if (domicilio) {
      validarCaracteres(domicilio, DOMICILIO, 'El domicilio tiene caracteres no permitidos (como @, <, >, $ o %). Usa letras, números y . , # ° - / ( )');
    }
    if (correo && (correo.length > 150 || !CORREO.test(correo))) throw new BadRequestException('Correo no válido.');
    if (telefono && !TELEFONO.test(telefono)) throw new BadRequestException('Teléfono no válido.');
    if (jefeDni && (!DOCUMENTO.test(jefeDni) || jefeDni === dni)) throw new BadRequestException('Jefe no válido.');

    const resultado = await (await this.bd.consulta())
      .input('dni', sql.VarChar(15), dni)
      .input('correo', sql.NVarChar(150), correo)
      .input('telefono', sql.VarChar(30), telefono)
      .input('jefe', sql.VarChar(15), jefeDni)
      .input('domicilio', sql.NVarChar(300), domicilio)
      .input('soloSiVacio', sql.Bit, cambios.soloSiVacio ? 1 : 0)
      .input('sede', sql.NVarChar(100), sede)
      .input('usuario', sql.VarChar(80), usuario.slice(0, 80))
      .query(`
        SET XACT_ABORT ON;
        IF NOT EXISTS (SELECT 1 FROM gd.Trabajador WHERE Dni = @dni) BEGIN SELECT 0 AS ok; RETURN; END
        IF NULLIF(@jefe, '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM gd.Trabajador WHERE Dni = @jefe AND Activo = 1)
        BEGIN SELECT -1 AS ok; RETURN; END
        IF @soloSiVacio = 1 AND @domicilio IS NOT NULL
           AND EXISTS (SELECT 1 FROM gd.Trabajador WHERE Dni = @dni AND NULLIF(LTRIM(RTRIM(Domicilio)), N'') IS NOT NULL AND Domicilio NOT LIKE N', %')
        BEGIN SELECT -2 AS ok; RETURN; END

        BEGIN TRANSACTION;
          IF NULLIF(@jefe, '') IS NOT NULL AND ISNULL((SELECT JefeDni FROM gd.Trabajador WHERE Dni = @dni), '') <> @jefe
            INSERT INTO gd.TrabajadorJefe (Dni, JefeDni, Desde, RegistradoPor)
            VALUES (@dni, @jefe, CAST(SYSDATETIME() AS date), @usuario);

          UPDATE gd.Trabajador
          SET Correo    = CASE WHEN @correo   IS NULL THEN Correo   ELSE NULLIF(@correo, N'') END,
              Telefono  = CASE WHEN @telefono IS NULL THEN Telefono ELSE NULLIF(@telefono, '') END,
              JefeDni   = CASE WHEN @jefe     IS NULL THEN JefeDni  ELSE NULLIF(@jefe, '') END,
              Domicilio = CASE WHEN @domicilio IS NULL THEN Domicilio ELSE NULLIF(@domicilio, N'') END,
              Sede      = CASE WHEN @sede IS NULL THEN Sede ELSE NULLIF(@sede, N'') END,
              ModificadoPor = @usuario, FechaModificacion = SYSDATETIME()
          WHERE Dni = @dni;
        COMMIT TRANSACTION;
        SELECT 1 AS ok;`);

    const ok = resultado.recordset?.[0]?.ok;
    if (ok === -1) throw new BadRequestException('El jefe elegido no es un trabajador activo.');
    if (ok === -2) throw new BadRequestException('Tu domicilio ya está registrado. Para cambiarlo, comunícate con Gestión Humana.');
    if (ok !== 1) throw new NotFoundException('Trabajador no encontrado.');
    this.tiempo.emitir('trabajadores', dni);
  }

  /**
   * RR. HH. o el administrador asigna el rol en la plataforma a un trabajador (p. ej. Seguridad).
   * Si aún no tiene usuario, se le crea uno con su DNI: cuando entre con Google, se une a ese usuario por su DNI.
   * RR. HH. solo asigna Colaborador o Seguridad; Administrador y RR. HH. solo los asigna el administrador.
   */
  async asignarRol(dni: string, rol: unknown, quien: { id: string; rol: string }): Promise<void> {
    const ROLES = ['trabajador', 'seguridad', 'rrhh', 'administrador'];
    if (typeof rol !== 'string' || !ROLES.includes(rol)) throw new BadRequestException('Rol no válido.');
    const esAdmin = quien.rol === 'administrador';
    if (!esAdmin && (rol === 'rrhh' || rol === 'administrador')) throw new BadRequestException('Solo el administrador asigna los roles de RR. HH. o Administrador.');
    const { recordset } = await (await this.bd.consulta())
      .input('dni', sql.VarChar(15), dni)
      .input('rol', sql.VarChar(20), rol)
      .input('esAdmin', sql.Bit, esAdmin ? 1 : 0)
      .input('usuario', sql.VarChar(80), quien.id.slice(0, 80))
      .query<{ ok: number }>(`
        SET XACT_ABORT ON; BEGIN TRANSACTION;
        IF NOT EXISTS (SELECT 1 FROM gd.vw_TrabajadoresActivos WHERE Dni = @dni) BEGIN ROLLBACK; SELECT 0 AS ok; RETURN; END
        DECLARE @logon varchar(80) = (SELECT TOP 1 UserLogon FROM gd.Usuario WITH (UPDLOCK, HOLDLOCK) WHERE Dni = @dni ORDER BY Activo DESC);
        IF @logon IS NOT NULL AND @esAdmin = 0
           AND EXISTS (SELECT 1 FROM gd.Usuario WHERE UserLogon = @logon AND CodigoRol IN ('rrhh', 'administrador'))
        BEGIN ROLLBACK; SELECT -2 AS ok; RETURN; END
        IF @logon IS NULL
          INSERT INTO gd.Usuario (UserLogon, Dni, Correo, CodigoRol, PuedeVerTodo, CreadoPor)
          SELECT 'DNI-' + @dni, @dni, NULLIF(LTRIM(RTRIM(t.Correo)), N''), @rol,
                 CASE WHEN @rol IN ('rrhh', 'administrador') THEN 1 ELSE 0 END, @usuario
          FROM gd.Trabajador t WHERE t.Dni = @dni;
        ELSE
          UPDATE gd.Usuario SET CodigoRol = @rol, Activo = 1,
                 PuedeVerTodo = CASE WHEN @rol IN ('rrhh', 'administrador') THEN 1 ELSE 0 END,
                 ModificadoPor = @usuario, FechaModificacion = SYSDATETIME()
          WHERE UserLogon = @logon;
        COMMIT; SELECT 1 AS ok;`);
    const ok = recordset[0]?.ok;
    if (ok === 0) throw new NotFoundException('Trabajador activo no encontrado.');
    if (ok === -2) throw new BadRequestException('Solo el administrador cambia el rol de RR. HH. o de un administrador.');
    this.tiempo.emitir('trabajadores', dni);
  }

  /** Ejecuta la sincronización con el ERP (solo lee el ERP; escribe en GesdocumentRRHH). */
  async sincronizar(): Promise<Sincronizacion> {
    const { recordset } = await (await this.bd.consulta()).execute('gd.sp_SincronizarTrabajadores');
    await (await this.bd.consulta()).query(`MERGE gd.ExpedientePublico WITH(HOLDLOCK) AS destino
      USING(SELECT Dni FROM gd.Trabajador) AS origen ON origen.Dni=destino.Dni
      WHEN NOT MATCHED THEN INSERT(Dni) VALUES(origen.Dni);`);
    this.tiempo.emitir('trabajadores');
    return this.aSincronizacion(recordset[0]);
  }

  /** Última sincronización de trabajadores (exitosa o no). */
  async ultimaSincronizacion(): Promise<Sincronizacion | null> {
    const { recordset } = await (await this.bd.consulta()).query(`
      SELECT TOP 1 * FROM gd.SincronizacionEjecucion
      WHERE Proceso = 'trabajadores' AND Estado <> 'en_curso' ORDER BY IdEjecucion DESC`);
    return recordset[0] ? this.aSincronizacion(recordset[0]) : null;
  }

  private aSincronizacion(f: Record<string, any>): Sincronizacion {
    // La base guarda la hora de Perú (SYSDATETIME) y el controlador la entrega como si fuera UTC:
    // se envía sin zona ("2026-11-30T00:54:23") para que el navegador la lea como hora local, sin restar 5 horas.
    const iso = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 19) : v == null ? null : String(v));
    return {
      idEjecucion: f.IdEjecucion,
      estado: f.Estado,
      inicio: iso(f.Inicio) ?? '',
      fin: iso(f.Fin),
      leidos: f.Leidos,
      insertados: f.Insertados,
      actualizados: f.Actualizados,
      sinCambios: f.SinCambios,
      mensaje: f.Mensaje,
    };
  }
}
