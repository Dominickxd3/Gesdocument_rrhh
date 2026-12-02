import { useAviso } from '@/compartido/notificaciones/notificaciones';
import { numeroPapeleta } from '../dominio/papeleta';
import { useMemo, useState } from 'react';
import { useUsuarioActual } from '@/compartido/sesion/ContextoSesion';
import { esGestor } from '@/compartido/sesion/tipos';
import { PaginaMisPapeletas } from './PaginaMisPapeletas';
import { Button } from 'primereact/button';
import { usePapeletas } from '../aplicacion/usePapeletas';
import { cargarPapeletas, useOrigenPapeletas } from '../aplicacion/almacenPapeletas';
import { AvisoDatosPrueba } from '@/compartido/componentes/AvisoDatosPrueba';
import { notificar } from '@/compartido/notificaciones/notificaciones';
import { nombreLegible } from '@/modulos/trabajadores/dominio/trabajador';
import { AREAS } from '../infraestructura/datosPrueba';
import type { DatosPapeleta, Papeleta } from '../dominio/papeleta';
import { BarraFiltros } from '../componentes/BarraFiltros';
import { TablaPapeletas } from '../componentes/TablaPapeletas';
import { PanelDetalle } from '../componentes/PanelDetalle';
import { VentanaAnular } from '../componentes/VentanaAnular';
import { VentanaFormulario } from '../componentes/VentanaFormulario';
import { VentanaRechazo } from '../componentes/VentanaRechazo';
import { VentanaImpresion } from '../componentes/VentanaImpresion';
import '../componentes/papeletas.css';

/** RR. HH. revisa y aprueba todas; el colaborador solo ve las suyas (RNF01). */
export function PaginaPapeletasPermiso() {
  const usuario = useUsuarioActual();
  return esGestor(usuario) ? <PapeletasRrhh /> : <PaginaMisPapeletas />;
}

/**
 * RR. HH.: papeletas reales del sistema de papeletas actual (si el servidor responde) o de prueba.
 * Con papeletas reales no se registran ni editan aquí (eso sigue en el sistema actual): se aprueban, rechazan o anulan.
 */
function PapeletasRrhh() {
  const usuario = useUsuarioActual();
  const pp = usePapeletas(nombreLegible(usuario.nombre));
  const { origen, error } = useOrigenPapeletas();
  const reales = origen === 'real';
  // Con datos reales, las áreas son las que traen las papeletas.
  const areas = useMemo(
    () => (reales ? [...new Set(pp.papeletas.map((p) => p.trabajador.area).filter(Boolean))].sort() : AREAS),
    [reales, pp.papeletas],
  );
  const aviso = useAviso();

  const [idDetalle, setIdDetalle] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<{ visible: boolean; papeleta: Papeleta | null }>({ visible: false, papeleta: null });
  const [aRechazar, setARechazar] = useState<Papeleta[]>([]);
  const [aImprimir, setAImprimir] = useState<Papeleta | null>(null);

  const detalle = useMemo(() => pp.papeletas.find((p) => p.id === idDetalle) ?? null, [pp.papeletas, idDetalle]);
  const siguienteNumero = Math.max(0, ...pp.papeletas.map((p) => p.numero)) + 1;

  const avisar = (summary: string, detail?: string, severity: 'success' | 'info' = 'success') =>
    aviso.current?.show({ severity, summary, detail, life: 3000 });

  /** Ejecuta la acción y avisa solo si el servidor la guardó; si falla, muestra el motivo. */
  const ejecutar = async (accion: () => Promise<void>, alTerminar: () => void) => {
    try {
      await accion();
      alTerminar();
    } catch (e) {
      notificar.error('No se pudo guardar', (e as Error).message);
    }
  };

  const aprobar = (lista: Papeleta[]) =>
    ejecutar(
      () => pp.aprobar(lista.map((p) => p.id)),
      () => avisar(lista.length === 1 ? `Papeleta N° ${numeroPapeleta(lista[0].numero)} aprobada` : `${lista.length} papeletas aprobadas`),
    );

  const rechazar = (motivo: string) => {
    const lista = aRechazar;
    setARechazar([]);
    return ejecutar(
      () => pp.rechazar(lista.map((p) => p.id), motivo),
      () => {
        // Si se rechazó desde el detalle, el detalle queda cerrado (como al anular).
        if (lista.some((p) => p.id === idDetalle)) setIdDetalle(null);
        avisar(lista.length === 1 ? `Papeleta N° ${numeroPapeleta(lista[0].numero)} rechazada` : `${lista.length} papeletas rechazadas`, motivo);
      },
    );
  };

  // Anular: el detalle se oculta y queda solo la confirmación. Cancelar lo vuelve a mostrar;
  // al anular, el detalle se cierra (la papeleta pasa a «Ver anuladas»).
  const [aAnular, setAAnular] = useState<Papeleta | null>(null);
  const anular = (p: Papeleta) =>
    void ejecutar(
      () => pp.anular(p.id),
      () => {
        setAAnular(null);
        setIdDetalle(null);
        avisar(`Papeleta N° ${numeroPapeleta(p.numero)} anulada`, 'Pasó a «Ver anuladas».', 'info');
      },
    );

  const guardar = async (datos: DatosPapeleta) => {
    try {
    const numero = await pp.guardar(datos, formulario.papeleta?.id);
    setFormulario({ visible: false, papeleta: null });
    avisar(formulario.papeleta ? `Papeleta N° ${numeroPapeleta(numero)} actualizada` : `Papeleta N° ${numeroPapeleta(numero)} registrada`, 'Queda pendiente de aprobación.');
    } catch(e) { notificar.error('No se pudo guardar',(e as Error).message); }
  };

  return (
    <div className="pagina-papeletas">

      <header className="pp-encabezado">
        <div>
          <h1>Papeletas de permiso</h1>
        </div>
        <div className="pp-encabezado__acciones">
          <Button label="Exportar" icon="pi pi-download" outlined className="pp-boton-secundario" onClick={() => avisar('Exportación simulada', 'En producción descargará un Excel con los filtros actuales.', 'info')} />
          {(
            <Button label="Nueva papeleta" icon="pi pi-plus" className="pp-boton-principal" onClick={() => setFormulario({ visible: true, papeleta: null })} />
          )}
        </div>
      </header>

      {!reales && <AvisoDatosPrueba que="papeletas" error={error} alReintentar={() => void cargarPapeletas()} />}

      <BarraFiltros filtros={pp.filtros} areas={areas} conteo={pp.conteoEstados} alCambiar={pp.actualizarFiltros} />

      <TablaPapeletas
        papeletas={pp.visibles}
        seleccion={pp.seleccion}
        alSeleccionar={pp.setSeleccion}
        alAbrir={(p) => setIdDetalle(p.id)}
        alAprobar={(p) => aprobar([p])}
        alRechazar={(p) => setARechazar([p])}
        alLimpiarFiltros={pp.limpiarFiltros}
      />

      {pp.seleccion.length > 0 && (
        <div className="pp-barra-seleccion" role="region" aria-label="Acciones en lote">
          <strong>{pp.seleccion.length} seleccionadas</strong>
          <Button label="Rechazar" icon="pi pi-times" outlined size="small" className="pp-boton-rechazar" onClick={() => setARechazar(pp.seleccion)} />
          <Button label="Aprobar" icon="pi pi-check" size="small" className="pp-boton-aprobar" onClick={() => aprobar(pp.seleccion)} />
          <Button icon="pi pi-times" text rounded size="small" aria-label="Quitar selección" onClick={() => pp.setSeleccion([])} />
        </div>
      )}

      <PanelDetalle
        // Mientras se confirma anular o rechazar, el detalle se oculta; al cancelar vuelve a aparecer.
        papeleta={aAnular || aRechazar.length ? null : detalle}
        alCerrar={() => setIdDetalle(null)}
        alAprobar={(p) => aprobar([p])}
        alRechazar={(p) => setARechazar([p])}
        alEditar={reales ? undefined : (p) => setFormulario({ visible: true, papeleta: p })}
        alAnular={setAAnular}
        alRestaurar={(p) =>
          void ejecutar(() => pp.restaurar(p.id), () => avisar(`Papeleta N° ${numeroPapeleta(p.numero)} restaurada`, 'Volvió a su estado original.', 'info'))
        }
        alImprimir={setAImprimir}
      />

      <VentanaAnular papeleta={aAnular} alCancelar={() => setAAnular(null)} alConfirmar={anular} />

      <VentanaFormulario
        visible={formulario.visible}
        papeleta={formulario.papeleta}
        siguienteNumero={siguienteNumero}
        alCerrar={() => setFormulario({ visible: false, papeleta: null })}
        alGuardar={guardar}
      />

      <VentanaRechazo cantidad={aRechazar.length} alCerrar={() => setARechazar([])} alConfirmar={rechazar} />

      <VentanaImpresion papeleta={aImprimir} alCerrar={() => setAImprimir(null)} />
    </div>
  );
}
