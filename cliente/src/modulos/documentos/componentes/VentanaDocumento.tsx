import { useState } from 'react';
import { Dialog } from 'primereact/dialog';
import { Button } from 'primereact/button';
import { Checkbox } from 'primereact/checkbox';
import { Insignia } from '@/compartido/componentes/Insignia';
import { momento } from '@/compartido/almacen/crearAlmacen';
import { infoEstado, etiquetaTipo, ultimoEvento, type CroquisFirmado, type Documento, type EventoDocumento } from '../dominio/documento';
import { VistaDocumento } from './VistaDocumento';
import type { AccionCorreccion } from './VentanaCorregirDocumento';

const ACCIONES: Record<EventoDocumento['accion'], { texto: string; icono: string }> = {
  creado: { texto: 'preparó el documento', icono: 'pi pi-file' },
  enviado: { texto: 'lo envió para firma', icono: 'pi pi-send' },
  observado: { texto: 'lo observó', icono: 'pi pi-exclamation-circle' },
  corregido: { texto: 'lo corrigió', icono: 'pi pi-replay' },
  retirado: { texto: 'retiró el envío', icono: 'pi pi-undo' },
  firmado: { texto: 'lo firmó electrónicamente', icono: 'pi pi-check' },
  anulado: { texto: 'lo anuló', icono: 'pi pi-ban' },
};

interface Propiedades {
  documento: Documento | null;
  /** RR. HH. prepara, envía y corrige; el trabajador firma u observa. */
  modo: 'rrhh' | 'trabajador';
  alCerrar: () => void;
  alEnviar?: (d: Documento) => void;
  /** RR. HH.: corregir, retirar el envío o eliminar el borrador (abre la ventana con el motivo). */
  alGestionar?: (d: Documento, accion: AccionCorreccion) => void;
  alFirmar?: (d: Documento, imagen: string, croquis?: CroquisFirmado) => void;
  alObservar?: (d: Documento) => void;
}

/** Detalle del documento en ventana centrada, con su vista previa y las acciones según rol y estado. */
export function VentanaDocumento({ documento: d, modo, alCerrar, ...acciones }: Propiedades) {
  const [viendo, setViendo] = useState(false);
  const [acepto, setAcepto] = useState(false);
  const [firmando, setFirmando] = useState(false);
  // Recién firmado: se muestra el documento firmado y esa misma vista se guarda en la carpeta de red.
  const [archivar, setArchivar] = useState(false);
  if (!d) return null;

  const estado = infoEstado(d.estado);
  const observacion = ultimoEvento(d, 'observado');
  const firma = ultimoEvento(d, 'firmado');
  // El trabajador ve por qué le llegó una versión corregida (si la corrección es posterior al último envío o a su observación).
  const correccion = modo !== 'rrhh' && d.estado === 'pendiente_firma' && d.historial[d.historial.length - 1]?.accion === 'corregido' ? d.historial[d.historial.length - 1] : null;
  const esRrhh = modo === 'rrhh';

  return (
    <Dialog
      visible
      onHide={() => {
        setAcepto(false);
        alCerrar();
      }}
      showHeader={false}
      modal
      dismissableMask
      draggable={false}
      className="pp-panel"
      style={{ width: '540px' }}
      breakpoints={{ '640px': '94vw' }}
    >
      <div className="pp-panel__contenido">
        <header className="pp-panel__encabezado">
          <div>
            <span className="pp-panel__kicker">Documento</span>
            <h2 className="tr-nombre">{etiquetaTipo(d.tipo)}</h2>
          </div>
          <Insignia tono={estado.tono}>{estado.etiqueta}</Insignia>
          <Button icon="pi pi-times" text rounded aria-label="Cerrar" className="pp-panel__cerrar" onClick={alCerrar} />
        </header>

        {firma && (
          <div className="dm-resolucion es-aprobado">
            <i className="pi pi-check-circle" aria-hidden="true" />
            <div>
              <strong>Firmado por {firma.usuario}</strong>
              <small>{momento(firma.fecha)}</small>
            </div>
          </div>
        )}
        {d.estado === 'anulado' && ultimoEvento(d, 'anulado') && (
          <div className="dm-resolucion es-rechazado">
            <i className="pi pi-ban" aria-hidden="true" />
            <div>
              <strong>Anulado por {ultimoEvento(d, 'anulado')!.usuario}</strong>
              <small>{momento(ultimoEvento(d, 'anulado')!.fecha)}</small>
              {ultimoEvento(d, 'anulado')!.nota && <p>“{ultimoEvento(d, 'anulado')!.nota}”</p>}
            </div>
          </div>
        )}
        {correccion && (
          <div className="dm-resolucion es-observado">
            <i className="pi pi-replay" aria-hidden="true" />
            <div>
              <strong>Gestión Humana corrigió este documento</strong>
              <small>{momento(correccion.fecha)}</small>
              {correccion.nota && <p>“{correccion.nota}”</p>}
            </div>
          </div>
        )}
        {d.estado === 'observado' && observacion && (
          <div className="dm-resolucion es-observado">
            <i className="pi pi-exclamation-circle" aria-hidden="true" />
            <div>
              <strong>Observado por {observacion.usuario}</strong>
              <small>{momento(observacion.fecha)}</small>
              {observacion.nota && <p>“{observacion.nota}”</p>}
            </div>
          </div>
        )}

        <dl className="pp-panel__datos">
          {esRrhh && (
            <div className="ancho-completo">
              <dt>Trabajador</dt>
              <dd>
                {d.trabajador} · DNI {d.dni}
              </dd>
            </div>
          )}
          <div>
            <dt>Enviado</dt>
            <dd>{ultimoEvento(d, 'enviado') ? momento(ultimoEvento(d, 'enviado')!.fecha) : 'Aún no se envía'}</dd>
          </div>
          {ultimoEvento(d, 'firmado') && (
            <div>
              <dt>Firmado</dt>
              <dd>{momento(ultimoEvento(d, 'firmado')!.fecha)}</dd>
            </div>
          )}
        </dl>

        {/* Firmado y visto por RR. HH.: «Ver documento» va abajo, junto a «Anular documento». */}
        {!(esRrhh && d.estado === 'firmado') && (
          <Button label="Ver documento" icon="pi pi-eye" outlined className="pp-boton-secundario dm-boton-ancho" onClick={() => setViendo(true)} />
        )}

        {esRrhh && (
          <section>
            <h3 className="pp-panel__subtitulo">Historial</h3>
            <ol className="pp-linea-tiempo">
              {[...d.historial].reverse().map((h, i) => (
                <li key={i} className={h.accion === 'firmado' ? 'es-aprobada' : ''}>
                  <span className="pp-linea-tiempo__punto">
                    <i className={ACCIONES[h.accion].icono} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>
                      {h.usuario} · {ACCIONES[h.accion].texto}
                    </strong>
                    <small>{momento(h.fecha)}</small>
                    {h.nota && <p>“{h.nota}”</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        {esRrhh && d.estado === 'preparacion' && (
          <footer className="pp-panel__pie">
            <Button label="Enviar al trabajador para firma" icon="pi pi-send" className="pp-boton-principal dm-boton-ancho" onClick={() => acciones.alEnviar?.(d)} />
            <div className="pp-panel__decision">
              <Button label="Eliminar" icon="pi pi-trash" outlined severity="danger" onClick={() => acciones.alGestionar?.(d, 'eliminar')} />
              <Button label="Editar" icon="pi pi-pencil" outlined className="pp-boton-secundario" onClick={() => acciones.alGestionar?.(d, 'corregir')} />
            </div>
          </footer>
        )}
        {esRrhh && d.estado === 'firmado' && (
          <footer className="pp-panel__pie">
            <small className="dm-pie-ayuda">¿Tiene un error? Anúlalo y prepara uno nuevo para que lo firme otra vez.</small>
            <div className="pp-panel__decision">
              <Button label="Anular documento" icon="pi pi-ban" outlined severity="danger" onClick={() => acciones.alGestionar?.(d, 'anular')} />
              <Button label="Ver documento" icon="pi pi-eye" className="pp-boton-principal" onClick={() => setViendo(true)} />
            </div>
          </footer>
        )}
        {esRrhh && (d.estado === 'pendiente_firma' || d.estado === 'observado') && (
          <footer className="pp-panel__pie">
            {d.estado === 'pendiente_firma' && <small className="dm-pie-ayuda">¿Lo enviaste con un error? Corrígelo antes de que lo firme o retira el envío.</small>}
            <div className="pp-panel__decision">
              <Button label="Retirar envío" icon="pi pi-undo" outlined className="pp-boton-secundario" onClick={() => acciones.alGestionar?.(d, 'retirar')} />
              <Button label="Corregir y reenviar" icon="pi pi-replay" className="pp-boton-principal" onClick={() => acciones.alGestionar?.(d, 'corregir')} />
            </div>
          </footer>
        )}
        {!esRrhh && d.estado === 'pendiente_firma' && (
          <footer className="pp-panel__pie">
            <label className="dm-verificacion">
              <Checkbox checked={acepto} onChange={(e) => setAcepto(!!e.checked)} />
              <span>
                <strong>Leí el documento y estoy de acuerdo</strong>
                <small>Al firmar, dibujarás tu firma sobre tu línea en el documento.</small>
              </span>
            </label>
            <div className="pp-panel__decision">
              <Button label="Observar" icon="pi pi-exclamation-circle" outlined className="pp-boton-secundario" onClick={() => acciones.alObservar?.(d)} />
              <Button label="Firmar" icon="pi pi-pencil" className="pp-boton-aprobar" disabled={!acepto} onClick={() => setFirmando(true)} />
            </div>
          </footer>
        )}
      </div>
      <VistaDocumento
        documento={d}
        visible={viendo}
        alCerrar={() => setViendo(false)}
        archivarAlMostrar={archivar}
        alArchivar={() => setArchivar(false)}
      />
      <VistaDocumento
        documento={d}
        visible={firmando}
        alCerrar={() => setFirmando(false)}
        alFirmar={(imagen, croquis) => {
          setFirmando(false);
          acciones.alFirmar?.(d, imagen, croquis);
          if (d.origen.tipo !== 'archivo') {
            setArchivar(true);
            setViendo(true);
          }
        }}
      />
    </Dialog>
  );
}

export const tituloDocumento = (d: Documento) => `${etiquetaTipo(d.tipo)}${d.version > 1 ? ` · v${d.version}` : ''}`;

