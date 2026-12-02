import { ColaArchivosRed } from '../../archivos-red/cola-archivos-red.service';
import { ServicioTiempoReal, type AvisoColaborador } from '../../tiempo-real/tiempo-real.module';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { fecha, fechaHora, firmaADataUrl, firmaDesdeDataUrl, hora, textoOpcional, validarFecha, validarHora, validarDocumento } from '../../base-datos/formato';
import {
  REPOSITORIO_PAPELETAS,
  estadoDeOrigen,
  estadoEfectivo,
  type DecisionPapeleta,
  type EventoPapeleta,
  type FilaPapeleta,
  type PapeletaApi,
  type RepositorioPapeletas,
} from '../dominio/papeleta';

/** ¿Seguridad de `sede` ve la papeleta de un trabajador de `sedeTrabajador`? (misma regla que su pantalla) */
const sedeVisible = (sede: string | null | undefined, sedeTrabajador: string | null | undefined) =>
  !sede?.trim() || !sedeTrabajador?.trim() || sedeTrabajador.trim() === sede.trim();

const DECISIONES: DecisionPapeleta[] = ['aprobada', 'rechazada', 'anulada', null];

/**
 * Reglas de las papeletas reales (servicio de aplicación):
 * - RR. HH. aprueba, rechaza o anula; "null" deshace la decisión de la plataforma.
 * - El colaborador firma solo su papeleta, solo si está aprobada y una sola vez.
 * - Seguridad registra la salida solo de papeletas aprobadas.
 */
@Injectable()
export class ServicioPapeletas {
  constructor(@Inject(REPOSITORIO_PAPELETAS) private readonly repositorio: RepositorioPapeletas, private readonly tiempo:ServicioTiempoReal,private readonly cola:ColaArchivosRed) {}

  async crear(cuerpo: Record<string, unknown>, usuario: string): Promise<PapeletaApi> {
    const fechaPermiso=validarFecha(cuerpo.fecha,'Fecha del permiso');
    const motivo=textoOpcional(cuerpo.motivo,120,'El motivo');
    if(!fechaPermiso || !motivo) throw new BadRequestException('Indica fecha y motivo del permiso.');
    const salida=validarHora(cuerpo.salida);
    const retorno=cuerpo.retorno===null ? null : validarHora(cuerpo.retorno);
    if(retorno && retorno<=salida) throw new BadRequestException('El retorno debe ser posterior a la salida.');
    const id=await this.repositorio.crear({dni:validarDocumento(cuerpo.dni),fecha:fechaPermiso,salida,retorno,motivo,
      observaciones:textoOpcional(cuerpo.observaciones,300,'Las observaciones')??'',consideracion:textoOpcional(cuerpo.consideracion,100,'La consideración')??'',usuario});
    return this.publicar((await this.repositorio.obtener(id))!);
  }

  /**
   * Papeletas aprobadas que ve Seguridad (CUS17): las de su sede y las de trabajadores sin sede registrada
   * (para no ocultar salidas). Un vigilante sin sede asignada ve las de todas las sedes.
   */
  async paraSeguridad(sede: string | null, desde: unknown, hasta: unknown) {
    const filas=await this.repositorio.listar({dni:null,desde:validarFecha(desde,'Desde'),hasta:validarFecha(hasta,'Hasta')});
    return filas.filter(f=>!f.SoloConsulta && estadoEfectivo(f)==='aprobada' && sedeVisible(sede,f.Sede)).map(f=>this.aApi(f));
  }
  async registrarSalidaSeguridad(id:number,horaSalida:unknown,nota:unknown,usuario:string,sede:string|null) {
    const fila=await this.existente(id);
    if(!sedeVisible(sede,fila.Sede)) throw new ForbiddenException('No tienes acceso a esta sede.');
    return this.registrarSalida(id,horaSalida,nota,usuario);
  }

  async listar(dni: string | null, desde: unknown, hasta: unknown): Promise<PapeletaApi[]> {
    const inicio = validarFecha(desde, 'Fecha desde');
    const fin = validarFecha(hasta, 'Fecha hasta');
    const filas = await this.repositorio.listar({ dni, desde: inicio, hasta: fin });
    return filas.map((f) => this.aApi(f));
  }

  async resolver(idPP: number, decision: unknown, razon: unknown, usuario: string): Promise<PapeletaApi> {
    if (!DECISIONES.includes(decision as DecisionPapeleta)) throw new BadRequestException('Decisión no válida.');
    const motivo = textoOpcional(razon, 500, 'El motivo');
    if (decision === 'rechazada' && !motivo) throw new BadRequestException('Indica el motivo del rechazo.');
    const fila = await this.repositorio.obtener(idPP);
    if (!fila) throw new NotFoundException('Papeleta no encontrada.');
    // Las historicas mantienen sus datos y firmas originales: solo se permite anular
    // en la plataforma o deshacer esa anulacion local, nunca aprobarlas ni rechazarlas.
    if (fila.SoloConsulta && decision !== 'anulada' && !(decision === null && fila.EstadoPlataforma === 'anulada')) {
      throw new ConflictException('La papeleta historica solo permite anular o restaurar una anulacion de esta plataforma.');
    }
    if (decision === 'anulada' && estadoEfectivo(fila) === 'anulada') throw new ConflictException('La papeleta ya esta anulada.');
    await this.repositorio.guardarDecision(idPP, fila.Dni ?? '', decision as DecisionPapeleta, usuario, motivo);
    const numero = `N° ${String(fila.Numero ?? idPP).padStart(4, '0')}`;
    const aviso =
      decision === 'aprobada'
        ? { titulo: `Tu papeleta ${numero} fue aprobada`, detalle: 'Fírmala para mostrarla en vigilancia al salir.', ruta: '/papeletas-permiso' }
        : decision === 'rechazada'
          ? { titulo: `Tu papeleta ${numero} fue rechazada`, detalle: motivo ?? undefined, ruta: '/papeletas-permiso' }
          : undefined; // las anuladas no se muestran al colaborador
    return this.publicar((await this.repositorio.obtener(idPP))!, aviso);
  }

  async firmar(idPP: number, dni: string, imagen: unknown): Promise<PapeletaApi> {
    const fila = await this.existente(idPP);
    if ((fila.Dni ?? '') !== dni) throw new ForbiddenException('Solo el colaborador de la papeleta puede firmarla.');
    if (estadoEfectivo(fila) !== 'aprobada') throw new ConflictException('La papeleta aún no está aprobada por RR. HH.');
    if (fila.FirmaColaboradorPng) throw new ConflictException('La papeleta ya está firmada.');
    await this.repositorio.guardarFirma(idPP, dni, firmaDesdeDataUrl(imagen));
    return this.publicar((await this.repositorio.obtener(idPP))!);
  }

  async registrarSalida(idPP: number, horaSalida: unknown, nota: unknown, usuario: string): Promise<PapeletaApi> {
    const fila = await this.existente(idPP);
    if (estadoEfectivo(fila) !== 'aprobada') throw new ConflictException('Solo se registra la salida de papeletas aprobadas.');
    if (fila.SalidaHora) throw new ConflictException('La salida de esta papeleta ya fue registrada.');
    await this.repositorio.guardarSalida(idPP, fila.Dni ?? '', validarHora(horaSalida), usuario, textoOpcional(nota, 200, 'La nota'));
    return this.publicar((await this.repositorio.obtener(idPP))!);
  }

  private async publicar(f: FilaPapeleta, aviso?: AvisoColaborador) {
    this.tiempo.emitir('papeletas', (f.Dni ?? '').trim() || undefined, f.Sede, aviso);
    // La copia en la red no bloquea la respuesta ni el aviso en tiempo real.
    this.cola.encolar({ tipo: 'papeleta', referencia: String(f.IdPP), descripcion: `Papeleta N° ${String(f.Numero ?? f.IdPP).padStart(4, '0')} · DNI ${(f.Dni ?? '').trim()}` });
    return this.aApi(f);
  }
  private async existente(idPP: number): Promise<FilaPapeleta> {
    const fila = await this.repositorio.obtener(idPP);
    if (!fila) throw new NotFoundException('Papeleta no encontrada.');
    if (fila.SoloConsulta) throw new ConflictException('La papeleta histórica es de solo consulta.');
    return fila;
  }

  /** Fila de la base → papeleta de la aplicación, con su historial armado desde ambos sistemas. */
  private aApi(f: FilaPapeleta): PapeletaApi {
    const historial: EventoPapeleta[] = [];
    // Quien registró la papeleta es el jefe inmediato (V°B° Jefe Inmediato); quien aprobó, RR. HH. (V°B° Gestión Humana).
    const rrhh = f.AprobadoPorRRHHNombre || f.AprobadoPorRRHH || 'RR. HH.';
    const registro = (f.CreadoPor || f.AprobadoPorJefe || '').trim();
    const asignado = (f.JefeAsignado || '').trim();
    // V°B° Jefe Inmediato: el jefe asignado en la ficha; si no tiene, RR. HH. (quien la registró o aprobó).
    // Las históricas conservan a quien la firmó en su momento.
    const jefeInmediato = f.SoloConsulta ? registro || asignado || rrhh : asignado || registro || rrhh;
    const jefe = registro || rrhh;
    if (f.FechaEmision) historial.push({ accion: 'creada', usuario: jefe, fecha: fechaHora(f.FechaEmision) });
    const origen = estadoDeOrigen(f);
    if (origen === 'aprobada')
      historial.push({ accion: 'aprobada', usuario: rrhh, fecha: fechaHora(f.FechaAprobacionRRHH ?? f.FechaEmision) });
    if (origen === 'rechazada')
      historial.push({ accion: 'rechazada', usuario: rrhh, fecha: fechaHora(f.FechaAprobacionRRHH ?? f.FechaEmision), nota: f.RazonRechazoOrigen ?? undefined });
    if (origen === 'anulada') historial.push({ accion: 'anulada', usuario: 'Sistema de papeletas', fecha: fechaHora(f.FechaEmision) });
    if (f.FechaResolucion && f.ResueltoPor) {
      historial.push({
        accion: f.EstadoPlataforma ?? 'restaurada',
        usuario: f.ResueltoPor,
        fecha: fechaHora(f.FechaResolucion),
        nota: f.RazonRechazoPlataforma ?? undefined,
      });
    }

    const vacaciones = f.VacacionesDesde && f.VacacionesHasta ? { desde: fecha(f.VacacionesDesde), hasta: fecha(f.VacacionesHasta) } : null;
    return {
      id: String(f.IdPP),
      soloConsulta: !!f.SoloConsulta,
      anuladaEnPlataforma: f.EstadoPlataforma === 'anulada',
      numero: f.Numero ?? f.IdPP,
      fecha: fecha(f.FechaPermiso),
      trabajador: { dni: f.Dni ?? '', nombre: (f.Trabajador ?? '').trim(), cargo: (f.Cargo ?? '').trim(), area: (f.Area ?? '').trim() },
      consideracion: (f.Considerar ?? '').trim(),
      tipoPermiso: (f.TipoPermiso ?? '').trim(),
      motivo: (f.Motivo ?? '').trim(),
      observaciones: (f.Observaciones ?? '').trim(),
      salida: hora(f.HoraSalida),
      tiempo: f.Tiempo ? f.Tiempo.toISOString().slice(11, 19) : null,
      // En el sistema actual, retorno 00:00 significa que no regresa ese día.
      retorno: f.HoraRetorno && hora(f.HoraRetorno) !== '00:00' ? hora(f.HoraRetorno) : null,
      vacaciones,
      estado: estadoEfectivo(f),
      historial,
      jefe: jefeInmediato,
      firmaColaborador: f.FirmaColaboradorPng
        ? { imagen: firmaADataUrl(f.FirmaColaboradorPng), fecha: fechaHora(f.FechaFirmaColaborador) }
        : undefined,
      controlSalida: f.SalidaHora
        ? { hora: hora(f.SalidaHora), usuario: f.SalidaRegistradaPor ?? '', registrado: fechaHora(f.SalidaFechaRegistro), nota: f.SalidaNota ?? undefined }
        : undefined,
    };
  }
}
