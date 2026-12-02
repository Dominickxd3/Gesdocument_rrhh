import { Global, Module, Controller, Post, Get, Body, Param, ParseUUIDPipe, Res, BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Response } from 'express';
import * as sql from 'mssql';
import { randomUUID } from 'node:crypto';
import { ServicioBaseDatos } from '../base-datos/base-datos.service';
import { UsuarioActual, Roles, dniPermitido, esGestor } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
import { ServicioArchivosRed, CategoriaRed } from './archivos-red.service';
import { ColaArchivosRed } from './cola-archivos-red.service';

const ETIQUETA_REGISTRO: Record<string, string> = { descansos: 'Descanso médico', incidencias: 'Incidencia' };

/**
 * Copias en la carpeta de red. Los PDF y adjuntos que llegan del navegador se dejan en la cola del servidor
 * y se responde al momento: el servidor los copia en la red y los reintenta solo si la red no responde,
 * aunque el usuario ya haya cerrado la página.
 */
@Controller('archivos')
export class ControladorArchivosRed {
 constructor(private readonly red:ServicioArchivosRed,private readonly cola:ColaArchivosRed,private readonly bd:ServicioBaseDatos){}
 @Post('preparar') @Roles('administrador','rrhh') preparar(){return this.red.preparar();}

 // Panel «Copias en la red» (administración)
 @Get('pendientes') @Roles('administrador','rrhh') pendientes(){return this.cola.listar();}
 @Post('pendientes/reintentar') @Roles('administrador','rrhh') reintentarTodas(){return this.cola.reintentarTodas();}
 @Post('pendientes/:id/reintentar') @Roles('administrador','rrhh') reintentar(@Param('id') id:string){return this.cola.reintentar(String(id).slice(0,140));}
 @Post('pendientes/:id/descartar') @Roles('administrador') async descartar(@Param('id') id:string,@UsuarioActual() u:UsuarioSesionApi){await this.cola.descartar(String(id).slice(0,140),u.id);return {descartada:true};}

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
   this.cola.encolar({tipo:'boleta',referencia:String(Number(c.id)),usuario:u.id,contenido:bufferContenido,descripcion:`Boleta (PDF) · DNI ${f.Dni}`});
  } else if(c.categoria==='papeletas'){
   const {recordset}=await consulta.input('id',sql.Int,Number(c.id)).query('SELECT Dni FROM gd.vw_PapeletasPermiso WHERE IdPP=@id;');
   const f=recordset[0];if(!f)throw new BadRequestException('Registro no encontrado.');
   dniPermitido(u,f.Dni);
   this.cola.encolar({tipo:'papeleta',referencia:String(Number(c.id)),usuario:u.id,contenido:bufferContenido,descripcion:`Papeleta (PDF) · DNI ${String(f.Dni??'').trim()}`});
  } else if(c.categoria==='documentos'){
   if(!/^[a-f0-9-]{36}$/i.test(c.id))throw new BadRequestException('Documento no válido.');
   const {recordset}=await consulta.input('id',sql.UniqueIdentifier,c.id).query('SELECT Dni,Estado FROM gd.DocumentoPlataforma WHERE Id=@id AND Eliminado=0;');
   const f=recordset[0];if(!f)throw new BadRequestException('Registro no encontrado.');
   dniPermitido(u,f.Dni);
   if(!esGestor(u)&&f.Estado!=='firmado')throw new ForbiddenException('El documento aún no está firmado.');
   this.cola.encolar({tipo:'documento',referencia:c.id,usuario:u.id,contenido:bufferContenido,descripcion:`Documento (PDF) · DNI ${f.Dni}`});
  } else {
   throw new BadRequestException('Categoría no válida.');
  }
  return {guardado:true};
 }
 @Post('adjuntos') async adjunto(@Body() c:Record<string,any>,@UsuarioActual() u:UsuarioSesionApi){
  const categorias:CategoriaRed[]=['incidencias','descansos'];if(!categorias.includes(c.categoria))throw new BadRequestException('Categoría de adjunto no válida.');
  dniPermitido(u,c.dni);
  if(!/^[0-9A-Za-z]{6,15}$/.test(String(c.dni??'')))throw new BadRequestException('Documento de identidad no válido.');
  const m=typeof c.contenido==='string'?/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(c.contenido):null;
  if(!m||c.contenido.length>7200000)throw new BadRequestException('Adjunta un archivo de hasta 5 MB.');
  const b=Buffer.from(m[2],'base64'),nombre=String(c.nombre??'').slice(0,200);let tipo='';
  if(/\.pdf$/i.test(nombre)&&b.subarray(0,5).toString()==='%PDF-')tipo='application/pdf';
  if(/\.png$/i.test(nombre)&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))tipo='image/png';
  if(/\.jpe?g$/i.test(nombre)&&b[0]===255&&b[1]===216)tipo='image/jpeg';
  if(/\.docx$/i.test(nombre)&&b.subarray(0,2).toString()==='PK')tipo='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if(/\.doc$/i.test(nombre)&&b.subarray(0,4).equals(Buffer.from([208,207,17,224])))tipo='application/msword';
  if(!tipo)throw new BadRequestException('El formato del archivo no es válido.');
  const referencia=`adjunto:${randomUUID()}`;
  this.cola.encolar({tipo:'archivo',referencia,usuario:u.id,contenido:b,
   metadatos:{categoria:c.categoria,dni:c.dni,nombre,tipo,referencia},
   descripcion:`${ETIQUETA_REGISTRO[c.categoria]}: ${nombre} · DNI ${c.dni}`});
  return {guardado:true};
 }
 @Post('registros') async registro(@Body() c:Record<string,any>,@UsuarioActual() u:UsuarioSesionApi){
  if(!['incidencias','descansos'].includes(c.categoria))throw new BadRequestException('Categoría no válida.');
  const dni=c.datos?.dni||c.datos?.trabajador?.dni;dniPermitido(u,dni);
  if(!esGestor(u)&&['aprobado','rechazado','cerrada','memo_emitido'].includes(c.datos?.estado))throw new ForbiddenException('Solo Gestión Humana puede resolver el registro.');
  return {guardado:true};
 }
 @Post('pdf-adjunto') async pdfAdjunto(@Body() c:Record<string,any>,@UsuarioActual() u:UsuarioSesionApi){
  if(!['incidencias','descansos'].includes(c.categoria))throw new BadRequestException('Categoría no válida.');dniPermitido(u,c.dni);
  if(!/^[0-9A-Za-z]{6,15}$/.test(String(c.dni??'')))throw new BadRequestException('Documento de identidad no válido.');
  const m=typeof c.contenido==='string'?/^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(c.contenido):null;
  if(!m||c.contenido.length>20000000)throw new BadRequestException('PDF no válido o demasiado grande.');const b=Buffer.from(m[1],'base64');if(b.subarray(0,5).toString()!=='%PDF-')throw new BadRequestException('PDF no válido.');
  const nombre=String(c.nombre??'Documento.pdf').slice(0,200);
  const referencia=`pdf:${String(c.id??randomUUID()).slice(0,70)}`;
  // Mismo registro → misma referencia: una versión nueva del PDF reemplaza a la pendiente.
  this.cola.encolar({tipo:'archivo',referencia,usuario:u.id,contenido:b,
   metadatos:{categoria:c.categoria,dni:c.dni,nombre,tipo:'application/pdf',referencia},
   descripcion:`${ETIQUETA_REGISTRO[c.categoria]} (PDF): ${nombre} · DNI ${c.dni}`});
  return {guardado:true};
 }
}
@Global()
@Module({controllers:[ControladorArchivosRed],providers:[ServicioArchivosRed,ColaArchivosRed],exports:[ServicioArchivosRed,ColaArchivosRed]})
export class ModuloArchivosRed {}
