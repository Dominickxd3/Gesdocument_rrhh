import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, ForbiddenException } from '@nestjs/common';
import { ServicioPapeletas } from '../aplicacion/papeletas.service';
import { Roles, UsuarioActual, dniPermitido, esGestor } from '../../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../../sesion/dominio/sesion';
@Controller('papeletas')
export class ControladorPapeletas {
 constructor(private readonly papeletas:ServicioPapeletas){}
 @Post() @Roles('administrador','rrhh')
 crear(@Body() c:Record<string,unknown>,@UsuarioActual() u:UsuarioSesionApi){return this.papeletas.crear(c,u.nombre);}
 @Get()
 async listar(@Query('dni') dni:string|undefined,@Query('desde') desde:string|undefined,@Query('hasta') hasta:string|undefined,@UsuarioActual() u:UsuarioSesionApi){
   if(u.rol==='seguridad' && !dni) return this.papeletas.paraSeguridad(u.sede??null,desde,hasta);
   return this.papeletas.listar(dniPermitido(u,dni),desde,hasta);
 }
 @Patch(':id/estado') @Roles('administrador','rrhh')
 resolver(@Param('id',ParseIntPipe) id:number,@Body() c:{estado?:unknown;razon?:unknown},@UsuarioActual() u:UsuarioSesionApi){
   if(!c || !('estado' in c))throw new BadRequestException('Falta el estado.');return this.papeletas.resolver(id,c.estado,c.razon,u.nombre);
 }
 @Post(':id/firma') @HttpCode(200)
 firmar(@Param('id',ParseIntPipe) id:number,@Body() c:{dni?:unknown;imagen?:unknown},@UsuarioActual() u:UsuarioSesionApi){
   if(!u.dni || (c?.dni && c.dni!==u.dni))throw new ForbiddenException('Solo el titular puede firmar su papeleta.');
   return this.papeletas.firmar(id,u.dni,c?.imagen);
 }
 @Post(':id/salida') @Roles('seguridad') @HttpCode(200)
 registrarSalida(@Param('id',ParseIntPipe) id:number,@Body() c:{hora?:unknown;nota?:unknown},@UsuarioActual() u:UsuarioSesionApi){return this.papeletas.registrarSalidaSeguridad(id,c?.hora,c?.nota,u.nombre,u.sede??null);}
}
