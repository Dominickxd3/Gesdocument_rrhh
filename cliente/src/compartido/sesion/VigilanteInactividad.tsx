import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog } from 'primereact/dialog';
import { Button } from 'primereact/button';
import { useSesion } from './ContextoSesion';
import { marcarMotivoSalida } from './almacenSesion';

/** Minutos sin usar la plataforma antes de cerrar la sesión (cliente/.env.local: VITE_MINUTOS_INACTIVIDAD). */
const MINUTOS = Math.max(2, Number(import.meta.env.VITE_MINUTOS_INACTIVIDAD) || 15);
/** Segundos de aviso antes de cerrar. */
const AVISO_SEGUNDOS = 60;
const EVENTOS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'wheel'] as const;

/**
 * Cierra la sesión si nadie usa la plataforma durante un tiempo. Un minuto antes avisa con una cuenta
 * regresiva y el botón «Seguir conectado». Al cerrar, la pantalla de ingreso explica el motivo.
 */
export function VigilanteInactividad() {
  const { usuario, cerrarSesion } = useSesion();
  const ultimaActividad = useRef(Date.now());
  const [restantes, setRestantes] = useState<number | null>(null);
  const avisando = restantes !== null;

  const seguir = useCallback(() => {
    ultimaActividad.current = Date.now();
    setRestantes(null);
  }, []);

  // Cualquier uso de la plataforma reinicia el tiempo (mientras se muestra el aviso, solo cuenta el botón).
  useEffect(() => {
    if (!usuario) return;
    ultimaActividad.current = Date.now();
    const marcar = () => {
      if (!avisandoRef.current) ultimaActividad.current = Date.now();
    };
    EVENTOS.forEach((e) => window.addEventListener(e, marcar, { passive: true }));
    return () => EVENTOS.forEach((e) => window.removeEventListener(e, marcar));
  }, [usuario]);

  const avisandoRef = useRef(false);
  avisandoRef.current = avisando;

  useEffect(() => {
    if (!usuario) {
      setRestantes(null);
      return;
    }
    const reloj = setInterval(() => {
      const inactivo = (Date.now() - ultimaActividad.current) / 1000;
      const faltan = Math.ceil(MINUTOS * 60 - inactivo);
      if (faltan <= 0) {
        setRestantes(null);
        marcarMotivoSalida('inactividad');
        window.google?.accounts?.id?.disableAutoSelect?.();
        cerrarSesion();
      } else if (faltan <= AVISO_SEGUNDOS) setRestantes(faltan);
    }, 1000);
    return () => clearInterval(reloj);
  }, [usuario, cerrarSesion]);

  if (!usuario) return null;
  return (
    <Dialog
      visible={avisando}
      onHide={seguir}
      header="¿Sigues ahí?"
      className="pp-ventana"
      style={{ width: '420px' }}
      breakpoints={{ '480px': '94vw' }}
      draggable={false}
      closable={false}
      footer={
        <div className="pp-ventana__pie">
          <Button label="Seguir conectado" icon="pi pi-check" className="pp-boton-principal" onClick={seguir} autoFocus />
        </div>
      }
    >
      <p className="tr-nota">
        No has usado la plataforma en los últimos {MINUTOS} minutos. Por seguridad, tu sesión se cerrará en{' '}
        <strong>{restantes} {restantes === 1 ? 'segundo' : 'segundos'}</strong>.
      </p>
    </Dialog>
  );
}
