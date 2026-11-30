/**
 * Boletas de pago reales.
 * Origen: el sistema de boletas actual (BoletaRRHH), que solo se LEE: boleta, su detalle y la firma ya hecha allí.
 * La firma que el colaborador hace en la plataforma se guarda en GesdocumentRRHH (gd.BoletaFirma).
 */

/** Detalle tal como lo guarda el sistema actual en detalle_json (calculado por el ERP con rpt_BolePagoPlame). */
export interface DetalleBoletaOrigen {
  [campo: string]: unknown;
}

/** Lo que recibe la aplicación (el cliente lo adapta a su modelo de boleta). */
export interface BoletaApi {
  id: string;
  numero: number;
  periodo: { anio: number; mes: number };
  dni: string;
  trabajador: string; // "APELLIDOS NOMBRES" en mayúsculas, como en la boleta
  area: string;
  cargo: string;
  detalle: DetalleBoletaOrigen | null;
  firma: 'pendiente' | 'firmada';
  fechaFirma: string | null;
  /** true si se firmó en esta plataforma (si no, en el sistema de boletas anterior). */
  firmadaEnPlataforma: boolean;
  fechaEnvio: string | null;
}

export interface PeriodoApi {
  anio: number;
  mes: number;
  estado: 'en_curso' | 'cerrado';
}

export interface FilaBoleta {
  IdBoleta: number;
  Dni: string;
  ApellidoPaterno: string | null;
  ApellidoMaterno: string | null;
  Nombres: string | null;
  Area: string | null;
  Cargo: string | null;
  Periodo: string;
  Anio: number;
  Mes: number;
  EstadoOrigen: string | null;
  FechaFirmaOrigen: Date | null;
  EnviadaPorCorreo: boolean | null;
  FechaEnvio: Date | null;
  FechaCreacion: Date | null;
  FechaFirmaPlataforma: Date | null;
  DetalleJson: string | null;
}

export interface FirmasBoleta {
  Dni: string;
  FirmaOrigen: string | null;
  FirmaPlataforma: Buffer | null;
}

export interface FiltroBoletas {
  dni: string | null;
  periodo: string | null; // AAAAMM
}

/** Contrato de acceso a datos (patrón repositorio). */
export interface RepositorioBoletas {
  /** sinPlanilla: el ERP todavía no tiene la planilla mensual del periodo (no se cargó nada). */
  cargar(periodo: string | null): Promise<{ boletas: number; firmasConservadas: number; sinPlanilla?: boolean }>;

  periodos(): Promise<{ Anio: number; Mes: number }[]>;
  listar(filtro: FiltroBoletas): Promise<FilaBoleta[]>;
  firmas(idBoleta: number): Promise<FirmasBoleta | null>;
  guardarFirma(idBoleta: number, dni: string, firmaPng: Buffer): Promise<void>;
  /** Publica las boletas en la cuenta del colaborador (FechaEnvio). Devuelve las que se marcaron. */
  enviar(ids: number[]): Promise<{ Dni: string; Anio: number; Mes: number }[]>;
  /**
   * Anula la firma (de la plataforma o del sistema anterior): la guarda en gd.BoletaFirmaAnulada,
   * deja la boleta pendiente y la publica de nuevo. null si la boleta no está firmada.
   */
  anularFirma(id: number, motivo: string, usuario: string): Promise<{ Dni: string; Anio: number; Mes: number } | null>;
}

export const REPOSITORIO_BOLETAS = Symbol('RepositorioBoletas');

/** Firmada si lo estaba en el sistema anterior (estado FIRMADA) o si se firmó en la plataforma. */
export const estaFirmada = (f: Pick<FilaBoleta, 'EstadoOrigen' | 'FechaFirmaPlataforma'>) =>
  (f.EstadoOrigen ?? '').toUpperCase() === 'FIRMADA' || !!f.FechaFirmaPlataforma;
