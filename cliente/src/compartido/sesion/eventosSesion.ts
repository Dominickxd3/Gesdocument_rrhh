/** Notifica inicio, cierre o validación de sesión para vaciar cachés y cargar solo lo permitido. */
export const AVISO_SESION = 'gesdocument:sesion';
export function avisarSesion() { window.dispatchEvent(new Event(AVISO_SESION)); }
