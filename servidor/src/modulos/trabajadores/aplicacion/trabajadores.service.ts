import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as sql from 'mssql';
import { ServicioBaseDatos } from '../../base-datos/base-datos.service';

/** Ficha que recibe la aplicación (mismos nombres que el tipo Trabajador del cliente). */
export interface TrabajadorApi {
  dni: string;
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
}

const fecha = (valor: Date | null) => (valor ? valor.toISOString().slice(0, 10) : '');
const DOCUMENTO = /^[0-9A-Za-z]{6,15}$/;
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TELEFONO = /^[0-9+\s-]{6,20}$/;

@Injectable()
export class ServicioTrabajadores {
  constructor(private readonly bd: ServicioBaseDatos) {}

  /** Trabajadores activos (copia local del ERP, gd.vw_TrabajadoresActivos) con su historial de jefes. */
  async listarActivos(): Promise<TrabajadorApi[]> {
    const resultado = await (await this.bd.consulta()).query(`
      SELECT a.Dni, a.NombreCompleto, a.Area, a.Cargo, a.TipoTrabajador, a.RegimenPensionario, a.Correo, a.Telefono,
             a.Sede, a.FechaIngreso, a.Domicilio, a.JefeDni,
             j.ApellidoPaterno + ISNULL(N' ' + j.ApellidoMaterno, N'') + N', ' + j.Nombres AS Jefe
      FROM gd.vw_TrabajadoresActivos a
      LEFT JOIN gd.Trabajador j ON j.Dni = a.JefeDni
      ORDER BY a.NombreCompleto;

      SELECT h.Dni, h.Desde, j.ApellidoPaterno + ISNULL(N' ' + j.ApellidoMaterno, N'') + N', ' + j.Nombres AS Jefe
      FROM gd.TrabajadorJefe h
      JOIN gd.vw_TrabajadoresActivos a ON a.Dni = h.Dni
      LEFT JOIN gd.Trabajador j ON j.Dni = h.JefeDni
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
    }));
  }

  /**
   * Datos que mantiene Gestión Humana o el propio trabajador (no vienen del ERP): correo, teléfono y jefe inmediato.
   * Un cambio de jefe queda en gd.TrabajadorJefe (RF02). Lo no enviado no se cambia.
   */
  async actualizarContacto(dni: string, cambios: CambiosContacto, usuario: string): Promise<void> {
    const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : null); // lo que no es texto no se cambia
    const correo = texto(cambios.correo);
    const telefono = texto(cambios.telefono);
    const jefeDni = texto(cambios.jefeDni);
    if (correo && !CORREO.test(correo)) throw new BadRequestException('Correo no válido.');
    if (telefono && !TELEFONO.test(telefono)) throw new BadRequestException('Teléfono no válido.');
    if (jefeDni && (!DOCUMENTO.test(jefeDni) || jefeDni === dni)) throw new BadRequestException('Jefe no válido.');

    const resultado = await (await this.bd.consulta())
      .input('dni', sql.VarChar(15), dni)
      .input('correo', sql.NVarChar(150), correo)
      .input('telefono', sql.VarChar(30), telefono)
      .input('jefe', sql.VarChar(15), jefeDni)
      .input('usuario', sql.VarChar(80), usuario.slice(0, 80))
      .query(`
        SET XACT_ABORT ON;
        IF NOT EXISTS (SELECT 1 FROM gd.Trabajador WHERE Dni = @dni) BEGIN SELECT 0 AS ok; RETURN; END
        IF NULLIF(@jefe, '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM gd.Trabajador WHERE Dni = @jefe AND Activo = 1)
        BEGIN SELECT -1 AS ok; RETURN; END

        BEGIN TRANSACTION;
          IF NULLIF(@jefe, '') IS NOT NULL AND ISNULL((SELECT JefeDni FROM gd.Trabajador WHERE Dni = @dni), '') <> @jefe
            INSERT INTO gd.TrabajadorJefe (Dni, JefeDni, Desde, RegistradoPor)
            VALUES (@dni, @jefe, CAST(SYSDATETIME() AS date), @usuario);

          UPDATE gd.Trabajador
          SET Correo    = CASE WHEN @correo   IS NULL THEN Correo   ELSE NULLIF(@correo, N'') END,
              Telefono  = CASE WHEN @telefono IS NULL THEN Telefono ELSE NULLIF(@telefono, '') END,
              JefeDni   = CASE WHEN @jefe     IS NULL THEN JefeDni  ELSE NULLIF(@jefe, '') END,
              ModificadoPor = @usuario, FechaModificacion = SYSDATETIME()
          WHERE Dni = @dni;
        COMMIT TRANSACTION;
        SELECT 1 AS ok;`);

    const ok = resultado.recordset?.[0]?.ok;
    if (ok === -1) throw new BadRequestException('El jefe elegido no es un trabajador activo.');
    if (ok !== 1) throw new NotFoundException('Trabajador no encontrado.');
  }

  /** Ejecuta la sincronización con el ERP (solo lee el ERP; escribe en GesdocumentRRHH). */
  async sincronizar(): Promise<Sincronizacion> {
    const { recordset } = await (await this.bd.consulta()).execute('gd.sp_SincronizarTrabajadores');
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
