import { aDiaLocal, ahoraLocal, hoyLocal, noFuturo } from '@/compartido/formato/fechas';
import { useSyncExternalStore } from 'react';
import { avisarCambioContadores } from '@/compartido/navegacion/contadores';

/**
 * Almacén en memoria para los prototipos: compartido entre pantallas y usuarios
 * mientras la página no se recargue. En producción se reemplaza por llamadas al servidor.
 */
export function crearAlmacen<T>(inicial: () => T) {
  let estado = inicial();
  const suscriptores = new Set<() => void>();

  const suscribir = (avisar: () => void) => {
    suscriptores.add(avisar);
    return () => suscriptores.delete(avisar);
  };

  return {
    leer: () => estado,
    escribir(siguiente: T | ((actual: T) => T)) {
      estado = typeof siguiente === 'function' ? (siguiente as (a: T) => T)(estado) : siguiente;
      suscriptores.forEach((avisar) => avisar());
      avisarCambioContadores();
    },
    usar: () => useSyncExternalStore(suscribir, () => estado),
  };
}

/** Hora local de Perú (ver compartido/formato/fechas.ts). */
export const ahoraIso = ahoraLocal;
export const hoyIso = hoyLocal;

const formatoCorto = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: 'short' });
const formatoMomento = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const formatoLargo = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** La ficha ERP puede tener remuneracion sin fecha de suscripcion del contrato. */
function formatearFecha(iso: string | null | undefined, formato: Intl.DateTimeFormat): string {
  if (typeof iso !== 'string' || !iso.trim()) return '—';
  const texto = iso.trim();
  const fecha = new Date(texto.length === 10 ? `${texto}T12:00:00` : texto);
  if (!Number.isFinite(fecha.getTime())) return '—';
  const partes = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(texto);
  if (partes) {
    const [, anio, mes, dia] = partes;
    const calendario = new Date(`${anio}-${mes}-${dia}T12:00:00Z`);
    if (calendario.getUTCFullYear() !== Number(anio) || calendario.getUTCMonth() + 1 !== Number(mes) || calendario.getUTCDate() !== Number(dia)) return '—';
  }
  return formato.format(fecha);
}

/** 2026-11-19 → 19-nov */
export const fechaCorta = (iso: string | null | undefined) => formatearFecha(iso, formatoCorto).replace('.', '');
/** ISO → 19-nov, 09:20 a. m. */
export const momento = (iso: string | null | undefined) => formatearFecha(iso, formatoMomento);
/** 2026-11-19 → 19/11/2026 */
export const fechaLarga = (iso: string | null | undefined) => formatearFecha(iso, formatoLargo);

/** Generador pseudoaleatorio con semilla (datos ficticios estables). */
export function crearAleatorio(semilla: number) {
  let s = semilla;
  const azar = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { azar, elegir: <V,>(lista: V[]) => lista[Math.floor(azar() * lista.length)] };
}

export function haceDias(dias: number, hora = '09:00') {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  // Un evento de hoy con hora posterior a la actual quedaría en el futuro: se limita a ahora.
  return noFuturo(`${aDiaLocal(d)}T${hora}:00`);
}
