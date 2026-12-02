import { ServicioArchivosRed } from '../archivos-red/archivos-red.service';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as sql from 'mssql';
import { ServicioBaseDatos } from '../base-datos/base-datos.service';
import { recortarTexto, textoLimitado } from '../base-datos/formato';
import { dniPermitido, esGestor } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
import { ServicioTiempoReal } from '../tiempo-real/tiempo-real.module';
type Datos=Record<string,any>;
// Texto escrito por la persona: limpio y, si pasa del máximo, se avisa.
const texto=(v:unknown,n:number)=>textoLimitado(v,n);
@Injectable()
export class ServicioPersonales {
 constructor(private readonly bd:ServicioBaseDatos,private readonly tiempo:ServicioTiempoReal,private readonly red:ServicioArchivosRed){}
 async listar(u:UsuarioSesionApi){
  const dni=dniPermitido(u);
  const {recordsets}=await(await this.bd.consulta()).input('dni',sql.VarChar(15),dni).query(`
   SELECT CONVERT(varchar(36),IdPublico) AS uuid,Dni,CodigoPedido,Nombre,Formato,Nota,Cancelado,PedidoPor,FechaPedido FROM gd.PedidoPersonal WHERE @dni IS NULL OR Dni=@dni;
   SELECT CONVERT(varchar(36),a.IdPublico) AS uuid,p.Dni,p.CodigoPedido,CONVERT(varchar(36),p.IdPublico) AS pedido,a.NombreOriginal,a.SubidoPor,a.FechaSubida
   FROM gd.ArchivoPersonal a JOIN gd.PedidoPersonal p ON p.IdPedido=a.IdPedido WHERE a.Eliminado=0 AND p.Cancelado=0 AND (@dni IS NULL OR p.Dni=@dni);`);
  const sets=recordsets as sql.IRecordSet<Datos>[];
  return {pedidos:sets[0].map(p=>({id:p.CodigoPedido||p.uuid.toLowerCase(),dni:p.Dni,nombre:p.Nombre,formato:p.Formato,base:!!p.CodigoPedido,quitado:!!p.Cancelado,nota:p.Nota||undefined,pedidoPor:p.PedidoPor,fecha:p.FechaPedido.toISOString()})),
   archivos:sets[1].map(a=>({id:a.uuid.toLowerCase(),dni:a.Dni,pedido:a.CodigoPedido||a.pedido.toLowerCase(),archivo:a.NombreOriginal,subidoPor:a.SubidoPor,fecha:a.FechaSubida.toISOString()}))};
 }
 private async pedido(dni:string,id:string){
  const {recordset}=await(await this.bd.consulta()).input('dni',sql.VarChar(15),dni).input('id',sql.VarChar(80),id).query(`
   SET XACT_ABORT ON;BEGIN TRANSACTION;
   IF NOT EXISTS(SELECT 1 FROM gd.PedidoPersonal WITH(UPDLOCK,HOLDLOCK) WHERE Dni=@dni AND (CodigoPedido=@id OR CONVERT(varchar(36),IdPublico)=@id))
    INSERT INTO gd.PedidoPersonal(Dni,CodigoPedido,Nombre,Formato,PedidoPor)
      SELECT @dni,CodigoPedido,Nombre,Formato,'sistema' FROM gd.PedidoBase WHERE CodigoPedido=@id AND Activo=1;
   SELECT TOP 1 IdPedido,Dni,Formato,Cancelado FROM gd.PedidoPersonal WHERE Dni=@dni AND (CodigoPedido=@id OR CONVERT(varchar(36),IdPublico)=@id);
   COMMIT;`);
  if(!recordset[0])throw new NotFoundException('Pedido no encontrado.');return recordset[0];
 }
 async subir(c:Datos,u:UsuarioSesionApi){
  const dni=texto(c.dni,15);if(!u.dni||u.dni!==dni)throw new ForbiddenException('Solo puedes subir tus propios documentos personales.');
  const nombre=recortarTexto(c.nombre,255).split(/[\\/]/).pop()??'';
  const contenido=typeof c.contenido==='string'?c.contenido:'';
  const m=/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(contenido);
  if(!m||contenido.length>7200000)throw new BadRequestException('Adjunta una imagen o PDF de hasta 5 MB.');
  const archivo=Buffer.from(m[2],'base64');if(!archivo.length||archivo.length>5*1024*1024)throw new BadRequestException('El archivo excede 5 MB.');
  let tipo='';
  if(/\.pdf$/i.test(nombre)&&archivo.subarray(0,5).toString()==='%PDF-')tipo='application/pdf';
  if(/\.png$/i.test(nombre)&&archivo.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))tipo='image/png';
  if(/\.jpe?g$/i.test(nombre)&&archivo[0]===255&&archivo[1]===216)tipo='image/jpeg';
  if(!tipo)throw new BadRequestException('El contenido del archivo no corresponde a un PDF o imagen válida.');
  const pedido=await this.pedido(dni,texto(c.pedido,80));
  if(pedido.Cancelado)throw new BadRequestException('Este documento ya no está solicitado.');
  if((pedido.Formato==='pdf')!==(tipo==='application/pdf'))throw new BadRequestException('El archivo no tiene el formato solicitado.');
  const copia=await this.red.guardar('documentos',dni,nombre,tipo,archivo,`personal:${crypto.randomUUID()}`,u.id,texto(c.pedido,40).toUpperCase());
  await(await this.bd.consulta()).input('ruta',sql.NVarChar(500),copia.ruta).input('pedido',sql.Int,pedido.IdPedido).input('nombre',sql.NVarChar(255),nombre).input('tipo',sql.VarChar(100),tipo)
   .input('archivo',sql.VarBinary(sql.MAX),archivo).input('usuario',sql.VarChar(80),u.id).query(`
    SET XACT_ABORT ON;BEGIN TRANSACTION;
    SELECT IdPedido FROM gd.PedidoPersonal WITH(UPDLOCK,HOLDLOCK) WHERE IdPedido=@pedido AND Cancelado=0;
    IF @@ROWCOUNT=0 THROW 51030,'El pedido fue cancelado',1;
    UPDATE gd.ArchivoPersonal SET Eliminado=1,EliminadoPor=@usuario,FechaEliminado=SYSDATETIME() WHERE IdPedido=@pedido AND Eliminado=0;
    INSERT INTO gd.ArchivoPersonal(IdPedido,NombreOriginal,Ruta,TipoMime,TamanoKB,SubidoPor,Contenido)
    VALUES(@pedido,@nombre,@ruta,@tipo,CEILING(DATALENGTH(@archivo)/1024.0),@usuario,@archivo);COMMIT;`);
  this.tiempo.emitir('personales',dni);return this.listar(u);
 }
 async archivo(id:string,u:UsuarioSesionApi){
  const {recordset}=await(await this.bd.consulta()).input('id',sql.UniqueIdentifier,id).query(`SELECT a.IdArchivo,p.Dni,a.NombreOriginal,a.TipoMime,a.Contenido,a.Ruta FROM gd.ArchivoPersonal a JOIN gd.PedidoPersonal p ON p.IdPedido=a.IdPedido WHERE a.IdPublico=@id AND a.Eliminado=0 AND p.Cancelado=0;`);
  const f=recordset[0];if(!f||!esGestor(u)&&u.dni!==f.Dni)throw new NotFoundException('Archivo no encontrado.');
  if(f.Ruta?.startsWith('\\\\'))f.Contenido=await this.red.leer(f.Ruta);return f;
 }
 async quitar(id:string,u:UsuarioSesionApi){
  const f=await this.archivo(id,u);
  await(await this.bd.consulta()).input('id',sql.Int,f.IdArchivo).input('usuario',sql.VarChar(80),u.id).query('UPDATE gd.ArchivoPersonal SET Eliminado=1,EliminadoPor=@usuario,FechaEliminado=SYSDATETIME() WHERE IdArchivo=@id AND Eliminado=0;');
  this.tiempo.emitir('personales',f.Dni);return this.listar(u);
 }
 private gestor(u:UsuarioSesionApi){if(!esGestor(u))throw new ForbiddenException('Solo RR. HH. o Administración puede gestionar pedidos.');}
 async pedir(c:Datos,u:UsuarioSesionApi){
  this.gestor(u);const dni=texto(c.dni,15),nombre=texto(c.nombre,120),nota=texto(c.nota,500);if(!nombre||!['pdf','imagen'].includes(c.formato))throw new BadRequestException('Indica nombre y formato.');
  await(await this.bd.consulta()).input('dni',sql.VarChar(15),dni).input('nombre',sql.NVarChar(120),nombre).input('nota',sql.NVarChar(500),nota).input('formato',sql.VarChar(10),c.formato).input('usuario',sql.VarChar(80),u.id)
   .query('INSERT INTO gd.PedidoPersonal(Dni,Nombre,Formato,Nota,PedidoPor) VALUES(@dni,@nombre,@formato,@nota,@usuario);');
  this.tiempo.emitir('personales',dni,null,{titulo:'RR. HH. te pidió un documento',detalle:`Sube: ${nombre}.`,ruta:'/mi-expediente/documentos'});return this.listar(u);
 }
 async editar(id:string,c:Datos,u:UsuarioSesionApi){
  this.gestor(u);const dni=texto(c.dni,15),p=await this.pedido(dni,id);
  const cancelar=c.cancelar===true,nombre=texto(c.nombre,120),formato=c.formato,nota=texto(c.nota,500);
  if(!cancelar&&(!nombre||!['pdf','imagen'].includes(formato)))throw new BadRequestException('Indica nombre y formato.');
  await(await this.bd.consulta()).input('id',sql.Int,p.IdPedido).input('nombre',sql.NVarChar(120),nombre).input('formato',sql.VarChar(10),cancelar?p.Formato:formato).input('nota',sql.NVarChar(500),nota).input('cancelar',sql.Bit,cancelar).input('usuario',sql.VarChar(80),u.id).query(`
   SET XACT_ABORT ON;BEGIN TRANSACTION;
   UPDATE gd.PedidoPersonal SET Nombre=CASE WHEN @cancelar=1 THEN Nombre ELSE @nombre END,Formato=@formato,Nota=@nota,Cancelado=@cancelar,ModificadoPor=@usuario,FechaModificacion=SYSDATETIME() WHERE IdPedido=@id;
   UPDATE gd.ArchivoPersonal SET Eliminado=1,EliminadoPor=@usuario,FechaEliminado=SYSDATETIME() WHERE IdPedido=@id AND Eliminado=0 AND (@cancelar=1 OR (@formato='pdf' AND TipoMime<>'application/pdf') OR (@formato='imagen' AND TipoMime NOT LIKE 'image/%'));
   COMMIT;`);
  this.tiempo.emitir('personales',dni);return this.listar(u);
 }
}
