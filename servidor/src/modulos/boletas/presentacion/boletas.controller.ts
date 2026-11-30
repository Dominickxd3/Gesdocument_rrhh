import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, ForbiddenException } from '@nestjs/common';
import { ServicioBoletas } from '../aplicacion/boletas.service';
import { Roles, UsuarioActual, dniPermitido } from '../../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../../sesion/dominio/sesion';
@Controller('boletas')
export class ControladorBoletas {
 constructor(private readonly boletas:ServicioBoletas){}
 @Post('cargar') @Roles('administrador','rrhh')
 cargar(@Body() c:{periodo?:unknown}){return this.boletas.cargar(c?.periodo);}
 /** RR. HH.: { ids } → publica esas boletas en la cuenta de cada colaborador. */
 @Post('enviar') @Roles('administrador','rrhh') @HttpCode(200)
 enviar(@Body() c:{ids?:unknown}){return this.boletas.enviar(c?.ids);}
 /** RR. HH.: { motivo } → anula la firma del colaborador y le reenvía la boleta para que la firme otra vez. */
 @Post(':id/anular-firma') @Roles('administrador','rrhh') @HttpCode(200)
 anularFirma(@Param('id',ParseIntPipe) id:number,@Body() c:{motivo?:unknown},@UsuarioActual() u:UsuarioSesionApi){return this.boletas.anularFirma(id,c?.motivo,u.id);}
 @Get('periodos') periodos(){return this.boletas.periodos();}
 @Get()
 listar(@Query('dni') dni:string|undefined,@Query('periodo') periodo:string|undefined,@UsuarioActual() u:UsuarioSesionApi){return this.boletas.listar(dniPermitido(u,dni),periodo||null);}
 @Get(':id/firma')
 firma(@Param('id',ParseIntPipe) id:number,@UsuarioActual() u:UsuarioSesionApi){return this.boletas.firma(id,dniPermitido(u));}
 @Post(':id/firma') @HttpCode(200)
 firmar(@Param('id',ParseIntPipe) id:number,@Body() c:{dni?:unknown;imagen?:unknown},@UsuarioActual() u:UsuarioSesionApi){
   if(!u.dni || (c?.dni && c.dni!==u.dni))throw new ForbiddenException('Solo el titular puede firmar su boleta.');
   return this.boletas.firmar(id,u.dni,c?.imagen);
 }
}
