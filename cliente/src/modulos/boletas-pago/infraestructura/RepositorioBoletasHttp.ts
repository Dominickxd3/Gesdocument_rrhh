import { pedir } from '@/compartido/api/pedir';
import {
  clavePeriodo,
  type Boleta,
  type BoletaDePeriodo,
  type ConceptoBoleta,
  type ConfiguracionBoletas,
  type DetalleBoleta,
  type Periodo,
  type RepositorioBoletas,
} from '../dominio/boleta';

/**
 * Boletas reales a través del servidor de la plataforma.
 * El servidor las lee del sistema de boletas actual (BoletaRRHH) y guarda en GesdocumentRRHH la firma hecha aquí.
 * Enviar y revertir firmas sigue en el sistema de boletas actual (no se escribe en su base).
 */

interface ConceptoOrigen {
  concepto?: string;
  monto?: number;
  movim?: string;
}

/** detalle_json del sistema de boletas actual (DetalleNomina). */
interface DetalleOrigen {
  situacion?: string;
  fIngreso?: string;
  fCese?: string;
  tipoTrabajador?: string;
  regimenPensionario?: string;
  cuspp?: string;
  diasLab?: number;
  diasNL?: number;
  diasSub?: number;
  condicion?: string;
  totHoras?: number;
  minutos?: number;
  horasExtra?: number;
  minutosSob?: number;
  sdoBasico?: number;
  centroCostos?: string;
  ocupacion?: string;
  otrosEmpRta5ta?: string;
  periodoPlanilla?: string;
  ingresos?: ConceptoOrigen[];
  descuentos?: ConceptoOrigen[];
  aportesTrabajador?: ConceptoOrigen[];
  aportes?: ConceptoOrigen[];
}

interface BoletaApi {
  id: string;
  numero: number;
  periodo: { anio: number; mes: number };
  dni: string;
  trabajador: string;
  area: string;
  cargo: string;
  detalle: DetalleOrigen | null;
  firma: 'pendiente' | 'firmada';
  fechaFirma: string | null;
  fechaEnvio: string | null;
}

const conceptos = (lista?: ConceptoOrigen[]): ConceptoBoleta[] =>
  (lista ?? []).map((c) => ({ concepto: c.concepto ?? '', monto: Number(c.monto) || 0, movimiento: c.movim || undefined }));

const numero = (valor: unknown) => Number(valor) || 0;

/** Detalle del sistema actual → detalle de la boleta de la plataforma (mismos campos que la boleta PDF). */
export const aDetalle = (d: DetalleOrigen | null): DetalleBoleta => ({
  situacion: d?.situacion ?? '',
  fechaIngreso: d?.fIngreso ?? '',
  fechaCese: d?.fCese ?? '',
  tipoTrabajador: d?.tipoTrabajador ?? '',
  regimenPensionario: d?.regimenPensionario ?? '',
  cuspp: d?.cuspp ?? '',
  diasLaborados: numero(d?.diasLab),
  diasNoLaborados: numero(d?.diasNL),
  diasSubsidiados: numero(d?.diasSub),
  condicion: d?.condicion ?? '',
  totalHoras: numero(d?.totHoras),
  minutos: numero(d?.minutos),
  horasSobretiempo: numero(d?.horasExtra),
  minutosSobretiempo: numero(d?.minutosSob),
  sueldoBasico: numero(d?.sdoBasico),
  centroCostos: d?.centroCostos ?? '',
  ocupacion: d?.ocupacion ?? '',
  otrosEmpleadoresRenta5ta: d?.otrosEmpRta5ta ?? '',
  periodoPlanilla: d?.periodoPlanilla ?? '',
  ingresos: conceptos(d?.ingresos),
  descuentos: conceptos(d?.descuentos),
  aportesTrabajador: conceptos(d?.aportesTrabajador),
  aportesEmpleador: conceptos(d?.aportes),
});

const aBoleta = (b: BoletaApi): Boleta => ({
  id: b.id,
  numero: b.numero,
  periodo: b.periodo,
  dni: b.dni,
  trabajador: b.trabajador,
  usuario: '',
  area: b.area,
  cargo: b.cargo,
  detalle: aDetalle(b.detalle),
  firma: b.firma,
  fechaFirma: b.fechaFirma,
  firmaColaborador: null, // la imagen se pide al abrir la boleta (obtenerFirma)
  // Las boletas del sistema actual ya están publicadas al colaborador.
  estadoEnvio: b.fechaEnvio || b.firma === 'firmada' ? 'enviado' : 'no_enviado',
  fechaEnvio: b.fechaEnvio,
});

export class RepositorioBoletasHttp implements RepositorioBoletas {
  readonly permiteGestionar = false;
  private periodos: Periodo[] | null = null;

  /** La configuración (firma del representante y datos de la empresa) sigue guardada en este navegador. */
  constructor(private readonly configuracionLocal: Pick<RepositorioBoletas, 'obtenerConfiguracion' | 'guardarConfiguracion'>) {}

  obtenerConfiguracion(): Promise<ConfiguracionBoletas> {
    return this.configuracionLocal.obtenerConfiguracion();
  }

  guardarConfiguracion(configuracion: ConfiguracionBoletas): Promise<void> {
    return this.configuracionLocal.guardarConfiguracion(configuracion);
  }

  async listarPeriodos(): Promise<Periodo[]> {
    this.periodos = await pedir<Periodo[]>('/boletas/periodos');
    return this.periodos;
  }

  async listarBoletas(periodo: Periodo): Promise<Boleta[]> {
    const lista = await pedir<BoletaApi[]>(periodo.anio ? `/boletas?periodo=${clavePeriodo(periodo).replace('-', '')}` : '/boletas');
    return lista.map(aBoleta);
  }

  async listarBoletasDe(dni: string): Promise<BoletaDePeriodo[]> {
    const [lista, periodos] = await Promise.all([pedir<BoletaApi[]>(`/boletas?dni=${encodeURIComponent(dni)}`), this.listarPeriodos()]);
    return lista.map((b) => ({
      periodo: periodos.find((p) => p.anio === b.periodo.anio && p.mes === b.periodo.mes) ?? { ...b.periodo, estado: 'cerrado' },
      boleta: aBoleta(b),
    }));
  }

  async obtenerFirma(_periodo: Periodo, id: string): Promise<string | null> {
    const { imagen } = await pedir<{ imagen: string }>(`/boletas/${encodeURIComponent(id)}/firma`);
    return imagen || null;
  }

  async firmar(_periodo: Periodo, id: string, firmaImagen: string, dni: string): Promise<string> {
    const boleta = await pedir<BoletaApi>(`/boletas/${encodeURIComponent(id)}/firma`, {
      method: 'POST',
      body: JSON.stringify({ dni, imagen: firmaImagen }),
    });
    return boleta.fechaFirma ?? '';
  }

  /** Publica las boletas en la cuenta de cada colaborador; devuelve la fecha del envío. */
  async enviar(_periodo: Periodo, ids: string[]): Promise<string> {
    const { fecha } = await pedir<{ enviadas: number; fecha: string }>('/boletas/enviar', {
      method: 'POST',
      body: JSON.stringify({ ids: ids.map(Number) }),
    });
    return fecha;
  }

  async revertirFirma(_periodo: Periodo, id: string, motivo: string): Promise<void> {
    await pedir(`/boletas/${encodeURIComponent(id)}/anular-firma`, { method: 'POST', body: JSON.stringify({ motivo }) });
  }
}
