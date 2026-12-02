import { Button } from 'primereact/button';
import { pedir } from '@/compartido/api/pedir';
import { AvisoDatosPrueba } from '@/compartido/componentes/AvisoDatosPrueba';
import { origenBoletas } from '../aplicacion/repositorioBoletas';
import { useAviso } from '@/compartido/notificaciones/notificaciones';
import { useMemo, useState } from 'react';
import { useUsuarioActual } from '@/compartido/sesion/ContextoSesion';
import { esGestor } from '@/compartido/sesion/tipos';
import { PaginaMisBoletas } from './PaginaMisBoletas';
import { ConfirmDialog, confirmDialog } from 'primereact/confirmdialog';
import { useBoletas } from '../aplicacion/useBoletas';
import { repositorioBoletas } from '../aplicacion/repositorioBoletas';
import { exportarBoletasCsv } from '../aplicacion/exportarBoletas';
import { AREAS } from '../infraestructura/datosPrueba';
import type { Boleta } from '../dominio/boleta';
import { EncabezadoBoletas } from '../componentes/EncabezadoBoletas';
import { AvisoPeriodoEnCurso } from '../componentes/AvisoPeriodoEnCurso';
import { TarjetasResumen } from '../componentes/TarjetasResumen';
import { BarraFiltros } from '../componentes/BarraFiltros';
import { TablaBoletas } from '../componentes/TablaBoletas';
import { VentanaBoleta } from '../componentes/VentanaBoleta';
import { VentanaAnularFirma } from '../componentes/VentanaAnularFirma';
import '../componentes/boletas.css';
import '../componentes/boletaDocumento.css';

const CLASES_CONFIRMACION = {
  acceptClassName: 'boton-principal',
  rejectClassName: 'p-button-text boton-texto',
  rejectLabel: 'Cancelar',
};

/** RR. HH. gestiona todas las boletas; el colaborador solo ve las suyas. */
export function PaginaBoletasPago() {
  const usuario = useUsuarioActual();
  return esGestor(usuario) ? <BoletasRrhh /> : <PaginaMisBoletas />;
}

function BoletasRrhh() {
  const boletas = useBoletas(repositorioBoletas);
  const { periodo, configuracion, todas, boletasVisibles, enviar } = boletas;
  // Boletas reales (sistema actual) o de prueba; con las reales, las áreas son las que traen las boletas.
  const { origen, error: errorOrigen } = origenBoletas.usar();
  const areas = useMemo(
    () => (origen === 'real' ? [...new Set(todas.map((b) => b.area).filter(Boolean))].sort() : AREAS),
    [origen, todas],
  );
  const aviso = useAviso();
  const [cargandoErp,setCargandoErp] = useState(false);
  const [idDetalle, setIdDetalle] = useState<string | null>(null);

  // La ventana lee la boleta de la lista para reflejar los cambios recién hechos.
  const boletaDetalle = useMemo(() => todas.find((b) => b.id === idDetalle) ?? null, [todas, idDetalle]);
  const sinEnviar = useMemo(() => todas.filter((b) => b.estadoEnvio === 'no_enviado'), [todas]);

  const notificarEnvio = (cantidad: number) =>
    aviso.current?.show({
      severity: 'success',
      summary: cantidad === 1 ? 'Boleta enviada al colaborador' : `${cantidad} boletas enviadas`,
      detail: 'Ya está disponible en su cuenta de la plataforma.',
      life: 3500,
    });

  const enviarUna = async (boleta: Boleta) => notificarEnvio(await enviar([boleta]));

  const confirmarEnvio = (lista: Boleta[], mensaje: string) =>
    confirmDialog({
      ...CLASES_CONFIRMACION,
      header: 'Enviar boletas a los colaboradores',
      message: mensaje,
      icon: 'pi pi-send',
      acceptLabel: `Enviar ${lista.length}`,
      accept: async () => notificarEnvio(await enviar(lista)),
    });

  // Anular firma: pide el motivo del error y reenvía la boleta al colaborador.
  const [anulando, setAnulando] = useState<Boleta | null>(null);
  const [enviandoAnulacion, setEnviandoAnulacion] = useState(false);
  const confirmarRevertirFirma = (boleta: Boleta) => setAnulando(boleta);
  const anularFirma = async (boleta: Boleta, motivo: string) => {
    setEnviandoAnulacion(true);
    try {
      await boletas.revertirFirma(boleta, motivo);
      setAnulando(null);
      setIdDetalle(null); // la boleta queda cerrada (al cancelar, en cambio, vuelve a aparecer)
      aviso.current?.show({ severity: 'success', summary: 'Firma anulada y boleta reenviada', detail: 'El colaborador la verá en «Por firmar».', life: 3500 });
    } catch (e) {
      aviso.current?.show({ severity: 'error', summary: 'No se pudo anular la firma', detail: (e as Error).message });
    } finally {
      setEnviandoAnulacion(false);
    }
  };

  const copiarEnlace = async (boleta: Boleta) => {
    const enlace = `${window.location.origin}/mis-boletas/${boleta.id}`;
    try {
      await navigator.clipboard.writeText(enlace);
      aviso.current?.show({ severity: 'info', summary: 'Enlace de la boleta copiado', life: 2500 });
    } catch {
      aviso.current?.show({ severity: 'warn', summary: 'No se pudo copiar', detail: enlace, life: 5000 });
    }
  };

  if (!periodo || !configuracion) return <div className="pagina-boletas">
    <header className="pp-encabezado"><h1>Boletas de pago</h1></header>
    <p role={boletas.error?'alert':'status'}>{boletas.error??(boletas.cargando?'Cargando boletas…':'No hay periodos de boletas disponibles.')}</p>
    {!boletas.cargando && <Button label="Reintentar" icon="pi pi-refresh" className="pp-boton-secundario" onClick={boletas.reintentar}/>}
  </div>;
  const envioMasivoBloqueado = periodo.estado === 'en_curso';

  return (
    <div className="pagina-boletas">
      <ConfirmDialog />

      <EncabezadoBoletas
        periodos={boletas.periodos}
        periodo={periodo}
        cargando={boletas.cargando || cargandoErp}
        alCambiarPeriodo={(clave) => {
          setIdDetalle(null);
          boletas.cambiarPeriodo(clave);
        }}
        alRecargar={async () => {
          if(cargandoErp) return;
          setCargandoErp(true);
          try {
            const carga = origen === 'real'
              ? await pedir<{ sinPlanilla?: boolean }>('/boletas/cargar',{method:'POST',body:JSON.stringify({periodo:String(periodo.anio)+String(periodo.mes).padStart(2,'0')})})
              : null;
            await boletas.recargar();
            if (carga?.sinPlanilla)
              aviso.current?.show({severity:'info',summary:'El ERP aún no tiene esta planilla',detail:'Todavía no se calculó la planilla mensual de este periodo. Se muestran las boletas ya cargadas.',life:5000});
            else aviso.current?.show({severity:'success',summary:'Boletas actualizadas',detail:'La información del periodo está al día.',life:3500});
          } catch(e) { aviso.current?.show({severity:'error',summary:'No se pudo actualizar',detail:(e as Error).message}); }
          finally {setCargandoErp(false);}
        }}
      />


      {periodo.estado === 'en_curso' && <AvisoPeriodoEnCurso />}

      {boletas.error && <p role="alert">{boletas.error} <Button label="Reintentar" text onClick={boletas.reintentar}/></p>}
      <TarjetasResumen resumen={boletas.resumenPeriodo} />

      <BarraFiltros
        filtros={boletas.filtros}
        areas={areas}
        resumen={boletas.resumenFiltrado}
        pendientesEnvio={sinEnviar.length}
        envioMasivoBloqueado={envioMasivoBloqueado}
        enviando={boletas.enviando}
        alCambiar={boletas.actualizarFiltros}
        alExportar={() => exportarBoletasCsv(boletasVisibles, periodo)}
        alEnviarPendientes={() =>
          confirmarEnvio(
            sinEnviar,
            `Se publicarán ${sinEnviar.length} boletas en la cuenta de cada colaborador para que las revisen y firmen.`,
          )
        }
      />

      {origen === 'prueba' && (
        <AvisoDatosPrueba
          que="boletas"
          error={errorOrigen}
          alReintentar={() => {
            repositorioBoletas.reintentar();
            window.location.reload();
          }}
        />
      )}

      <TablaBoletas
        boletas={boletasVisibles}
        cargando={boletas.cargando}
        alAbrir={(b) => setIdDetalle(b.id)}
        alEnviar={(b) => void enviarUna(b)}
        alCopiarEnlace={(b) => void copiarEnlace(b)}
        alRevertirFirma={confirmarRevertirFirma}
        alLimpiarFiltros={boletas.limpiarFiltros}
      />

      <VentanaBoleta
        // Mientras se confirma «Anular firma», la boleta se oculta; al cancelar vuelve a aparecer.
        boleta={anulando ? null : boletaDetalle}
        configuracion={configuracion}
        periodo={periodo}
        enviando={boletas.enviando}
        alCerrar={() => setIdDetalle(null)}
        alEnviar={(b) => void enviarUna(b)}
        alCopiarEnlace={(b) => void copiarEnlace(b)}
        alRevertirFirma={confirmarRevertirFirma}
      />

      <VentanaAnularFirma boleta={anulando} enviando={enviandoAnulacion} alCerrar={() => setAnulando(null)} alConfirmar={(b, m) => void anularFirma(b, m)} />
    </div>
  );
}
