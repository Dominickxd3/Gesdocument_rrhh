import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { esGestor } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
import { ServicioTiempoReal } from '../tiempo-real/tiempo-real.module';
import { ahoraPeru, fechaRequerida, textoRequerido, type Registro, type RepositorioRegistros } from '../registros/registros';
import { recortarTexto, textoLimitado } from '../base-datos/formato';

/** Caso de descanso médico tal como lo usa la aplicación (sin id ni número, que salen de la base). */
export interface DatosDescanso {
  trabajador: { dni: string; nombre: string; cargo: string; area: string };
  tipo: string;
  inicio: string;
  fin: string;
  centroMedico: string;
  /** Confidencial: solo RR. HH. */
  diagnostico: string;
  sustentos: Record<string, string>;
  verificado: boolean;
  plazo: string | null;
  reconocido: { inicio: string; fin: string } | null;
  estado: EstadoDescanso;
  historial: { accion: string; usuario: string; fecha: string; nota?: string }[];
  /** Contenido privado persistente; nunca se devuelve en las listas del modulo. */
  archivosSustento?: Record<string, { nombre: string; tipo: string; contenido: string }>;
}
type EstadoDescanso = 'aviso' | 'pendiente_revision' | 'observado' | 'aprobado' | 'rechazado';

export const REPOSITORIO_DESCANSOS = Symbol('RepositorioDescansos');
const TIPOS = ['enfermedad', 'accidente', 'accidente_trabajo', 'maternidad'];

/**
 * Reglas de los descansos médicos (servicio de aplicación):
 * - El trabajador avisa su propio descanso y presenta o regulariza sus sustentos.
 * - RR. HH. registra avisos de cualquiera, verifica, observa, aprueba o rechaza.
 * - El trabajador solo ve los suyos y nunca el diagnóstico.
 */
@Injectable()
export class ServicioDescansos {
  constructor(
    @Inject(REPOSITORIO_DESCANSOS) private readonly repositorio: RepositorioRegistros<DatosDescanso>,
    private readonly tiempo: ServicioTiempoReal,
  ) {}

  async listar(u: UsuarioSesionApi) {
    if (!esGestor(u) && !u.dni) return [];
    const lista = await this.repositorio.listar(esGestor(u) ? null : u.dni!);
    return lista.map((r) => this.aApi(r, u));
  }

  /** Aviso de ausencia (con o sin sustentos). */
  async crear(c: Record<string, any>, u: UsuarioSesionApi) {
    const dni = String(c?.trabajador?.dni ?? '').trim();
    if (!dni) throw new BadRequestException('Elige un trabajador.');
    if (!esGestor(u) && dni !== u.dni) throw new ForbiddenException('Solo puedes avisar tu propio descanso médico.');
    if (!TIPOS.includes(c.tipo)) throw new BadRequestException('Tipo de descanso no válido.');
    const inicio = fechaRequerida(c.inicio, 'desde');
    const fin = fechaRequerida(c.fin, 'hasta');
    if (fin < inicio) throw new BadRequestException('La fecha de fin debe ser igual o posterior al inicio.');
    const conSustentos = c.estado === 'pendiente_revision';
    const fecha = ahoraPeru();
    const datos: DatosDescanso = {
      trabajador: {
        dni,
        nombre: recortarTexto(c.trabajador.nombre, 150),
        cargo: recortarTexto(c.trabajador.cargo, 150),
        area: recortarTexto(c.trabajador.area, 150),
      },
      tipo: c.tipo,
      inicio,
      fin,
      centroMedico: textoLimitado(c.centroMedico, 200, 'El centro médico', false),
      diagnostico: textoLimitado(c.diagnostico, 500, 'El diagnóstico'),
      sustentos: this.sustentos(c.sustentos),
      archivosSustento: this.archivos(c.sustentos, c.archivosSustento),
      verificado: false,
      plazo: conSustentos ? null : c.plazo ? fechaRequerida(c.plazo, 'plazo') : null,
      reconocido: null,
      estado: conSustentos ? 'pendiente_revision' : 'aviso',
      historial: [
        { accion: 'aviso', usuario: u.nombre, fecha },
        ...(conSustentos ? [{ accion: 'sustento', usuario: u.nombre, fecha }] : []),
      ],
    };
    const numero = await this.repositorio.crear(dni, datos.estado, datos, u.id);
    this.tiempo.emitir('descansos', dni);
    return this.aApi((await this.repositorio.obtener(numero))!, u);
  }

  /** Acciones sobre un caso: sustentos, verificar, observar, aprobar, rechazar. */
  async cambiar(numero: number, c: Record<string, any>, u: UsuarioSesionApi) {
    const r = await this.repositorio.obtener(numero);
    if (!r || (!esGestor(u) && r.dni !== u.dni)) throw new NotFoundException('Descanso médico no encontrado.');
    if (Number(c?.revision) !== r.revision) throw new ConflictException('Otra persona cambió este caso. Actualiza la pantalla e inténtalo de nuevo.');
    const d = r.datos;
    const fecha = ahoraPeru();
    const evento = (accion: string, nota?: string) => d.historial.push({ accion, usuario: u.nombre, fecha, ...(nota ? { nota } : {}) });
    let aviso: { titulo: string; detalle?: string } | undefined;

    if (c.accion === 'sustentos') {
      if (!['aviso', 'observado', 'pendiente_revision'].includes(d.estado)) throw new ConflictException('Este descanso ya no espera documentos.');
      evento('sustento', d.estado === 'observado' ? 'Regularizó la documentación.' : undefined);
      const archivos = this.archivos(c.sustentos, c.archivosSustento);
      Object.assign(d, { sustentos: { ...d.sustentos, ...this.sustentos(c.sustentos) }, archivosSustento: { ...d.archivosSustento, ...archivos }, estado: 'pendiente_revision', plazo: null });
    } else {
      if (!esGestor(u)) throw new ForbiddenException('Solo RR. HH. o Administración puede revisar descansos médicos.');
      if (c.accion === 'verificar') {
        d.verificado = true;
        evento('verificado', 'Veracidad comprobada en el portal.');
      } else if (c.accion === 'observar') {
        const motivo = textoRequerido(c.motivo, 'qué falta', 500);
        Object.assign(d, { estado: 'observado', plazo: fechaRequerida(c.plazo, 'plazo') });
        evento('observado', motivo);
        aviso = { titulo: 'RR. HH. observó tu descanso médico', detalle: motivo };
      } else if (c.accion === 'aprobar') {
        const reconocido = { inicio: fechaRequerida(c.reconocido?.inicio, 'inicio reconocido'), fin: fechaRequerida(c.reconocido?.fin, 'fin reconocido') };
        Object.assign(d, { estado: 'aprobado', reconocido, plazo: null });
        evento('aprobado');
        aviso = { titulo: 'Tu descanso médico fue aprobado' };
      } else if (c.accion === 'rechazar') {
        const motivo = textoRequerido(c.motivo, 'el motivo del rechazo', 500);
        Object.assign(d, { estado: 'rechazado', plazo: null });
        evento('rechazado', motivo);
        aviso = { titulo: 'Tu descanso médico fue rechazado', detalle: motivo };
      } else throw new BadRequestException('Acción no válida.');
    }

    await this.repositorio.actualizar(numero, r.revision, d.estado, d);
    this.tiempo.emitir('descansos', r.dni, null, aviso && { ...aviso, ruta: '/mi-expediente/descansos-medicos' });
    return this.aApi((await this.repositorio.obtener(numero))!, u);
  }

  /** Nombres de archivo por tipo de sustento (los archivos van a la carpeta de red aparte). */
  private sustentos(valor: unknown): Record<string, string> {
    const limpio: Record<string, string> = {};
    for (const [tipo, nombre] of Object.entries((valor as Record<string, unknown>) ?? {})) {
      if (/^[a-z_]{3,30}$/.test(tipo) && typeof nombre === 'string' && nombre.trim()) limpio[tipo] = recortarTexto(nombre, 260);
    }
    return limpio;
  }

  private archivos(nombres: unknown, valor: unknown): NonNullable<DatosDescanso['archivosSustento']> {
    const archivos: NonNullable<DatosDescanso['archivosSustento']> = {};
    let total = 0;
    const permitidos = ['certificado', 'citt', 'reporte_accidente', 'constancia'];
    for (const [clave, nombre] of Object.entries(this.sustentos(nombres))) {
      if (!permitidos.includes(clave)) throw new BadRequestException('Tipo de sustento no valido.');
      const recibido = (valor as Record<string, unknown> | null)?.[clave];
      const m = typeof recibido === 'string' && recibido.length <= 7200000 ? /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(recibido) : null;
      if (!m) throw new BadRequestException(`Vuelve a seleccionar el archivo ${nombre} para cargar su contenido.`);
      const b = Buffer.from(m[2], 'base64');
      total += b.length;
      if (!b.length || b.length > 5 * 1024 * 1024 || total > 15 * 1024 * 1024) throw new BadRequestException('Cada sustento admite hasta 5 MB y el conjunto hasta 15 MB.');
      let tipo = '';
      if (/\.pdf$/i.test(nombre) && b.subarray(0,5).toString() === '%PDF-') tipo = 'application/pdf';
      if (/\.png$/i.test(nombre) && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) tipo = 'image/png';
      if (/\.jpe?g$/i.test(nombre) && b[0] === 255 && b[1] === 216) tipo = 'image/jpeg';
      if (!tipo || m[1] !== tipo) throw new BadRequestException('Adjunta un PDF o una imagen PNG/JPEG valida.');
      archivos[clave] = { nombre, tipo, contenido: b.toString('base64') };
    }
    return archivos;
  }

  async archivo(numero: number, tipo: string, u: UsuarioSesionApi) {
    const r = await this.repositorio.obtener(numero);
    if (!r || (!esGestor(u) && (!u.dni || r.dni !== u.dni))) throw new NotFoundException('Sustento no encontrado.');
    const archivo = r.datos.archivosSustento?.[tipo];
    if (!archivo || archivo.nombre !== r.datos.sustentos[tipo]) throw new NotFoundException('Este registro conserva el nombre, pero no el archivo. El colaborador debe volver a adjuntarlo.');
    return { nombre: archivo.nombre, tipo: archivo.tipo, contenido: Buffer.from(archivo.contenido, 'base64') };
  }

  private aApi(r: Registro<DatosDescanso>, u: UsuarioSesionApi) {
    const { archivosSustento: _archivos, ...publicos } = r.datos;
    const datos = esGestor(u) ? publicos : { ...publicos, diagnostico: '' };
    return { ...datos, id: `dm-${r.numero}`, numero: r.numero, revision: r.revision };
  }
}
