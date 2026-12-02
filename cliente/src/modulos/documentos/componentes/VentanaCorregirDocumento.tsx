import { useEffect, useState } from 'react';
import { Dialog } from 'primereact/dialog';
import { Button } from 'primereact/button';
import { InputTextarea } from 'primereact/inputtextarea';
import { BotonArchivo } from '@/compartido/componentes/BotonArchivo';
import { calcularHasta, type DatosContrato } from '../dominio/plantillaContrato';
import { etiquetaTipo, type Documento } from '../dominio/documento';
import { nombreLegible } from '@/modulos/trabajadores/dominio/trabajador';
import type { Correccion } from '../aplicacion/almacenDocumentos';
import { CamposContrato, contratoCompleto, type FormularioContrato } from './CamposContrato';

export type AccionCorreccion = 'corregir' | 'retirar' | 'eliminar' | 'anular';

interface Propiedades {
  documento: Documento | null;
  accion: AccionCorreccion | null;
  alCerrar: () => void;
  alCorregir: (d: Documento, c: Correccion) => void;
  alRetirar: (d: Documento, motivo: string) => void;
  alEliminar: (d: Documento) => void;
  alAnular?: (d: Documento, motivo: string) => void;
}

type Forma = 'datos' | 'plantilla' | 'archivo';

const aFormulario = (c: DatosContrato): FormularioContrato => ({
  cargo: c.cargo,
  confianza: c.confianza,
  meses: c.meses,
  desde: c.desde,
  remuneracion: c.remuneracion,
  asignacionFamiliar: c.asignacionFamiliar,
  horario1: c.horario1,
  horario2: c.horario2,
  funciones: c.funciones.join('\n'),
  adendaVendedor: !!c.adendaVendedor,
  adendaObligaciones: c.adendaObligaciones ?? (c.adendaVendedor ? 'vendedor' : null),
});

const aContrato = (f: FormularioContrato, base: DatosContrato): DatosContrato => ({
  ...base,
  cargo: f.cargo.trim(),
  confianza: f.confianza,
  meses: f.meses,
  desde: f.desde,
  hasta: calcularHasta(f.desde, f.meses),
  remuneracion: f.remuneracion ?? 0,
  asignacionFamiliar: f.asignacionFamiliar,
  horario1: f.horario1.trim(),
  horario2: f.horario2.trim(),
  funciones: f.funciones.split('\n').map((x) => x.trim()).filter(Boolean),
  adendaVendedor: f.adendaVendedor,
  adendaObligaciones: f.adendaVendedor ? (f.adendaObligaciones ?? undefined) : undefined,
});

/** RR. HH. corrige un documento que aún no se firma, retira un envío equivocado o elimina un borrador. */
export function VentanaCorregirDocumento({ documento: d, accion, alCerrar, alCorregir, alRetirar, alEliminar, alAnular }: Propiedades) {
  const [motivo, setMotivo] = useState('');
  const [forma, setForma] = useState<Forma>('plantilla');
  const [archivo, setArchivo] = useState<string | null>(null);
  const [contrato, setContrato] = useState<FormularioContrato | null>(null);

  useEffect(() => {
    if (!d || !accion) return;
    setMotivo('');
    setArchivo(null);
    setContrato(d.contrato ? aFormulario(d.contrato) : null);
    setForma(d.contrato ? 'datos' : d.origen.tipo === 'archivo' ? 'archivo' : 'plantilla');
  }, [d, accion]);

  if (!d || !accion) return null;

  const borrador = d.estado === 'preparacion';
  const nombre = etiquetaTipo(d.tipo);
  const motivoListo = motivo.trim().length >= 5;

  if (accion === 'anular') {
    return (
      <Dialog
        visible
        onHide={alCerrar}
        header="Anular documento firmado"
        className="pp-ventana"
        style={{ width: '480px' }}
        breakpoints={{ '640px': '94vw' }}
        draggable={false}
        footer={
          <div className="pp-ventana__pie">
            <Button label="Cancelar" text onClick={alCerrar} />
            <Button label="Anular" icon="pi pi-ban" severity="danger" disabled={!motivoListo} onClick={() => alAnular?.(d, motivo)} />
          </div>
        }
      >
        <div className="pp-formulario">
          <p className="tr-nota">
            El <strong>{nombre}</strong> que firmó {nombreLegible(d.trabajador)} quedará como <strong>Anulado</strong>. No se borra: conserva su firma y su historial, y la copia en la red se marca como anulada. El requisito vuelve a faltar en el expediente para que prepares uno nuevo.
          </p>
          <label className="pp-campo">
            <span className="pp-campo__etiqueta">¿Por qué lo anulas? *</span>
            <InputTextarea maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} autoResize placeholder="Ej.: el sueldo del contrato está mal consignado" />
            <small className="pp-campo__ayuda">Queda en el historial y el trabajador recibe un aviso con este motivo.</small>
          </label>
        </div>
      </Dialog>
    );
  }

  if (accion !== 'corregir') {
    const retirar = accion === 'retirar';
    return (
      <Dialog
        visible
        onHide={alCerrar}
        header={retirar ? 'Retirar envío' : 'Eliminar borrador'}
        className="pp-ventana"
        style={{ width: '480px' }}
        breakpoints={{ '640px': '94vw' }}
        draggable={false}
        footer={
          <div className="pp-ventana__pie">
            <Button label="Cancelar" text onClick={alCerrar} />
            <Button
              label={retirar ? 'Retirar envío' : 'Eliminar'}
              icon={retirar ? 'pi pi-undo' : 'pi pi-trash'}
              severity="danger"
              disabled={retirar && !motivoListo}
              onClick={() => (retirar ? alRetirar(d, motivo) : alEliminar(d))}
            />
          </div>
        }
      >
        <div className="pp-formulario">
          {retirar ? (
            <>
              <p className="tr-nota">
                El <strong>{nombre}</strong> deja de estar disponible para que {nombreLegible(d.trabajador)} lo firme y vuelve a «En preparación». Podrás corregirlo y enviarlo de nuevo, o eliminarlo.
              </p>
              <label className="pp-campo">
                <span className="pp-campo__etiqueta">¿Por qué lo retiras? *</span>
                <InputTextarea maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} autoResize placeholder="Ej.: se envió al trabajador equivocado" />
                <small className="pp-campo__ayuda">Queda en el historial del documento.</small>
              </label>
            </>
          ) : (
            <p className="tr-nota">
              Se eliminará el borrador del <strong>{nombre}</strong> de {nombreLegible(d.trabajador)}. Esta acción no se puede deshacer.
            </p>
          )}
        </div>
      </Dialog>
    );
  }

  const contratoListo = forma !== 'datos' || (!!contrato && contratoCompleto(contrato));
  const listo = motivoListo && (forma !== 'archivo' || !!archivo) && contratoListo;

  const guardar = () =>
    alCorregir(d, {
      motivo,
      archivo: forma === 'archivo' ? archivo ?? undefined : undefined,
      contrato: forma === 'datos' && contrato && d.contrato ? aContrato(contrato, d.contrato) : undefined,
    });

  return (
    <Dialog
      visible
      onHide={alCerrar}
      header={`Corregir ${nombre.toLowerCase()}`}
      className="pp-ventana"
      style={{ width: '620px' }}
      breakpoints={{ '680px': '100vw' }}
      draggable={false}
      footer={
        <div className="pp-ventana__pie">
          <Button label="Cancelar" text onClick={alCerrar} />
          <Button label={borrador ? 'Guardar cambios' : 'Guardar y reenviar'} icon={borrador ? 'pi pi-check' : 'pi pi-send'} className="pp-boton-principal" disabled={!listo} onClick={guardar} />
        </div>
      }
    >
      <div className="pp-formulario">
        {!borrador && (
          <p className="tr-nota">
            Se crea la versión {d.version + 1} y {nombreLegible(d.trabajador)} la verá para firmar, con el aviso de que fue corregida. La versión anterior ya no se podrá firmar.
          </p>
        )}

        <label className="pp-campo">
          <span className="pp-campo__etiqueta">¿Qué se corrige? *</span>
          <InputTextarea maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} autoResize placeholder="Ej.: la remuneración era S/ 1,500.00" />
          <small className="pp-campo__ayuda">{borrador ? 'Queda en el historial.' : 'El trabajador verá este motivo y queda en el historial.'}</small>
        </label>

        <div className="pp-campo">
          <span className="pp-campo__etiqueta">¿Cómo se corrige?</span>
          <div className="pp-opciones-tipo" role="radiogroup">
            {d.contrato && (
              <button type="button" role="radio" aria-checked={forma === 'datos'} className={`pp-opcion-tipo${forma === 'datos' ? ' es-activa' : ''}`} onClick={() => setForma('datos')}>
                <i className="pi pi-pencil" aria-hidden="true" /> Editar los datos
              </button>
            )}
            {!d.contrato && (
              <button type="button" role="radio" aria-checked={forma === 'plantilla'} className={`pp-opcion-tipo${forma === 'plantilla' ? ' es-activa' : ''}`} onClick={() => setForma('plantilla')}>
                <i className="pi pi-replay" aria-hidden="true" /> Regenerar con la ficha
              </button>
            )}
            <button type="button" role="radio" aria-checked={forma === 'archivo'} className={`pp-opcion-tipo${forma === 'archivo' ? ' es-activa' : ''}`} onClick={() => setForma('archivo')}>
              <i className="pi pi-upload" aria-hidden="true" /> Subir otro archivo
            </button>
          </div>
          {forma === 'plantilla' && <small className="pp-campo__ayuda">Se vuelve a generar con los datos actuales de la ficha del trabajador (corrige primero la ficha si el error está ahí).</small>}
          {forma === 'archivo' && (
            <ul className="dm-sustentos">
              <li className={archivo ? 'es-recibido' : ''}>
                <i className={archivo ? 'pi pi-check-circle' : 'pi pi-circle'} aria-hidden="true" />
                <div>
                  <strong>Archivo corregido</strong>
                  <small>{archivo ?? 'PDF, Word o imagen'}</small>
                </div>
                <BotonArchivo alElegir={setArchivo} />
              </li>
            </ul>
          )}
        </div>

        {forma === 'datos' && contrato && <CamposContrato valor={contrato} alCambiar={setContrato} />}
      </div>
    </Dialog>
  );
}
