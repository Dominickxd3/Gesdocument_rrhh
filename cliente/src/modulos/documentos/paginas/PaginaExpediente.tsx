import { notificar, useAviso } from '@/compartido/notificaciones/notificaciones';
import { useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { Button } from 'primereact/button';
import { useUsuarioActual } from '@/compartido/sesion/ContextoSesion';
import { BotonVolver } from '@/compartido/componentes/BotonVolver';
import { hoyIso } from '@/compartido/almacen/crearAlmacen';
import '@/compartido/estilos/listados';
import { almacenTrabajadores } from '@/modulos/trabajadores/aplicacion/almacenTrabajadores';
import { anularDocumento, contratoEjemplo, corregirDocumento, crearDocumento, eliminarDocumento, enviarAFirma, retirarDocumento, useDocumentos, estadoDocumentos, cargarDocumentos } from '../aplicacion/almacenDocumentos';
import type { TipoDocumento } from '../dominio/documento';
import { ExpedienteTrabajador } from '../componentes/ExpedienteTrabajador';
import { VentanaDocumento } from '../componentes/VentanaDocumento';
import { VentanaNuevoDocumento } from '../componentes/VentanaNuevoDocumento';
import { VentanaCorregirDocumento, type AccionCorreccion } from '../componentes/VentanaCorregirDocumento';

/** Inicio del contrato: la fecha de ingreso si es de los últimos 30 días; si no, hoy. */
function inicioContrato(fechaIngreso: string) {
  const hoy = hoyIso();
  const dias = (Date.parse(hoy) - Date.parse(fechaIngreso.slice(0, 10))) / 86_400_000;
  return dias >= 0 && dias <= 30 ? fechaIngreso.slice(0, 10) : hoy;
}

/** RR. HH. (CUS40–CUS44, CUS47): expediente digital de un trabajador. */
export function PaginaExpediente() {
  const { id } = useParams();
  const estadoCarga=estadoDocumentos.usar();
  const usuario = useUsuarioActual();
  const {lista:trabajadores,cargando}=almacenTrabajadores.usar();
  const trabajador=trabajadores.find(t=>t.idExpediente===id);
  const dni=trabajador?.dni;
  const documentos = useDocumentos().filter((d) => d.dni === dni);
  const aviso = useAviso();
  const [idDetalle, setIdDetalle] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState<{ tipo?: TipoDocumento } | null>(null);
  const [gestion, setGestion] = useState<AccionCorreccion | null>(null);

  if(cargando)return <p role="status">Cargando expediente…</p>;
  if (!trabajador) return <Navigate to="/documentos" replace />;

  const detalle = documentos.find((d) => d.id === idDetalle) ?? null;
  const avisar = (summary: string, detail?: string) => aviso.current?.show({ severity: 'success', summary, detail, life: 3000 });

  return (
    <div className="pagina-papeletas">
      <BotonVolver destino="/documentos" etiqueta="Volver a expedientes" />
      {estadoCarga.error && <p role="alert">{estadoCarga.error} <button onClick={()=>void cargarDocumentos()}>Reintentar</button></p>}
      <header className="pp-encabezado">
        <h1>Expediente digital</h1>
        <div className="pp-encabezado__acciones">
          <Button label="Nuevo documento" icon="pi pi-plus" className="pp-boton-principal" onClick={() => setNuevo({})} />
        </div>
      </header>

      <ExpedienteTrabajador
        ficha={trabajador}
        documentos={documentos}
        modo="rrhh"
        alAbrir={(d) => setIdDetalle(d.id)}
        alPreparar={(tipo) => setNuevo({ tipo })}
        alPrepararIngreso={async (faltan) => {
          try {
          // Expediente de ingreso: todo sale de los modelos de Gestión Humana con los datos de la ficha y se envía a firma.
          // El contrato toma el cargo, la remuneración y la fecha de ingreso de la ficha (3 meses, horario estándar).
          for (const tipo of faltan) {
            await crearDocumento(
              {
                dni: trabajador.dni,
                trabajador: trabajador.nombre,
                tipo,
                origen: { tipo: 'plantilla' },
                // Ingreso reciente (últimos 30 días): el contrato empieza en su fecha de ingreso; si no, desde hoy.
                contrato: tipo === 'contrato' ? contratoEjemplo(trabajador, inicioContrato(trabajador.fechaIngreso)) : undefined,
              },
              usuario.nombre,
              true,
            );
          }
          avisar(`${faltan.length} documento${faltan.length > 1 ? 's' : ''} enviado${faltan.length > 1 ? 's' : ''} para firma`, 'El trabajador los verá en "Mi expediente".');
          } catch(e) { notificar.error('No se pudo guardar el documento',(e as Error).message); }
        }}
      />

      <VentanaDocumento
        // Mientras se confirma (corregir, retirar, anular, eliminar), el detalle se oculta; al cancelar vuelve a aparecer.
        documento={gestion ? null : detalle}
        modo="rrhh"
        alCerrar={() => setIdDetalle(null)}
        alEnviar={async (d) => {
          try {
          await enviarAFirma(d, usuario.nombre);
          avisar('Documento enviado', 'El trabajador lo verá en "Mi expediente".');
          } catch(e) { notificar.error('No se pudo guardar el documento',(e as Error).message); }
        }}
        alGestionar={(_, accion) => setGestion(accion)}
      />

      <VentanaCorregirDocumento
        documento={gestion ? detalle : null}
        accion={gestion}
        alCerrar={() => setGestion(null)}
        alCorregir={async (d, c) => {
          try {
          const borrador = d.estado === 'preparacion';
          await corregirDocumento(d, usuario.nombre, c);
          setGestion(null);
          setIdDetalle(null);
          avisar(borrador ? 'Cambios guardados' : 'Corrección enviada', borrador ? 'El documento sigue en preparación.' : 'El trabajador verá la versión corregida para firmar.');
          } catch(e) { notificar.error('No se pudo guardar el documento',(e as Error).message); }
        }}
        alRetirar={async (d, motivo) => {
          try {
          await retirarDocumento(d, usuario.nombre, motivo);
          setGestion(null);
          setIdDetalle(null);
          avisar('Envío retirado', 'El trabajador ya no lo ve. Quedó en preparación.');
          } catch(e) { notificar.error('No se pudo guardar el documento',(e as Error).message); }
        }}
        alAnular={async (d, motivo) => {
          try {
            await anularDocumento(d, motivo);
            setGestion(null);
            setIdDetalle(null);
            avisar('Documento anulado', 'El requisito vuelve a faltar: prepara uno nuevo para que lo firme.');
          } catch (e) { notificar.error('No se pudo anular el documento', (e as Error).message); }
        }}
        alEliminar={async (d) => {
          try {
          await eliminarDocumento(d);
          setGestion(null);
          setIdDetalle(null);
          avisar('Borrador eliminado');
          } catch(e) { notificar.error('No se pudo guardar el documento',(e as Error).message); }
        }}
      />

      <VentanaNuevoDocumento
        visible={!!nuevo}
        dniInicial={trabajador.dni}
        tipoInicial={nuevo?.tipo}
        alCerrar={() => setNuevo(null)}
        alCrear={async (datos, enviar) => {
          try {
          await crearDocumento(datos, usuario.nombre, enviar);
          setNuevo(null);
          avisar(`Documento ${enviar ? 'enviado para firma' : 'guardado en preparación'}`);
          } catch(e) { notificar.error('No se pudo guardar el documento',(e as Error).message); }
        }}
      />
    </div>
  );
}
