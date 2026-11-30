import { aDiaLocal } from '@/compartido/formato/fechas';
/**
 * Modelo y reglas de descansos médicos (prototipo de diseño).
 * Basado en el informe: RF13, RF14, CUS19–CUS28 y el BPMN de descansos médicos.
 */

/**
 * aviso: el trabajador avisó la ausencia; falta presentar sustentos (plazo 3 días hábiles).
 * pendiente_revision: sustentos recibidos; RR. HH. debe revisarlos.
 * observado: falta documentación; el trabajador debe regularizar (plazo 1 día hábil).
 * aprobado / rechazado: resultado final.
 */
export type EstadoDescanso = 'aviso' | 'pendiente_revision' | 'observado' | 'aprobado' | 'rechazado';

export const ESTADOS_DESCANSO: { valor: EstadoDescanso; etiqueta: string }[] = [
  { valor: 'aviso', etiqueta: 'Aviso registrado' },
  { valor: 'pendiente_revision', etiqueta: 'Pendiente de revisión' },
  { valor: 'observado', etiqueta: 'Observado' },
  { valor: 'aprobado', etiqueta: 'Aprobado' },
  { valor: 'rechazado', etiqueta: 'Rechazado' },
];

export const etiquetaEstado = (e: EstadoDescanso) => ESTADOS_DESCANSO.find((x) => x.valor === e)?.etiqueta ?? e;

/**
 * Casos de descanso médico (normativa peruana). Cada uno pide sus propios sustentos (ver `sustentosPara`).
 * 'accidente' es el accidente fuera del trabajo (se conserva el valor por los registros ya guardados).
 */
export type TipoDescanso = 'enfermedad' | 'accidente' | 'accidente_trabajo' | 'maternidad';

export const TIPOS_DESCANSO: { valor: TipoDescanso; etiqueta: string; icono: string; ayuda: string }[] = [
  { valor: 'enfermedad', etiqueta: 'Enfermedad', icono: 'pi pi-heart', ayuda: 'Gripe, infección, operación u otra enfermedad.' },
  { valor: 'accidente', etiqueta: 'Accidente fuera del trabajo', icono: 'pi pi-exclamation-triangle', ayuda: 'En tu casa, en la calle o en otro lugar, fuera de tus labores.' },
  {
    valor: 'accidente_trabajo',
    etiqueta: 'Accidente en el trabajo',
    icono: 'pi pi-briefcase',
    ayuda: 'Mientras trabajabas o cumpliendo un encargo de la empresa. Lo atiende el seguro de riesgo (SCTR).',
  },
  {
    valor: 'maternidad',
    etiqueta: 'Embarazo (pre y post natal)',
    icono: 'pi pi-users',
    ayuda: 'Son 98 días: 49 antes y 49 después del parto (Ley 26644). Puedes pasar días de antes para después.',
  },
];

export const etiquetaTipo = (t: TipoDescanso) => TIPOS_DESCANSO.find((x) => x.valor === t)?.etiqueta ?? t;
export const ayudaTipo = (t: TipoDescanso) => TIPOS_DESCANSO.find((x) => x.valor === t)?.ayuda ?? '';

export type TipoSustento = 'certificado' | 'citt' | 'reporte_accidente' | 'constancia';

/** Catálogo de sustentos, con nombres que cualquiera entiende y qué debe tener cada uno. */
export const SUSTENTOS: { tipo: TipoSustento; etiqueta: string; ayuda: string }[] = [
  {
    tipo: 'certificado',
    etiqueta: 'Descanso médico firmado por el doctor',
    ayuda: 'El certificado que te dio el doctor (o el CITT si te atendió EsSalud). Debe decir tu nombre, los días de descanso, la fecha, y el nombre, número de colegiatura (CMP), firma y sello del doctor.',
  },
  {
    tipo: 'citt',
    etiqueta: 'CITT de EsSalud',
    ayuda: 'Certificado de Incapacidad Temporal para el Trabajo. Lo da EsSalud; si te atendiste en una clínica o con un doctor particular, lleva tu certificado a EsSalud para que lo cambie por el CITT (canje).',
  },
  {
    tipo: 'reporte_accidente',
    etiqueta: 'Informe de la atención del accidente',
    ayuda: 'Constancia de la clínica del seguro SCTR (o del centro que te atendió) que indique que fue un accidente de trabajo.',
  },
  {
    tipo: 'constancia',
    etiqueta: 'Receta o comprobante de la consulta',
    ayuda: 'Receta, boleta o constancia de atención de la clínica. Ayuda a RR. HH. a comprobar el descanso.',
  },
];

export const etiquetaSustento = (t: TipoSustento) => SUSTENTOS.find((s) => s.tipo === t)?.etiqueta ?? 'Documento';

/** Desde el día 21 de descanso en el año paga EsSalud (subsidio) y exige el CITT. */
export const DIAS_PAGA_EMPLEADOR = 20;

export interface SustentoPedido {
  tipo: TipoSustento;
  etiqueta: string;
  ayuda: string;
  obligatorio: boolean;
  /** Por qué se pide en este caso (se muestra al trabajador). */
  motivo?: string;
}

/** Sustentos que corresponden al caso: dependen del tipo de descanso y de cuántos días son. */
export function sustentosPara(tipo: TipoDescanso, dias: number): SustentoPedido[] {
  const pedir = (t: TipoSustento, obligatorio: boolean, motivo?: string): SustentoPedido => ({
    ...SUSTENTOS.find((s) => s.tipo === t)!,
    obligatorio,
    motivo,
  });
  const largo = dias > DIAS_PAGA_EMPLEADOR;
  const cittPorDias = pedir(
    'citt',
    largo,
    largo
      ? `Son más de ${DIAS_PAGA_EMPLEADOR} días: desde el día ${DIAS_PAGA_EMPLEADOR + 1} paga EsSalud y pide el CITT.`
      : `Solo es obligatorio si tus descansos del año pasan de ${DIAS_PAGA_EMPLEADOR} días.`,
  );
  switch (tipo) {
    case 'maternidad':
      return [
        pedir('citt', true, 'Para el descanso por maternidad, EsSalud entrega el CITT de maternidad.'),
        pedir('certificado', false, 'Si lo tienes, el certificado del doctor con la fecha probable de parto.'),
      ];
    case 'accidente_trabajo':
      return [pedir('certificado', true), pedir('reporte_accidente', true), cittPorDias, pedir('constancia', false)];
    default:
      return [pedir('certificado', true), cittPorDias, pedir('constancia', false)];
  }
}

/** ¿Ya presentó todo lo obligatorio para su caso? */
export const sustentosCompletos = (d: { tipo: TipoDescanso; inicio: string; fin: string; sustentos: Partial<Record<TipoSustento, string>> }) =>
  sustentosPara(d.tipo, diasPeriodo(d.inicio, d.fin))
    .filter((s) => s.obligatorio)
    .every((s) => !!d.sustentos[s.tipo]);

export interface Trabajador {
  dni: string;
  nombre: string;
  cargo: string;
  area: string;
}

export interface EventoHistorial {
  accion: 'aviso' | 'sustento' | 'verificado' | 'observado' | 'aprobado' | 'rechazado';
  usuario: string;
  fecha: string;
  nota?: string;
}

export interface Descanso {
  id: string;
  numero: number;
  trabajador: Trabajador;
  tipo: TipoDescanso;
  /** AAAA-MM-DD */
  inicio: string;
  fin: string;
  centroMedico: string;
  /** Confidencial: solo RR. HH. (RNF02). */
  diagnostico: string;
  /** Nombre del archivo recibido por tipo de sustento; ausente = no presentado. */
  sustentos: Partial<Record<TipoSustento, string>>;
  /** RR. HH. comprobó la veracidad en el portal correspondiente. */
  verificado: boolean;
  /** Fecha límite (AAAA-MM-DD) para que el trabajador presente o regularice. */
  plazo: string | null;
  /** Periodo que RR. HH. reconoce al aprobar; puede ser menor al solicitado. */
  reconocido: { inicio: string; fin: string } | null;
  estado: EstadoDescanso;
  historial: EventoHistorial[];
  /** Versión en la base (evita pisar cambios de otra persona). Ausente en los datos de prueba. */
  revision?: number;
}

export interface DatosAviso {
  trabajador: Trabajador;
  tipo: TipoDescanso;
  inicio: string;
  fin: string;
  centroMedico: string;
  diagnostico: string;
  sustentos: Partial<Record<TipoSustento, string>>;
}

/** Plazos configurados del BPMN, en días hábiles. */
export const PLAZO_PRESENTAR = 3;
export const PLAZO_REGULARIZAR = 1;

const aFecha = (iso: string) => new Date(`${iso}T12:00:00`);
const aIso = aDiaLocal;

/** Días calendario del periodo, incluyendo inicio y fin. */
export function diasPeriodo(inicio: string, fin: string): number {
  if (!inicio || !fin) return 0;
  const dias = Math.round((aFecha(fin).getTime() - aFecha(inicio).getTime()) / 86400000) + 1;
  return dias > 0 ? dias : 0;
}

/** Suma días hábiles (lunes a viernes). */
export function sumarDiasHabiles(desde: string, dias: number): string {
  const d = aFecha(desde);
  let restantes = dias;
  while (restantes > 0) {
    d.setDate(d.getDate() + 1);
    const dia = d.getDay();
    if (dia !== 0 && dia !== 6) restantes--;
  }
  return aIso(d);
}

/** Días que faltan para el plazo (negativo = vencido); null si no espera al trabajador. */
export function diasParaPlazo(descanso: Descanso, hoy: string): number | null {
  if (!descanso.plazo || (descanso.estado !== 'aviso' && descanso.estado !== 'observado')) return null;
  return Math.round((aFecha(descanso.plazo).getTime() - aFecha(hoy).getTime()) / 86400000);
}


const formatoCorto = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: 'short' });
export const fechaCorta = (iso: string) => formatoCorto.format(aFecha(iso)).replace('.', '');

export function validarAviso(datos: DatosAviso): Partial<Record<keyof DatosAviso, string>> {
  const errores: Partial<Record<keyof DatosAviso, string>> = {};
  if (!datos.trabajador.dni) errores.trabajador = 'Elige un trabajador.';
  if (!datos.inicio) errores.inicio = 'Indica la fecha de inicio.';
  if (!datos.fin) errores.fin = 'Indica la fecha de fin.';
  if (datos.inicio && datos.fin && diasPeriodo(datos.inicio, datos.fin) === 0)
    errores.fin = 'La fecha de fin debe ser igual o posterior al inicio.';
  return errores;
}
