import { Global, Module, Injectable, Controller, Sse, MessageEvent } from '@nestjs/common';
import { Subject, Observable, merge, interval, filter, map, startWith } from 'rxjs';
import { UsuarioActual, esGestor } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
export type TipoCambio = 'copiasRed' | 'personales' | 'boletas' | 'papeletas' | 'documentos' | 'descansos' | 'incidencias' | 'trabajadores';
/** Aviso visible para el colaborador del cambio (p. ej. "Tienes una boleta nueva"). */
export interface AvisoColaborador {titulo:string;detalle?:string;ruta?:string;}
interface Cambio {tipo:TipoCambio;dni?:string;sede?:string|null;aviso?:AvisoColaborador;}
@Injectable()
export class ServicioTiempoReal {
 readonly cambios=new Subject<Cambio>();
 emitir(tipo:TipoCambio,dni?:string,sede?:string|null,aviso?:AvisoColaborador){this.cambios.next({tipo,dni:dni?dni.trim():undefined,sede,aviso});}
 eventos(u:UsuarioSesionApi):Observable<MessageEvent>{
  const userDni=(u.dni||'').trim();
  const cambios=this.cambios.pipe(filter(e=>esGestor(u)||(!e.dni && e.tipo==='boletas')||(!!userDni&&!!e.dni&&userDni===e.dni)||(e.tipo==='papeletas'&&u.rol==='seguridad'&&(!u.sede||!e.sede||e.sede===u.sede))),map(e=>({data:{tipo:e.tipo,...(e.aviso&&!!userDni&&e.dni===userDni?{aviso:e.aviso}:{})}})));
  return merge(cambios,interval(20000).pipe(map(()=>({data:{latido:true}})))).pipe(startWith({data:{tipo:'reconectar'}}));
 }
}
@Controller('actualizaciones')
export class ControladorTiempoReal {
 constructor(private readonly tiempo:ServicioTiempoReal){}
 @Sse() eventos(@UsuarioActual() u:UsuarioSesionApi){return this.tiempo.eventos(u);}
}
@Global()
@Module({controllers:[ControladorTiempoReal],providers:[ServicioTiempoReal],exports:[ServicioTiempoReal]})
export class ModuloTiempoReal {}
