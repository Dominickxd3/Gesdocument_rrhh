import { Dialog } from 'primereact/dialog';
import { Button } from 'primereact/button';
import { numeroPapeleta, type Papeleta } from '../dominio/papeleta';

interface Propiedades {
  /** Papeleta a anular; null = cerrada. Mientras se muestra, el detalle de la papeleta se oculta. */
  papeleta: Papeleta | null;
  /** Cancelar: se vuelve a abrir el detalle de la papeleta. */
  alCancelar: () => void;
  alConfirmar: (p: Papeleta) => void;
}

/** Confirmación de anular (mismo estilo que «Rechazar papeleta»). Enter no anula por accidente: el foco va a «Cancelar». */
export function VentanaAnular({ papeleta: p, alCancelar, alConfirmar }: Propiedades) {
  return (
    <Dialog
      visible={!!p}
      onHide={alCancelar}
      header={p ? `Anular papeleta N° ${numeroPapeleta(p.numero)}` : ''}
      className="pp-ventana pp-ventana--chica"
      style={{ width: '420px' }}
      breakpoints={{ '640px': '94vw' }}
      draggable={false}
      footer={
        <div className="pp-ventana__pie">
          <Button label="Cancelar" text autoFocus onClick={alCancelar} />
          <Button label="Sí, anular" icon="pi pi-ban" className="pp-boton-rechazar-lleno" onClick={() => p && alConfirmar(p)} />
        </div>
      }
    >
      <p className="pp-anular__mensaje">
        <i className="pi pi-ban" aria-hidden="true" />
        <span>Pasará a «Ver anuladas». Podrás restaurarla después.</span>
      </p>
    </Dialog>
  );
}
