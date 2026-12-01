import { leerSesion } from '@/compartido/sesion/almacenSesion';
import { AVISO_SESION } from '@/compartido/sesion/eventosSesion';
import { escucharActualizaciones } from '@/compartido/api/tiempoReal';
import { crearAlmacen, hoyIso } from '@/compartido/almacen/crearAlmacen';
import { pedir } from '@/compartido/api/pedir';
import type { Trabajador } from '../dominio/trabajador';
import { crearTrabajadores } from '../infraestructura/datosTrabajadores';

/**
 * Lista de trabajadores compartida por todos los módulos.
 *
 * - Con el servidor disponible: trabajadores ACTIVOS reales, copiados del ERP a GesdocumentRRHH
 *   (GET /api/trabajadores). Correo, teléfono y jefe se guardan en la base.
 * - Sin servidor: datos de prueba (inventados) y la pantalla lo indica, para no confundirlos con los reales.
 *
 * Los módulos que aún son prototipo (papeletas, boletas, descansos, incidencias…) generan sus datos de prueba
 * con la lista inicial y no cambian al llegar los reales.
 */
export type OrigenTrabajadores = 'prueba' | 'erp';

interface EstadoTrabajadores {
  lista: Trabajador[];
  /** Fin de la última sincronización con el ERP (null si nunca se sincronizó). */
  sincronizado: string | null;
  origen: OrigenTrabajadores;
  cargando: boolean;
  /** Por qué se muestran datos de prueba (sin conexión, falta configurar la base…). */
  error: string | null;
}

export const almacenTrabajadores = crearAlmacen<EstadoTrabajadores>(() => ({
  lista: crearTrabajadores(),
  sincronizado: null,
  origen: 'prueba',
  cargando: true,
  error: null,
}));

export const useTrabajadores = () => almacenTrabajadores.usar().lista;

export const buscarTrabajador = (dni: string | undefined) => almacenTrabajadores.leer().lista.find((t) => t.dni === dni);

/* ------------------------------------------------------------------ servidor ---- */

interface TrabajadorApi {
  dni: string;
  idExpediente?: string;
  nombre: string;
  area: string;
  cargo: string;
  correo: string;
  telefono: string;
  sede: string;
  fechaIngreso: string;
  jefe: string;
  jefeDni: string;
  historialJefes: { jefe: string; desde: string }[];
  domicilio: string;
  rol?: string;
  contrato?: Omit<Trabajador['contrato'], 'remuneracion'> & { remuneracion: number | null };
}

interface SincronizacionApi {
  estado: string;
  fin: string | null;
  insertados: number | null;
  actualizados: number | null;
  mensaje: string | null;
}


/** Ficha de la aplicación a partir de la del servidor. El contrato vigente aún no se registra en la base. */
const aTrabajador = (t: TrabajadorApi): Trabajador => ({
  dni: t.dni,
  idExpediente: t.idExpediente,
  nombre: t.nombre,
  area: t.area,
  cargo: t.cargo,
  correo: t.correo,
  telefono: t.telefono,
  sede: t.sede,
  fechaIngreso: t.fechaIngreso,
  jefe: t.jefe,
  jefeDni: t.jefeDni,
  historialJefes: t.historialJefes,
  domicilio: t.domicilio,
  rol: (t.rol as Trabajador['rol']) ?? 'trabajador',
  // Sin remuneración: la ficha muestra "contrato sin registrar" (ver tieneContratoRegistrado).
  contrato: t.contrato ? { ...t.contrato, remuneracion: t.contrato.remuneracion ?? 0 } : { modalidad: 'incremento_actividad', fecha: '', cargo: t.cargo, remuneracion: 0, clausulaRemuneracion: 'sexta' },
});

/** El contrato vigente solo se conoce cuando tiene remuneración (los datos reales aún no lo traen). */
export const tieneContratoRegistrado = (t: Trabajador) => t.contrato.remuneracion > 0;

/**
 * Trae los trabajadores reales. Si el servidor no responde, se quedan los de prueba, se guarda el motivo
 * y se reintenta sola unas veces (p. ej. mientras el servidor se reinicia).
 */
export async function cargarTrabajadores(reintentos = 0): Promise<void> {
  almacenTrabajadores.escribir((e) => ({ ...e, cargando: true }));
  try {
    const [lista, sincronizacion] = await Promise.all([
      pedir<TrabajadorApi[]>('/trabajadores'),
      pedir<SincronizacionApi | null>('/trabajadores/sincronizacion').catch(() => null),
    ]);
    almacenTrabajadores.escribir({
      lista: lista.map(aTrabajador),
      sincronizado: sincronizacion?.fin ?? null,
      origen: 'erp',
      cargando: false,
      error: null,
    });
  } catch (error) {
    const mensaje = (error as Error).message;
    // Solo se reintenta si el servidor está caído o reiniciándose (no si falta configurar la base).
    if (reintentos > 0 && /no está encendido|conexión con el servidor/.test(mensaje)) {
      await new Promise((r) => setTimeout(r, 4000));
      return cargarTrabajadores(reintentos - 1);
    }
    almacenTrabajadores.escribir((e) => ({ ...e, cargando: false, error: mensaje }));
  }
}

// Tiempo real: si RR. HH. edita una ficha o sincroniza con el ERP, la lista se vuelve a pedir.
escucharActualizaciones('trabajadores', () => { if (leerSesion()?.token) void cargarTrabajadores(); });

// Se piden al abrir la aplicación (con 3 reintentos por si el servidor aún está arrancando).
if (typeof window !== 'undefined') window.addEventListener(AVISO_SESION,()=>{
  almacenTrabajadores.escribir(e=>({...e,lista:[],origen:'erp',cargando:!!leerSesion()?.token,error:null}));
  if(leerSesion()?.token)void cargarTrabajadores(3);
});

/* --------------------------------------------------------------------- acciones ---- */

/** Edita los datos de contacto y el jefe inmediato; si cambia el jefe, queda en el historial (RF02). */
export async function editarTrabajador(dni: string, cambios: Pick<Trabajador, 'correo' | 'telefono' | 'jefe' | 'domicilio' | 'sede'> & { rol?: Trabajador['rol'] }): Promise<void> {
  const { origen, lista } = almacenTrabajadores.leer();
  if (origen === 'erp') {
    const jefeDni = cambios.jefe ? lista.find((t) => t.nombre === cambios.jefe)?.dni ?? '' : '';
    await pedir(`/trabajadores/${encodeURIComponent(dni)}/contacto`, {
      method: 'PATCH',
      body: JSON.stringify({ correo: cambios.correo, telefono: cambios.telefono, jefeDni, domicilio: cambios.domicilio, sede: cambios.sede }),
    });
    // Rol en la plataforma (solo si cambió): p. ej. Seguridad para ver el control de salidas.
    const actual = lista.find((t) => t.dni === dni);
    if (cambios.rol && cambios.rol !== (actual?.rol ?? 'trabajador')) {
      await pedir(`/trabajadores/${encodeURIComponent(dni)}/rol`, { method: 'PATCH', body: JSON.stringify({ rol: cambios.rol }) });
    }
    await cargarTrabajadores();
    return;
  }
  almacenTrabajadores.escribir((e) => ({
    ...e,
    lista: e.lista.map((t) =>
      t.dni !== dni
        ? t
        : {
            ...t,
            ...cambios,
            historialJefes: cambios.jefe !== t.jefe ? [...t.historialJefes, { jefe: cambios.jefe, desde: hoyIso() }] : t.historialJefes,
          },
    ),
  }));
}

/** Mi perfil: el colaborador registra su domicilio (solo si aún no tiene; después lo cambia RR. HH.). */
export async function registrarMiDomicilio(dni: string, domicilio: string): Promise<void> {
  await pedir(`/trabajadores/${encodeURIComponent(dni)}/contacto`, { method: 'PATCH', body: JSON.stringify({ domicilio }) });
  await cargarTrabajadores();
}

/** Mi perfil: el propio trabajador actualiza solo sus datos personales de contacto. */
export async function actualizarContacto(dni: string, cambios: Pick<Trabajador, 'correo' | 'telefono'>): Promise<void> {
  if (almacenTrabajadores.leer().origen === 'erp') {
    await pedir(`/trabajadores/${encodeURIComponent(dni)}/contacto`, { method: 'PATCH', body: JSON.stringify(cambios) });
    await cargarTrabajadores();
    return;
  }
  almacenTrabajadores.escribir((e) => ({ ...e, lista: e.lista.map((t) => (t.dni === dni ? { ...t, ...cambios } : t)) }));
}

/**
 * Sincronización con el ERP (RF01): el servidor ejecuta gd.sp_SincronizarTrabajadores (altas, ceses y cambios)
 * y luego se vuelve a cargar la lista. Devuelve el resumen para el aviso.
 */
export async function sincronizarConErp(): Promise<{ total: number; nuevos: number; actualizados: number; mensaje: string | null }> {
  const resultado = await pedir<SincronizacionApi>('/trabajadores/sincronizar', { method: 'POST' });
  if (resultado.estado !== 'exitosa') throw new Error(resultado.mensaje || 'La sincronización con el ERP no se completó.');
  await cargarTrabajadores();
  const estado = almacenTrabajadores.leer();
  if (estado.origen !== 'erp') throw new Error(estado.error || 'No se pudo cargar la lista actualizada.');
  return { total: estado.lista.length, nuevos: resultado.insertados ?? 0, actualizados: resultado.actualizados ?? 0, mensaje: resultado.mensaje };
}
