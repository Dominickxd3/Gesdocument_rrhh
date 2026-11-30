import { leerSesion } from '@/compartido/sesion/almacenSesion';

/**
 * Llamada al servidor de la plataforma (/api, que Vite envía a http://127.0.0.1:3000).
 * Convierte los errores en mensajes claros para el usuario.
 */
export async function pedir<T>(ruta: string, opciones?: RequestInit): Promise<T> {
  const token = leerSesion()?.token;
  let respuesta: Response;
  try {
    // Con sesión del ERP, cada llamada lleva su token.

    respuesta = await fetch(`/api${ruta}`, {
      ...opciones,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...opciones?.headers },
    });
  } catch {
    throw new Error('No hay conexión con el servidor de la plataforma.');
  }
  if (leerSesion()?.token !== token) throw new Error('La sesión cambió. Vuelve a intentar.');
  if (!respuesta.ok) {
    const cuerpo = await respuesta.json().catch(() => null);
    const mensaje = Array.isArray(cuerpo?.message) ? cuerpo.message.join(' ') : cuerpo?.message;
    // Sin cuerpo JSON: el proxy de Vite no llegó al servidor (apagado o reiniciándose).
    if (!mensaje && respuesta.status >= 500) throw new Error('El servidor de la plataforma no está encendido o se está reiniciando.');
    if (mensaje === 'Internal server error') throw new Error('El servidor tuvo un problema al consultar la base de datos.');
    throw new Error(mensaje || `El servidor respondió con error ${respuesta.status}.`);
  }
  return (respuesta.status === 204 ? undefined : await respuesta.json()) as T;
}

/** ¿El error es porque el servidor está apagado o reiniciándose? (vale la pena reintentar). */
export const esServidorNoDisponible = (error: unknown) => /no está encendido|conexión con el servidor/.test((error as Error)?.message ?? '');
