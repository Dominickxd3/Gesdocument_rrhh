import { BadRequestException, Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { CambiosContacto, ServicioTrabajadores, Sincronizacion, TrabajadorApi } from '../aplicacion/trabajadores.service';
import { Roles, UsuarioActual, dniPermitido, esGestor } from '../../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../../sesion/dominio/sesion';
const DNI_VALIDO=/^[0-9A-Za-z]{6,15}$/;
@Controller('trabajadores')
export class ControladorTrabajadores {
 constructor(private readonly trabajadores:ServicioTrabajadores){}
 @Get()
 listar(@UsuarioActual() u:UsuarioSesionApi):Promise<TrabajadorApi[]>{return this.trabajadores.listarActivos(dniPermitido(u));}
 @Get('sincronizacion')
 ultimaSincronizacion(@UsuarioActual() u:UsuarioSesionApi):Promise<Sincronizacion|null>{return esGestor(u)?this.trabajadores.ultimaSincronizacion():Promise.resolve(null);}
 @Post('sincronizar') @Roles('administrador','rrhh') @HttpCode(200)
 sincronizar(){return this.trabajadores.sincronizar();}
 /** RR. HH. o administrador: { rol } → rol del trabajador en la plataforma (p. ej. «seguridad»). */
 @Patch(':dni/rol') @Roles('administrador','rrhh') @HttpCode(204)
 async asignarRol(@Param('dni') dni:string,@Body() cuerpo:{rol?:unknown},@UsuarioActual() u:UsuarioSesionApi){
   if(!DNI_VALIDO.test(dni))throw new BadRequestException('Documento no válido.');
   await this.trabajadores.asignarRol(dni,cuerpo?.rol,u);
 }
 @Patch(':dni/contacto') @HttpCode(204)
 async actualizarContacto(@Param('dni') dni:string,@Body() cuerpo:CambiosContacto,@UsuarioActual() u:UsuarioSesionApi){
   if(!DNI_VALIDO.test(dni))throw new BadRequestException('Documento no válido.');dniPermitido(u,dni);
   await this.trabajadores.actualizarContacto(dni,{correo:cuerpo?.correo,telefono:cuerpo?.telefono,...(esGestor(u)?{jefeDni:cuerpo?.jefeDni,domicilio:cuerpo?.domicilio,sede:cuerpo?.sede}:{domicilio:cuerpo?.domicilio,soloSiVacio:true})},u.id);
 }
}
