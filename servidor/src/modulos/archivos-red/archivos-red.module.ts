import { Global, Module, Controller, Post, Get, Body, Param, ParseUUIDPipe, Res, BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Response } from 'express';
import * as sql from 'mssql';
import { randomUUID } from 'node:crypto';
import { ServicioBaseDatos } from '../base-datos/base-datos.service';
import { UsuarioActual, Roles, dniPermitido, esGestor } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
import { ServicioArchivosRed, CategoriaRed } from './archivos-red.service';
@Controller('archivos')
export class ControladorArchivosRed {
 constructor(private readonly red:ServicioArchivosRed,private readonly bd:ServicioBaseDatos){}
 @Post('preparar') @Roles('administrador','rrhh') preparar(){return this.red.preparar();}
 @Get(':id') async archivo(@Param('id',new ParseUUIDPipe()) id:string,@UsuarioActual() u:UsuarioSesionApi,@Res() res:Response){const f=await this.red.archivo(id,u);res.type(f.Tipo).setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(f.Nombre)}`);res.send(f.Contenido);}
 @Post('pdf') async pdf(@Body() c:{categoria:CategoriaRed;id:string;contenido?:string;nombre?:string},@UsuarioActual() u:UsuarioSesionApi){
  const consulta=await this.bd.consulta();
  let bufferContenido:Buffer|undefined;
  if(c.contenido){
   const m=typeof c.contenido==='string'?/^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(c.contenido):null;
   if(m){
    const b=Buffer.from(m[1],'base64');
    if(b.subarray(0,5).toString()==='%PDF-')bufferContenido=b;
   }
  }

  if(c.categoria==='boletas'){
   const {recordset}=await consulta.input('id',sql.Int,Number(c.id)).query(`SELECT Dni,FechaEnvio,EstadoOrigen FROM gd.BoletaLocal WHERE IdBoleta=@id;`);
   const f=recordset[0];if(!f)throw new BadRequestException('Registro no encontrado.');
   dniPermitido(u,f.Dni);
   if(!esGestor(u)&&!f.FechaEnvio&&f.EstadoOrigen!=='FIRMADA')throw new ForbiddenException('El documento aún no está publicado.');
   await this.red.boleta(Number(c.id),u.id,bufferContenido);
  } else if(c.categoria==='papeletas'){
   const {recordset}=await consulta.input('id',sql.Int,Number(c.id)).query('SELECT Dni FROM gd.vw_PapeletasPermiso WHERE IdPP=@id;');
   const f=recordset[0];if(!f)throw new BadRequestException('Registro no encontrado.');
   dniPermitido(u,f.Dni);
   await this.red.papeleta(Number(c.id),u.id,bufferContenido);
  } else if(c.categoria==='documentos'){
   if(!/^[a-f0-9-]{36}$/i.test(c.id))throw new BadRequestException('Documento no válido.');
   const {recordset}=await consulta.input('id',sql.UniqueIdentifier,c.id).query('SELECT Dni,Estado FROM gd.DocumentoPlataforma WHERE Id=@id AND Eliminado=0;');
   const f=recordset[0];if(!f)throw new BadRequestException('Registro no encontrado.');
   dniPermitido(u,f.Dni);
   if(!esGestor(u)&&f.Estado!=='firmado')throw new ForbiddenException('El documento aún no está firmado.');
   await this.red.documento(c.id,u.id,bufferContenido);
  } else {
   throw new BadRequestException('Categoría no válida.');
  }
  return {guardado:true};
 }
 @Post('adjuntos') async adjunto(@Body() c:Record<string,any>,@UsuarioActual() u:UsuarioSesionApi){
  const categorias:CategoriaRed[]=['incidencias','descansos'];if(!categorias.includes(c.categoria))throw new BadRequestException('Categoría de adjunto no válida.');
  dniPermitido(u,c.dni);const m=typeof c.contenido==='string'?/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(c.contenido):null;
  if(!m||c.contenido.length>7200000)throw new BadRequestException('Adjunta un archivo de hasta 5 MB.');
  const b=Buffer.from(m[2],'base64'),nombre=String(c.nombre??'').slice(0,200);let tipo='';
  if(/\.pdf$/i.test(nombre)&&b.subarray(0,5).toString()==='%PDF-')tipo='application/pdf';
  if(/\.png$/i.test(nombre)&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))tipo='image/png';
  if(/\.jpe?g$/i.test(nombre)&&b[0]===255&&b[1]===216)tipo='image/jpeg';
  if(/\.docx$/i.test(nombre)&&b.subarray(0,2).toString()==='PK')tipo='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if(/\.doc$/i.test(nombre)&&b.subarray(0,4).equals(Buffer.from([208,207,17,224])))tipo='application/msword';
  if(!tipo)throw new BadRequestException('El formato del archivo no es válido.');

  const a=await this.red.guardar(c.categoria,c.dni,nombre,tipo,b,`adjunto:${randomUUID()}`,u.id);return {id:a.id,guardado:true};
 }
 @Post('registros') async registro(@Body() c:Record<string,any>,@UsuarioActual() u:UsuarioSesionApi){
  if(!['incidencias','descansos'].includes(c.categoria))throw new BadRequestException('Categoría no válida.');
  const dni=c.datos?.dni||c.datos?.trabajador?.dni;dniPermitido(u,dni);
  if(!esGestor(u)&&['aprobado','rechazado','cerrada','memo_emitido'].includes(c.datos?.estado))throw new ForbiddenException('Solo Gestión Humana puede resolver el registro.');
  return {guardado:true};
 }
 @Post('pdf-adjunto') async pdfAdjunto(@Body() c:Record<string,any>,@UsuarioActual() u:UsuarioSesionApi){
  if(!['incidencias','descansos'].includes(c.categoria))throw new BadRequestException('Categoría no válida.');dniPermitido(u,c.dni);
  const m=typeof c.contenido==='string'?/^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(c.contenido):null;
  if(!m||c.contenido.length>20000000)throw new BadRequestException('PDF no válido o demasiado grande.');const b=Buffer.from(m[1],'base64');if(b.subarray(0,5).toString()!=='%PDF-')throw new BadRequestException('PDF no válido.');
  const a=await this.red.guardar(c.categoria,c.dni,String(c.nombre??'Documento.pdf'),'application/pdf',b,`pdf:${String(c.id??randomUUID()).slice(0,70)}`,u.id);return {id:a.id,guardado:true};
 }
}
@Global()
@Module({controllers:[ControladorArchivosRed],providers:[ServicioArchivosRed],exports:[ServicioArchivosRed]})
export class ModuloArchivosRed {}
