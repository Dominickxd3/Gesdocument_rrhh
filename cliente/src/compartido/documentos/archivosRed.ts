import { esServidorNoDisponible, pedir } from '@/compartido/api/pedir';
import { leerSesion } from '@/compartido/sesion/almacenSesion';
import { notificar } from '@/compartido/notificaciones/notificaciones';
import { archivoSubido, leerArchivoParaServidor } from '@/compartido/componentes/BotonArchivo';
export type CategoriaArchivo='incidencias'|'descansos';

/** Reintentos si el servidor no responde: a los 5 s, 30 s y 2 min. */
const ESPERAS=[5_000,30_000,120_000];
const esperar=(ms:number)=>new Promise<void>((r)=>setTimeout(r,ms));
/** Vale la pena reintentar si el servidor no respondió o tuvo un problema pasajero (no si rechazó el archivo). */
const pasajero=(e:unknown)=>esServidorNoDisponible(e)||/error 5\d\d|base de datos|carpeta de red|en la red/i.test((e as Error)?.message??'');

async function conReintentos<T>(tarea:()=>Promise<T>):Promise<T>{
 for(let intento=0;;intento++){
  try{return await tarea();}
  catch(e){
   if(intento>=ESPERAS.length||!pasajero(e))throw e;
   await esperar(ESPERAS[intento]);
  }
 }
}

/** Aviso en pantalla cuando la copia no llegó al servidor ni tras los reintentos. El dato ya está guardado. */
export function avisarCopiaFallida(e?:unknown){
 console.warn('No se pudo guardar la copia en la carpeta de red:',e);
 notificar.aviso('No se pudo guardar la copia en la carpeta de red','El dato está guardado; avisa a Sistemas.');
}

/** Entrega al servidor los adjuntos del registro; el servidor los copia en la carpeta de red (y los reintenta él). */
export async function archivarRegistro(categoria:CategoriaArchivo,datos:unknown,dni:string,nombres:(string|undefined)[]=[]){
 if(!leerSesion()?.token)return;
 for(const nombre of new Set(nombres.filter((x):x is string=>!!x))){
  if(!archivoSubido(nombre))continue;
  const contenido=await leerArchivoParaServidor(nombre);
  await conReintentos(()=>pedir('/archivos/adjuntos',{method:'POST',body:JSON.stringify({categoria,dni,nombre,contenido})}));
 }
 await conReintentos(()=>pedir('/archivos/registros',{method:'POST',body:JSON.stringify({categoria,datos})}));
}

/** Entrega al servidor el PDF tal como se ve; el servidor lo copia en la carpeta de red. Devuelve si se entregó. */
export async function archivarPdfVisible(elemento:HTMLElement,pdf:Blob,nombre:string){
 if(!leerSesion()?.token)return false;
 const destino=(elemento.matches('[data-archivo-categoria]')?elemento:elemento.querySelector<HTMLElement>('[data-archivo-categoria]'))??elemento.closest<HTMLElement>('[data-archivo-categoria]');
 if(!destino?.dataset.archivoCategoria||!destino.dataset.archivoId||!destino.dataset.archivoDni)return false;
 const {archivoCategoria:categoria,archivoId:id,archivoDni:dni}=destino.dataset;
 const contenido=await new Promise<string>((resolve,reject)=>{const l=new FileReader();l.onload=()=>resolve(String(l.result));l.onerror=reject;l.readAsDataURL(pdf);});
 if(['documentos','boletas','papeletas'].includes(categoria))await conReintentos(()=>pedir('/archivos/pdf',{method:'POST',body:JSON.stringify({categoria,id,dni,nombre,contenido})}));
 else await conReintentos(()=>pedir('/archivos/pdf-adjunto',{method:'POST',body:JSON.stringify({categoria,id,dni,nombre:nombre+'.pdf',contenido})}));
 return true;
}
