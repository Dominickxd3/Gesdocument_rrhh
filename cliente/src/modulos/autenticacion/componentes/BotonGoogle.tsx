import { useEffect, useRef } from 'react';

/** ID de cliente OAuth de Google (cliente/.env.local). Sin él, el botón no se muestra. */
export const ID_CLIENTE_GOOGLE = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

interface GoogleId {
  initialize(opciones: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: string }): void;
  renderButton(elemento: HTMLElement, opciones: Record<string, unknown>): void;
  /** Al cerrar sesión: que Google no vuelva a entrar solo con la misma cuenta. */
  disableAutoSelect?(): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let cargaScript: Promise<void> | null = null;
/** Carga una sola vez el botón oficial de Google («Google Identity Services»). */
function cargarGoogle(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  cargaScript ??= new Promise<void>((listo, fallo) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => listo();
    s.onerror = () => {
      cargaScript = null;
      fallo(new Error('No se pudo cargar el ingreso con Google. Revisa tu conexión.'));
    };
    document.head.appendChild(s);
  });
  return cargaScript;
}

/**
 * Botón «Continuar con Google». Google confirma la cuenta y entrega un token de identidad (credencial),
 * que el servidor valida y busca por correo en la ficha del colaborador.
 */
export function BotonGoogle({ alIngresar, alFallar }: { alIngresar: (credencial: string) => void; alFallar: (mensaje: string) => void }) {
  const contenedor = useRef<HTMLDivElement>(null);
  // Las funciones cambian en cada render; el botón se arma una sola vez.
  const acciones = useRef({ alIngresar, alFallar });
  acciones.current = { alIngresar, alFallar };

  useEffect(() => {
    if (!ID_CLIENTE_GOOGLE) return;
    let vigente = true;
    cargarGoogle()
      .then(() => {
        if (!vigente || !contenedor.current || !window.google) return;
        window.google.accounts.id.initialize({
          client_id: ID_CLIENTE_GOOGLE,
          callback: (r) => acciones.current.alIngresar(r.credential),
        });
        window.google.accounts.id.renderButton(contenedor.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'center',
          locale: 'es',
          width: contenedor.current.offsetWidth || 320,
        });
      })
      .catch((e: Error) => vigente && acciones.current.alFallar(e.message));
    return () => {
      vigente = false;
    };
  }, []);

  if (!ID_CLIENTE_GOOGLE) return null;
  return <div ref={contenedor} className="boton-google" />;
}
