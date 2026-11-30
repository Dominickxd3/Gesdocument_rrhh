/**
 * «Recordarme»: solo recuerda el usuario y la contraseña para no escribirlos otra vez.
 * - El usuario se guarda en este equipo (localStorage).
 * - La contraseña NO la guarda la plataforma: se le entrega al gestor de contraseñas del navegador
 *   (Chrome, Edge), que la guarda cifrada, igual que con cualquier sitio.
 * La sesión igual se cierra al cerrar el navegador o por inactividad.
 */
const CLAVE_USUARIO = 'gesdocument-rrhh:usuario-recordado';

interface CredencialesNavegador {
  store(credencial: unknown): Promise<unknown>;
  get(opciones: { password: boolean; mediation: 'optional' | 'silent' }): Promise<{ id: string; password?: string } | null>;
  preventSilentAccess?(): Promise<void>;
}
const credenciales = (): CredencialesNavegador | null =>
  typeof navigator !== 'undefined' && 'credentials' in navigator && 'PasswordCredential' in window
    ? (navigator.credentials as unknown as CredencialesNavegador)
    : null;

export function leerUsuarioRecordado(): string {
  try {
    return localStorage.getItem(CLAVE_USUARIO) ?? '';
  } catch {
    return '';
  }
}

/** Tras ingresar con «Recordarme»: guarda el usuario y le pide al navegador guardar la contraseña. */
export function recordarCredenciales(usuario: string, clave: string): void {
  try {
    localStorage.setItem(CLAVE_USUARIO, usuario);
  } catch {
    // Sin almacenamiento disponible.
  }
  const api = credenciales();
  if (!api) return; // otros navegadores: su propio aviso de «¿Guardar contraseña?» del formulario
  const Credencial = (window as unknown as { PasswordCredential: new (d: { id: string; password: string; name?: string }) => unknown }).PasswordCredential;
  void api.store(new Credencial({ id: usuario, password: clave, name: usuario })).catch(() => undefined);
}

/** Sin «Recordarme»: se olvida el usuario y el navegador no vuelve a ofrecer la contraseña solo. */
export function olvidarCredenciales(): void {
  try {
    localStorage.removeItem(CLAVE_USUARIO);
  } catch {
    // Sin almacenamiento disponible.
  }
  void credenciales()?.preventSilentAccess?.().catch(() => undefined);
}

/** Contraseña guardada en el navegador para el usuario recordado (si el navegador la entrega). */
export async function contrasenaGuardada(usuario: string): Promise<string | null> {
  const api = credenciales();
  if (!api || !usuario) return null;
  try {
    const c = await api.get({ password: true, mediation: 'optional' });
    return c && c.id === usuario && c.password ? c.password : null;
  } catch {
    return null;
  }
}
