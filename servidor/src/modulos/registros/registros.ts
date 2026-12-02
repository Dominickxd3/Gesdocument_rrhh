import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import * as sql from 'mssql';
import type { ServicioBaseDatos } from '../base-datos/base-datos.service';
import { textoLimitado } from '../base-datos/formato';

/**
 * Casos guardados como un documento JSON por fila (descansos médicos, incidencias), con Dni y Estado
 * aparte para filtrar y dar permisos. Revision evita que dos personas pisen el mismo caso.
 */
export interface Registro<T> {
  numero: number;
  dni: string;
  estado: string;
  revision: number;
  datos: T;
}

/** Contrato del repositorio (lo implementa SQL; los servicios solo conocen esto). */
export interface RepositorioRegistros<T> {
  listar(dni: string | null): Promise<Registro<T>[]>;
  obtener(numero: number): Promise<Registro<T> | null>;
  crear(dni: string, estado: string, datos: T, usuario: string): Promise<number>;
  /** Guarda solo si nadie lo cambió desde `revision`; si no, error de conflicto. */
  actualizar(numero: number, revision: number, estado: string, datos: T): Promise<void>;
}

interface Fila {
  Numero: number;
  Dni: string;
  Estado: string;
  Revision: number;
  Datos: string;
}

/** Implementación SQL para una tabla con columnas Numero, Dni, Estado, Datos, Revision, CreadoPor. */
export class RepositorioRegistrosSql<T> implements RepositorioRegistros<T> {
  constructor(
    private readonly bd: ServicioBaseDatos,
    /** Tabla fija del código; nunca viene del usuario. */
    private readonly tabla: 'gd.DescansoMedicoPlataforma' | 'gd.IncidenciaPlataforma',
    private readonly script: string,
  ) {}

  private aRegistro = (f: Fila): Registro<T> => ({ numero: f.Numero, dni: f.Dni, estado: f.Estado, revision: f.Revision, datos: JSON.parse(f.Datos) as T });

  private async consulta() {
    const c = await this.bd.consulta();
    const { recordset } = await c.query<{ id: number | null }>(`SELECT OBJECT_ID('${this.tabla}') AS id;`);
    if (!recordset[0]?.id) throw new ServiceUnavailableException(`Falta crear la tabla en la base (script ${this.script}).`);
    return this.bd.consulta();
  }

  async listar(dni: string | null): Promise<Registro<T>[]> {
    const { recordset } = await (await this.consulta())
      .input('dni', sql.VarChar(15), dni)
      .query<Fila>(`SELECT Numero, Dni, Estado, Revision, Datos FROM ${this.tabla} WHERE @dni IS NULL OR Dni = @dni ORDER BY Numero DESC;`);
    return recordset.map(this.aRegistro);
  }

  async obtener(numero: number): Promise<Registro<T> | null> {
    const { recordset } = await (await this.consulta())
      .input('numero', sql.Int, numero)
      .query<Fila>(`SELECT Numero, Dni, Estado, Revision, Datos FROM ${this.tabla} WHERE Numero = @numero;`);
    return recordset[0] ? this.aRegistro(recordset[0]) : null;
  }

  async crear(dni: string, estado: string, datos: T, usuario: string): Promise<number> {
    const { recordset } = await (await this.consulta())
      .input('dni', sql.VarChar(15), dni)
      .input('estado', sql.VarChar(30), estado)
      .input('datos', sql.NVarChar(sql.MAX), JSON.stringify(datos))
      .input('usuario', sql.VarChar(80), usuario)
      .query<{ Numero: number }>(`
        INSERT INTO ${this.tabla} (Dni, Estado, Datos, CreadoPor) OUTPUT inserted.Numero VALUES (@dni, @estado, @datos, @usuario);`);
    return recordset[0].Numero;
  }

  async actualizar(numero: number, revision: number, estado: string, datos: T): Promise<void> {
    const { rowsAffected } = await (await this.consulta())
      .input('numero', sql.Int, numero)
      .input('revision', sql.Int, revision)
      .input('estado', sql.VarChar(30), estado)
      .input('datos', sql.NVarChar(sql.MAX), JSON.stringify(datos))
      .query(`
        UPDATE ${this.tabla} SET Estado = @estado, Datos = @datos, Revision = Revision + 1, Modificado = SYSDATETIME()
        WHERE Numero = @numero AND Revision = @revision;`);
    if (rowsAffected[0] !== 1) throw new ConflictException('Otra persona cambió este caso. Actualiza la pantalla e inténtalo de nuevo.');
  }
}

/** Texto obligatorio, limpio y con largo máximo (motivos, explicaciones). */
export function textoRequerido(valor: unknown, campo: string, max = 1000): string {
  const t = textoLimitado(valor, max);
  if (t.length < 3) throw new BadRequestException(`Indica ${campo}.`);
  return t;
}

/** Fecha AAAA-MM-DD válida, o error. */
export function fechaRequerida(valor: unknown, campo: string): string {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || Number.isNaN(Date.parse(`${valor}T12:00:00`))) {
    throw new BadRequestException(`Fecha no válida: ${campo}.`);
  }
  return valor;
}

/** Fecha y hora actual en hora de Perú, como la guarda el cliente (AAAA-MM-DDTHH:mm:ss). */
export const ahoraPeru = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 19);
