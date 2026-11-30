import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Patch, Delete, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Module } from '@nestjs/common';
import { UsuarioActual } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
import { ServicioPersonales } from './personales.service';
@Controller('personales')
export class ControladorPersonales {
 constructor(private readonly personales:ServicioPersonales){}
 @Get() listar(@UsuarioActual() u:UsuarioSesionApi){return this.personales.listar(u);}
 @Post('archivos') subir(@Body() c:Record<string,unknown>,@UsuarioActual() u:UsuarioSesionApi){return this.personales.subir(c,u);}
 @Get('archivos/:id') async archivo(@Param('id',new ParseUUIDPipe()) id:string,@UsuarioActual() u:UsuarioSesionApi,@Res() res:Response){
  const f=await this.personales.archivo(id,u);res.type(f.TipoMime).setHeader('Content-Disposition',`inline; filename*=UTF-8''${encodeURIComponent(f.NombreOriginal)}`);res.send(f.Contenido);
 }
 @Delete('archivos/:id') quitar(@Param('id',new ParseUUIDPipe()) id:string,@UsuarioActual() u:UsuarioSesionApi){return this.personales.quitar(id,u);}
 @Post('pedidos') pedir(@Body() c:Record<string,unknown>,@UsuarioActual() u:UsuarioSesionApi){return this.personales.pedir(c,u);}
 @Patch('pedidos/:id') editar(@Param('id') id:string,@Body() c:Record<string,unknown>,@UsuarioActual() u:UsuarioSesionApi){return this.personales.editar(id,c,u);}
}
@Module({controllers:[ControladorPersonales],providers:[ServicioPersonales]})
export class ModuloPersonales {}
