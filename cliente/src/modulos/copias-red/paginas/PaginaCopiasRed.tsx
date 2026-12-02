import { useCallback, useEffect, useState } from 'react';
import { Button } from 'primereact/button';
import { Column } from 'primereact/column';
import { Dialog } from 'primereact/dialog';
import { pedir } from '@/compartido/api/pedir';
import { alVolverALaPantalla, escucharActualizaciones } from '@/compartido/api/tiempoReal';
import { notificar } from '@/compartido/notificaciones/notificaciones';
import { useUsuarioActual } from '@/compartido/sesion/ContextoSesion';
import { TablaListado } from '@/compartido/componentes/TablaListado';
import { Insignia } from '@/compartido/componentes/Insignia';
import { momento } from '@/compartido/almacen/crearAlmacen';
import '@/compartido/estilos/listados';
import './copiasRed.css';

interface CopiaPendiente {
  id: string;
  descripcion: string;
  usuario: string;
  intentos: number;
  error: string | null;
  creado: string;
  proximoEn: number;
  enCurso: boolean;
}

const enCuanto = (segundos: number) =>
  segundos <= 5 ? 'En unos segundos' : segundos < 90 ? `En ${segundos} s` : `En ${Math.round(segundos / 60)} min`;

/**
 * Copias que aún no llegan a la carpeta de red (\\10.10.1.1). Los datos ya están guardados en la plataforma;
 * el servidor las reintenta solo. Aquí se ve qué falta y se puede reintentar al momento.
 */
export function PaginaCopiasRed() {
  const usuario = useUsuarioActual();
  const [copias, setCopias] = useState<CopiaPendiente[]>([]);
  const [persistente, setPersistente] = useState(true);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ocupadas, setOcupadas] = useState<Set<string>>(new Set());
  const [todas, setTodas] = useState(false);
  const [aDescartar, setADescartar] = useState<CopiaPendiente | null>(null);

  const cargar = useCallback(async () => {
    try {
      const r = await pedir<{ persistente: boolean; copias: CopiaPendiente[] }>('/archivos/pendientes');
      setCopias(r.copias);
      setPersistente(r.persistente);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
    const quitarEscucha = escucharActualizaciones('copiasRed', () => void cargar());
    const quitarVuelta = alVolverALaPantalla(() => void cargar());
    // Mantiene al día «Próximo intento» mientras la página está abierta.
    const reloj = setInterval(() => void cargar(), 30_000);
    return () => {
      quitarEscucha();
      quitarVuelta();
      clearInterval(reloj);
    };
  }, [cargar]);

  const marcar = (id: string, si: boolean) =>
    setOcupadas((previas) => {
      const nuevas = new Set(previas);
      if (si) nuevas.add(id);
      else nuevas.delete(id);
      return nuevas;
    });

  const reintentar = async (c: CopiaPendiente) => {
    marcar(c.id, true);
    try {
      const r = await pedir<{ hecho: boolean; error?: string }>(`/archivos/pendientes/${encodeURIComponent(c.id)}/reintentar`, { method: 'POST' });
      if (r.hecho) notificar.exito('Copia guardada en la red', c.descripcion);
      else notificar.aviso('La carpeta de red sigue sin responder', r.error ?? 'El servidor lo volverá a intentar solo.');
    } catch (e) {
      notificar.error('No se pudo reintentar', (e as Error).message);
    } finally {
      marcar(c.id, false);
      void cargar();
    }
  };

  const reintentarTodas = async () => {
    setTodas(true);
    try {
      const r = await pedir<{ hechas: number; pendientes: number }>('/archivos/pendientes/reintentar', { method: 'POST' });
      if (!r.pendientes) notificar.exito('Todas las copias están en la red', `${r.hechas} guardadas ahora.`);
      else notificar.aviso(`Quedan ${r.pendientes} copias pendientes`, r.hechas ? `${r.hechas} se guardaron ahora. El resto se reintenta solo.` : 'La carpeta de red sigue sin responder. Se reintenta solo.');
    } catch (e) {
      notificar.error('No se pudo reintentar', (e as Error).message);
    } finally {
      setTodas(false);
      void cargar();
    }
  };

  const descartar = async (c: CopiaPendiente) => {
    setADescartar(null);
    try {
      await pedir(`/archivos/pendientes/${encodeURIComponent(c.id)}/descartar`, { method: 'POST' });
      notificar.info('Copia descartada', c.descripcion);
    } catch (e) {
      notificar.error('No se pudo descartar', (e as Error).message);
    } finally {
      void cargar();
    }
  };

  const acciones = (c: CopiaPendiente) => (
    <div className="cr-acciones">
      <Button
        label="Reintentar ahora"
        icon="pi pi-refresh"
        size="small"
        outlined
        className="pp-boton-secundario"
        loading={ocupadas.has(c.id) || c.enCurso}
        disabled={todas}
        onClick={(e) => {
          e.stopPropagation();
          void reintentar(c);
        }}
      />
      {usuario.rol === 'administrador' && (
        <Button
          icon="pi pi-trash"
          size="small"
          text
          rounded
          severity="secondary"
          aria-label="Descartar copia"
          tooltip="Descartar"
          tooltipOptions={{ position: 'left' }}
          disabled={todas || ocupadas.has(c.id)}
          onClick={(e) => {
            e.stopPropagation();
            setADescartar(c);
          }}
        />
      )}
    </div>
  );

  return (
    <div className="pagina-papeletas">
      <header className="pp-encabezado">
        <div>
          <h1>Copias en la red</h1>
          <p className="dm-subtitulo">
            Archivos que aún no llegan a la carpeta de red. Los datos ya están guardados en la plataforma; el servidor reintenta cada copia solo.
          </p>
        </div>
        {copias.length > 0 && (
          <div className="pp-encabezado__acciones">
            <Button label="Reintentar todas" icon="pi pi-refresh" className="pp-boton-principal" loading={todas} onClick={() => void reintentarTodas()} />
          </div>
        )}
      </header>

      {!persistente && (
        <p className="cr-nota">
          <i className="pi pi-info-circle" aria-hidden="true" />
          <span>Falta ejecutar el script 22 en la base: si el servidor se reinicia, las copias de esta lista se pierden.</span>
        </p>
      )}
      {error && (
        <p className="cr-nota cr-nota--error">
          <i className="pi pi-exclamation-circle" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {!cargando && !error && copias.length === 0 ? (
        <div className="cr-vacio">
          <i className="pi pi-check-circle" aria-hidden="true" />
          <strong>Todo está guardado en la carpeta de red</strong>
          <span>No hay copias pendientes.</span>
        </div>
      ) : (
        <TablaListado datos={copias} clave="id" nombrePlural="copias pendientes" vacio={cargando ? 'Cargando…' : 'No hay copias pendientes.'}>
          <Column header="Desde" body={(c: CopiaPendiente) => momento(c.creado)} className="tr-col-dni" />
          <Column
            header="Copia"
            body={(c: CopiaPendiente) => (
              <div className="mp-motivo">
                <span>{c.descripcion}</span>
                <small>Por {c.usuario}</small>
              </div>
            )}
          />
          <Column
            header="Estado"
            body={(c: CopiaPendiente) => (
              <div className="mp-motivo">
                {c.enCurso || ocupadas.has(c.id) ? (
                  <Insignia tono="azul">Copiando…</Insignia>
                ) : c.intentos > 3 ? (
                  <Insignia tono="rojo">Sin guardar</Insignia>
                ) : (
                  <Insignia tono="ambar">Reintentando</Insignia>
                )}
                <small>
                  {c.intentos === 1 ? '1 intento' : `${c.intentos} intentos`}
                  {!c.enCurso && ` · próximo: ${enCuanto(c.proximoEn).toLowerCase()}`}
                </small>
              </div>
            )}
          />
          <Column header="Motivo" body={(c: CopiaPendiente) => <span className="cr-error">{c.error ?? '—'}</span>} className="tr-col-gris" />
          <Column body={acciones} className="cr-col-acciones" />
        </TablaListado>
      )}

      <Dialog
        visible={!!aDescartar}
        onHide={() => setADescartar(null)}
        header="Descartar copia"
        className="pp-ventana pp-ventana--chica"
        style={{ width: '420px' }}
        breakpoints={{ '640px': '94vw' }}
        draggable={false}
        footer={
          <div className="pp-ventana__pie">
            <Button label="Cancelar" text autoFocus onClick={() => setADescartar(null)} />
            <Button label="Sí, descartar" icon="pi pi-trash" className="pp-boton-rechazar-lleno" onClick={() => aDescartar && void descartar(aDescartar)} />
          </div>
        }
      >
        <p className="pp-anular__mensaje">
          <i className="pi pi-trash" aria-hidden="true" />
          <span>Ya no se intentará copiar «{aDescartar?.descripcion}» en la carpeta de red. El dato sigue guardado en la plataforma.</span>
        </p>
      </Dialog>
    </div>
  );
}
