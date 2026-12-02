import { Injectable, NotFoundException, ServiceUnavailableException, ForbiddenException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as sql from 'mssql';
import PDFDocument = require('pdfkit');
import { ServicioBaseDatos } from '../base-datos/base-datos.service';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
import { esGestor } from '../sesion/seguridad/acceso';
import { normalizarDetalles } from '../boletas/infraestructura/detalle-boleta';
export type CategoriaRed = 'documentos' | 'boletas' | 'papeletas' | 'incidencias' | 'descansos';

const CARPETAS: Record<CategoriaRed, string> = {
  documentos: 'DOCUMENTOS PERSONAL',
  boletas: 'BOLETAS',
  papeletas: 'PAPELETAS DE PERMISO',
  incidencias: 'DOCUMENTOS PERSONAL/INCIDENCIAS',
  descansos: 'DOCUMENTOS PERSONAL/DESCANSOS MEDICOS',
};

export const ETIQUETAS_TIPO: Record<string, string> = {
  contrato: 'Contrato de Trabajo',
  adenda: 'Adenda al Contrato',
  induccion: 'Constancia de Inducción',
  confidencialidad: 'Compromiso de Confidencialidad',
  etica: 'Código de Ética',
  celulares: 'Declaración de Celulares',
  vestimenta: 'Compromiso de Vestimenta',
  antecedentes: 'Declaración de Antecedentes',
  croquis: 'Croquis de Domicilio',
  constancia: 'Constancia de Trabajo',
  reglamento: 'Cargo de Reglamento Interno',
  domicilio: 'Declaración Jurada de Domicilio',
};

const seguro = (s: unknown, max = 120) =>
  String(s ?? '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, max) || 'archivo';

/** "ORTIZ CASTILLO, DOMINICK" → "Ortiz Castillo Dominick" (para nombres de carpeta). */
const nombrePropio = (s: string) =>
  s
    .replace(',', ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('es-PE')
    .replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, letra: string) => sep + letra.toLocaleUpperCase('es-PE'));

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest();
type Datos = Record<string, any>;

@Injectable()
export class ServicioArchivosRed {
  readonly raiz: string;

  constructor(private readonly bd: ServicioBaseDatos, config: ConfigService) {
    const raiz = config.get<string>('ARCHIVOS_RAIZ');
    if (!raiz) throw new Error('Falta ARCHIVOS_RAIZ en servidor/.env');
    this.raiz = path.resolve(raiz);
  }

  validar(ruta: string) {
    const absoluta = path.resolve(ruta);
    const relativa = path.relative(this.raiz, absoluta);
    if (relativa.startsWith('..') || path.isAbsolute(relativa)) {
      throw new ForbiddenException('Ruta de archivo no permitida.');
    }
    return absoluta;
  }

  async carpeta(categoria: CategoriaRed, dni: string, sub = ''): Promise<string> {
    if (!/^[0-9A-Za-z]{6,15}$/.test(dni)) {
      throw new ForbiddenException('Documento de identidad no válido.');
    }

    let carpeta: string;

    if (categoria === 'boletas') {
      // Formato existente: BOLETAS\<AÑO>\<MES> (sin subcarpeta de trabajador en la raíz de BOLETAS)
      const match = /^(\d{4})[/-]?(\d{2})/.exec(sub);
      const hoy = new Date();
      const anio = match ? match[1] : String(hoy.getFullYear());
      const mes = match ? match[2] : String(hoy.getMonth() + 1).padStart(2, '0');
      carpeta = this.validar(path.join(this.raiz, 'BOLETAS', anio, mes));
    } else if (categoria === 'papeletas') {
      // Formato solicitado: PAPELETAS DE PERMISO\<AÑO>\<MES>\<DIA>
      const partes = sub.split(/[-/]/);
      const hoy = new Date();
      const anio = /^\d{4}$/.test(partes[0] ?? '') ? partes[0] : String(hoy.getFullYear());
      const mes = /^\d{2}$/.test(partes[1] ?? '') ? partes[1] : String(hoy.getMonth() + 1).padStart(2, '0');
      // Dentro del mes, una carpeta por colaborador: "<DNI> - Apellidos Nombres" con todas sus papeletas del mes.
      const { recordset } = await (await this.bd.consulta())
        .input('dni', sql.VarChar(15), dni)
        .query(`SELECT ApellidoPaterno, ApellidoMaterno, Nombres FROM gd.Trabajador WHERE Dni = @dni;`);
      const t = recordset[0];
      const nombre = t ? nombrePropio(`${t.ApellidoPaterno} ${t.ApellidoMaterno ?? ''} ${t.Nombres}`) : 'Sin ficha actual';
      carpeta = this.validar(path.join(this.raiz, 'PAPELETAS DE PERMISO', anio, mes, seguro(`${dni} - ${nombre}`, 120)));
    } else {
      // Para documentos, incidencias y descansos: dentro de DOCUMENTOS PERSONAL\<DNI - NOMBRE>\<SUB>
      const { recordset } = await (await this.bd.consulta())
        .input('dni', sql.VarChar(15), dni)
        .query(`SELECT Dni, ApellidoPaterno, ApellidoMaterno, Nombres FROM gd.Trabajador WHERE Dni = @dni;`);
      const t = recordset[0];
      const nombre = t ? `${t.ApellidoPaterno} ${t.ApellidoMaterno ?? ''}, ${t.Nombres}`.replace(/\s+/g, ' ').trim() : 'SIN FICHA ACTUAL';
      const carpetaTrabajador = seguro(`${dni} - ${nombre}`, 120);

      if (categoria === 'incidencias') {
        carpeta = this.validar(path.join(this.raiz, 'DOCUMENTOS PERSONAL', carpetaTrabajador, 'INCIDENCIAS'));
      } else if (categoria === 'descansos') {
        carpeta = this.validar(path.join(this.raiz, 'DOCUMENTOS PERSONAL', carpetaTrabajador, 'DESCANSOS MEDICOS'));
      } else {
        carpeta = this.validar(path.join(this.raiz, 'DOCUMENTOS PERSONAL', carpetaTrabajador, ...(sub ? [seguro(sub, 60).toUpperCase()] : [])));
      }
    }

    try {
      await fs.mkdir(carpeta, { recursive: true });
    } catch {
      throw new ServiceUnavailableException('No se pudo acceder a la carpeta de red. El archivo no se confirmó como guardado.');
    }
    return carpeta;
  }

  async preparar() {
    const { recordset } = await (await this.bd.consulta()).query('SELECT Dni FROM gd.Trabajador ORDER BY Dni;');
    for (const t of recordset) await this.carpeta('documentos', t.Dni);
    return { carpetas: recordset.length };
  }

  async guardar(
    categoria: CategoriaRed,
    dni: string,
    nombre: string,
    tipo: string,
    contenido: Buffer,
    referencia: string,
    usuario = 'sistema',
    sub = '',
    /** La versión nueva reemplaza al archivo existente (papeletas, o la boleta tal como se ve en pantalla). */
    reemplazar = categoria === 'papeletas',
  ) {
    const carpeta = await this.carpeta(categoria, dni, sub);
    const hash = sha(contenido);
    let nombreLimpio = seguro(nombre, 180);
    if (!/\.pdf$/i.test(nombreLimpio) && tipo === 'application/pdf') {
      nombreLimpio += '.pdf';
    }
    let ruta = this.validar(path.join(carpeta, nombreLimpio));

    try {
      const stat = await fs.stat(ruta);
      if (stat.isFile()) {
        const existente = await fs.readFile(ruta);
        if (!sha(existente).equals(hash) && reemplazar) {
          // Un archivo por papeleta o boleta: la versión nueva (p. ej. ya firmada) reemplaza a la anterior.
          await fs.writeFile(ruta, contenido).catch(() => {
            throw new ServiceUnavailableException('No se pudo guardar el archivo en la red.');
          });
        } else if (!sha(existente).equals(hash)) {
          // El archivo ya existe con contenido distinto: no sobrescribir, guardar con sufijo
          const ext = path.extname(nombreLimpio);
          const base = path.basename(nombreLimpio, ext);
          ruta = this.validar(path.join(carpeta, `${base} - ${hash.toString('hex').slice(0, 6)}${ext}`));
          await fs.writeFile(ruta, contenido, { flag: 'wx' }).catch(() => undefined);
        }
      }
    } catch {
      await fs.writeFile(ruta, contenido, { flag: 'wx' }).catch((e) => {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') {
          throw new ServiceUnavailableException('No se pudo guardar el archivo en la red.');
        }
      });
    }

    const { recordset } = await (await this.bd.consulta())
      .input('dni', sql.VarChar(15), dni)
      .input('categoria', sql.VarChar(20), categoria)
      .input('referencia', sql.NVarChar(100), referencia.slice(0, 100))
      .input('nombre', sql.NVarChar(255), nombreLimpio.slice(0, 255))
      .input('tipo', sql.VarChar(100), tipo)
      .input('ruta', sql.NVarChar(500), ruta)
      .input('rutaHash', sql.VarBinary(32), sha(ruta.toLowerCase()))
      .input('hash', sql.VarBinary(32), hash)
      .input('usuario', sql.VarChar(80), usuario.slice(0, 80))
      .query(`
        SET XACT_ABORT ON;BEGIN TRANSACTION;
        IF NOT EXISTS(SELECT 1 FROM gd.ArchivoRed WITH(UPDLOCK,HOLDLOCK) WHERE RutaHash=@rutaHash)
         INSERT INTO gd.ArchivoRed(Dni,Categoria,Referencia,Nombre,Tipo,Ruta,RutaHash,HashContenido,CreadoPor) VALUES(@dni,@categoria,@referencia,@nombre,@tipo,@ruta,@rutaHash,@hash,@usuario);
        SELECT Id,Ruta,Nombre FROM gd.ArchivoRed WHERE RutaHash=@rutaHash;COMMIT;`);

    return {
      id: String(recordset[0].Id).toLowerCase(),
      ruta: String(recordset[0].Ruta),
      nombre: String(recordset[0].Nombre),
    };
  }

  async leer(ruta: string) {
    try {
      return await fs.readFile(this.validar(ruta));
    } catch {
      throw new ServiceUnavailableException('No se pudo leer el archivo de la carpeta de red.');
    }
  }

  async archivo(id: string, u: UsuarioSesionApi) {
    const { recordset } = await (await this.bd.consulta())
      .input('id', sql.UniqueIdentifier, id)
      .query('SELECT * FROM gd.ArchivoRed WHERE Id=@id;');
    const f = recordset[0];
    if (!f || (!esGestor(u) && u.dni !== f.Dni)) throw new NotFoundException('Archivo no encontrado.');
    if (!esGestor(u) && f.Referencia.startsWith('documento:')) {
      const uuid = f.Referencia.split(':')[1];
      const { recordset: r } = await (await this.bd.consulta())
        .input('doc', sql.UniqueIdentifier, uuid)
        .query("SELECT Id FROM gd.DocumentoPlataforma WHERE Id=@doc AND Estado<>'preparacion' AND Eliminado=0;");
      if (!r[0]) throw new NotFoundException('Archivo no encontrado.');
    }
    if (!esGestor(u) && f.Categoria === 'incidencias' && f.Tipo === 'application/json') {
      throw new NotFoundException('Archivo no encontrado.');
    }
    return { ...f, Contenido: await this.leer(f.Ruta) };
  }

  private pdf(escribir: (d: PDFKit.PDFDocument) => void, landscape = false): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        layout: landscape ? 'landscape' : 'portrait',
        margin: 42,
        info: {
          Title: 'Gestión Documental RRHH',
          CreationDate: new Date('2000-01-01T00:00:00Z'),
          ModDate: new Date('2000-01-01T00:00:00Z'),
        },
      });
      const partes: Buffer[] = [];
      doc.on('data', (c) => partes.push(c));
      doc.on('end', () => resolve(Buffer.concat(partes)));
      doc.on('error', reject);
      try {
        doc.fontSize(10);
        escribir(doc);
        doc.end();
      } catch (e) {
        reject(e);
        doc.end();
      }
    });
  }

  private imagen(d: PDFKit.PDFDocument, imagen: Buffer | string | undefined, etiqueta: string) {
    if (!imagen) return;
    try {
      const b = Buffer.isBuffer(imagen) ? imagen : Buffer.from(imagen.replace(/^data:[^,]+,/, ''), 'base64');
      if (d.y > 680) d.addPage();
      d.moveDown();
      d.image(b, { fit: [160, 65] });
      d.moveDown(5);
      d.fontSize(9).text(etiqueta);
    } catch {
      d.text(`${etiqueta}: imagen conservada en el respaldo del registro.`);
    }
  }

  private textoHtml(html: string) {
    return html
      .replace(/<\/(p|h[1-6]|li|section|article|tr)>/gi, '\n\n')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/ +/g, ' ')
      .replace(/\n\s+/g, '\n');
  }

  async documento(id: string, usuario = 'sistema', contenidoExterno?: Buffer) {
    const { recordsets } = await (await this.bd.consulta())
      .input('id', sql.UniqueIdentifier, id)
      .query(`
        SELECT d.*, t.ApellidoPaterno, t.ApellidoMaterno, t.Nombres
        FROM gd.DocumentoPlataforma d
        LEFT JOIN gd.Trabajador t ON t.Dni = d.Dni
        WHERE d.Id = @id AND d.Eliminado = 0;
        SELECT a.* FROM gd.DocumentoArchivoPlataforma a WHERE a.IdDocumento = @id;
      `);
    const sets = recordsets as sql.IRecordSet<Datos>[];
    const f = sets[0][0];
    if (!f) return;

    // REGLA: SOLO GUARDAR DOCUMENTOS UNA VEZ FIRMADOS
    // Anulado: la copia firmada se conserva, pero renombrada «… - ANULADO» para no confundirla con la vigente.
    if (f.Estado !== 'firmado' && f.Estado !== 'anulado') return;

    const datos = JSON.parse(f.Datos);
    const ref = `documento:${String(f.Id).toLowerCase()}:${f.Revision}`;
    const sub = seguro(datos.tipo).toUpperCase();

    const apPaterno = (f.ApellidoPaterno || '').trim();
    const apMaterno = (f.ApellidoMaterno || '').trim();
    const nombres = (f.Nombres || '').trim();
    let personal = `${apPaterno} ${apMaterno} ${nombres}`.replace(/\s+/g, ' ').trim();
    if (!personal) personal = (datos.trabajador || '').replace(',', '').replace(/\s+/g, ' ').trim();
    personal = personal.toUpperCase() || 'TRABAJADOR';

    const etiqueta = ETIQUETAS_TIPO[datos.tipo] || seguro(datos.tipo).toUpperCase();
    const sufijoVer = datos.version > 1 ? ` v${datos.version}` : '';
    const nombrePdf = `${etiqueta}${sufijoVer} - ${personal}.pdf`;

    if (f.Estado === 'anulado') {
      const carpeta = await this.carpeta('documentos', f.Dni, sub);
      const actual = this.validar(path.join(carpeta, seguro(nombrePdf, 180)));
      if (!(await fs.stat(actual).then((s) => s.isFile(), () => false))) return;
      const base = path.basename(seguro(nombrePdf, 180), '.pdf');
      const hoy = new Date().toISOString().slice(0, 10);
      let destino = this.validar(path.join(carpeta, `${base} - ANULADO.pdf`));
      if (await fs.stat(destino).then(() => true, () => false)) destino = this.validar(path.join(carpeta, `${base} - ANULADO ${hoy}.pdf`));
      await fs.rename(actual, destino).catch(() => {
        throw new ServiceUnavailableException('No se pudo marcar como anulado el archivo en la red.');
      });
      return;
    }

    // Sin el documento de pantalla, el PDF de texto es solo un respaldo: no reemplaza ni duplica uno ya guardado.
    if (!contenidoExterno && datos.origen.tipo !== 'archivo') {
      const existente = path.join(await this.carpeta('documentos', f.Dni, sub), seguro(nombrePdf, 180));
      if (await fs.stat(existente).then((s) => s.isFile(), () => false)) return;
    }

    let pdf: Buffer;
    if (contenidoExterno) {
      pdf = contenidoExterno;
    } else if (datos.origen.tipo === 'archivo') {
      const adjunto = sets[1].find((a) => a.Version === datos.version);
      if (adjunto) pdf = adjunto.Archivo;
      else return;
    } else {
      const modelos = require(path.resolve(__dirname, '../../../privado/plantillas.cjs'));
      pdf = await this.pdf((d) => {
        const parrafo = (t: string) => {
          d.font('Helvetica').fontSize(9).text(t, { align: 'justify' }).moveDown(0.6);
        };
        const titulo = (t: string) => {
          d.font('Helvetica-Bold').fontSize(12).text(t, { align: 'center' }).moveDown();
        };
        const adenda = (a: Datos) => {
          titulo('ADENDA AL CONTRATO DE TRABAJO');
          parrafo(a.introduccion);
          for (const p of a.antecedentes) parrafo(`${p.titulo}: ${p.texto}`);
          for (const p of a.clausulas) {
            parrafo(`${p.ordinal} ${p.texto}`);
            for (const item of p.items ?? []) parrafo('• ' + item);
          }
          parrafo(a.cierre);
        };
        if (datos.contrato) {
          const c = modelos.armarContrato(datos.contrato);
          titulo(c.titulo);
          parrafo(c.introduccion);
          for (const s of c.secciones) {
            d.font('Helvetica-Bold').fontSize(10).text(s.titulo);
            for (const p of s.parrafos) parrafo(p);
            for (const it of s.lista?.items ?? []) parrafo('• ' + it);
            for (const p of s.despues ?? []) parrafo(p);
            for (const it of s.lista2?.items ?? []) parrafo('• ' + it);
            for (const p of s.final ?? []) parrafo(p);
          }
          parrafo(c.cierre);
          if (datos.contrato.adendaVendedor) {
            d.addPage();
            adenda(modelos.armarAdenda(modelos.adendaVendedorDeContrato(datos.contrato)));
          }
        } else if (datos.adenda) {
          adenda(modelos.armarAdenda(datos.adenda));
        } else if (
          ['induccion', 'confidencialidad', 'etica', 'celulares', 'vestimenta', 'antecedentes', 'croquis', 'constancia', 'reglamento', 'domicilio'].includes(datos.tipo)
        ) {
          parrafo(
            this.textoHtml(
              modelos.ingreso(datos.tipo, {
                nombre: datos.trabajador,
                dni: datos.dni,
                domicilio: datos.contrato?.trabajador?.domicilio ?? '',
                fecha: datos.historial.at(-1)?.fecha,
              }),
            ),
          );
        } else {
          titulo(datos.tipo.toUpperCase());
          parrafo(`${datos.trabajador} · DNI ${datos.dni}`);
          parrafo(`Documento N° ${f.Numero}. Estado: ${f.Estado}.`);
        }
        const firma = [...datos.historial].reverse().find((e: Datos) => e.accion === 'firmado');
        if (firma) {
          this.imagen(d, firma.firmaImagen, `Firma del colaborador · ${firma.fecha}`);
          if (firma.croquisImagen) {
            d.addPage();
            d.text('Croquis de domicilio');
            this.imagen(d, firma.croquisImagen, firma.croquisReferencias ?? '');
          }
        }
      });
    }

    // El documento como se ve en pantalla (enviado por la aplicación al firmar o descargar) reemplaza al anterior.
    const a = await this.guardar('documentos', f.Dni, nombrePdf, 'application/pdf', pdf, ref, usuario, sub, !!contenidoExterno);
    if (datos.origen.tipo === 'archivo') {
      await (await this.bd.consulta())
        .input('id', sql.UniqueIdentifier, id)
        .input('version', sql.Int, datos.version)
        .input('ruta', sql.NVarChar(500), a.ruta)
        .query('UPDATE gd.DocumentoArchivoPlataforma SET Ruta=@ruta WHERE IdDocumento=@id AND Version=@version;');
    }
    return a;
  }

  /**
   * Firma anulada: se borra de la carpeta el PDF con la firma anulada (la firma queda en gd.BoletaFirmaAnulada).
   * Cuando el colaborador firme de nuevo, se guardará el PDF nuevo con el mismo nombre.
   */
  async boletaFirmaAnulada(id: number) {
    const { recordset } = await (await this.bd.consulta()).input('id', sql.Int, id).query(`
      SELECT b.Dni, b.Periodo, b.ApellidoPaterno, b.ApellidoMaterno, b.Nombres,
             t.ApellidoPaterno AS ApPaternoT, t.ApellidoMaterno AS ApMaternoT, t.Nombres AS NombresT
      FROM gd.BoletaLocal b LEFT JOIN gd.Trabajador t ON t.Dni = b.Dni WHERE b.IdBoleta = @id;`);
    const b = recordset[0];
    if (!b) return;
    const personal = `${(b.ApellidoPaterno || b.ApPaternoT || '').trim()} ${(b.ApellidoMaterno || b.ApMaternoT || '').trim()} ${(b.Nombres || b.NombresT || '').trim()}`
      .replace(/s+/g, ' ').trim().toUpperCase() || 'TRABAJADOR';
    const carpeta = await this.carpeta('boletas', b.Dni, b.Periodo);
    const nombre = seguro(`${b.Periodo} - ${personal}.pdf`, 180);
    const actual = this.validar(path.join(carpeta, nombre));
    if (!(await fs.stat(actual).then((s) => s.isFile(), () => false))) return;
    await fs.unlink(actual);
  }

  async boleta(id: number, usuario = 'sistema', contenidoExterno?: Buffer) {
    const { recordset } = await (await this.bd.consulta()).input('id', sql.Int, id).query(`
      SELECT b.*, f.FirmaPng AS FirmaLocal, f.FechaFirma AS FechaFirmaLocal,
             t.ApellidoPaterno AS ApPaternoT, t.ApellidoMaterno AS ApMaternoT, t.Nombres AS NombresT
      FROM gd.BoletaLocal b
      LEFT JOIN gd.BoletaFirma f ON f.IdBoletaRRHH = b.IdBoleta
      LEFT JOIN gd.Trabajador t ON t.Dni = b.Dni
      WHERE b.IdBoleta = @id;
    `);
    const b = recordset[0];
    if (!b) return;

    const firmada = !!(b.FirmaLocal || b.FirmaOrigen || b.EstadoOrigen === 'FIRMADA');
    const publicada = !!b.FechaEnvio || firmada;
    if (!publicada) return;

    const apPaterno = (b.ApellidoPaterno || b.ApPaternoT || '').trim();
    const apMaterno = (b.ApellidoMaterno || b.ApMaternoT || '').trim();
    const nombres = (b.Nombres || b.NombresT || '').trim();
    const personal = `${apPaterno} ${apMaterno} ${nombres}`.replace(/\s+/g, ' ').trim().toUpperCase() || 'TRABAJADOR';
    const nombrePdf = `${b.Periodo} - ${personal}.pdf`;

    // Sin la boleta de pantalla, el PDF de texto es solo un respaldo: no reemplaza ni duplica una boleta
    // que ya está en la carpeta (la del sistema anterior o la que subió la aplicación).
    if (!contenidoExterno) {
      const existente = path.join(await this.carpeta('boletas', b.Dni, b.Periodo), seguro(nombrePdf, 180));
      if (await fs.stat(existente).then((s) => s.isFile(), () => false)) return;
    }

    let pdf = contenidoExterno;
    if (!pdf) {
      await normalizarDetalles(this.bd, [b]);
      const detalle = JSON.parse(b.DetalleJson || '{}');
      pdf = await this.pdf((d) => {
        d.font('Helvetica-Bold').fontSize(16).text('GRUPO PECUARIO S.A.C.').fontSize(12).text('BOLETA DE PAGO · ' + b.Periodo).moveDown();
        d.font('Helvetica').fontSize(10).text(`${apPaterno} ${apMaterno} ${nombres}`.trim()).text('DNI: ' + b.Dni).text('Cargo: ' + (b.Cargo ?? '')).text('Área: ' + (b.Area ?? '')).moveDown();
        d.text(`Sueldo básico: S/ ${Number(detalle.sdoBasico ?? 0).toFixed(2)}`).text(`Días laborados: ${detalle.diasLab ?? ''}`).text('Régimen pensionario: ' + (detalle.regimenPensionario ?? ''));
        let ingresos = 0;
        let descuentos = 0;
        for (const [campo, titulo] of [
          ['ingresos', 'INGRESOS'],
          ['descuentos', 'DESCUENTOS'],
          ['aportesTrabajador', 'APORTES DEL TRABAJADOR'],
          ['aportes', 'APORTES DEL EMPLEADOR'],
        ]) {
          d.moveDown().font('Helvetica-Bold').text(titulo).font('Helvetica');
          for (const c of detalle[campo] ?? []) {
            const monto = Number(c.monto) || 0;
            d.text(`${c.concepto ?? ''}    ${c.movim ?? ''}    S/ ${monto.toFixed(2)}`);
            if (campo === 'ingresos') ingresos += monto;
            if (['descuentos', 'aportesTrabajador'].includes(campo)) descuentos += monto;
          }
        }
        d.moveDown().font('Helvetica-Bold').text(`NETO A PAGAR: S/ ${(ingresos - descuentos).toFixed(2)}`).font('Helvetica');
        this.imagen(d, b.FirmaLocal || b.FirmaOrigen, `Firma del colaborador · ${b.FechaFirmaLocal || b.FechaFirmaOrigen || 'Firmada'}`);
      });
    }

    // La boleta como se ve en pantalla (enviada por la aplicación al firmar o descargar) reemplaza a la anterior.
    return await this.guardar('boletas', b.Dni, nombrePdf, 'application/pdf', pdf, `boleta:${id}`, usuario, b.Periodo, !!contenidoExterno);
  }

  async papeleta(id: number, usuario = 'sistema', contenidoExterno?: Buffer) {
    const { recordset } = await (await this.bd.consulta()).input('id', sql.Int, id).query(`
      SELECT p.*, g.FirmaColaboradorPng, g.FechaFirmaColaborador AS FechaFirmaColab,
             (SELECT j.ApellidoPaterno + ISNULL(N' ' + j.ApellidoMaterno, N'') + N', ' + j.Nombres
                FROM gd.Trabajador tj JOIN gd.Trabajador j ON j.Dni = tj.JefeDni WHERE tj.Dni = p.Dni) AS JefeAsignado,
             t.ApellidoPaterno, t.ApellidoMaterno, t.Nombres
      FROM gd.vw_PapeletasPermiso p
      LEFT JOIN gd.PapeletaGestion g ON g.IdPP = p.IdPP
      LEFT JOIN gd.Trabajador t ON t.Dni = p.Dni
      WHERE p.IdPP = @id;
    `);
    const p = recordset[0];
    if (!p) return;

    // REGLA: SOLO GUARDAR LA PAPELETA DEL PDF FIRMADO POR LOS 3
    // V°B° Jefe Inmediato: el asignado en la ficha; si no tiene, quien la registró (RR. HH.). Históricas: quien la firmó.
    const jefeInmediato = p.SoloConsulta
      ? p.CreadoPor || p.AprobadoPorJefe || p.JefeAsignado
      : p.JefeAsignado || p.CreadoPor || p.AprobadoPorJefe;
    const tieneJefe = !!jefeInmediato;
    const tieneRRHH =
      ['aprobada', 'APROBADO_RRHH', 'APROBADA'].includes(p.EstadoPlataforma || p.EstadoOrigen) ||
      !!(p.ResueltoPor || p.AprobadoPorRRHHNombre || p.AprobadoPorRRHH);
    const tieneColaborador = !!(p.FirmaColaboradorPng || p.FechaFirmaColaborador || p.FechaFirmaColab || p.FirmadaPorColaborador);

    if (!tieneJefe || !tieneRRHH || !tieneColaborador) return;

    // Extraer año, mes y día de FechaPermiso (o FechaEmision)
    const fp = p.FechaPermiso ? new Date(p.FechaPermiso) : p.FechaEmision ? new Date(p.FechaEmision) : new Date();
    const anio = String(fp.getUTCFullYear());
    const mes = String(fp.getUTCMonth() + 1).padStart(2, '0');
    const dia = String(fp.getUTCDate()).padStart(2, '0');
    const sub = `${anio}/${mes}`;

    const apPaterno = (p.ApellidoPaterno || '').trim();
    const apMaterno = (p.ApellidoMaterno || '').trim();
    const nombres = (p.Nombres || '').trim();
    let personal = `${apPaterno} ${apMaterno} ${nombres}`.replace(/\s+/g, ' ').trim();
    if (!personal) personal = (p.Trabajador || '').replace(',', '').replace(/\s+/g, ' ').trim();
    personal = personal.toUpperCase() || 'TRABAJADOR';

    // Un archivo por papeleta: número y fecha del permiso (la carpeta ya dice de quién es).
    const nombrePdf = `Papeleta N° ${String(p.Numero).padStart(4, '0')} - ${dia}-${mes}-${anio}.pdf`;

    let pdf = contenidoExterno;
    if (!pdf) {
      const hora = (v: Date | null) => (v ? v.toISOString().slice(11, 19) : 'No especificado');
      pdf = await this.pdf((d) => {
        for (const [i, copia] of ['Copia para Colaborador', 'Copia para Vigilancia'].entries()) {
          const y = 42 + i * 253;
          d.font('Helvetica-Bold').fontSize(13).text(`PAPELETA DE PERMISO N° ${String(p.Numero).padStart(4, '0')}`, 42, y);
          d.font('Helvetica')
            .fontSize(10)
            .text(
              `DOI: ${p.Dni}\nTrabajador: ${p.Trabajador}\nCargo: ${p.Cargo}\nÁrea: ${p.Area}\nMotivo: ${p.Motivo}\nA considerar: ${p.Considerar}`,
              42,
              y + 28,
              { width: 490 },
            );
          d.text(
            `Salida: ${hora(p.HoraSalida)}\nRetorno: ${p.HoraRetorno && hora(p.HoraRetorno) !== '00:00:00' ? hora(p.HoraRetorno) : 'Sin retorno'}\nTiempo: ${hora(p.Tiempo)}\nEstado: ${p.EstadoPlataforma ?? p.EstadoOrigen}`,
            560,
            y + 28,
            { width: 235 },
          );
          d.fontSize(9).text(
            `V°B° Jefe inmediato: ${jefeInmediato ?? ''}\nV°B° Gestión Humana: ${p.ResueltoPor ?? p.AprobadoPorRRHHNombre ?? ''}`,
            42,
            y + 156,
          );
          if (p.FirmaColaboradorPng) {
            try {
              d.image(p.FirmaColaboradorPng, 560, y + 148, { fit: [150, 48] });
            } catch {
              /* Firma conservada en base de datos. */
            }
          }
          d.text(copia, 560, y + 210);
          if (i === 0) d.moveTo(42, 287).lineTo(800, 287).stroke();
        }
      }, true);
    }

    return await this.guardar('papeletas', p.Dni, nombrePdf, 'application/pdf', pdf, `papeleta:${id}`, usuario, sub);
  }
}

/**
 * Copia en la carpeta de red sin hacer esperar a nadie: primero se guarda en la base, se avisa y se responde;
 * la escritura en \10.10.1.1 (lenta) sigue en segundo plano. Si falla, queda en el registro del servidor.
 */
const registroRed = new Logger('ArchivosRed');
export function enSegundoPlano(que: string, tarea: () => Promise<unknown>): void {
  setImmediate(() => {
    tarea().catch((e: Error) => registroRed.warn(`No se pudo guardar en la red (${que}): ${e?.message ?? e}`));
  });
}
