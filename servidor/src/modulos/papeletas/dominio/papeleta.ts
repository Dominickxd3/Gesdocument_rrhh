/**
 * Papeletas de permiso reales.
 * Origen: el sistema de papeletas actual (DB_GP_Trabajos_TEST), que solo se LEE.
 * Lo que se decide o firma en la plataforma se guarda en GesdocumentRRHH (gd.PapeletaGestion).
 */

export type EstadoPapeleta = 'pendiente' | 'aprobada' | 'rechazada' | 'anulada';
/** Decisión que RR. HH. puede tomar en la plataforma; null deshace la decisión y vuelve al estado del sistema actual. */
export type DecisionPapeleta = Exclude<EstadoPapeleta, 'pendiente'> | null;

export interface EventoPapeleta {
  accion: 'creada' | 'aprobada' | 'rechazada' | 'anulada' | 'restaurada';
  usuario: string;
  fecha: string; // AAAA-MM-DDTHH:mm:ss
  nota?: string;
}

/** Lo que recibe la aplicación (mismos nombres que el tipo Papeleta del cliente). */
export interface PapeletaApi {
  id: string;
  numero: number;
  soloConsulta?: boolean;
  anuladaEnPlataforma?: boolean;
  fecha: string; // fecha del permiso AAAA-MM-DD
  trabajador: { dni: string; nombre: string; cargo: string; area: string };
  /** "A considerar" tal como está en el sistema actual (Comisión, Compensación…). */
  consideracion: string;
  tipoPermiso: string;
  motivo: string;
  observaciones: string;
  salida: string; // HH:mm
  retorno: string | null;
  /** Duración registrada en el sistema de origen (HH:mm:ss). */
  tiempo?: string | null;
  vacaciones: { desde: string; hasta: string } | null;
  estado: EstadoPapeleta;
  historial: EventoPapeleta[];
  /** V°B° Jefe Inmediato: el jefe asignado en la ficha; si no tiene, RR. HH. (históricas: quien la firmó). */
  jefe: string;
  firmaColaborador?: { imagen: string; fecha: string };
  controlSalida?: { hora: string; usuario: string; registrado: string; nota?: string };
}

/** Fila tal como la entrega gd.vw_PapeletasPermiso (más la firma). */
export interface FilaPapeleta {
  IdPP: number;
  SoloConsulta: boolean;
  Numero: number | null;
  FechaEmision: Date | null;
  FechaPermiso: Date | null;
  Dni: string | null;
  Sede?: string | null;
  Trabajador: string | null;
  Cargo: string | null;
  Area: string | null;
  Motivo: string | null;
  Considerar: string | null;
  TipoPermiso: string | null;
  HoraSalida: Date | null;
  HoraRetorno: Date | null;
  Tiempo: Date | null;
  Observaciones: string | null;
  VacacionesDesde: Date | null;
  VacacionesHasta: Date | null;
  EstadoOrigen: string | null;
  ActivoOrigen: string | null;
  AprobadoPorJefe: string | null;
  FechaAprobacionJefe: Date | null;
  AprobadoPorRRHH: string | null;
  FechaAprobacionRRHH: Date | null;
  RazonRechazoOrigen: string | null;
  /** Quien registró la papeleta (jefe inmediato); viene de la vista desde el script 08. */
  CreadoPor?: string | null;
  /** Jefe inmediato asignado en la ficha del trabajador (gd.Trabajador.JefeDni). */
  JefeAsignado?: string | null;
  /** Nombre completo de quien aprobó en RR. HH. (AprobadoPorRRHH guarda su usuario); desde el script 08. */
  AprobadoPorRRHHNombre?: string | null;
  EstadoPlataforma: DecisionPapeleta;
  ResueltoPor: string | null;
  FechaResolucion: Date | null;
  RazonRechazoPlataforma: string | null;
  FirmaColaboradorPng: Buffer | null;
  FechaFirmaColaborador: Date | null;
  SalidaHora: Date | null;
  SalidaRegistradaPor: string | null;
  SalidaNota: string | null;
  SalidaFechaRegistro: Date | null;
}

export interface FiltroPapeletas {
  dni: string | null;
  desde: string | null;
  hasta: string | null;
}

/** Contrato de acceso a datos (patrón repositorio): la aplicación no sabe de SQL. */
export interface NuevaPapeleta {
  dni: string; fecha: string; salida: string; retorno: string | null; motivo: string; observaciones: string; consideracion: string; usuario: string;
}
export interface RepositorioPapeletas {
  crear(datos: NuevaPapeleta): Promise<number>;
  listar(filtro: FiltroPapeletas): Promise<FilaPapeleta[]>;
  obtener(idPP: number): Promise<FilaPapeleta | null>;
  guardarDecision(idPP: number, dni: string, decision: DecisionPapeleta, usuario: string, razon: string | null): Promise<void>;
  guardarFirma(idPP: number, dni: string, firmaPng: Buffer): Promise<void>;
  guardarSalida(idPP: number, dni: string, hora: string, usuario: string, nota: string | null): Promise<void>;
}

/** Token de inyección del repositorio (la implementación se elige en el módulo). */
export const REPOSITORIO_PAPELETAS = Symbol('RepositorioPapeletas');

/**
 * Estado según el sistema actual. Sus códigos de EstadoAprobacion se interpretan por su texto
 * (APROBADO, RECHAZADO, ANULADO…); ActivoPP = '0' es una papeleta anulada.
 */
export function estadoDeOrigen(fila: Pick<FilaPapeleta, 'EstadoOrigen' | 'ActivoOrigen' | 'AprobadoPorRRHH'>): EstadoPapeleta {
  if ((fila.ActivoOrigen ?? '1').trim() === '0') return 'anulada';
  const codigo = (fila.EstadoOrigen ?? '').toUpperCase();
  if (codigo.includes('ANUL')) return 'anulada';
  if (codigo.includes('RECHAZ')) return 'rechazada';
  if (codigo.includes('APROB') || fila.AprobadoPorRRHH) return 'aprobada';
  return 'pendiente';
}

/** Lo decidido en la plataforma manda sobre el sistema actual. */
export const estadoEfectivo = (fila: FilaPapeleta): EstadoPapeleta => fila.EstadoPlataforma ?? estadoDeOrigen(fila);
