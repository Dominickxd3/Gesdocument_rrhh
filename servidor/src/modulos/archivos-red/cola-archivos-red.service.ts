import { HttpException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import * as sql from 'mssql';
import { ServicioBaseDatos } from '../base-datos/base-datos.service';
import { ServicioTiempoReal } from '../tiempo-real/tiempo-real.module';
import { ServicioArchivosRed, type CategoriaRed } from './archivos-red.service';

/** Qué se copia: la boleta, papeleta o documento se vuelve a armar desde la base; «archivo» trae su contenido. */
export type TipoCopia = 'boleta' | 'boleta-anulada' | 'papeleta' | 'documento' | 'archivo';

export interface MetadatosArchivo {
  categoria: CategoriaRed;
  dni: string;
  nombre: string;
  tipo: string;
  referencia: string;
  sub?: string;
}

export interface SolicitudCopia {
  tipo: TipoCopia;
  referencia: string;
  /** Texto para el panel del administrador, p. ej. «Boleta de noviembre 2026 · DNI …». */
  descripcion: string;
  usuario?: string;
  /** PDF tal como se ve en pantalla o adjunto subido desde el navegador. */
  contenido?: Buffer;
  metadatos?: MetadatosArchivo;
}

export interface CopiaPendienteApi {
  id: string;
  descripcion: string;
  usuario: string;
  intentos: number;
  error: string | null;
  creado: string;
  /** Segundos hasta el próximo intento automático (0 = ahora). */
  proximoEn: number;
  enCurso: boolean;
}

interface Copia extends SolicitudCopia {
  clave: string;
  usuario: string;
  id?: number;
  intentos: number;
  proximo: number;
  error?: string;
  creado: number;
  /** Termina cuando la copia quedó registrada en la base (o no se pudo registrar). */
  guardada: Promise<void>;
}

/** Reintentos rápidos (segundos): a los 5 s, 30 s y 2 min. */
const ESPERAS_RAPIDAS = [5, 30, 120];
/** Después, el servidor sigue intentando a los 5, 15 y luego cada 30 min. */
const ESPERAS_LENTAS = [300, 900, 1800];
/** Cada cuánto se revisa la base por copias pendientes (también al arrancar). */
const REVISION_MS = 5 * 60_000;
/** Si llega una de estas, la otra pendiente de la misma boleta ya no aplica. */
const OPUESTA: Partial<Record<TipoCopia, TipoCopia>> = { boleta: 'boleta-anulada', 'boleta-anulada': 'boleta' };

const esperaTras = (intentos: number) =>
  intentos <= ESPERAS_RAPIDAS.length
    ? ESPERAS_RAPIDAS[intentos - 1]
    : ESPERAS_LENTAS[Math.min(intentos - ESPERAS_RAPIDAS.length - 1, ESPERAS_LENTAS.length - 1)];

const mensaje = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 500);

/**
 * Cola de copias en la carpeta de red. Quien guarda algo (firma, papeleta, adjunto…) no espera a la red:
 * la copia se registra en gd.ArchivoRedPendiente, se intenta al momento y, si falla, se reintenta sola
 * (5 s, 30 s, 2 min y luego cada pocos minutos), incluso después de reiniciar el servidor.
 * Sin la tabla (script 22 sin ejecutar) funciona igual, pero solo en memoria.
 */
@Injectable()
export class ColaArchivosRed implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly registro = new Logger('CopiasRed');
  private readonly copias = new Map<string, Copia>();
  private readonly enCurso = new Set<string>();
  /** null = aún no se sabe si existe la tabla. */
  private tabla: boolean | null = null;
  private temporizador?: NodeJS.Timeout;
  private revision?: NodeJS.Timeout;
  private procesando = false;

  constructor(
    private readonly bd: ServicioBaseDatos,
    private readonly red: ServicioArchivosRed,
    private readonly tiempo: ServicioTiempoReal,
  ) {}

  onApplicationBootstrap() {
    // Al arrancar, retoma lo que quedó pendiente (p. ej. si el servidor se reinició con la red caída).
    setTimeout(() => void this.sincronizar(), 15_000).unref();
    this.revision = setInterval(() => void this.sincronizar(), REVISION_MS);
    this.revision.unref();
  }

  onModuleDestroy() {
    clearTimeout(this.temporizador);
    clearInterval(this.revision);
  }

  /** Registra la copia y la intenta enseguida, sin hacer esperar a quien la pidió. */
  encolar(s: SolicitudCopia): void {
    const clave = `${s.tipo}:${s.referencia}`;
    const opuesta = OPUESTA[s.tipo];
    if (opuesta) this.copias.delete(`${opuesta}:${s.referencia}`);
    const previa = this.copias.get(clave);
    const copia = {
      ...s,
      clave,
      usuario: (s.usuario || 'sistema').slice(0, 80),
      // Un PDF tal como se ve (enviado antes) no se pierde si después llega una copia sin contenido.
      contenido: s.contenido ?? previa?.contenido,
      metadatos: s.metadatos ?? previa?.metadatos,
      id: previa?.id,
      intentos: 0,
      proximo: Date.now(),
      creado: previa?.creado ?? Date.now(),
    } as Copia;
    copia.guardada = this.registrar(copia, opuesta);
    this.copias.set(clave, copia);
    this.programar();
  }

  /** Para el panel: copias que aún no llegan a la carpeta de red. */
  async listar(): Promise<{ persistente: boolean; copias: CopiaPendienteApi[] }> {
    await this.sincronizar();
    const ahora = Date.now();
    const copias = [...this.copias.values()]
      .sort((a, b) => a.creado - b.creado)
      .map((c) => ({
        id: c.id ? String(c.id) : c.clave,
        descripcion: c.descripcion,
        usuario: c.usuario,
        intentos: c.intentos,
        error: c.error ?? null,
        creado: new Date(c.creado).toISOString(),
        proximoEn: Math.max(0, Math.round((c.proximo - ahora) / 1000)),
        enCurso: this.enCurso.has(c.clave),
      }));
    return { persistente: !!this.tabla, copias };
  }

  /** «Reintentar ahora» de una copia. Devuelve si quedó guardada en la red. */
  async reintentar(id: string): Promise<{ hecho: boolean; error?: string }> {
    const copia = await this.buscar(id);
    const hecho = await this.intentar(copia);
    return hecho ? { hecho } : { hecho, error: copia.error };
  }

  /** «Reintentar todas»: una tras otra; si la red sigue caída, se detiene al primer fallo de conexión. */
  async reintentarTodas(): Promise<{ hechas: number; pendientes: number }> {
    await this.sincronizar();
    let hechas = 0;
    for (const copia of [...this.copias.values()].sort((a, b) => a.creado - b.creado)) {
      if (await this.intentar(copia)) hechas++;
      else if (/red|conexi|acceder/i.test(copia.error ?? '')) break;
    }
    return { hechas, pendientes: this.copias.size };
  }

  /** Quita una copia que ya no hace falta (p. ej. el registro se eliminó). */
  async descartar(id: string, usuario: string): Promise<void> {
    const copia = await this.buscar(id);
    this.copias.delete(copia.clave);
    await this.cerrar(copia, 'descartado', `Descartada por ${usuario}.`);
    this.tiempo.emitir('copiasRed');
  }

  // ---------------------------------------------------------------- funcionamiento interno

  private async buscar(id: string): Promise<Copia> {
    const encontrar = () => [...this.copias.values()].find((c) => String(c.id ?? '') === id || c.clave === id);
    let copia = encontrar();
    if (!copia) {
      await this.sincronizar();
      copia = encontrar();
    }
    if (!copia) throw new NotFoundException('Esa copia ya no está pendiente.');
    return copia;
  }

  /** Programa el siguiente turno para la copia más próxima. */
  private programar() {
    if (this.procesando) return; // al terminar el turno se vuelve a programar
    clearTimeout(this.temporizador);
    const proximo = Math.min(...[...this.copias.values()].map((c) => c.proximo));
    if (!Number.isFinite(proximo)) return;
    this.temporizador = setTimeout(() => void this.turno(), Math.min(Math.max(0, proximo - Date.now()), 2 ** 31 - 1));
    this.temporizador.unref();
  }

  /** Intenta, de una en una, las copias que ya tocan (así la red no recibe muchas escrituras a la vez). */
  private async turno() {
    if (this.procesando) return;
    this.procesando = true;
    try {
      for (;;) {
        const lista = [...this.copias.values()].filter((c) => c.proximo <= Date.now() && !this.enCurso.has(c.clave));
        if (!lista.length) break;
        lista.sort((a, b) => a.proximo - b.proximo);
        await this.intentar(lista[0]);
      }
    } finally {
      this.procesando = false;
      this.programar();
    }
  }

  /** Un intento. Nunca lanza: si falla, deja la copia programada para más tarde. */
  private async intentar(copia: Copia): Promise<boolean> {
    if (this.enCurso.has(copia.clave)) return false;
    this.enCurso.add(copia.clave);
    try {
      await copia.guardada;
      const contenido = copia.contenido ?? (copia.id ? await this.contenidoGuardado(copia.id) : undefined);
      await this.copiar(copia, contenido);
      if (this.copias.get(copia.clave) === copia) {
        this.copias.delete(copia.clave);
        await this.cerrar(copia, 'hecho');
      }
      if (copia.intentos > 0) {
        this.registro.log(`Copia guardada en la red tras ${copia.intentos + 1} intentos: ${copia.descripcion}`);
        this.tiempo.emitir('copiasRed');
      }
      return true;
    } catch (e) {
      copia.error = mensaje(e);
      // Llegó una versión más nueva de la misma copia: esta ya no se reintenta.
      if (this.copias.get(copia.clave) !== copia) return false;
      // Datos que ya no existen o no son válidos: reintentar no sirve.
      if (e instanceof HttpException && e.getStatus() < 500) {
        this.copias.delete(copia.clave);
        this.registro.warn(`Copia descartada (${copia.descripcion}): ${copia.error}`);
        await this.cerrar(copia, 'descartado', copia.error);
        this.tiempo.emitir('copiasRed');
        return false;
      }
      copia.intentos++;
      const espera = esperaTras(copia.intentos);
      copia.proximo = Date.now() + espera * 1000;
      if (copia.intentos === 1 || copia.intentos === ESPERAS_RAPIDAS.length + 1) {
        const agotados = copia.intentos > ESPERAS_RAPIDAS.length;
        this.registro.warn(
          `${agotados ? 'Se agotaron los reintentos rápidos' : 'No se pudo guardar en la red'} (${copia.descripcion}): ${copia.error.replace(/\.$/, '')}. Próximo intento en ${espera} s.`,
        );
        this.tiempo.emitir('copiasRed');
      }
      await this.anotarFallo(copia, espera);
      // Pasados los reintentos rápidos, el contenido queda solo en la base (no ocupa memoria del servidor).
      if (copia.intentos > ESPERAS_RAPIDAS.length && copia.id && this.tabla) copia.contenido = undefined;
      return false;
    } finally {
      this.enCurso.delete(copia.clave);
    }
  }

  private async copiar(c: Copia, contenido?: Buffer) {
    switch (c.tipo) {
      case 'boleta':
        return this.red.boleta(Number(c.referencia), c.usuario, contenido);
      case 'boleta-anulada':
        return this.red.boletaFirmaAnulada(Number(c.referencia));
      case 'papeleta':
        return this.red.papeleta(Number(c.referencia), c.usuario, contenido);
      case 'documento':
        return this.red.documento(c.referencia, c.usuario, contenido);
      case 'archivo': {
        const m = c.metadatos;
        if (!m || !contenido) throw new Error('No se encontró el archivo a copiar.');
        return this.red.guardar(m.categoria, m.dni, m.nombre, m.tipo, contenido, m.referencia, c.usuario, m.sub ?? '');
      }
    }
  }

  // ---------------------------------------------------------------- base de datos

  /** Comprueba (una vez, o de nuevo si faltaba) que exista gd.ArchivoRedPendiente. */
  private async hayTabla(): Promise<boolean> {
    if (this.tabla) return true;
    try {
      const { recordset } = await (await this.bd.consulta()).query(`SELECT OBJECT_ID('gd.ArchivoRedPendiente','U') AS Id;`);
      const hay = recordset[0]?.Id != null;
      if (!hay && this.tabla === null) {
        this.registro.warn('Falta ejecutar servidor/bd/22_cola_archivos_red.sql: las copias pendientes solo se reintentan mientras el servidor siga encendido.');
      }
      this.tabla = hay;
      return hay;
    } catch {
      return false; // sin conexión a la base: se reintenta en la próxima revisión
    }
  }

  private async registrar(c: Copia, opuesta?: TipoCopia): Promise<void> {
    if (!(await this.hayTabla())) return;
    try {
      const { recordset } = await (await this.bd.consulta())
        .input('tipo', sql.VarChar(20), c.tipo)
        .input('opuesta', sql.VarChar(20), opuesta ?? null)
        .input('referencia', sql.NVarChar(100), c.referencia.slice(0, 100))
        .input('descripcion', sql.NVarChar(300), c.descripcion.slice(0, 300))
        .input('usuario', sql.VarChar(80), c.usuario)
        .input('contenido', sql.VarBinary(sql.MAX), c.contenido ?? null)
        .input('metadatos', sql.NVarChar(sql.MAX), c.metadatos ? JSON.stringify(c.metadatos) : null)
        .query(`
          SET XACT_ABORT ON; BEGIN TRANSACTION;
          IF @opuesta IS NOT NULL
            UPDATE gd.ArchivoRedPendiente SET Estado='descartado', Completado=SYSDATETIME(), UltimoError=N'Reemplazada por un cambio posterior.'
            WHERE Tipo=@opuesta AND Referencia=@referencia AND Estado='pendiente';
          DECLARE @id int = (SELECT TOP 1 Id FROM gd.ArchivoRedPendiente WITH (UPDLOCK, HOLDLOCK)
                             WHERE Tipo=@tipo AND Referencia=@referencia AND Estado='pendiente' ORDER BY Id);
          IF @id IS NULL
          BEGIN
            INSERT INTO gd.ArchivoRedPendiente(Tipo,Referencia,Descripcion,Usuario,Contenido,Metadatos)
            VALUES(@tipo,@referencia,@descripcion,@usuario,@contenido,@metadatos);
            SET @id = SCOPE_IDENTITY();
          END
          ELSE
            UPDATE gd.ArchivoRedPendiente
            SET Descripcion=@descripcion, Usuario=@usuario, Contenido=COALESCE(@contenido,Contenido), Metadatos=COALESCE(@metadatos,Metadatos),
                Intentos=0, UltimoError=NULL, ProximoIntento=SYSDATETIME()
            WHERE Id=@id;
          COMMIT;
          SELECT @id AS Id;`);
      c.id = Number(recordset[0].Id);
    } catch (e) {
      this.registro.warn(`No se pudo registrar la copia pendiente (${c.descripcion}); se reintenta en memoria: ${mensaje(e)}`);
    }
  }

  private async contenidoGuardado(id: number): Promise<Buffer | undefined> {
    if (!this.tabla) return undefined;
    const { recordset } = await (await this.bd.consulta())
      .input('id', sql.Int, id)
      .query('SELECT Contenido FROM gd.ArchivoRedPendiente WHERE Id=@id;');
    return recordset[0]?.Contenido ?? undefined;
  }

  private async anotarFallo(c: Copia, espera: number) {
    if (!c.id || !this.tabla) return;
    await (await this.bd.consulta())
      .input('id', sql.Int, c.id)
      .input('intentos', sql.Int, c.intentos)
      .input('error', sql.NVarChar(500), c.error ?? null)
      .input('espera', sql.Int, espera)
      .query(`UPDATE gd.ArchivoRedPendiente SET Intentos=@intentos, UltimoError=@error, ProximoIntento=DATEADD(second,@espera,SYSDATETIME())
              WHERE Id=@id AND Estado='pendiente';`)
      .catch((e: Error) => this.registro.warn(`No se pudo anotar el fallo de la copia ${c.id}: ${e.message}`));
  }

  /** Marca la copia como hecha o descartada; el contenido ya no hace falta guardarlo. */
  private async cerrar(c: Copia, estado: 'hecho' | 'descartado', nota?: string) {
    if (!c.id || !this.tabla) return;
    await (await this.bd.consulta())
      .input('id', sql.Int, c.id)
      .input('estado', sql.VarChar(15), estado)
      .input('nota', sql.NVarChar(500), nota ?? null)
      .query(`UPDATE gd.ArchivoRedPendiente SET Estado=@estado, Completado=SYSDATETIME(), Contenido=NULL,
                Intentos=CASE WHEN @estado='hecho' THEN Intentos+1 ELSE Intentos END,
                UltimoError=CASE WHEN @nota IS NULL THEN UltimoError ELSE @nota END
              WHERE Id=@id AND Estado='pendiente';`)
      .catch((e: Error) => this.registro.warn(`No se pudo cerrar la copia ${c.id}: ${e.message}`));
  }

  /** Trae de la base las copias pendientes que no están en memoria (p. ej. tras reiniciar el servidor). */
  private async sincronizar() {
    if (!(await this.hayTabla())) return;
    try {
      const { recordset } = await (await this.bd.consulta()).query(`
        SELECT Id,Tipo,Referencia,Descripcion,Usuario,Metadatos,Intentos,UltimoError,
               DATEDIFF(second,Creado,SYSDATETIME()) AS Hace,
               DATEDIFF(second,SYSDATETIME(),ProximoIntento) AS Falta
        FROM gd.ArchivoRedPendiente WHERE Estado='pendiente' ORDER BY Id;`);
      const enMemoria = new Set([...this.copias.values()].map((c) => c.id).filter(Boolean));
      for (const f of recordset) {
        const clave = `${f.Tipo}:${f.Referencia}`;
        if (enMemoria.has(f.Id) || this.copias.has(clave)) continue;
        this.copias.set(clave, {
          tipo: f.Tipo,
          referencia: f.Referencia,
          descripcion: f.Descripcion,
          usuario: f.Usuario,
          metadatos: f.Metadatos ? JSON.parse(f.Metadatos) : undefined,
          clave,
          id: f.Id,
          intentos: f.Intentos,
          error: f.UltimoError ?? undefined,
          creado: Date.now() - (Number(f.Hace) || 0) * 1000,
          proximo: Date.now() + Math.max(0, Number(f.Falta) || 0) * 1000,
          guardada: Promise.resolve(),
        });
      }
      this.programar();
    } catch (e) {
      this.registro.warn(`No se pudieron revisar las copias pendientes: ${mensaje(e)}`);
    }
  }
}
