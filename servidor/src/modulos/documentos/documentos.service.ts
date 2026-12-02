import { ETIQUETAS_TIPO, ServicioArchivosRed } from '../archivos-red/archivos-red.service';
import { ColaArchivosRed } from '../archivos-red/cola-archivos-red.service';
import { ServicioTiempoReal } from '../tiempo-real/tiempo-real.module';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import * as sql from 'mssql';
import { Subject } from 'rxjs';
import { ServicioBaseDatos } from '../base-datos/base-datos.service';
import { firmaDesdeDataUrl, recortarTexto, textoLimitado } from '../base-datos/formato';
import { esGestor } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';

type Datos = Record<string, any>;
const TIPOS = ['contrato','adenda','constancia','reglamento','domicilio','induccion','confidencialidad','etica','celulares','vestimenta','antecedentes','croquis'];
// Texto escrito por la persona: limpio y, si pasa del máximo, se avisa.
const texto = (v: unknown, maximo: number) => textoLimitado(v, maximo);

@Injectable()
export class ServicioDocumentos {
  readonly cambios = new Subject<{dni: string}>();
  constructor(private readonly bd: ServicioBaseDatos,private readonly red:ServicioArchivosRed,private readonly tiempo:ServicioTiempoReal,private readonly cola:ColaArchivosRed) {}

  private permitido(u: UsuarioSesionApi, f: {Dni:string;Estado:string}) {
    if (!esGestor(u) && (u.dni !== f.Dni || f.Estado === 'preparacion')) throw new NotFoundException('Documento no encontrado.');
  }
  private aApi(f: Datos) { return {...JSON.parse(f.Datos),id:f.Id,numero:f.Numero,revision:f.Revision,estado:f.Estado,dni:f.Dni}; }
  async listar(u: UsuarioSesionApi) {
    if(!esGestor(u) && !u.dni) return [];
    const {recordset}=await (await this.bd.consulta()).input('dni',sql.VarChar(15),esGestor(u)?null:u.dni)
      .query(`SELECT Id,Numero,Dni,Estado,Datos,Revision FROM gd.DocumentoPlataforma
        WHERE Eliminado=0 AND (@dni IS NULL OR (Dni=@dni AND Estado<>'preparacion')) ORDER BY Numero DESC;`);
    return recordset.map(f=>this.aApi(f));
  }
  async obtener(id:string,u:UsuarioSesionApi) {
    const f=await this.fila(id);this.permitido(u,f);return this.aApi(f);
  }
  private async fila(id:string):Promise<Datos & {Dni:string;Estado:string}> {
    const {recordset}=await (await this.bd.consulta()).input('id',sql.UniqueIdentifier,id)
      .query(`SELECT Id,Numero,Dni,Estado,Datos,Revision FROM gd.DocumentoPlataforma WHERE Id=@id AND Eliminado=0;`);
    if(!recordset[0]) throw new NotFoundException('Documento no encontrado.');
    return recordset[0];
  }
  private adjunto(origen:Datos) {
    if(origen?.tipo!=='archivo')return null;
    const nombre=recortarTexto(origen.nombre,260).split(/[\\/]/).pop()??'';
    const contenido=typeof origen.contenido==='string'?origen.contenido:'';
    const match=/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(contenido);
    if(!nombre || !match || contenido.length>7200000)throw new BadRequestException('Adjunta un archivo de hasta 5 MB.');
    const archivo=Buffer.from(match[2],'base64');if(!archivo.length || archivo.length>5*1024*1024)throw new BadRequestException('El archivo excede 5 MB.');
    const extension=nombre.toLowerCase().split('.').pop();
    const tipos:Record<string,string>={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
    const tipo=tipos[extension??''];
    const valido=extension==='pdf'?archivo.subarray(0,5).toString()==='%PDF-':extension==='png'?archivo.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):['jpg','jpeg'].includes(extension??'')?archivo[0]===255&&archivo[1]===216:extension==='docx'?archivo.subarray(0,2).toString()==='PK':extension==='doc'?archivo.subarray(0,4).equals(Buffer.from([208,207,17,224])):false;
    if(!tipo || !valido)throw new BadRequestException('Solo se admiten PDF, Word o imágenes PNG/JPEG con contenido válido.');
    return {nombre,tipo,archivo};
  }
  async archivo(id:string,u:UsuarioSesionApi) {
    const f=await this.fila(id);this.permitido(u,f);const d=JSON.parse(f.Datos);
    const {recordset}=await (await this.bd.consulta()).input('id',sql.UniqueIdentifier,id).input('version',sql.Int,d.version)
      .query('SELECT Nombre,Tipo,Archivo,Ruta FROM gd.DocumentoArchivoPlataforma WHERE IdDocumento=@id AND Version=@version;');
    if(!recordset[0])throw new NotFoundException('Archivo no encontrado.');
    if(recordset[0].Ruta)recordset[0].Archivo=await this.red.leer(recordset[0].Ruta);return recordset[0];
  }
  private contenido(c:Datos) {
    if (!c || typeof c !== 'object' || Array.isArray(c) || !TIPOS.includes(c.tipo)) throw new BadRequestException('Tipo de documento no válido.');
    if(!['plantilla','archivo'].includes(c.origen?.tipo))throw new BadRequestException('Origen de documento no válido.');
    const adjunto=this.adjunto(c.origen);
    if(JSON.stringify({...c,origen:{tipo:c.origen?.tipo,nombre:c.origen?.nombre}}).length>150000) throw new BadRequestException('El documento excede el tamaño permitido.');
    if(c.tipo==='contrato' && !adjunto) {
      const d=c.contrato;
      if(!d || typeof d.cargo!=='string' || !d.cargo.trim() || !Number.isFinite(d.remuneracion) || d.remuneracion<=0
        || !/^\d{4}-\d{2}-\d{2}$/.test(d.desde) || !d.horario1?.trim() || !Array.isArray(d.funciones))
        throw new BadRequestException('Completa cargo, fecha, remuneración y horario del contrato.');
    }
    if(c.tipo==='adenda' && !adjunto && !c.adenda) throw new BadRequestException('Faltan los datos de la adenda.');
    return {tipo:c.tipo,origen:adjunto?{tipo:'archivo',nombre:adjunto.nombre,tipoArchivo:adjunto.tipo}:{tipo:'plantilla'},contrato:c.tipo==='contrato'&&!adjunto?c.contrato:undefined,adenda:c.tipo==='adenda'&&!adjunto?c.adenda:undefined};
  }
  async crear(c:Datos,u:UsuarioSesionApi) {
    if(!esGestor(u)) throw new ForbiddenException('Solo RR. HH. o Administración puede enviar documentos.');
    const limpio=this.contenido(c),adjunto=this.adjunto(c.origen);
    const {recordset}=await (await this.bd.consulta()).input('dni',sql.VarChar(15),texto(c.dni,15))
      .query(`SELECT Dni,NombreCompleto,Domicilio FROM gd.vw_TrabajadoresActivos WHERE Dni=@dni;`);
    const t=recordset[0];if(!t) throw new BadRequestException('Trabajador activo no encontrado.');
    const id=randomUUID(),fecha=new Date().toISOString();
    const historial:Datos[]=[{accion:'creado',usuario:u.nombre,fecha}];
    if(c.enviar===true) historial.push({accion:'enviado',usuario:u.nombre,fecha});
    const datos:Datos={...limpio,dni:t.Dni,trabajador:t.NombreCompleto,version:1,estado:c.enviar===true?'pendiente_firma':'preparacion',historial};
    for(const clave of ['contrato','adenda']) if(datos[clave]) datos[clave]={...datos[clave],trabajador:{nombre:t.NombreCompleto,dni:t.Dni,domicilio:t.Domicilio??''}};
    await (await this.bd.consulta()).input('id',sql.UniqueIdentifier,id).input('dni',sql.VarChar(15),t.Dni)
      .input('estado',sql.VarChar(20),datos.estado).input('datos',sql.NVarChar(sql.MAX),JSON.stringify(datos))
      .input('archivo',sql.VarBinary(sql.MAX),adjunto?.archivo??null).input('nombre',sql.NVarChar(260),adjunto?.nombre??null).input('tipo',sql.VarChar(100),adjunto?.tipo??null)
      .query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
        INSERT INTO gd.DocumentoPlataforma(Id,Dni,Estado,Datos) VALUES(@id,@dni,@estado,@datos);
        IF @archivo IS NOT NULL INSERT INTO gd.DocumentoArchivoPlataforma(IdDocumento,Version,Nombre,Tipo,Archivo) VALUES(@id,1,@nombre,@tipo,@archivo);
        COMMIT;`);
    this.cambios.next({dni:t.Dni});
    if(datos.estado==='pendiente_firma')this.avisarPorFirmar(t.Dni);
    return this.obtener(id,u);
  }
  async cambiar(id:string,c:Datos,u:UsuarioSesionApi) {
    const f=await this.fila(id);this.permitido(u,f);
    if(c.revision!==f.Revision) throw new ConflictException('El documento cambió. Actualiza antes de continuar.');
    const d:Datos=JSON.parse(f.Datos);d.estado=f.Estado;
    const accion=texto(c.accion,30),fecha=new Date().toISOString();let eliminado=false;
    let adjunto:ReturnType<ServicioDocumentos['adjunto']>=null;
    if(accion==='anular') {
      // Documento firmado con un error: no se borra (conserva firma e historial); el requisito vuelve a faltar.
      if(!esGestor(u)) throw new ForbiddenException('Solo RR. HH. o Administración puede anular documentos.');
      if(f.Estado!=='firmado') throw new ConflictException('Solo se anulan documentos firmados.');
      const nota=texto(c.motivo,500);if(!nota||nota.length<5) throw new BadRequestException('Indica el motivo de la anulación.');
      d.estado='anulado';d.historial.push({accion:'anulado',usuario:u.nombre,fecha,nota});
    } else if(['enviar','corregir','retirar','eliminar'].includes(accion)) {
      if(!esGestor(u)) throw new ForbiddenException('Solo RR. HH. o Administración puede gestionar este documento.');
      if(f.Estado==='firmado') throw new ConflictException('No se puede modificar un documento firmado.');
      if(accion==='enviar') {
        if(f.Estado!=='preparacion') throw new ConflictException('El documento ya fue enviado.');
        d.estado='pendiente_firma';d.historial.push({accion:'enviado',usuario:u.nombre,fecha});
      }
      if(accion==='corregir') {
        const origen=c.archivo?{tipo:'archivo',nombre:c.archivo,contenido:c.archivoContenido}:d.origen;
        const limpio=this.contenido({...d,origen,contrato:c.contrato??d.contrato});
        adjunto=this.adjunto(origen);
        if(!texto(c.motivo,500)) throw new BadRequestException('Indica el motivo de la corrección.');
        Object.assign(d,limpio);if(d.contrato) d.contrato.trabajador=JSON.parse(f.Datos).contrato?.trabajador;
        if(f.Estado!=='preparacion'){d.version+=1;d.estado='pendiente_firma';}
        d.historial.push({accion:'corregido',usuario:u.nombre,fecha,nota:texto(c.motivo,500)});
      }
      if(accion==='retirar') {d.estado='preparacion';d.historial.push({accion:'retirado',usuario:u.nombre,fecha,nota:texto(c.motivo,500)});}
      if(accion==='eliminar') {
        if(f.Estado!=='preparacion') throw new ConflictException('Solo se eliminan borradores.');eliminado=true;
      }
    } else if(['firmar','observar'].includes(accion)) {
      if(u.dni!==f.Dni) throw new ForbiddenException('Solo el titular puede firmar u observar su documento.');
      if(f.Estado!=='pendiente_firma') throw new ConflictException('El documento no está pendiente de firma.');
      if(accion==='observar') {
        const nota=texto(c.nota,1000);if(!nota)throw new BadRequestException('Indica tu observación.');
        d.estado='observado';d.historial.push({accion:'observado',usuario:u.nombre,fecha,nota});
      } else {
        const firma=firmaDesdeDataUrl(c.imagen);
        if(!firma.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new BadRequestException('La firma debe ser una imagen PNG válida.');
        const evento:Datos={accion:'firmado',usuario:u.nombre,fecha,firmaImagen:c.imagen};
        if(d.tipo==='croquis') {firmaDesdeDataUrl(c.croquis?.imagen);evento.croquisImagen=c.croquis.imagen;evento.croquisReferencias=texto(c.croquis.referencias,2000);}
        d.estado='firmado';d.historial.push(evento);
      }
    } else throw new BadRequestException('Acción no válida.');
    const {rowsAffected}=await (await this.bd.consulta()).input('id',sql.UniqueIdentifier,id).input('revision',sql.Int,f.Revision)
      .input('datos',sql.NVarChar(sql.MAX),JSON.stringify(d)).input('estado',sql.VarChar(20),d.estado).input('eliminado',sql.Bit,eliminado)
      .input('archivo',sql.VarBinary(sql.MAX),adjunto?.archivo??null).input('nombre',sql.NVarChar(260),adjunto?.nombre??null).input('tipo',sql.VarChar(100),adjunto?.tipo??null).input('version',sql.Int,d.version)
      .query(`SET XACT_ABORT ON;BEGIN TRANSACTION;
        UPDATE gd.DocumentoPlataforma SET Datos=@datos,Estado=@estado,Eliminado=@eliminado,Revision=Revision+1,Modificado=SYSDATETIME() WHERE Id=@id AND Revision=@revision AND Eliminado=0;
        IF @@ROWCOUNT=0 BEGIN ROLLBACK;THROW 51020,'El documento cambió; actualiza antes de continuar',1;END;
        IF @archivo IS NOT NULL
          IF EXISTS(SELECT 1 FROM gd.DocumentoArchivoPlataforma WHERE IdDocumento=@id AND Version=@version)
            UPDATE gd.DocumentoArchivoPlataforma SET Archivo=@archivo,Nombre=@nombre,Tipo=@tipo WHERE IdDocumento=@id AND Version=@version;
          ELSE INSERT INTO gd.DocumentoArchivoPlataforma(IdDocumento,Version,Nombre,Tipo,Archivo) VALUES(@id,@version,@nombre,@tipo,@archivo);
        COMMIT;`);
    if(!rowsAffected.some(n=>n===1))throw new ConflictException('Otra sesión modificó el documento. Actualiza antes de continuar.');
    this.cambios.next({dni:f.Dni});
    // La copia (o el renombrado «ANULADO») en la red sigue en segundo plano.
    if(!eliminado)this.cola.encolar({tipo:'documento',referencia:id,usuario:u.id,descripcion:`${ETIQUETAS_TIPO[d.tipo]??'Documento'} · DNI ${f.Dni}`});
    if(!eliminado&&d.estado==='pendiente_firma'&&['enviar','corregir'].includes(accion))this.avisarPorFirmar(f.Dni,accion==='corregir');
    if(accion==='anular')this.tiempo.emitir('documentos',f.Dni,null,{titulo:`RR. HH. anuló tu ${ETIQUETAS_TIPO[d.tipo]??'documento'}`,detalle:texto(c.motivo,500)||undefined,ruta:'/mi-expediente/documentos'});
    return eliminado?{id,eliminado:true}:this.obtener(id,u);
  }
  /** Aviso visible al colaborador: tiene un documento para firmar. */
  private avisarPorFirmar(dni:string,corregido=false){
    this.tiempo.emitir('documentos',dni,null,{titulo:corregido?'RR. HH. corrigió un documento':'Tienes un documento por firmar',detalle:'Revísalo en Mis documentos y fírmalo.',ruta:'/mi-expediente/documentos'});
  }
}
