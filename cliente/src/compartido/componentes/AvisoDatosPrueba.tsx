import { Button } from 'primereact/button';
import './avisoDatosPrueba.css';

/**
 * Franja que indica que la pantalla muestra datos de prueba (inventados) porque el servidor
 * no respondió, con el motivo y un botón para volver a intentar.
 */
export function AvisoDatosPrueba({ que, error, alReintentar }: { que: string; error: string | null; alReintentar: () => void }) {
  return (
    <div className="aviso-datos-prueba" role="status">
      <i className="pi pi-info-circle" aria-hidden="true" />
      <span>
        <strong>Se muestran {que} de prueba (datos inventados).</strong> {error ?? 'No se pudo conectar con el servidor.'}
      </span>
      <Button label="Reintentar" icon="pi pi-refresh" text size="small" onClick={alReintentar} />
    </div>
  );
}
