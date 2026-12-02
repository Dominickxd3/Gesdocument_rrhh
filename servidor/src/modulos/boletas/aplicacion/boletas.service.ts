import { ServicioArchivosRed, enSegundoPlano } from '../../archivos-red/archivos-red.service';
import { ColaArchivosRed } from '../../archivos-red/cola-archivos-red.service';
import { ServicioTiempoReal } from '../../tiempo-real/tiempo-real.module';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { fechaHora, firmaADataUrl, firmaDesdeDataUrl } from '../../base-datos/formato';
import { REPOSITORIO_BOLETAS, estaFirmada, type BoletaApi, type FilaBoleta, type PeriodoApi, type RepositorioBoletas } from '../dominio/boleta';

const PERIODO = /^\d{6}$/;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Reglas de las boletas reales (servicio de aplicación):
 * - RR. HH. ve las boletas de un periodo; el colaborador, todas las suyas.
 * - El colaborador firma solo su boleta y una sola vez (si ya la firmó en el sistema anterior, no se vuelve a firmar).
 */
@Injectable()
export class ServicioBoletas {
  constructor(@Inject(REPOSITORIO_BOLETAS) private readonly repositorio: RepositorioBoletas, private readonly tiempo:ServicioTiempoReal,private readonly red:ServicioArchivosRed,private readonly cola:ColaArchivosRed) {}

  async cargar(periodo: unknown) {
    if(periodo != null && (typeof periodo!=='string' || !/^\d{4}(0[1-9]|1[0-2])$/.test(periodo))) throw new BadRequestException('Periodo no válido (AAAAMM).');
    const resultado=await this.repositorio.cargar(periodo as string|null ?? null);
    this.tiempo.emitir('boletas');
    // Las copias en la red (una por boleta del periodo) siguen en segundo plano: «Actualizar» responde al instante.
    const filas = await this.repositorio.listar({dni:null,periodo:periodo as string|null??null});
    enSegundoPlano(`boletas ${periodo ?? 'recientes'}`, async () => {
      // Si la red no responde, se deja para la próxima carga (las firmadas van por la cola al firmar).
      for (const f of filas) await this.red.boleta(f.IdBoleta);
    });
    return resultado;
  }

  /** RR. HH.: publica boletas en la cuenta de cada colaborador para que las revise y firme. */
  async enviar(ids: unknown): Promise<{ enviadas: number; fecha: string }> {
    if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every((id) => Number.isInteger(Number(id)) && Number(id) > 0)) {
      throw new BadRequestException('Indica las boletas a enviar.');
    }
    const enviadas = await this.repositorio.enviar([...new Set(ids.map(Number))]);
    this.tiempo.emitir('boletas');
    for (const b of enviadas) {
      this.tiempo.emitir('boletas', b.Dni, null, {
        titulo: 'Tienes una boleta nueva',
        detalle: `RR. HH. te envió tu boleta de ${MESES[b.Mes - 1] ?? ''} ${b.Anio}. Revísala y fírmala.`,
        ruta: '/mis-boletas',
      });
    }
    return { enviadas: enviadas.length, fecha: new Date().toISOString() };
  }

  /** RR. HH.: la boleta tenía un error. Anula la firma (queda en el historial), la deja pendiente y la reenvía. */
  async anularFirma(id: number, motivo: unknown, usuario: string): Promise<{ fecha: string }> {
    const texto = typeof motivo === 'string' ? motivo.trim().slice(0, 500) : '';
    if (texto.length < 5) throw new BadRequestException('Indica el motivo de la anulación.');
    const b = await this.repositorio.anularFirma(id, texto, usuario);
    if (!b) throw new ConflictException('La boleta no está firmada.');
    // Se borra de la carpeta de red el PDF que tenía la firma anulada (en segundo plano).
    this.cola.encolar({ tipo: 'boleta-anulada', referencia: String(id), usuario, descripcion: `Quitar boleta con firma anulada: ${MESES[b.Mes - 1] ?? ''} ${b.Anio} · DNI ${b.Dni}` });
    this.tiempo.emitir('boletas');
    this.tiempo.emitir('boletas', b.Dni, null, {
      titulo: `RR. HH. anuló la firma de tu boleta de ${MESES[b.Mes - 1] ?? ''} ${b.Anio}`,
      detalle: `${texto} Revísala y fírmala de nuevo.`,
      ruta: '/mis-boletas',
    });
    return { fecha: new Date().toISOString() };
  }

  async periodos(): Promise<PeriodoApi[]> {
    const hoy = new Date();
    const filas = await this.repositorio.periodos();
    return filas.map(({ Anio, Mes }) => ({
      anio: Anio,
      mes: Mes,
      estado: Anio === hoy.getFullYear() && Mes === hoy.getMonth() + 1 ? 'en_curso' : 'cerrado',
    }));
  }

  async listar(dni: string | null, periodo: string | null): Promise<BoletaApi[]> {
    if (periodo && !PERIODO.test(periodo)) throw new BadRequestException('Periodo no válido (AAAAMM).');
    const filas = await this.repositorio.listar({ dni, periodo });
    return filas.map((f) => this.aApi(f));
  }

  /** Imagen de la firma (la de la plataforma o, si no, la del sistema anterior). */
  async firma(idBoleta: number, dni: string | null = null): Promise<{ imagen: string }> {
    const firmas = await this.repositorio.firmas(idBoleta);
    if (!firmas || (dni && firmas.Dni !== dni)) throw new NotFoundException('Boleta no encontrada.');
    if(dni && !(await this.repositorio.listar({dni,periodo:null})).some(f=>f.IdBoleta===idBoleta)) throw new NotFoundException('Boleta no encontrada.');
    return { imagen: firmaADataUrl(firmas.FirmaPlataforma) || firmaADataUrl(firmas.FirmaOrigen) };
  }

  async firmar(idBoleta: number, dni: string, imagen: unknown): Promise<BoletaApi> {
    const [fila] = (await this.repositorio.listar({ dni, periodo: null })).filter((f) => f.IdBoleta === idBoleta);
    if (!fila) {
      if (await this.repositorio.firmas(idBoleta)) throw new ForbiddenException('Solo el colaborador de la boleta puede firmarla.');
      throw new NotFoundException('Boleta no encontrada.');
    }
    if (estaFirmada(fila)) throw new ConflictException('La boleta ya está firmada.');
    await this.repositorio.guardarFirma(idBoleta, dni, firmaDesdeDataUrl(imagen));
    const [actualizada] = (await this.repositorio.listar({ dni, periodo: fila.Periodo })).filter((f) => f.IdBoleta === idBoleta);
    this.tiempo.emitir('boletas',dni);
    this.cola.encolar({ tipo: 'boleta', referencia: String(idBoleta), usuario: dni, descripcion: `Boleta firmada ${fila.Periodo} · DNI ${dni}` });
    return this.aApi(actualizada);
  }

  private aApi(f: FilaBoleta): BoletaApi {
    let detalle: BoletaApi['detalle'] = null;
    try {
      detalle = f.DetalleJson ? JSON.parse(f.DetalleJson) : null;
    } catch {
      detalle = null; // detalle dañado: la boleta se lista igual
    }
    const nombre = [f.ApellidoPaterno, f.ApellidoMaterno, f.Nombres].map((x) => (x ?? '').trim()).filter(Boolean).join(' ');
    return {
      id: String(f.IdBoleta),
      numero: f.IdBoleta,
      periodo: { anio: f.Anio, mes: f.Mes },
      dni: f.Dni,
      trabajador: nombre.toUpperCase(),
      area: (f.Area ?? '').trim(),
      cargo: (f.Cargo ?? '').trim(),
      detalle,
      firma: estaFirmada(f) ? 'firmada' : 'pendiente',
      fechaFirma: f.FechaFirmaPlataforma ? fechaHora(f.FechaFirmaPlataforma) : f.FechaFirmaOrigen ? fechaHora(f.FechaFirmaOrigen) : null,
      firmadaEnPlataforma: !!f.FechaFirmaPlataforma,
      // Toda boleta del sistema actual ya fue publicada al colaborador (para firmar).
      fechaEnvio: fechaHora(f.FechaEnvio) || null,
    };
  }
}
