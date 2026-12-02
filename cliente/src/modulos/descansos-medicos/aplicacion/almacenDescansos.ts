import { archivarRegistro } from '@/compartido/documentos/archivosRed';
import { pedir } from '@/compartido/api/pedir';
import { notificar } from '@/compartido/notificaciones/notificaciones';
import { escucharActualizaciones } from '@/compartido/api/tiempoReal';
import { leerSesion } from '@/compartido/sesion/almacenSesion';
import { AVISO_SESION } from '@/compartido/sesion/eventosSesion';
import { ahoraLocal } from '@/compartido/formato/fechas';
import { leerArchivoParaServidor } from '@/compartido/componentes/BotonArchivo';
import { avisarCambioContadores } from '@/compartido/navegacion/contadores';
import { useSyncExternalStore } from 'react';
import {
  PLAZO_PRESENTAR,
  PLAZO_REGULARIZAR,
  sumarDiasHabiles,
  sustentosCompletos,
  type DatosAviso,
  type Descanso,
  type EventoHistorial,
  type TipoSustento,
} from '../dominio/descanso';
import { HOY, crearDescansosPrueba } from '../infraestructura/datosPrueba';

/**
 * Descansos médicos compartidos por la vista del trabajador y la de RR. HH.
 * Con sesión real se guardan en el servidor (gd.DescansoMedico) y se actualizan en tiempo real;
 * sin sesión (usuarios de prueba) se usan los datos de ejemplo en memoria.
 */
const esReal = () => !!leerSesion()?.token;
let descansos: Descanso[] = esReal() ? [] : crearDescansosPrueba();
const suscriptores = new Set<() => void>();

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
/** Trae los descansos del servidor (RR. HH.: todos; el trabajador: los suyos). */
export async function cargarDescansos(): Promise<void> {
  if (!esReal()) return;
  const actual = ++ultimaCarga;
  try {
    const lista = await pedir<Descanso[]>('/descansos');
    if (actual === ultimaCarga) publicar(lista);
  } catch (e) {
    console.warn('No se pudieron cargar los descansos médicos:', e);
  }
}

const reemplazar = (d: Descanso) => publicar(descansos.some((x) => x.id === d.id) ? descansos.map((x) => (x.id === d.id ? d : x)) : [d, ...descansos]);

/** Acción sobre un caso en el servidor; devuelve el caso actualizado. */
async function accionServidor(d: Descanso, cuerpo: Record<string, unknown>) {
  const actualizado = await conAviso('No se pudo guardar el descanso médico', () =>
    pedir<Descanso>(`/descansos/${d.numero}`, { method: 'PATCH', body: JSON.stringify({ ...cuerpo, revision: d.revision }) }),
  );
  reemplazar(actualizado);
  return actualizado;
}

if (typeof window !== 'undefined') {
  // Al iniciar o cerrar sesión: datos reales del servidor o, sin sesión, los de prueba.
  window.addEventListener(AVISO_SESION, () => {
    ultimaCarga++;
    publicar(esReal() ? [] : crearDescansosPrueba());
    void cargarDescansos();
  });
  escucharActualizaciones('descansos', () => void cargarDescansos());
  void cargarDescansos();
}

function publicar(siguiente: Descanso[]) {
  descansos = siguiente;
  suscriptores.forEach((avisar) => avisar());
  avisarCambioContadores();
}

const suscribir = (avisar: () => void) => {
  suscriptores.add(avisar);
  return () => suscriptores.delete(avisar);
};

export const useListaDescansos = () => useSyncExternalStore(suscribir, () => descansos);
export const leerDescansos = () => descansos;

const ahora = ahoraLocal;

async function contenidosSustentos(nombres: Partial<Record<TipoSustento, string>>) {
  const contenidos: Record<string, string> = {};
  for (const [tipo, nombre] of Object.entries(nombres)) if (nombre) contenidos[tipo] = await leerArchivoParaServidor(nombre);
  return contenidos;
}

async function actualizar(id:string,evento:Omit<EventoHistorial,'fecha'>,cambios:Partial<Descanso>){
 const actual=descansos.find(d=>d.id===id);if(!actual)throw new Error('Descanso no encontrado.');
 const siguiente={...actual,...cambios,historial:[...actual.historial,{...evento,fecha:ahora()}]};
 void archivarRegistro('descansos',siguiente,siguiente.trabajador.dni,Object.values(siguiente.sustentos)).catch((e)=>console.warn('No se pudo archivar descanso en la red:',e)); // copia en la red en segundo plano
 publicar(descansos.map(d=>d.id===id?siguiente:d));
}

/**
 * CUS19/CUS20: aviso de ausencia. Con certificado pasa directo a revisión;
 * sin él, el trabajador tiene 3 días hábiles para presentarlo.
 */
export async function registrarAviso(datos: DatosAviso, usuario: string): Promise<number> {
  if (esReal()) {
    const completo = sustentosCompletos(datos);
    const archivosSustento = await contenidosSustentos(datos.sustentos);
    const nuevo = await conAviso('No se pudo registrar el aviso', () => pedir<Descanso>('/descansos', {
      method: 'POST',
      body: JSON.stringify({ ...datos, archivosSustento, estado: completo ? 'pendiente_revision' : 'aviso', plazo: completo ? null : sumarDiasHabiles(HOY, PLAZO_PRESENTAR) }),
    }));
    void archivarRegistro('descansos',nuevo,nuevo.trabajador.dni,Object.values(nuevo.sustentos)).catch((e)=>console.warn('No se pudo archivar descanso en la red:',e)); // copia en la red en segundo plano
    reemplazar(nuevo);
    return nuevo.numero;
  }
  const numero = Math.max(0, ...descansos.map((d) => d.numero)) + 1;
  // Con todo lo obligatorio de su caso pasa directo a revisión.
  const conCertificado = sustentosCompletos(datos);
  const historial: EventoHistorial[] = [{ accion: 'aviso', usuario, fecha: ahora() }];
  if (conCertificado) historial.push({ accion: 'sustento', usuario, fecha: ahora() });
  const nuevo:Descanso={
      ...datos,
      id: `dm-${numero}`,
      numero,
      verificado: false,
      plazo: conCertificado ? null : sumarDiasHabiles(HOY, PLAZO_PRESENTAR),
      reconocido: null,
      estado: conCertificado ? 'pendiente_revision' : 'aviso',
      historial,
    };
  void archivarRegistro('descansos',nuevo,nuevo.trabajador.dni,Object.values(nuevo.sustentos)).catch((e)=>console.warn('No se pudo archivar descanso en la red:',e)); // copia en la red en segundo plano
  publicar([nuevo,...descansos]);
  return numero;
}


/** CUS20/CUS22: el trabajador presenta o regulariza sus sustentos; vuelve a revisión. */
export const presentarSustentos = async (d: Descanso, nuevos: Partial<Record<TipoSustento, string>>, usuario: string) => {
  if (esReal()) {
    const archivosSustento = await contenidosSustentos(nuevos);
    const a = await accionServidor(d, { accion: 'sustentos', sustentos: nuevos, archivosSustento });
    void archivarRegistro('descansos',a,a.trabajador.dni,Object.values(a.sustentos)).catch((e)=>console.warn('No se pudo archivar descanso en la red:',e)); // copia en la red en segundo plano
    return;
  }
  return actualizar(
    d.id,
    { accion: 'sustento', usuario, nota: d.estado === 'observado' ? 'Regularizó la documentación.' : undefined },
    { sustentos: { ...d.sustentos, ...nuevos }, estado: 'pendiente_revision', plazo: null },
  );
};

/** CUS24: verificación de veracidad en el portal. */
export const marcarVerificado = async (d: Descanso, usuario: string) =>
  esReal() ? void (await accionServidor(d, { accion: 'verificar' })) : actualizar(d.id, { accion: 'verificado', usuario, nota: 'Veracidad comprobada en el portal.' }, { verificado: true });

/** CUS25: solicita regularización con 1 día hábil de plazo. */
export const observar = async (d: Descanso, motivo: string, usuario: string) =>
  esReal()
    ? void (await accionServidor(d, { accion: 'observar', motivo, plazo: sumarDiasHabiles(HOY, PLAZO_REGULARIZAR) }))
    : actualizar(d.id, { accion: 'observado', usuario, nota: motivo }, { estado: 'observado', plazo: sumarDiasHabiles(HOY, PLAZO_REGULARIZAR) });

/** CUS26: aprueba con el periodo reconocido. */
export const aprobar = async (d: Descanso, reconocido: { inicio: string; fin: string }, usuario: string) =>
  esReal() ? void (await accionServidor(d, { accion: 'aprobar', reconocido })) : actualizar(d.id, { accion: 'aprobado', usuario }, { estado: 'aprobado', reconocido, plazo: null });

/** CUS27: rechaza con motivo obligatorio. */
export const rechazar = async (d: Descanso, motivo: string, usuario: string) =>
  esReal() ? void (await accionServidor(d, { accion: 'rechazar', motivo })) : actualizar(d.id, { accion: 'rechazado', usuario, nota: motivo }, { estado: 'rechazado', plazo: null });

/** Última observación de RR. HH., para mostrársela al trabajador (CUS21). */
export const ultimaObservacion = (d: Descanso) =>
  [...d.historial].reverse().find((h) => h.accion === 'observado' || h.accion === 'rechazado')?.nota;

import { guardarArchivoParaServidor, archivoSubido as archivoSubidoGlobal } from '@/compartido/componentes/BotonArchivo';

/**
 * Archivos subidos en esta sesión del prototipo, para poder abrirlos (nombre → URL local).
 * Los sustentos de los datos ficticios no tienen archivo real: se muestran como documento de ejemplo.
 */
export function guardarArchivo(archivo: File): string {
  return guardarArchivoParaServidor(archivo);
}

export const archivoSubido = (nombre: string) => archivoSubidoGlobal(nombre);


/** Quién resolvió el caso y cuándo (aprobó, rechazó u observó), para mostrarlo arriba del detalle. */
export const ultimaResolucion = (d: Descanso) =>
  [...d.historial].reverse().find((h) => h.accion === 'aprobado' || h.accion === 'rechazado' || h.accion === 'observado');
