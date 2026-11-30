import { escucharActualizaciones } from '@/compartido/api/tiempoReal';
import { leerSesion } from '@/compartido/sesion/almacenSesion';
import { AVISO_SESION } from '@/compartido/sesion/eventosSesion';
import { crearAlmacen } from '@/compartido/almacen/crearAlmacen';
import { ahoraLocal } from '@/compartido/formato/fechas';
import { esServidorNoDisponible } from '@/compartido/api/pedir';
import type { Papeleta } from '../dominio/papeleta';
import { crearPapeletasPrueba } from '../infraestructura/datosPrueba';
import { servidorPapeletas } from '../infraestructura/servidorPapeletas';

/**
 * Papeletas compartidas entre pantallas: lo que RR. HH. aprueba lo ve Seguridad al instante.
 *
 * - Con el servidor disponible: papeletas REALES del sistema de papeletas actual (últimos 6 meses).
 *   Aprobar, rechazar, firmar y registrar la salida se guardan en GesdocumentRRHH.
 * - Sin servidor: datos de prueba en memoria (se pierden al recargar) y las pantallas lo indican.
 */
export const almacenPapeletas = crearAlmacen(crearPapeletasPrueba);

export type OrigenPapeletas = 'prueba' | 'real';

/** De dónde vienen las papeletas que se muestran y por qué (si son de prueba). */
export const origenPapeletas = crearAlmacen<{ origen: OrigenPapeletas; cargando: boolean; error: string | null }>(() => ({
  origen: 'prueba',
  cargando: true,
  error: null,
}));

export const usePapeletasCompartidas = () => almacenPapeletas.usar();
export const useOrigenPapeletas = () => origenPapeletas.usar();
const esReal = () => origenPapeletas.leer().origen === 'real';

/** Reemplaza una papeleta por la versión que devolvió el servidor. */
const reemplazar = (actualizada: Papeleta) =>
  almacenPapeletas.escribir((lista) => lista.map((p) => (p.id === actualizada.id ? actualizada : p)));

/** Trae las papeletas reales; si el servidor no responde, se quedan las de prueba y se reintenta unas veces. */
let ultimaCarga=0;
export async function cargarPapeletas(reintentos = 0): Promise<void> {
  const actual=++ultimaCarga;
  origenPapeletas.escribir((e) => ({ ...e, cargando: true }));
  try {
    const lista = await servidorPapeletas.listar();
    if(actual!==ultimaCarga)return;
    almacenPapeletas.escribir(lista);
    origenPapeletas.escribir({ origen: 'real', cargando: false, error: null });
  } catch (error) {
    if(actual!==ultimaCarga)return;
    if (reintentos > 0 && esServidorNoDisponible(error)) {
      await new Promise((r) => setTimeout(r, 4000));
      return cargarPapeletas(reintentos - 1);
    }
    origenPapeletas.escribir((e) => ({ ...e, cargando: false, error: (error as Error).message }));
  }
}

// Se piden al abrir la aplicación (con reintentos por si el servidor aún está arrancando).
if(typeof window!=='undefined'){
  const sincronizar = () => {
    ultimaCarga++;
    almacenPapeletas.escribir([]);
    origenPapeletas.escribir({origen:'real',cargando:!!leerSesion()?.token,error:null});
    if(leerSesion()?.token)void cargarPapeletas(3);
  };
  window.addEventListener(AVISO_SESION, sincronizar);
  if(leerSesion()?.token) {
    void cargarPapeletas(3);
  }
}

export async function crearPapeleta(datos: import('../dominio/papeleta').DatosPapeleta, usuario: string): Promise<Papeleta | null> {
  if(!esReal()) return null;
  const nueva=await servidorPapeletas.crear(datos,usuario);
  almacenPapeletas.escribir(lista=>[nueva,...lista]);
  return nueva;
}

/** RR. HH.: aprobar, rechazar, anular o restaurar (null = deshacer la decisión de la plataforma). */
export async function resolverPapeletas(
  ids: string[],
  estado: Exclude<Papeleta['estado'], 'pendiente'> | null,
  usuario: string,
  razon?: string,
): Promise<boolean> {
  if (!esReal()) return false; // en prueba lo resuelve usePapeletas en memoria
  for (const id of ids) reemplazar(await servidorPapeletas.resolver(id, estado, usuario, razon));
  return true;
}

/** El colaborador firma su papeleta aprobada por RR. HH. (firma dibujada). */
export async function firmarPapeleta(id: string, imagen: string, dni?: string): Promise<void> {
  if (esReal()) {
    if (!dni) throw new Error('No se pudo identificar al colaborador.');
    reemplazar(await servidorPapeletas.firmar(id, dni, imagen));
    return;
  }
  almacenPapeletas.escribir((lista) => lista.map((p) => (p.id === id ? { ...p, firmaColaborador: { imagen, fecha: ahoraLocal() } } : p)));
}

/** CUS18: Seguridad registra que verificó la papeleta y la hora en que el trabajador salió. */
export async function registrarSalida(id: string, hora: string, usuario: string, nota?: string): Promise<void> {
  if (esReal()) {
    reemplazar(await servidorPapeletas.registrarSalida(id, hora, usuario, nota));
    return;
  }
  almacenPapeletas.escribir((lista) =>
    lista.map((p) =>
      p.id === id ? { ...p, controlSalida: { hora, usuario, registrado: ahoraLocal(), nota: nota?.trim() || undefined } } : p,
    ),
  );
}

escucharActualizaciones('papeletas',()=>void cargarPapeletas());
