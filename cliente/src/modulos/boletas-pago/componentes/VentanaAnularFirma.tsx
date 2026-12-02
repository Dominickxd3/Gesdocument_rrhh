import { useEffect, useState } from 'react';
import { Dialog } from 'primereact/dialog';
import { Button } from 'primereact/button';
import { InputTextarea } from 'primereact/inputtextarea';
import type { Boleta } from '../dominio/boleta';

interface Propiedades {
  boleta: Boleta | null;
  enviando: boolean;
  alCerrar: () => void;
  alConfirmar: (boleta: Boleta, motivo: string) => void;
}

/**
 * RR. HH. o administración: la boleta firmada tenía un error. Se anula la firma del colaborador
 * (queda guardada en el historial) y la boleta se le envía de nuevo para que la firme otra vez.
 */
export function VentanaAnularFirma({ boleta, enviando, alCerrar, alConfirmar }: Propiedades) {
  const [motivo, setMotivo] = useState('');
  useEffect(() => setMotivo(''), [boleta]);
  if (!boleta) return null;
  const listo = motivo.trim().length >= 5;

  return (
    <Dialog
      visible
      onHide={alCerrar}
      header="Anular firma y reenviar"
      className="pp-ventana"
      style={{ width: '480px' }}
      breakpoints={{ '640px': '94vw' }}
      draggable={false}
      footer={
        <div className="pp-ventana__pie">
          <Button label="Cancelar" text onClick={alCerrar} />
          <Button
            label="Anular firma y reenviar"
            icon="pi pi-replay"
            severity="danger"
            loading={enviando}
            disabled={!listo}
            onClick={() => alConfirmar(boleta, motivo.trim())}
          />
        </div>
      }
    >
      <div className="pp-formulario">
        <p className="tr-nota">
          <strong>{boleta.trabajador}</strong> tendrá que firmar esta boleta otra vez. Le llegará de nuevo.
        </p>
        <p className="tr-nota">¿El error es de montos? Corrígelo primero en el ERP y pulsa «Actualizar».</p>
        <label className="pp-campo">
          <span className="pp-campo__etiqueta">¿Qué error tenía? *</span>
          <InputTextarea maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} autoResize placeholder="Ej.: faltaba la bonificación de noviembre" />
          <small className="pp-campo__ayuda">El colaborador recibe un aviso con este motivo.</small>
        </label>
      </div>
    </Dialog>
  );
}
