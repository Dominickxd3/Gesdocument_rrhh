import { useBoletaConFirma } from '../aplicacion/useBoletaConFirma';
import { useMemo, useRef } from 'react';
import { guardarComoPdf, nombreArchivo } from '@/compartido/documentos/guardarComoPdf';
import { Dialog } from 'primereact/dialog';
import { Button } from 'primereact/button';
import { nombrePeriodo, type Boleta, type ConfiguracionBoletas, type Periodo } from '../dominio/boleta';
import { BoletaDocumento } from './BoletaDocumento';

interface PropiedadesVentanaBoleta {
  boleta: Boleta | null;
  configuracion: ConfiguracionBoletas;
  periodo: Periodo;
  enviando: boolean;
  alCerrar: () => void;
  alEnviar: (boleta: Boleta) => void;
  alCopiarEnlace: (boleta: Boleta) => void;
  alRevertirFirma: (boleta: Boleta) => void;
}

/** Ventana centrada con el documento de la boleta y sus acciones. */
export function VentanaBoleta({
  boleta: boletaSinFirma,
  configuracion,
  periodo: periodoSeleccionado,
  enviando,
  alCerrar,
  alEnviar,
  alCopiarEnlace,
  alRevertirFirma,
}: PropiedadesVentanaBoleta) {
  const hoja = useRef<HTMLDivElement>(null);
  const periodo = useMemo(() => boletaSinFirma?.periodo ? { ...periodoSeleccionado, ...boletaSinFirma.periodo } : periodoSeleccionado, [periodoSeleccionado, boletaSinFirma?.periodo]);
  // Al abrir una boleta firmada se trae la imagen de la firma.
  const boleta = useBoletaConFirma(periodo, boletaSinFirma);
  const encabezado = boleta && (
    <div className="ventana-boleta__encabezado">
      <span className="ventana-boleta__titulo">Boleta de pago · {nombrePeriodo(periodo)}</span>
    </div>
  );

  const pie = boleta && (
    <div className="ventana-boleta__pie">
      <Button
        label="Descargar PDF"
        icon="pi pi-download"
        text
        className="boton-texto"
        onClick={() => void guardarComoPdf(hoja.current, nombreArchivo('Boleta', nombrePeriodo(periodo), boleta.trabajador))}
      />
      {boleta.firma === 'firmada' ? (
        <Button
          label="Anular firma y reenviar"
          icon="pi pi-replay"
          outlined
          className="boton-secundario"
          onClick={() => alRevertirFirma(boleta)}
        />
      ) : (
        <>
          <Button
            label="Copiar enlace"
            icon="pi pi-link"
            outlined
            className="boton-secundario"
            onClick={() => alCopiarEnlace(boleta)}
          />
          <Button
            label={boleta.estadoEnvio === 'enviado' ? 'Reenviar al colaborador' : 'Enviar al colaborador'}
            icon="pi pi-send"
            className="boton-principal"
            loading={enviando}
            onClick={() => alEnviar(boleta)}
          />
        </>
      )}
    </div>
  );

  return (
    <Dialog
      visible={!!boleta}
      onHide={alCerrar}
      header={encabezado}
      footer={pie}
      modal
      dismissableMask
      draggable={false}
      resizable={false}
      className="ventana-boleta"
      style={{ width: '880px' }}
      breakpoints={{ '960px': '94vw', '640px': '100vw' }}
    >
      {boleta && (
        <div ref={hoja}>
          <BoletaDocumento boleta={boleta} empresa={configuracion.empresa} firmaEmpleador={configuracion.firmaEmpleador} />
        </div>
      )}
    </Dialog>
  );
}
