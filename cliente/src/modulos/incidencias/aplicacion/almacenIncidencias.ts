import { archivarRegistro } from '@/compartido/documentos/archivosRed';
import { pedir } from '@/compartido/api/pedir';
import { notificar } from '@/compartido/notificaciones/notificaciones';
import { escucharActualizaciones } from '@/compartido/api/tiempoReal';
import { leerSesion } from '@/compartido/sesion/almacenSesion';
import { AVISO_SESION } from '@/compartido/sesion/eventosSesion';
import { ahoraIso, crearAleatorio, crearAlmacen, fechaLarga, haceDias } from '@/compartido/almacen/crearAlmacen';
import { almacenTrabajadores } from '@/modulos/trabajadores/aplicacion/almacenTrabajadores';
import { nombreLegible } from '@/modulos/trabajadores/dominio/trabajador';
import { JEFES } from '@/modulos/trabajadores/infraestructura/datosTrabajadores';
import { type Actuacion, type EstadoIncidencia, type Incidencia } from '../dominio/incidencia';
import { MODELOS_IMPUTACION, buscarModelo, hechosDeModelo, type IdModelo } from '../dominio/modelosImputacion';

/** Lo que reporta el jefe en cada tipo de falta (una incidencia de ejemplo por modelo, sin repetir). */
const DESCRIPCION: Partial<Record<IdModelo, string>> = {
  tardanza: 'Registró su ingreso 15 minutos después de su horario sin aviso previo.',
  falta_injustificada: 'No se presentó a laborar ni comunicó el motivo.',
  abandono: 'Se retiró antes de su horario sin autorización.',
  cobranza: 'No entregó en bóveda el efectivo de la cobranza del día.',
  bpm: 'Se le encontró en sala de proceso sin toca ni mascarilla.',
  alcohol: 'El alcoholímetro de vigilancia arrojó resultado positivo al ingreso.',
  celular_proceso: 'Ingresó a la sala de proceso con su celular personal.',
  convivencia: 'Un compañero reportó una discusión en tono agresivo.',
};

function crearIncidencias(): Incidencia[] {
  const { elegir } = crearAleatorio(919);
  const trabajadores = almacenTrabajadores.leer().lista;
  const demo = trabajadores.find((t) => t.dni === '45871236')!;
  const estados: EstadoIncidencia[] = ['registrada', 'en_investigacion', 'memo_emitido', 'cerrada', 'memo_firmado', 'en_investigacion', 'memo_firmado', 'cerrada'];

  return Array.from({ length: MODELOS_IMPUTACION.length }, (_, i) => {
    const t = i === 2 ? demo : elegir(trabajadores);
    const estado = estados[i % estados.length];
    const modelo = MODELOS_IMPUTACION[i % MODELOS_IMPUTACION.length];
    const asunto = modelo.nombre;
    const descripcion = DESCRIPCION[modelo.id] ?? `Se reporta: ${modelo.nombre.toLowerCase()}.`;
    const dias = i * 2 + 1;
    const fecha = haceDias(dias, '10:00').slice(0, 10);
    const jefe = elegir(JEFES);
    const actuaciones: Actuacion[] = [{ tipo: 'registro', usuario: nombreLegible(jefe), fecha: haceDias(dias, '10:30'), texto: descripcion }];
    let memorandum: Incidencia['memorandum'] = null;

    if (estado !== 'registrada') {
      actuaciones.push({ tipo: 'explicacion', usuario: 'María Torres', fecha: haceDias(dias - 1, '11:00'), texto: 'El trabajador indicó que no conocía el procedimiento actualizado.' });
    }
    if (estado === 'cerrada') {
      actuaciones.push({ tipo: 'cierre', usuario: 'Carlos Ramírez', fecha: haceDias(dias - 1, '16:00'), texto: 'Primera falta y explicación justificada; se cierra con orientación verbal.' });
    }
    if (estado === 'memo_emitido' || estado === 'memo_firmado') {
      memorandum = { modelo: modelo.id, texto: hechosDeModelo(modelo, fechaLarga(fecha)), plazo: modelo.plazo, emitido: haceDias(dias - 1, '17:00') };
      actuaciones.push({ tipo: 'conclusion', usuario: 'Carlos Ramírez', fecha: haceDias(dias - 1, '16:30'), texto: 'Se confirma la falta según las evidencias.' });
      actuaciones.push({ tipo: 'memo', usuario: 'Carlos Ramírez', fecha: memorandum.emitido, texto: modelo.asunto });
    }
    if (estado === 'memo_firmado') actuaciones.push({ tipo: 'firma', usuario: nombreLegible(t.nombre), fecha: haceDias(Math.max(0, dias - 2), '09:00') });

    return {
      id: `inc-${120 - i}`,
      numero: 120 - i,
      dni: t.dni,
      trabajador: t.nombre,
      fecha,
      asunto,
      descripcion,
      reportadoPor: jefe,
      evidencias: i % 3 === 0 ? [] : [`evidencia_${120 - i}.jpg`],
      estado,
      memorandum,
      actuaciones,
    };
  });
}

/**
 * Con sesión real, las incidencias se guardan en el servidor (gd.Incidencia) y se actualizan en tiempo real;
 * sin sesión (usuarios de prueba) se usan los datos de ejemplo en memoria.
 */
const esReal = () => !!leerSesion()?.token;
/** Ejemplos solo si hay trabajadores cargados (sin sesión la lista está vacía y no hay de quién armarlos). */
const ejemplos = (): Incidencia[] => {
  try {
    return almacenTrabajadores.leer().lista.length ? crearIncidencias() : [];
  } catch {
    return [];
  }
};
export const almacenIncidencias = crearAlmacen<Incidencia[]>(() => (esReal() ? [] : ejemplos()));
export const useIncidencias = () => almacenIncidencias.usar();

/** Llamada al servidor: si falla, se muestra el aviso de error (algunas pantallas no esperan la respuesta). */
async function conAviso<T>(titulo: string, llamada: () => Promise<T>): Promise<T> {
  try {
    return await llamada();
  } catch (e) {
    notificar.error(titulo, (e as Error).message);
    throw e;
  }
}

let ultimaCarga = 0;
/** Trae las incidencias (RR. HH.: todas; el trabajador: sus memorándums emitidos). */
export async function cargarIncidencias(): Promise<void> {
  if (!esReal()) return;
  const actual = ++ultimaCarga;
  try {
    const lista = await pedir<Incidencia[]>('/incidencias');
    if (actual === ultimaCarga) almacenIncidencias.escribir(lista);
  } catch (e) {
    console.warn('No se pudieron cargar las incidencias:', e);
  }
}

const reemplazar = (i: Incidencia) =>
  almacenIncidencias.escribir((lista) => (lista.some((x) => x.id === i.id) ? lista.map((x) => (x.id === i.id ? i : x)) : [i, ...lista]));

async function accionServidor(i: Incidencia, cuerpo: Record<string, unknown>) {
  const a = await conAviso('No se pudo guardar la incidencia', () =>
    pedir<Incidencia>(`/incidencias/${i.numero}`, { method: 'PATCH', body: JSON.stringify({ ...cuerpo, revision: i.revision }) }),
  );
  reemplazar(a);
  void archivarRegistro('incidencias',a,a.dni,a.evidencias).catch((e)=>console.warn('No se pudo archivar incidencia en la red:',e)); // copia en la red en segundo plano
}

if (typeof window !== 'undefined') {
  window.addEventListener(AVISO_SESION, () => {
    ultimaCarga++;
    almacenIncidencias.escribir(esReal() ? [] : ejemplos());
    void cargarIncidencias();
  });
  escucharActualizaciones('incidencias', () => void cargarIncidencias());
  void cargarIncidencias();
}

async function actualizar(id:string,actuacion:Omit<Actuacion,'fecha'>,cambios:Partial<Incidencia>={}) {
 const actual=almacenIncidencias.leer().find(i=>i.id===id);if(!actual)throw new Error('Incidencia no encontrada.');
 const siguiente={...actual,...cambios,actuaciones:[...actual.actuaciones,{...actuacion,fecha:ahoraIso()}]};
 void archivarRegistro('incidencias',siguiente,siguiente.dni,siguiente.evidencias).catch((e)=>console.warn('No se pudo archivar incidencia en la red:',e)); // copia en la red en segundo plano
 almacenIncidencias.escribir(lista=>lista.map(i=>i.id===id?siguiente:i));
}

/** CUS29: registrar incidencia con evidencias (jefe inmediato o RR. HH.). */
export async function registrarIncidencia(datos: Pick<Incidencia, 'dni' | 'trabajador' | 'fecha' | 'asunto' | 'descripcion' | 'evidencias'>, usuario: string) {
  if (esReal()) {
    const nueva = await conAviso('No se pudo registrar la incidencia', () => pedir<Incidencia>('/incidencias', { method: 'POST', body: JSON.stringify(datos) }));
    void archivarRegistro('incidencias',nueva,nueva.dni,nueva.evidencias).catch((e)=>console.warn('No se pudo archivar incidencia en la red:',e)); // copia en la red en segundo plano
    reemplazar(nueva);
    return nueva.numero;
  }
  const lista = almacenIncidencias.leer();
  const numero = Math.max(0, ...lista.map((i) => i.numero)) + 1;
  const nueva:Incidencia = {
      ...datos,
      id: `inc-${numero}`,
      numero,
      reportadoPor: usuario,
      estado: 'registrada',
      memorandum: null,
      actuaciones: [{ tipo: 'registro', usuario, fecha: ahoraIso(), texto: datos.descripcion }],
    };
  void archivarRegistro('incidencias',nueva,nueva.dni,nueva.evidencias).catch((e)=>console.warn('No se pudo archivar incidencia en la red:',e)); // copia en la red en segundo plano
  almacenIncidencias.escribir([nueva,...lista]);
  return numero;
}


/** CUS31: explicación del trabajador u otra actuación; pasa a investigación. */
export const registrarActuacion = async (i: Incidencia, tipo: 'explicacion' | 'actuacion', texto: string, usuario: string) =>
  esReal() ? accionServidor(i, { accion: 'actuacion', tipo, texto }) : actualizar(i.id, { tipo, usuario, texto }, { estado: 'en_investigacion' });

/** CUS32 + CUS33: conclusión y cierre sin memorándum. */
export const cerrarSinMemorandum = async (i: Incidencia, conclusion: string, usuario: string) =>
  esReal() ? accionServidor(i, { accion: 'cerrar', texto: conclusion }) : actualizar(i.id, { tipo: 'cierre', usuario, texto: conclusion }, { estado: 'cerrada' });

/** CUS34 + CUS35: generar desde plantilla, revisar y emitir el memorándum. */
export const emitirMemorandum = async (i: Incidencia, modelo: IdModelo, texto: string, plazo: number, usuario: string) =>
  esReal() ? accionServidor(i, { accion: 'emitir', modelo, texto, plazo, asunto: buscarModelo(modelo).asunto }) : actualizar(i.id, { tipo: 'memo', usuario, texto: buscarModelo(modelo).asunto }, { estado: 'memo_emitido', memorandum: { modelo, texto, plazo, emitido: ahoraIso() } });

/** CUS36 + CUS37: el trabajador confirma la recepción y firma. */
/** El trabajador dibuja su firma para dejar constancia de que recibió el memorándum. */
export const firmarRecepcion = async (i: Incidencia, usuario: string, firmaImagen: string) =>
  esReal() ? accionServidor(i, { accion: 'firmar', firmaImagen }) : actualizar(i.id, { tipo: 'firma', usuario, firmaImagen }, { estado: 'memo_firmado' });
