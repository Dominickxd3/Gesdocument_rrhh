import { Body, Controller, Get, MessageEvent, Param, ParseUUIDPipe, Patch, Post, Sse, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Observable, interval, merge, filter, map, startWith } from 'rxjs';
import { UsuarioActual, esGestor } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
import { ServicioDocumentos } from './documentos.service';

@Controller('documentos')
export class ControladorDocumentos {
  constructor(private readonly documentos:ServicioDocumentos){}
  @Get()
  listar(@UsuarioActual() u:UsuarioSesionApi){return this.documentos.listar(u);}
  @Sse('eventos')
  eventos(@UsuarioActual() u:UsuarioSesionApi):Observable<MessageEvent>{
    const cambios=this.documentos.cambios.pipe(filter(e=>esGestor(u)||e.dni===u.dni),map(()=>({data:{actualizar:true}})));
    return merge(cambios,interval(20000).pipe(map(()=>({data:{latido:true}})))).pipe(startWith({data:{actualizar:true}}));
  }
  @Get(':id/archivo')
  async archivo(@Param('id',new ParseUUIDPipe()) id:string,@UsuarioActual() u:UsuarioSesionApi,@Res() res:Response) {
    const f=await this.documentos.archivo(id,u);
    res.type(f.Tipo).setHeader('Content-Disposition',`${f.Tipo==='application/pdf'||f.Tipo.startsWith('image/')?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(f.Nombre)}`);
    res.send(f.Archivo);
  }
  @Get(':id')
  obtener(@Param('id',new ParseUUIDPipe()) id:string,@UsuarioActual() u:UsuarioSesionApi){return this.documentos.obtener(id,u);}
  @Post()
  crear(@Body() c:Record<string,unknown>,@UsuarioActual() u:UsuarioSesionApi){return this.documentos.crear(c,u);}
  @Patch(':id')
  cambiar(@Param('id',new ParseUUIDPipe()) id:string,@Body() c:Record<string,unknown>,@UsuarioActual() u:UsuarioSesionApi){return this.documentos.cambiar(id,c,u);}
}
