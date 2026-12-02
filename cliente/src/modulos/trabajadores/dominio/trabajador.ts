import { DOMICILIO, SOLO_LETRAS } from '@/compartido/formato/textos';
/** Ficha del trabajador (RF01 consultar y vincular trabajadores, RF02 gestionar jefaturas). */
export interface Trabajador {
  dni: string;
  idExpediente?: string;
  /** "APELLIDOS, NOMBRES", como en el ERP. */
  nombre: string;
  area: string;
  cargo: string;
  correo: string;
  telefono: string;
  sede: string;
  /** Rol en la plataforma (Colaborador, Seguridad, RR. HH., Administrador). */
  rol?: import('@/compartido/sesion/tipos').Rol;
  fechaIngreso: string;
  /** Jefe inmediato (RF02); los cambios quedan en `historialJefes`. */
  jefe: string;
  /** DNI del jefe inmediato (solo con datos reales del servidor). */
  jefeDni?: string;
  historialJefes: { jefe: string; desde: string }[];
  /** Domicilio real, como figura en contratos y adendas. */
  domicilio: string;
  /** Contrato vigente: lo usan las plantillas (adenda, constancia…). */
  contrato: ContratoVigente;
}

/** Modalidades que aparecen en los contratos de la empresa. */
export type ModalidadContrato = 'incremento_actividad' | 'plazo_fijo' | 'indeterminado';

export const TEXTO_MODALIDAD: Record<ModalidadContrato, string> = {
  incremento_actividad: 'Contrato de Trabajo a plazo Fijo bajo la modalidad de Incremento de Actividad',
  plazo_fijo: 'Contrato de Trabajo a plazo Fijo',
  indeterminado: 'Contrato de Trabajo a Plazo Indeterminado',
};

/** Nombre corto para mostrar en pantalla (el texto largo es el del documento legal). */
export const MODALIDAD_CORTA: Record<ModalidadContrato, string> = {
  incremento_actividad: 'Plazo fijo por incremento de actividad',
  plazo_fijo: 'Plazo fijo',
  indeterminado: 'Plazo indeterminado',
};

export interface ContratoVigente {
  asignacionFamiliar?: boolean | null;
  fuenteRemuneracion?: string | null;
  horario1?: string;
  horario2?: string;
  funciones?: string[];
  confianza?: boolean;
  adendaVendedor?: boolean;
  /** Cuál adenda de obligaciones del cargo (id del catálogo de documentos). */
  adendaObligaciones?: string;
  meses?: number;
  modalidad: ModalidadContrato;
  /** Fecha en que se suscribió el contrato (AAAA-MM-DD). */
  fecha: string;
  /** Cargo que figura en el contrato (cláusula segunda). */
  cargo: string;
  remuneracion: number;
  /** Cláusula del contrato donde se pactó la remuneración. */
  clausulaRemuneracion: 'tercera' | 'cuarta' | 'sexta';
}

/** "QUISPE ROJAS, JOSÉ" → "José Quispe Rojas" */
export function nombreLegible(nombre: string) {
  const [apellidos, nombres = ''] = nombre.split(',');
  const capital = (t: string) => t.toLowerCase().replace(/(^|\s)\S/g, (l) => l.toUpperCase());
  return capital(`${nombres.trim()} ${apellidos.trim()}`.trim());
}

/** "QUISPE ROJAS, JOSÉ" → "JQ" */
export function iniciales(nombre: string) {
  const [apellidos, nombres = ''] = nombre.split(',');
  return `${nombres.trim()[0] ?? ''}${apellidos.trim()[0] ?? ''}`;
}

/** ¿Tiene un domicilio real? Los que armó la primera sincronización sin calle empiezan con coma y no cuentan. */
export const tieneDomicilio = (t: { domicilio?: string | null } | undefined) => !!t?.domicilio?.trim() && !t.domicilio.trim().startsWith(',');

/** Departamentos del Perú (y la Provincia Constitucional del Callao), para elegir sin errores de escritura. */
export const DEPARTAMENTOS_PERU = [
  'AMAZONAS', 'ÁNCASH', 'APURÍMAC', 'AREQUIPA', 'AYACUCHO', 'CAJAMARCA', 'CALLAO', 'CUSCO', 'HUANCAVELICA', 'HUÁNUCO', 'ICA',
  'JUNÍN', 'LA LIBERTAD', 'LAMBAYEQUE', 'LIMA', 'LORETO', 'MADRE DE DIOS', 'MOQUEGUA', 'PASCO', 'PIURA', 'PUNO', 'SAN MARTÍN',
  'TACNA', 'TUMBES', 'UCAYALI',
];

export interface PartesDomicilio {
  /** Calle o avenida, número (o manzana y lote) y urbanización. */
  direccion: string;
  distrito: string;
  provincia: string;
  departamento: string;
}

/** Faltantes de un domicilio por partes (vacío = completo). Una parte con caracteres no permitidos cuenta como faltante. */
export const faltaEnDomicilio = (p: PartesDomicilio): string[] =>
  [
    (p.direccion.trim().length < 5 || !DOMICILIO.test(p.direccion.trim())) && 'la dirección',
    (!p.distrito.trim() || !SOLO_LETRAS.test(p.distrito.trim())) && 'el distrito',
    (!p.provincia.trim() || !SOLO_LETRAS.test(p.provincia.trim())) && 'la provincia',
    !p.departamento.trim() && 'el departamento',
  ].filter((x): x is string => !!x);

/** Mismo formato que la sincronización: «DIRECCIÓN, DISTRITO, PROVINCIA, DEPARTAMENTO». */
export const armarDomicilio = (p: PartesDomicilio) =>
  [p.direccion, p.distrito, p.provincia, p.departamento].map((x) => x.trim().replace(/\s+/g, ' ').toLocaleUpperCase('es-PE')).join(', ');
