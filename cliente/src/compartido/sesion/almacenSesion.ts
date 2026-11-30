import type { UsuarioSesion } from './tipos';

/**
 * Guarda la sesión en el navegador, solo en sessionStorage: se borra al cerrar el navegador o el programa,
 * y hay que volver a iniciar sesión (con Google o con usuario y contraseña).
 */
const CLAVE = 'gesdocument-rrhh:sesion';
const CLAVE_MOTIVO = 'gesdocument-rrhh:motivo-salida';

// Las sesiones «recordadas» de versiones anteriores (localStorage) ya no se usan.
try {
  localStorage.removeItem(CLAVE);
} catch {
  // Sin almacenamiento disponible.
}

/*
 * Cerrar la pestaña cierra la sesión. Al salir de la página se anota la hora; si la pestaña se vuelve a abrir
 * (por ejemplo, «Reabrir pestaña cerrada»), han pasado más de unos segundos y la sesión se descarta.
 * Una recarga (F5) vuelve en menos tiempo y conserva la sesión.
 */
const CLAVE_SALIDA = 'gesdocument-rrhh:salida-pagina';
const SEGUNDOS_RECARGA = 10;
if (typeof window !== 'undefined') {
  try {
    const salida = Number(sessionStorage.getItem(CLAVE_SALIDA));
    sessionStorage.removeItem(CLAVE_SALIDA);
    if (salida && Date.now() - salida > SEGUNDOS_RECARGA * 1000) sessionStorage.removeItem(CLAVE);
  } catch {
    // Sin almacenamiento disponible.
  }
  window.addEventListener('pagehide', () => {
    try {
      sessionStorage.setItem(CLAVE_SALIDA, String(Date.now()));
    } catch {
      // Sin almacenamiento disponible.
    }
  });
}

interface SesionGuardada {
  usuario: UsuarioSesion;
  expira: number | null;
}

function leerDe(almacen: Storage): UsuarioSesion | null {
  try {
    const texto = almacen.getItem(CLAVE);
    if (!texto) return null;
    const sesion = JSON.parse(texto) as SesionGuardada;
    if (sesion.expira !== null && sesion.expira < Date.now()) {
      almacen.removeItem(CLAVE);
      return null;
    }
    return sesion.usuario;
  } catch {
    return null;
  }
}

export function leerSesion(): UsuarioSesion | null {
  return leerDe(sessionStorage);
}

export function guardarSesion(usuario: UsuarioSesion, _recordar = false): void {
  borrarSesion();
  const sesion: SesionGuardada = { usuario, expira: null };
  try {
    sessionStorage.setItem(CLAVE, JSON.stringify(sesion));
  } catch {
    // Sin almacenamiento disponible: la sesión dura mientras la página siga abierta.
  }
}

/** Actualiza nombre y rol sin prolongar la caducidad ni cambiar dónde se guardó. */
export function actualizarDatosSesion(usuario: UsuarioSesion): void {
  for (const almacen of [sessionStorage,localStorage]) {
    try { const texto=almacen.getItem(CLAVE);if(!texto)continue;
      const sesion=JSON.parse(texto) as SesionGuardada;
      if(sesion.usuario.token===usuario.token){sesion.usuario=usuario;almacen.setItem(CLAVE,JSON.stringify(sesion));}
    } catch { /* Sin almacenamiento disponible. */ }
  }
}

export function borrarSesion(): void {
  try {
    localStorage.removeItem(CLAVE);
    sessionStorage.removeItem(CLAVE);
  } catch {
    // Nada que borrar.
  }
}

/** Por qué se cerró la sesión (se muestra una vez en la pantalla de ingreso). */
export function marcarMotivoSalida(motivo: 'inactividad'): void {
  try {
    sessionStorage.setItem(CLAVE_MOTIVO, motivo);
  } catch {
    // Sin almacenamiento disponible.
  }
}

export function leerMotivoSalida(): string | null {
  try {
    return sessionStorage.getItem(CLAVE_MOTIVO);
  } catch {
    return null;
  }
}

export function olvidarMotivoSalida(): void {
  try {
    sessionStorage.removeItem(CLAVE_MOTIVO);
  } catch {
    // Sin almacenamiento disponible.
  }
}
