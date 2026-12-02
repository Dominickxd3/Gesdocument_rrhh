import { useEffect, useState } from 'react';
import { Dialog } from 'primereact/dialog';
import { Button } from 'primereact/button';
import { etiquetaSustento, type Descanso, type TipoSustento } from '../dominio/descanso';
import { archivoSubido } from '../aplicacion/almacenDescansos';
import { leerSesion } from '@/compartido/sesion/almacenSesion';

interface Propiedades { descanso: Descanso | null; tipo: TipoSustento | null; alCerrar: () => void; }

/** Los sustentos reales se consultan autenticados; nunca se sustituyen por ejemplos. */
export function VentanaDocumento({ descanso: d, tipo, alCerrar }: Propiedades) {
  const nombre = d && tipo ? d.sustentos[tipo] : undefined;
  const token = leerSesion()?.token;
  const clave = `${d?.numero}:${d?.revision}:${tipo}:${nombre}:${token ?? ''}`;
  const [resultado, setResultado] = useState<{ clave: string; url?: string; tipo?: string; error?: string } | null>(null);
  const archivo = resultado?.clave === clave ? resultado : null;
  const etiqueta = tipo ? etiquetaSustento(tipo) : 'Documento';
  useEffect(() => {
    if (!d || !tipo || !nombre) return;
    const controlador = new AbortController();
    let url: string | undefined;
    if (!token) {
      const local = archivoSubido(nombre);
      setResultado(local ? { clave, url: local.url, tipo: local.tipo } : { clave, error: 'No hay un archivo disponible para este sustento.' });
      return;
    }
    void (async () => {
      try {
        const r = await fetch(`/api/descansos/${d.numero}/sustentos/${encodeURIComponent(tipo)}`, {
          headers: { Authorization: `Bearer ${token}` }, signal: controlador.signal,
        });
        if (!r.ok) {
          const cuerpo = await r.json().catch(() => null);
          throw new Error(typeof cuerpo?.message === 'string' ? cuerpo.message : 'No se pudo cargar el archivo del sustento.');
        }
        const blob = await r.blob();
        if (controlador.signal.aborted || leerSesion()?.token !== token) return;
        url = URL.createObjectURL(blob);
        setResultado({ clave, url, tipo: blob.type });
      } catch (e) {
        if (!controlador.signal.aborted) setResultado({ clave, error: (e as Error).message });
      }
    })();
    return () => { controlador.abort(); if (url) URL.revokeObjectURL(url); };
  }, [d?.numero, tipo, nombre, token, clave]);

  return (
    <Dialog visible={!!(d && tipo && nombre)} onHide={alCerrar}
      header={<div className="pp-ventana__titulo"><span>{etiqueta}</span><small>{nombre}</small></div>}
      className="pp-ventana dm-ventana-documento" style={{ width: '820px' }} breakpoints={{ '860px': '100vw' }} draggable={false}
      footer={<div className="pp-ventana__pie">
        {archivo?.url && <Button label="Abrir en otra pestaña" icon="pi pi-external-link" text onClick={() => window.open(archivo.url, '_blank', 'noopener')} />}
        <span className="pp-espaciador" /><Button label="Cerrar" className="pp-boton-principal" onClick={alCerrar} />
      </div>}>
      <div className="dm-visor">
        {archivo?.error ? <p role="alert">{archivo.error}</p> : archivo?.url ? (
          archivo.tipo?.startsWith('image/') ? <img src={archivo.url} alt={etiqueta} /> : <iframe src={archivo.url} title={etiqueta} />
        ) : <p role="status">Cargando archivo…</p>}
      </div>
    </Dialog>
  );
}
