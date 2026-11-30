import { pedir } from '@/compartido/api/pedir';
import { leerSesion } from '@/compartido/sesion/almacenSesion';
import { archivoSubido, leerArchivoParaServidor } from '@/compartido/componentes/BotonArchivo';
export type CategoriaArchivo='incidencias'|'descansos';
export async function archivarRegistro(categoria:CategoriaArchivo,datos:unknown,dni:string,nombres:(string|undefined)[]=[]){
 if(!leerSesion()?.token)return;
 for(const nombre of new Set(nombres.filter((x):x is string=>!!x))){
  if(!archivoSubido(nombre))continue;
  await pedir('/archivos/adjuntos',{method:'POST',body:JSON.stringify({categoria,dni,nombre,contenido:await leerArchivoParaServidor(nombre)})});
 }
 await pedir('/archivos/registros',{method:'POST',body:JSON.stringify({categoria,datos})});
}
export async function archivarPdfVisible(elemento:HTMLElement,pdf:Blob,nombre:string){
 if(!leerSesion()?.token)return false;
 const destino=(elemento.matches('[data-archivo-categoria]')?elemento:elemento.querySelector<HTMLElement>('[data-archivo-categoria]'))??elemento.closest<HTMLElement>('[data-archivo-categoria]');
 if(!destino?.dataset.archivoCategoria||!destino.dataset.archivoId||!destino.dataset.archivoDni)return false;
 const {archivoCategoria:categoria,archivoId:id,archivoDni:dni}=destino.dataset;
 const contenido=await new Promise<string>((resolve,reject)=>{const l=new FileReader();l.onload=()=>resolve(String(l.result));l.onerror=reject;l.readAsDataURL(pdf);});
 if(['documentos','boletas','papeletas'].includes(categoria))await pedir('/archivos/pdf',{method:'POST',body:JSON.stringify({categoria,id,dni,nombre,contenido})});
 else await pedir('/archivos/pdf-adjunto',{method:'POST',body:JSON.stringify({categoria,id,dni,nombre:nombre+'.pdf',contenido})});
 return true;
}
