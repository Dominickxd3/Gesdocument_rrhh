import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { esGestor } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
import { ServicioTiempoReal } from '../tiempo-real/tiempo-real.module';
import { firmaDesdeDataUrl, recortarTexto } from '../base-datos/formato';
import { ahoraPeru, fechaRequerida, textoRequerido, type Registro, type RepositorioRegistros } from '../registros/registros';

type EstadoIncidencia = 'registrada' | 'en_investigacion' | 'cerrada' | 'memo_emitido' | 'memo_firmado';

/** Caso de incidencia tal como lo usa la aplicación (sin id ni número, que salen de la base). */
export interface DatosIncidencia {
  dni: string;
  trabajador: string;
  fecha: string;
  asunto: string;
  descripcion: string;
  reportadoPor: string;
  evidencias: string[];
  estado: EstadoIncidencia;
  memorandum: { modelo: string; texto: string; plazo: number; emitido: string } | null;
  actuaciones: { tipo: string; usuario: string; fecha: string; texto?: string; firmaImagen?: string }[];
}

export const REPOSITORIO_INCIDENCIAS = Symbol('RepositorioIncidencias');
/** El trabajador solo ve los memorándums ya emitidos (no la investigación). */
const VISIBLES_TRABAJADOR: EstadoIncidencia[] = ['memo_emitido', 'memo_firmado'];

/**
 * Reglas de incidencias y memorándums (servicio de aplicación):
 * - RR. HH. registra la incidencia, sus actuaciones, la cierra o emite el memorándum.
 * - El trabajador ve sus memorándums emitidos y firma la recepción una sola vez.
 */
@Injectable()
export class ServicioIncidencias {
  constructor(
    @Inject(REPOSITORIO_INCIDENCIAS) private readonly repositorio: RepositorioRegistros<DatosIncidencia>,
    private readonly tiempo: ServicioTiempoReal,
  ) {}

  async listar(u: UsuarioSesionApi) {
    if (esGestor(u)) return (await this.repositorio.listar(null)).map((r) => this.aApi(r));
    if (!u.dni) return [];
    return (await this.repositorio.listar(u.dni)).filter((r) => VISIBLES_TRABAJADOR.includes(r.datos.estado)).map((r) => this.aApi(r));
  }

  async crear(c: Record<string, any>, u: UsuarioSesionApi) {
    if (!esGestor(u)) throw new ForbiddenException('Solo RR. HH. o Administración puede registrar incidencias.');
    const dni = String(c?.dni ?? '').trim();
    if (!dni) throw new BadRequestException('Elige un trabajador.');
    const descripcion = textoRequerido(c.descripcion, 'qué pasó', 2000);
    const datos: DatosIncidencia = {
      dni,
      trabajador: recortarTexto(c.trabajador, 150),
      fecha: fechaRequerida(c.fecha, 'fecha de la incidencia'),
      asunto: textoRequerido(c.asunto, 'el asunto', 200),
      descripcion,
      reportadoPor: u.nombre,
      evidencias: Array.isArray(c.evidencias) ? c.evidencias.filter((e: unknown) => typeof e === 'string').map((e: string) => recortarTexto(e, 260)).slice(0, 20) : [],
      estado: 'registrada',
      memorandum: null,
      actuaciones: [{ tipo: 'registro', usuario: u.nombre, fecha: ahoraPeru(), texto: descripcion }],
    };
    const numero = await this.repositorio.crear(dni, datos.estado, datos, u.id);
    this.tiempo.emitir('incidencias', dni);
    return this.aApi((await this.repositorio.obtener(numero))!);
  }

  /** Acciones: actuacion | cerrar | emitir (RR. HH.) y firmar (el trabajador). */
  async cambiar(numero: number, c: Record<string, any>, u: UsuarioSesionApi) {
    const r = await this.repositorio.obtener(numero);
    const propia = !!u.dni && r?.dni === u.dni;
    if (!r || (!esGestor(u) && !(propia && VISIBLES_TRABAJADOR.includes(r.datos.estado)))) throw new NotFoundException('Incidencia no encontrada.');
    if (Number(c?.revision) !== r.revision) throw new ConflictException('Otra persona cambió este caso. Actualiza la pantalla e inténtalo de nuevo.');
    const d = r.datos;
    const fecha = ahoraPeru();
    let aviso: { titulo: string; detalle?: string } | undefined;

    if (c.accion === 'firmar') {
      if (!propia) throw new ForbiddenException('Solo el trabajador del memorándum puede firmarlo.');
      if (d.estado !== 'memo_emitido') throw new ConflictException('Este memorándum ya fue firmado.');
      firmaDesdeDataUrl(c.firmaImagen); // valida que sea un PNG de tamaño razonable
      d.actuaciones.push({ tipo: 'firma', usuario: u.nombre, fecha, firmaImagen: c.firmaImagen });
      d.estado = 'memo_firmado';
    } else {
      if (!esGestor(u)) throw new ForbiddenException('Solo RR. HH. o Administración puede gestionar incidencias.');
      if (d.estado === 'cerrada' || d.estado === 'memo_emitido' || d.estado === 'memo_firmado') throw new ConflictException('Esta incidencia ya está resuelta.');
      if (c.accion === 'actuacion') {
        const tipo = c.tipo === 'explicacion' ? 'explicacion' : 'actuacion';
        d.actuaciones.push({ tipo, usuario: u.nombre, fecha, texto: textoRequerido(c.texto, 'el detalle', 2000) });
        d.estado = 'en_investigacion';
      } else if (c.accion === 'cerrar') {
        d.actuaciones.push({ tipo: 'cierre', usuario: u.nombre, fecha, texto: textoRequerido(c.texto, 'la conclusión', 2000) });
        d.estado = 'cerrada';
      } else if (c.accion === 'emitir') {
        const plazo = Number(c.plazo);
        if (!Number.isInteger(plazo) || plazo < 1 || plazo > 30) throw new BadRequestException('Plazo de descargos no válido.');
        d.memorandum = { modelo: recortarTexto(c.modelo, 40), texto: textoRequerido(c.texto, 'los hechos', 8000), plazo, emitido: fecha };
        d.actuaciones.push({ tipo: 'memo', usuario: u.nombre, fecha, texto: textoRequerido(c.asunto, 'el asunto', 200) });
        d.estado = 'memo_emitido';
        aviso = { titulo: 'Tienes un memorándum por firmar', detalle: 'Revísalo y firma la recepción.' };
      } else throw new BadRequestException('Acción no válida.');
    }

    await this.repositorio.actualizar(numero, r.revision, d.estado, d);
    this.tiempo.emitir('incidencias', r.dni, null, aviso && { ...aviso, ruta: '/mi-expediente/memorandums' });
    return this.aApi((await this.repositorio.obtener(numero))!);
  }

  private aApi(r: Registro<DatosIncidencia>) {
    return { ...r.datos, id: `inc-${r.numero}`, numero: r.numero, revision: r.revision };
  }
}
