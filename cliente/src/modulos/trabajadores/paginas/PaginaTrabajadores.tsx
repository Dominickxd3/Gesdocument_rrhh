import { useAviso } from '@/compartido/notificaciones/notificaciones';
import { FiltroFechas, SIN_RANGO, enRango, type RangoFechas } from '@/compartido/componentes/FiltroFechas';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from 'primereact/button';
import { Column } from 'primereact/column';
import { Dialog } from 'primereact/dialog';
import { Dropdown } from 'primereact/dropdown';
import { InputText } from 'primereact/inputtext';
import { InputTextarea } from 'primereact/inputtextarea';
import { IconField } from 'primereact/iconfield';
import { InputIcon } from 'primereact/inputicon';
import { TablaListado, CeldaPersona } from '@/compartido/componentes/TablaListado';
import { fechaLarga, momento } from '@/compartido/almacen/crearAlmacen';
import '@/compartido/estilos/listados';
import { almacenTrabajadores, cargarTrabajadores, editarTrabajador, sincronizarConErp, tieneContratoRegistrado, useTrabajadores } from '../aplicacion/almacenTrabajadores';
import { JEFES } from '../infraestructura/datosTrabajadores';
import { MODALIDAD_CORTA, nombreLegible, type Trabajador } from '../dominio/trabajador';
import { useUsuarioActual } from '@/compartido/sesion/ContextoSesion';
import { MAXIMO_BUSQUEDA, TECLAS_BUSQUEDA, TECLAS_DOMICILIO, TECLAS_TELEFONO, filtrarCaracteres, limpiarBusqueda } from '@/compartido/formato/textos';

/** Roles que se asignan desde la ficha (el de la plataforma, no el cargo). */
const ROLES_ASIGNABLES: { valor: NonNullable<Trabajador['rol']>; etiqueta: string }[] = [
  { valor: 'trabajador', etiqueta: 'Colaborador' },
  { valor: 'seguridad', etiqueta: 'Seguridad (control de salidas)' },
  { valor: 'rrhh', etiqueta: 'Recursos Humanos' },
  { valor: 'administrador', etiqueta: 'Administrador' },
];

/** Trabajadores (RF01, RF02, RF03): lista sincronizada con el ERP, ficha y edición de contacto y jefatura. */
export function PaginaTrabajadores() {
  const trabajadores = useTrabajadores();
  const { sincronizado, origen, error, cargando } = almacenTrabajadores.usar();
  // Áreas y jefes posibles salen de la propia lista (reales o de prueba).
  const areas = useMemo(() => [...new Set(trabajadores.map((t) => t.area).filter(Boolean))].sort(), [trabajadores]);
  const jefes = useMemo(() => (origen === 'erp' ? trabajadores.map((t) => t.nombre) : JEFES), [origen, trabajadores]);
  const aviso = useAviso();
  const [busqueda, setBusqueda] = useState('');
  const [area, setArea] = useState<string | null>(null);
  const [fechas, setFechas] = useState<RangoFechas>(SIN_RANGO);
  const [sincronizando, setSincronizando] = useState(false);
  const [verDni, setVerDni] = useState<string | null>(null);
  const [editarDni, setEditarDni] = useState<string | null>(null);

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return trabajadores.filter(
      (t) => (!area || t.area === area) && enRango(t.fechaIngreso, fechas) && (!q || `${t.nombre} ${t.dni}`.toLowerCase().includes(q)),
    );
  }, [trabajadores, busqueda, area, fechas]);

  const sincronizar = async () => {
    setSincronizando(true);
    try {
      const r = await sincronizarConErp();
      const cambios = [r.nuevos && `${r.nuevos} nuevo${r.nuevos > 1 ? 's' : ''}`, r.actualizados && `${r.actualizados} actualizado${r.actualizados > 1 ? 's' : ''}`].filter(Boolean).join(', ');
      aviso.current?.show({ severity: 'success', summary: 'Sincronizado con el ERP', detail: `${r.total} trabajadores activos${cambios ? ` (${cambios})` : ', sin cambios'}.`, life: 4000 });
    } catch (e) {
      aviso.current?.show({ severity: 'error', summary: 'No se pudo sincronizar', detail: (e as Error).message, life: 6000 });
    } finally {
      setSincronizando(false);
    }
  };

  const accion = (icono: string, etiqueta: string, alPresionar: () => void) => (
    <Button
      icon={icono}
      text
      rounded
      className="pp-boton-abrir"
      aria-label={etiqueta}
      tooltip={etiqueta}
      tooltipOptions={{ position: 'top' }}
      onClick={(e) => {
        e.stopPropagation();
        alPresionar();
      }}
    />
  );

  return (
    <div className="pagina-papeletas">

      <header className="pp-encabezado">
        <div>
          <h1>Trabajadores</h1>
          <p className="tr-sincronizado">
            {origen === 'erp'
              ? `${trabajadores.length} trabajadores activos del ERP · última sincronización: ${sincronizado ? momento(sincronizado) : 'sin registro'}`
              : cargando
                ? 'Cargando trabajadores del ERP…'
                : 'Datos de prueba (inventados)'}
          </p>
        </div>
        <div className="pp-encabezado__acciones">
          <Button label="Sincronizar con el ERP" icon="pi pi-sync" className="pp-boton-principal" loading={sincronizando} onClick={() => void sincronizar()} />
        </div>
      </header>

      {origen === 'prueba' && !cargando && (
        <div className="tr-aviso-prueba" role="status">
          <i className="pi pi-exclamation-triangle" aria-hidden="true" />
          <span>
            <strong>No se muestran los trabajadores reales.</strong> {error ?? 'El servidor no respondió.'} Mientras tanto se ven datos de prueba.
          </span>
          <Button label="Reintentar" icon="pi pi-refresh" text size="small" className="tr-aviso-prueba__boton" onClick={() => void cargarTrabajadores()} />
        </div>
      )}

      <div className="pp-filtros__fila">
        <IconField iconPosition="left" className="pp-filtros__busqueda">
          <InputIcon className="pi pi-search" />
          <InputText keyfilter={TECLAS_BUSQUEDA} maxLength={MAXIMO_BUSQUEDA} value={busqueda} onChange={(e) => setBusqueda(limpiarBusqueda(e.target.value))} placeholder="Buscar por nombre o DNI" aria-label="Buscar" />
        </IconField>
        <Dropdown value={area} options={areas} onChange={(e) => setArea(e.value ?? null)} placeholder="Todas las áreas" aria-label="Área" filter showClear className="pp-filtros__area" />
        <FiltroFechas valor={fechas} alCambiar={setFechas} etiqueta="Ingreso: desde – hasta" />
      </div>

      <TablaListado
        datos={visibles}
        clave="dni"
        nombrePlural="trabajadores"
        vacio="No hay trabajadores con estos filtros."
        alAbrir={(t) => setVerDni(t.dni)}
        alLimpiarFiltros={() => {
          setBusqueda('');
          setArea(null);
          setFechas(SIN_RANGO);
        }}
      >
        <Column header="DNI" field="dni" className="tr-col-dni" />
        <Column header="Nombre completo" body={(t: Trabajador) => <CeldaPersona nombre={t.nombre} detalle={t.cargo} />} />
        <Column header="Área" field="area" className="tr-col-gris" />
        <Column header="Correo" field="correo" className="tr-col-gris tr-col-correo" headerClassName="tr-col-correo" />
        <Column header="Teléfono" field="telefono" className="tr-col-telefono" />
        <Column header="Ingreso" body={(t: Trabajador) => fechaLarga(t.fechaIngreso)} className="tr-col-dni" />
        <Column
          header="Acciones"
          body={(t: Trabajador) => (
            <div className="pp-acciones">
              {accion('pi pi-eye', 'Ver ficha', () => setVerDni(t.dni))}
              {accion('pi pi-pencil', 'Editar', () => setEditarDni(t.dni))}
            </div>
          )}
          className="pp-col-acciones"
        />
      </TablaListado>

      <VentanaFicha
        trabajador={trabajadores.find((t) => t.dni === verDni) ?? null}
        alCerrar={() => setVerDni(null)}
        alEditar={(dni) => {
          setVerDni(null);
          setEditarDni(dni);
        }}
      />
      <VentanaEditar
        trabajador={trabajadores.find((t) => t.dni === editarDni) ?? null}
        alCerrar={() => setEditarDni(null)}
        jefes={jefes}
        sedes={[...new Set(trabajadores.map((t) => t.sede).filter(Boolean))]}
        alGuardar={async (dni, cambios) => {
          try {
            await editarTrabajador(dni, cambios);
            setEditarDni(null);
            aviso.current?.show({ severity: 'success', summary: 'Datos actualizados', life: 2500 });
          } catch (e) {
            aviso.current?.show({ severity: 'error', summary: 'No se guardaron los cambios', detail: (e as Error).message, life: 6000 });
          }
        }}
      />
    </div>
  );
}

/** Ficha (RF03): datos del ERP, jefatura con su historial y acceso a su expediente de documentos. */
function VentanaFicha({ trabajador: t, alCerrar, alEditar }: { trabajador: Trabajador | null; alCerrar: () => void; alEditar: (dni: string) => void }) {
  const navegar = useNavigate();
  return (
    <Dialog visible={!!t} onHide={alCerrar} showHeader={false} modal dismissableMask draggable={false} className="pp-panel" style={{ width: '520px' }} breakpoints={{ '640px': '94vw' }}>
      {t && (
        <div className="pp-panel__contenido">
          <header className="pp-panel__encabezado">
            <div>
              <span className="pp-panel__kicker">Ficha del trabajador</span>
              <h2 className="tr-nombre">{nombreLegible(t.nombre)}</h2>
            </div>
            <Button icon="pi pi-times" text rounded aria-label="Cerrar" className="pp-panel__cerrar" onClick={alCerrar} />
          </header>
          <dl className="pp-panel__datos">
            <div><dt>DNI</dt><dd>{t.dni}</dd></div>
            <div><dt>Fecha de ingreso</dt><dd>{fechaLarga(t.fechaIngreso)}</dd></div>
            <div><dt>Área</dt><dd>{t.area}</dd></div>
            <div><dt>Cargo</dt><dd>{t.cargo}</dd></div>
            <div><dt>Sede</dt><dd>{t.sede || <PorCompletar />}</dd></div>
            <div><dt>Rol en la plataforma</dt><dd>{ROLES_ASIGNABLES.find((r) => r.valor === (t.rol ?? 'trabajador'))?.etiqueta}</dd></div>
            <div><dt>Teléfono</dt><dd>{t.telefono || <PorCompletar />}</dd></div>
            <div className="ancho-completo"><dt>Correo</dt><dd>{t.correo || <PorCompletar />}</dd></div>
            <div className="ancho-completo"><dt>Jefe inmediato</dt><dd>{t.jefe || <PorCompletar />}</dd></div>
            <div className="ancho-completo"><dt>Domicilio</dt><dd>{t.domicilio && !t.domicilio.trim().startsWith(',') ? t.domicilio : <PorCompletar />}</dd></div>
          </dl>
          <section>
            <h3 className="pp-panel__subtitulo">Contrato vigente</h3>
            {!tieneContratoRegistrado(t) ? (
              <p className="tr-nota">Aún no hay contrato registrado en la plataforma para este trabajador.</p>
            ) : (
            <dl className="doc-contrato">
              <div className="ancho-completo"><dt>Modalidad</dt><dd>{MODALIDAD_CORTA[t.contrato.modalidad]}</dd></div>
              <div><dt>Suscrito el</dt><dd>{fechaLarga(t.contrato.fecha) === '—' ? <PorCompletar /> : fechaLarga(t.contrato.fecha)}</dd></div>
              <div><dt>Cargo del contrato</dt><dd>{t.contrato.cargo}</dd></div>
              <div><dt>Remuneración</dt><dd>S/ {t.contrato.remuneracion.toLocaleString('en-US', { minimumFractionDigits: 2 })}</dd></div>
            </dl>
            )}
          </section>
          <section>
            <h3 className="pp-panel__subtitulo">Historial de jefaturas</h3>
            {t.historialJefes.length === 0 && <p className="tr-nota">Sin jefes registrados todavía.</p>}
            <ol className="pp-linea-tiempo">
              {[...t.historialJefes].reverse().map((h) => (
                <li key={h.desde}>
                  <span className="pp-linea-tiempo__punto"><i className="pi pi-user" aria-hidden="true" /></span>
                  <div>
                    <strong>{h.jefe}</strong>
                    <small>Desde {fechaLarga(h.desde)}</small>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <footer className="pp-panel__pie">
            <div className="pp-panel__decision">
              <Button label="Ver expediente" icon="pi pi-folder-open" outlined className="pp-boton-secundario" onClick={() => navegar(`/documentos/expediente/${t.idExpediente}`, { state: { volverA: 'Trabajadores' } })} />
              <Button label="Editar" icon="pi pi-pencil" className="pp-boton-principal" onClick={() => alEditar(t.dni)} />
            </div>
          </footer>
        </div>
      )}
    </Dialog>
  );
}

/** Edición: solo lo que no viene del ERP (contacto) y la jefatura (RF02). */
function VentanaEditar({
  trabajador: t,
  jefes,
  alCerrar,
  alGuardar,
  sedes,
}: {
  trabajador: Trabajador | null;
  jefes: string[];
  alCerrar: () => void;
  alGuardar: (dni: string, cambios: Pick<Trabajador, 'correo' | 'telefono' | 'jefe' | 'domicilio' | 'sede'> & { rol?: Trabajador['rol'] }) => Promise<void>;
  /** Sedes ya usadas, para elegir sin errores de escritura. */
  sedes: string[];
}) {
  const [guardando, setGuardando] = useState(false);
  const esAdmin = useUsuarioActual().rol === 'administrador';
  const [datos, setDatos] = useState({ correo: '', telefono: '', jefe: '', domicilio: '', sede: '', rol: 'trabajador' as NonNullable<Trabajador['rol']> });
  const [actual, setActual] = useState<string | null>(null);
  if (t && actual !== t.dni) {
    setActual(t.dni);
    // Un domicilio mal armado por la primera sincronización (empieza con coma: sin calle) se muestra vacío para completarlo.
    setDatos({ correo: t.correo, telefono: t.telefono, jefe: t.jefe, domicilio: t.domicilio?.trim().startsWith(',') ? '' : t.domicilio ?? '', sede: t.sede ?? '', rol: t.rol ?? 'trabajador' });
  }

  return (
    <Dialog
      visible={!!t}
      onHide={() => {
        setActual(null);
        alCerrar();
      }}
      header={t ? `Editar · ${nombreLegible(t.nombre)}` : ''}
      className="pp-ventana"
      style={{ width: '480px' }}
      breakpoints={{ '640px': '94vw' }}
      draggable={false}
      footer={
        <div className="pp-ventana__pie">
          <Button label="Cancelar" text onClick={alCerrar} />
          <Button
            label="Guardar"
            icon="pi pi-check"
            className="pp-boton-principal"
            loading={guardando}
            onClick={async () => {
              if (!t) return;
              setGuardando(true);
              await alGuardar(t.dni, datos);
              setGuardando(false);
            }}
          />
        </div>
      }
    >
      <div className="pp-formulario">
        <p className="tr-nota">Nombre, DNI, área y cargo vienen del ERP y se actualizan al sincronizar. El domicilio se mantiene aquí.</p>
        <label className="pp-campo">
          <span className="pp-campo__etiqueta">Correo</span>
          <InputText maxLength={150} value={datos.correo} onChange={(e) => setDatos({ ...datos, correo: e.target.value })} />
        </label>
        <label className="pp-campo">
          <span className="pp-campo__etiqueta">Teléfono</span>
          <InputText maxLength={20} keyfilter={TECLAS_TELEFONO} value={datos.telefono} onChange={(e) => setDatos({ ...datos, telefono: filtrarCaracteres(e.target.value, TECLAS_TELEFONO) })} />
        </label>
        <label className="pp-campo">
          <span className="pp-campo__etiqueta">Domicilio</span>
          <InputTextarea maxLength={300} keyfilter={TECLAS_DOMICILIO}
            value={datos.domicilio}
            onChange={(e) => setDatos({ ...datos, domicilio: filtrarCaracteres(e.target.value, TECLAS_DOMICILIO) })}
            rows={2}
            autoResize
            placeholder="Ej.: Av. Las Palmeras 1234, Urb. El Trébol, Los Olivos, Lima"
          />
          <small className="pp-campo__ayuda">Calle, número, urbanización y distrito. Se usa en el contrato y la DJ de domicilio; el ERP no lo cambia.</small>
        </label>
        <label className="pp-campo">
          <span className="pp-campo__etiqueta">Jefe inmediato</span>
          <Dropdown
            value={datos.jefe}
            options={jefes.filter((j) => j !== t?.nombre)}
            onChange={(e) => setDatos({ ...datos, jefe: e.value ?? '' })}
            placeholder="Elegir jefe inmediato"
            filter
            showClear
          />
          <small className="pp-campo__ayuda">Si cambia, el anterior queda en el historial de jefaturas.</small>
        </label>
        <label className="pp-campo">
          <span className="pp-campo__etiqueta">Sede</span>
          <Dropdown
            value={datos.sede || null}
            options={[...new Set([...sedes, datos.sede].filter(Boolean))].sort()}
            onChange={(e) => setDatos({ ...datos, sede: e.value ?? '' })}
            editable
            showClear
            placeholder="Elegir o escribir la sede"
          />
          <small className="pp-campo__ayuda">Seguridad controla las salidas de su sede; sin sede ve las de todas.</small>
        </label>
        <label className="pp-campo">
          <span className="pp-campo__etiqueta">Rol en la plataforma</span>
          <Dropdown
            value={datos.rol}
            options={ROLES_ASIGNABLES.filter((r) => esAdmin || r.valor === 'trabajador' || r.valor === 'seguridad' || r.valor === datos.rol)}
            optionLabel="etiqueta"
            optionValue="valor"
            optionDisabled={(r: { valor: string }) => !esAdmin && (r.valor === 'rrhh' || r.valor === 'administrador')}
            onChange={(e) => setDatos({ ...datos, rol: e.value })}
            disabled={!esAdmin && (datos.rol === 'rrhh' || datos.rol === 'administrador')}
          />
          <small className="pp-campo__ayuda">Seguridad ve «Control de salidas». Los roles de RR. HH. y Administrador solo los asigna el administrador.</small>
        </label>
      </div>
    </Dialog>
  );
}

/** Dato que no viene del ERP y aún no se completa. */
function PorCompletar() {
  return <span className="tr-por-completar">Por completar</span>;
}
