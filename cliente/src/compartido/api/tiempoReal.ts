import { AVISO_SESION } from '@/compartido/sesion/eventosSesion';
import { leerSesion } from '@/compartido/sesion/almacenSesion';
import { notificar } from '@/compartido/notificaciones/notificaciones';
export type TipoActualizacion='copiasRed'|'personales'|'boletas'|'papeletas'|'descansos'|'incidencias'|'trabajadores';
const escuchas=new Map<TipoActualizacion,Set<()=>void>>();
export function escucharActualizaciones(tipo:TipoActualizacion,avisar:()=>void){
 const grupo=escuchas.get(tipo)??new Set();grupo.add(avisar);escuchas.set(tipo,grupo);return ()=>{grupo.delete(avisar);};
}
let abort:AbortController|undefined,reintento:ReturnType<typeof setTimeout>|undefined,tokenConectado:string|null=null;
function emitir(tipo:string){for(const [clave,grupo]of escuchas)if(tipo==='reconectar'||clave===tipo)grupo.forEach(f=>f());}
async function conectar(token:string,control:AbortController){
 try{
  const r=await fetch('/api/actualizaciones',{headers:{Authorization:`Bearer ${token}`},signal:control.signal});
  if(!r.ok||!r.body)throw Error('Conexión no disponible.');
  const lector=r.body.getReader(),decoder=new TextDecoder();let pendiente='';
  while(!control.signal.aborted){const chunk=await lector.read();if(chunk.done)break;pendiente+=decoder.decode(chunk.value,{stream:true}).replace(/\r/g,'');let n:number;
   while((n=pendiente.indexOf('\n\n'))>=0){const evento=pendiente.slice(0,n);pendiente=pendiente.slice(n+2);
    for(const linea of evento.split('\n'))if(linea.startsWith('data:')){try{const dato=JSON.parse(linea.slice(5));if(dato.tipo&&leerSesion()?.token===token){emitir(dato.tipo);
      // Aviso visible para el colaborador: le llegó una boleta, se resolvió su papeleta, tiene un documento por firmar…
      if(dato.aviso?.titulo)notificar.info(String(dato.aviso.titulo),dato.aviso.detalle?String(dato.aviso.detalle):undefined);}}catch{/* Un latido no requiere recargar. */}}
   }
  }
 }catch{/* Reconecta y vuelve a consultar los datos permitidos. */}
 if(!control.signal.aborted&&leerSesion()?.token===token)reintento=setTimeout(()=>void conectar(token,control),2000);
}
function sincronizarConexion(){
 const token=leerSesion()?.token;
 if(!token){
  tokenConectado=null;abort?.abort();if(reintento)clearTimeout(reintento);return;
 }
 if(tokenConectado===token&&abort&&!abort.signal.aborted)return;
 abort?.abort();if(reintento)clearTimeout(reintento);
 abort=new AbortController();tokenConectado=token;
 void conectar(token,abort);
}
/**
 * Respaldo del tiempo real: al volver a la pestaña o a la ventana, todos los módulos vuelven a pedir sus datos
 * (por si un aviso se perdió, p. ej. con la computadora suspendida). Como máximo una vez cada 5 segundos.
 */
const alVolver=new Set<()=>void>();
export function alVolverALaPantalla(avisar:()=>void){alVolver.add(avisar);return ()=>{alVolver.delete(avisar);};}
let ultimaVuelta=0;
function volverALaPantalla(){
 if(document.visibilityState!=='visible'||!leerSesion()?.token)return;
 const ahora=Date.now();if(ahora-ultimaVuelta<5000)return;ultimaVuelta=ahora;
 emitir('reconectar');alVolver.forEach(f=>f());
}
if(typeof window!=='undefined'){
 window.addEventListener(AVISO_SESION,sincronizarConexion);
 window.addEventListener('focus',volverALaPantalla);
 document.addEventListener('visibilitychange',volverALaPantalla);
 sincronizarConexion();
}
