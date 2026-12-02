import { pedir } from '@/compartido/api/pedir';
import { buscarTrabajador } from '@/modulos/trabajadores/aplicacion/almacenTrabajadores';
import { tipoDesdeTexto, type EstadoPapeleta, type EventoHistorial, type Papeleta } from '../dominio/papeleta';

/**
 * Papeletas reales a través del servidor de la plataforma.
 * El servidor las lee del sistema de papeletas actual y guarda en GesdocumentRRHH lo que se decide o firma aquí.
 */

interface PapeletaApi {
  id: string;
  numero: number;
  soloConsulta?: boolean;
  anuladaEnPlataforma?: boolean;
  fecha: string;
  trabajador: { dni: string; nombre: string; cargo: string; area: string };
  consideracion: string;
  tipoPermiso: string;
  motivo: string;
  observaciones: string;
  salida: string;
  retorno: string | null;
  /** Duración registrada en el sistema de origen (HH:mm:ss). */
  tiempo?: string | null;
  vacaciones: { desde: string; hasta: string } | null;
  estado: EstadoPapeleta;
  historial: EventoHistorial[];
  jefe?: string;
  firmaColaborador?: { imagen: string; fecha: string };
  controlSalida?: { hora: string; usuario: string; registrado: string; nota?: string };
}

/** Papeleta del servidor → papeleta de la aplicación (la sede se toma de la ficha del trabajador). */
const aPapeleta = (p: PapeletaApi): Papeleta => {
  const consideracion = p.consideracion || p.tipoPermiso;
  return {
    id: p.id,
    numero: p.numero,
    soloConsulta: p.soloConsulta,
    anuladaEnPlataforma: p.anuladaEnPlataforma,
    fecha: p.fecha,
    trabajador: { ...p.trabajador, sede: buscarTrabajador(p.trabajador.dni)?.sede || undefined },
    tipo: tipoDesdeTexto(consideracion),
    consideracion,
    vacaciones: p.vacaciones,
    motivo: p.motivo,
    observaciones: p.observaciones,
    salida: p.salida,
    retorno: p.retorno,
    tiempo: p.tiempo,
    estado: p.estado,
    historial: p.historial,
    jefe: p.jefe,
    firmaColaborador: p.firmaColaborador,
    controlSalida: p.controlSalida,
  };
};

const importesTipo = {medio_dia_vacaciones:'1/2 día a cuenta de vacaciones',comision:'Comisión',compensacion:'Compensación',otros:'Otros'};
export const servidorPapeletas = {
  async crear(datos: import('../dominio/papeleta').DatosPapeleta, usuario: string): Promise<Papeleta> {
    return aPapeleta(await pedir<PapeletaApi>('/papeletas',{method:'POST',body:JSON.stringify({
      dni:datos.trabajador.dni, fecha:datos.fecha,salida:datos.salida,retorno:datos.retorno,
      motivo:datos.motivo,observaciones:datos.observaciones,consideracion:datos.tipo ? importesTipo[datos.tipo] : '',usuario,
    })}));
  },
  /** Sin DNI: las de los últimos 6 meses (RR. HH. y Seguridad). Con DNI: todas las del trabajador. */
  async listar(dni?: string): Promise<Papeleta[]> {
    const lista = await pedir<PapeletaApi[]>(dni ? `/papeletas?dni=${encodeURIComponent(dni)}` : '/papeletas');
    return lista.map(aPapeleta);
  },

  /** RR. HH.: aprobar, rechazar o anular; null deshace la decisión tomada en la plataforma. */
  async resolver(id: string, estado: Exclude<EstadoPapeleta, 'pendiente'> | null, usuario: string, razon?: string): Promise<Papeleta> {
    const p = await pedir<PapeletaApi>(`/papeletas/${encodeURIComponent(id)}/estado`, {
      method: 'PATCH',
      body: JSON.stringify({ estado, razon, usuario }),
    });
    return aPapeleta(p);
  },

  async firmar(id: string, dni: string, imagen: string): Promise<Papeleta> {
    const p = await pedir<PapeletaApi>(`/papeletas/${encodeURIComponent(id)}/firma`, { method: 'POST', body: JSON.stringify({ dni, imagen }) });
    return aPapeleta(p);
  },

  async registrarSalida(id: string, hora: string, usuario: string, nota?: string): Promise<Papeleta> {
    const p = await pedir<PapeletaApi>(`/papeletas/${encodeURIComponent(id)}/salida`, {
      method: 'POST',
      body: JSON.stringify({ hora, nota, usuario }),
    });
    return aPapeleta(p);
  },
};
