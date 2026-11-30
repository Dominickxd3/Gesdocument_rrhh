import { crearAlmacen } from '@/compartido/almacen/crearAlmacen';
import { pedir } from '@/compartido/api/pedir';
import { escucharActualizaciones } from '@/compartido/api/tiempoReal';
import { leerSesion } from '@/compartido/sesion/almacenSesion';
import { AVISO_SESION } from '@/compartido/sesion/eventosSesion';
import { leerArchivoParaServidor } from '@/compartido/componentes/BotonArchivo';

/**
 * Documentos personales que el colaborador entrega en digital (Reglamento Interno, Art. 13°).
 * Todos entregan su foto, su CV en PDF y su DNI en imagen. Si RR. HH. necesita algo más
 * (antecedentes, certificados…), se lo pide y el colaborador lo sube desde "Mi expediente".
 */

export type FormatoPersonal = 'pdf' | 'imagen';

export const FORMATOS: Record<FormatoPersonal, { etiqueta: string; aceptar: string; patron: RegExp }> = {
  pdf: { etiqueta: 'PDF', aceptar: '.pdf,application/pdf', patron: /\.pdf$/i },
  imagen: { etiqueta: 'PNG o JPG', aceptar: '.png,.jpg,.jpeg,image/png,image/jpeg', patron: /\.(png|jpe?g)$/i },
};

/** Lo que se le pide al colaborador: los tres de siempre o un pedido de RR. HH. */
export interface PedidoPersonal {
  id: string;
  nombre: string;
  formato: FormatoPersonal;
  /** Uno de los tres de siempre (foto, CV, DNI); RR. HH. igual puede corregirlo o quitarlo por colaborador. */
  base?: boolean;
  /** Pedido de siempre que RR. HH. quitó para este colaborador. */
  quitado?: boolean;
  nota?: string;
  pedidoPor?: string;
  fecha?: string;
}

export const PEDIDOS_BASE: PedidoPersonal[] = [
  { id: 'foto', nombre: 'Foto tamaño carné', formato: 'imagen', base: true },
  { id: 'cv', nombre: 'Currículum vitae', formato: 'pdf', base: true },
  { id: 'dni', nombre: 'DNI (ambas caras)', formato: 'imagen', base: true },
];

/** Documentos que RR. HH. suele pedir después; también puede escribir otro. */
export const PEDIDOS_SUGERIDOS: { nombre: string; formato: FormatoPersonal }[] = [
  { nombre: 'Certificado de antecedentes policiales', formato: 'pdf' },
  { nombre: 'Certificado de antecedentes penales', formato: 'pdf' },
  { nombre: 'Certificado médico / carné de sanidad', formato: 'pdf' },
  { nombre: 'Certificado de estudios', formato: 'pdf' },
  { nombre: 'Certificado de trabajo anterior', formato: 'pdf' },
  { nombre: 'Recibo de luz o agua (domicilio)', formato: 'imagen' },
];

export interface ArchivoPersonal {
  id: string;
  dni: string;
  /** Pedido al que responde (foto, cv, dni o el id del pedido de RR. HH.). */
  pedido: string;
  archivo: string;
  subidoPor: string;
  fecha: string;
}

interface EstadoPersonales {
  /** Pedidos adicionales de RR. HH. y cambios a los de siempre, por DNI. */
  pedidos: (PedidoPersonal & { dni: string })[];
  archivos: ArchivoPersonal[];
}

export const almacenPersonales=crearAlmacen<EstadoPersonales>(()=>({pedidos:[],archivos:[]}));
export const estadoPersonales=crearAlmacen<{error:string|null;cargando:boolean}>(()=>({error:null,cargando:false}));
export const usePersonales=()=>almacenPersonales.usar();
let lectura=0;
export async function cargarPersonales(){
 const token=leerSesion()?.token,actual=++lectura;if(!token)return;
 estadoPersonales.escribir({error:null,cargando:true});
 try{const estado=await pedir<EstadoPersonales>('/personales');if(actual===lectura){almacenPersonales.escribir(estado);estadoPersonales.escribir({error:null,cargando:false});}}
 catch(e){if(actual===lectura)estadoPersonales.escribir({error:(e as Error).message,cargando:false});}
}
async function mutar(ruta:string,method:string,datos?:unknown){
 const estado=await pedir<EstadoPersonales>(ruta,{method,body:datos?JSON.stringify(datos):undefined});lectura++;almacenPersonales.escribir(estado);
}
escucharActualizaciones('personales',()=>void cargarPersonales());
if(typeof window!=='undefined')window.addEventListener(AVISO_SESION,()=>{
 lectura++;almacenPersonales.escribir({pedidos:[],archivos:[]});estadoPersonales.escribir({error:null,cargando:false});
 if(leerSesion()?.token)void cargarPersonales();
});

/** Pedidos del colaborador (los tres de siempre y los de RR. HH.) con su archivo, si ya lo subió. */
export function pedidosDe(estado: EstadoPersonales, dni: string) {
  const propios = estado.pedidos.filter((p) => p.dni === dni);
  // Los de siempre, con los cambios que RR. HH. les haya hecho para este colaborador.
  const base = PEDIDOS_BASE.map((b) => propios.find((p) => p.base && p.id === b.id) ?? b);
  const pedidos = [...base, ...propios.filter((p) => !p.base)].filter((p) => !p.quitado);
  return pedidos.map((p) => ({ ...p, entregado: estado.archivos.find((a) => a.dni === dni && a.pedido === p.id) }));
}


/** La confirmación llega solo después de guardar el contenido en el servidor. */
export async function subirPersonal(dni:string,pedido:string,archivo:string,_usuario:string){
 const contenido=await leerArchivoParaServidor(archivo);
 await mutar('/personales/archivos','POST',{dni,pedido,nombre:archivo,contenido});
}
export const quitarPersonal=(id:string)=>mutar(`/personales/archivos/${encodeURIComponent(id)}`,'DELETE');
export const pedirPersonal=(dni:string,nombre:string,formato:FormatoPersonal,nota:string,_usuario:string)=>mutar('/personales/pedidos','POST',{dni,nombre,formato,nota});
export const editarPedido=(dni:string,id:string,nombre:string,formato:FormatoPersonal,nota:string)=>mutar(`/personales/pedidos/${encodeURIComponent(id)}`,'PATCH',{dni,nombre,formato,nota});
export const cancelarPedido=(dni:string,id:string)=>mutar(`/personales/pedidos/${encodeURIComponent(id)}`,'PATCH',{dni,cancelar:true});
