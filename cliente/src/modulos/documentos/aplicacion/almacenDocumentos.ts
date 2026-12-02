import { alVolverALaPantalla } from '@/compartido/api/tiempoReal';
import { ahoraIso, crearAlmacen } from '@/compartido/almacen/crearAlmacen';
import { leerArchivoParaServidor } from '@/compartido/componentes/BotonArchivo';
import { pedir } from '@/compartido/api/pedir';
import { leerSesion } from '@/compartido/sesion/almacenSesion';
import { type Trabajador } from '@/modulos/trabajadores/dominio/trabajador';
import { adendaObligacionesPara, clausulasSugeridas, esCargoVentas, type DatosAdenda } from '../dominio/plantillaAdenda';
import { calcularHasta, esCargoConfianza, funcionesSugeridas, type DatosContrato } from '../dominio/plantillaContrato';
import { type CroquisFirmado, type Documento, type TipoDocumento } from '../dominio/documento';
import { AVISO_SESION } from '@/compartido/sesion/eventosSesion';
const CARGOS_NUEVOS=['AUXILIAR DE COBRANZAS','VENDEDOR MULTIFUNCIONAL','SUPERVISOR DE PRODUCCIÓN','ASISTENTE DE ALMACÉN'];
function adendaEjemplo(t: Trabajador, fechaFirma: string, i: number): DatosAdenda {
  const cargoNuevo = CARGOS_NUEVOS[i % CARGOS_NUEVOS.length];
  return datosAdenda(t, { cargoNuevo, remuneracionNueva: t.contrato.remuneracion + 200, especiales: clausulasSugeridas(cargoNuevo), fechaFirma });
}

export function contratoEjemplo(t: Trabajador, desde: string, cargoForzado?: string): DatosContrato {
  const cargo = cargoForzado ?? t.contrato.cargo;
  return datosContrato(t, {
    cargo,
    confianza: esCargoConfianza(cargo),
    meses: 3,
    desde,
    hasta: calcularHasta(desde, 3),
    remuneracion: t.contrato.remuneracion,
    asignacionFamiliar: true,
    horario1: 'de Lunes a Viernes de 7:00 a.m. a 4:00 p.m.',
    horario2: 'Sábados de 7:00 a.m. a 4:00 p.m.',
    funciones: funcionesSugeridas(cargo),
    adendaVendedor: esCargoVentas(cargo),
    adendaObligaciones: adendaObligacionesPara(cargo)?.id,
  });
}

/** Completa el contrato con la copia de los datos del trabajador (nombre, DNI, domicilio). */
export function datosContrato(t: Trabajador, datos: Omit<DatosContrato, 'trabajador'>): DatosContrato {
  return { ...datos, trabajador: { nombre: t.nombre, dni: t.dni, domicilio: t.domicilio } };
}

/** Completa la adenda con la copia de la ficha y del contrato vigente del trabajador. */
export function datosAdenda(t: Trabajador, cambios: Pick<DatosAdenda, 'cargoNuevo' | 'remuneracionNueva' | 'especiales' | 'fechaFirma'>): DatosAdenda {
  return { ...cambios, trabajador: { nombre: t.nombre, dni: t.dni, domicilio: t.domicilio }, contrato: { ...t.contrato } };
}


/** Documentos reales, filtrados en el servidor por el usuario autenticado. */
export const almacenDocumentos=crearAlmacen<Documento[]>(()=>[]);
export const estadoDocumentos=crearAlmacen<{error:string|null;cargando:boolean}>(()=>({error:null,cargando:false}));
export const useDocumentos=()=>almacenDocumentos.usar();
let generacion=0;
let ultimaLectura=0;
export async function cargarDocumentos() {
  const token=leerSesion()?.token, actual=generacion, peticion=++ultimaLectura;
  if(!token){almacenDocumentos.escribir([]);return;}
  estadoDocumentos.escribir({error:null,cargando:true});
  try {
    const lista=await pedir<Documento[]>('/documentos');
    if(actual===generacion && peticion===ultimaLectura && leerSesion()?.token===token){almacenDocumentos.escribir(lista);estadoDocumentos.escribir({error:null,cargando:false});}
  } catch(e) {
    if(actual===generacion && peticion===ultimaLectura){estadoDocumentos.escribir({error:(e as Error).message,cargando:false});}
  }
}
export async function crearDocumento(datos:Pick<Documento,'dni'|'trabajador'|'tipo'|'origen'|'adenda'|'contrato'>,_usuario:string,enviar:boolean):Promise<number> {
  const origen=datos.origen.tipo==='archivo'?{...datos.origen,contenido:await leerArchivoParaServidor(datos.origen.nombre)}:datos.origen;
  const d=await pedir<Documento>('/documentos',{method:'POST',body:JSON.stringify({...datos,origen,enviar})});
  ultimaLectura++;
  almacenDocumentos.escribir(lista=>[d,...lista.filter(x=>x.id!==d.id)]);return d.numero;
}
async function cambiar(d:Documento,accion:string,datos:Record<string,unknown>={}) {
  const actual=await pedir<Documento & {eliminado?:boolean}>(`/documentos/${encodeURIComponent(d.id)}`,{method:'PATCH',body:JSON.stringify({accion,revision:d.revision,...datos})});
  ultimaLectura++;
  almacenDocumentos.escribir(lista=>actual.eliminado?lista.filter(x=>x.id!==d.id):[actual,...lista.filter(x=>x.id!==d.id)].sort((a,b)=>b.numero-a.numero));
}
export const enviarAFirma=(d:Documento,_usuario:string)=>cambiar(d,'enviar');
export const observarDocumento=(d:Documento,nota:string,_usuario:string)=>cambiar(d,'observar',{nota});
export interface Correccion {motivo:string;archivo?:string;contrato?:DatosContrato;}
export const corregirDocumento=async(d:Documento,_usuario:string,c:Correccion)=>cambiar(d,'corregir',{...c,archivoContenido:c.archivo?await leerArchivoParaServidor(c.archivo):undefined});
export const retirarDocumento=(d:Documento,_usuario:string,motivo:string)=>cambiar(d,'retirar',{motivo});
/** RR. HH.: anula un documento firmado con un error (conserva firma e historial; el requisito vuelve a faltar). */
export const anularDocumento=(d:Documento,motivo:string)=>cambiar(d,'anular',{motivo});
export const eliminarDocumento=(d:Documento)=>cambiar(d,'eliminar');
export const firmarDocumento=(d:Documento,_usuario:string,imagen:string,croquis?:CroquisFirmado)=>cambiar(d,'firmar',{imagen,croquis});

/** SSE con Authorization: no coloca el token ni datos del trabajador en la URL. */
let conexion:AbortController|undefined;
let reintento:ReturnType<typeof setTimeout>|undefined;
async function conectar(token:string,abort:AbortController) {
  try {
    const r=await fetch('/api/documentos/eventos',{headers:{Authorization:`Bearer ${token}`},signal:abort.signal});
    if(!r.ok || !r.body)throw new Error('No se pudo conectar a las actualizaciones.');
    const reader=r.body.getReader(),decoder=new TextDecoder();let pendiente='';
    while(!abort.signal.aborted) {
      const parte=await reader.read();if(parte.done)break;
      pendiente+=decoder.decode(parte.value,{stream:true}).replace(/\r/g,'');
      let fin:number;
      while((fin=pendiente.indexOf('\n\n'))>=0) {
        const evento=pendiente.slice(0,fin);pendiente=pendiente.slice(fin+2);
        if(evento.split('\n').some(l=>l.startsWith('data:') && l.includes('"actualizar":true'))) await cargarDocumentos();
      }
    }
  } catch { /* Reintenta después de una interrupción; los datos no salen del servidor sin autorización. */ }
  if(!abort.signal.aborted && leerSesion()?.token===token)reintento=setTimeout(()=>void conectar(token,abort),2000);
}
function reiniciar() {
  generacion++;conexion?.abort();if(reintento)clearTimeout(reintento);
  almacenDocumentos.escribir([]);estadoDocumentos.escribir({error:null,cargando:false});
  const token=leerSesion()?.token;if(!token)return;
  conexion=new AbortController();void cargarDocumentos();void conectar(token,conexion);
}
if(typeof window!=='undefined')window.addEventListener(AVISO_SESION,reiniciar);
// Al volver a la pestaña, se vuelven a pedir los documentos (respaldo del tiempo real).
alVolverALaPantalla(()=>{if(leerSesion()?.token)void cargarDocumentos();});

export function documentoDeMuestra(tipo: TipoDocumento): Documento {
  const hoy = ahoraIso().slice(0, 10);
  const ejemplo: Trabajador = {
    dni: '00000000',
    nombre: 'APELLIDOS, NOMBRES',
    area: 'ÁREA DEL TRABAJADOR',
    cargo: 'CARGO DEL TRABAJADOR',
    correo: '',
    telefono: '',
    sede: '',
    fechaIngreso: hoy,
    jefe: '',
    historialJefes: [],
    domicilio: '[Domicilio del trabajador]',
    contrato: { modalidad: 'incremento_actividad', fecha: hoy, cargo: 'CARGO DEL TRABAJADOR', remuneracion: 1130, clausulaRemuneracion: 'sexta' },
  };
  return {
    id: `muestra-${tipo}`,
    numero: 0,
    dni: ejemplo.dni,
    trabajador: ejemplo.nombre,
    tipo,
    version: 1,
    origen: { tipo: 'plantilla' },
    estado: 'preparacion',
    historial: [{ accion: 'creado', usuario: 'Plantilla', fecha: ahoraIso() }],
    contrato: tipo === 'contrato' ? contratoEjemplo(ejemplo, hoy) : undefined,
    adenda: tipo === 'adenda' ? adendaEjemplo(ejemplo, hoy, 0) : undefined,
  };
}
