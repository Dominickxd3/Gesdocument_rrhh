import { Injectable } from '@nestjs/common';
import * as sql from 'mssql';
import { ServicioBaseDatos } from '../../base-datos/base-datos.service';
import type { FilaBoleta, FiltroBoletas, FirmasBoleta, RepositorioBoletas } from '../dominio/boleta';
import { movimientoPlanilla, normalizarDetalles } from './detalle-boleta';

/**
 * Boletas en SQL Server. Lee las vistas gd.vw_BoletasRRHH y gd.vw_BoletaDetalleRRHH
 * (sistema de boletas actual, solo lectura) y escribe únicamente en gd.BoletaFirma.
 */
@Injectable()
export class RepositorioBoletasSql implements RepositorioBoletas {
  constructor(private readonly bd: ServicioBaseDatos) {}

  async cargar(periodo: string | null): Promise<{boletas:number;firmasConservadas:number;sinPlanilla?:boolean}> {
    try {
      await (await this.bd.consulta()).input('AnoMes',sql.Char(6),periodo).input('Meses',sql.Int,12).execute('gd.sp_CargarPlanillasRecientes');
    } catch (e) {
      // 51012: el ERP aún no tiene la planilla mensual de ese periodo (p. ej. el mes en curso). No es un error.
      if ((e as { number?: number }).number === 51012) return { boletas: 0, firmasConservadas: 0, sinPlanilla: true };
      throw e;
    }
    const {recordsets}=await (await this.bd.consulta()).query(`
      SELECT t.*,p.AnoMes,p.Correlativo,p.FechaCarga,p.Publicado,p.FechaPublicacion
      FROM gd.PlanillaTrabajador t JOIN gd.PlanillaPeriodo p ON p.IdPeriodoERP=t.IdPeriodoERP WHERE p.IdRemuneracion=1;
      SELECT d.* FROM gd.PlanillaDetalle d JOIN gd.PlanillaPeriodo p ON p.IdPeriodoERP=d.IdPeriodoERP WHERE p.IdRemuneracion=1;`);
    const sets=recordsets as sql.IRecordSet<Record<string,any>>[];
    const lineas=new Map<string,Record<string,any>[]>();
    for(const d of sets[1]){ const k=d.IdPeriodoERP+':'+d.Dni; const lista=lineas.get(k)??[];lista.push(d);lineas.set(k,lista); }
    for(const t of sets[0]) {
      const ds=lineas.get(t.IdPeriodoERP+':'+t.Dni)??[];
      const conceptos=(seccion:string)=>ds.filter(d=>String(d.Seccion).startsWith(seccion)).map(d=>({
        concepto:String(d.Concepto??'').trim(),monto:seccion==='01' ? Number(d.Ingresos??0) : seccion==='04' ? Number(d.Neto??0) : Number(d.Descuentos??0),movim:movimientoPlanilla(d.Horas,d.DetalleHoras),
      }));
      const fecha=(d:Date|null)=>d?d.toISOString().slice(0,10):'';
      const detalle={fIngreso:fecha(t.FechaIngreso),fCese:fecha(t.FechaCese)==='2099-12-31'?'':fecha(t.FechaCese),tipoTrabajador:t.TipoTrabajador,regimenPensionario:t.RegimenPensionario,
        cuspp:t.Cuspp,diasLab:t.DiasLaborados,diasNL:t.DiasFalta,diasSub:t.DiasDescansoMedico,totHoras:t.HorasLaboradas,
        horasExtra:t.HorasSobretiempo,sdoBasico:t.SueldoBasico,centroCostos:t.CentroCosto,ocupacion:t.Cargo,
        periodoPlanilla:t.AnoMes+'/'+t.Correlativo,ingresos:conceptos('01'),descuentos:conceptos('02'),aportesTrabajador:conceptos('03'),aportes:conceptos('04')};
      const [apellidos,nombres='']=String(t.Trabajador).split(',');
      await (await this.bd.consulta()).input('periodoERP',sql.Int,t.IdPeriodoERP).input('dni',sql.VarChar(15),t.Dni)
        .input('am',sql.Char(6),t.AnoMes).input('apellidos',sql.NVarChar(200),apellidos.trim()).input('nombres',sql.NVarChar(100),nombres.trim())
        .input('cargo',sql.NVarChar(150),t.Cargo).input('area',sql.NVarChar(150),t.CentroCosto)
        .input('detalle',sql.NVarChar(sql.MAX),JSON.stringify(detalle)).input('publicado',sql.Bit,t.Publicado)
        .input('carga',sql.DateTime2,t.FechaCarga).input('publicacion',sql.DateTime2,t.FechaPublicacion)
        .query(`
          SET XACT_ABORT ON; BEGIN TRANSACTION;
          DECLARE @id int;
          SELECT @id=IdBoleta FROM gd.BoletaLocal WITH(UPDLOCK,HOLDLOCK) WHERE IdPeriodoERP=@periodoERP AND Dni=@dni;
          IF @id IS NULL AND (SELECT COUNT(*) FROM gd.PlanillaPeriodo WHERE IdRemuneracion=1 AND AnoMes=@am)=1
          BEGIN
            SELECT @id=IdBoleta FROM gd.BoletaLocal WITH(UPDLOCK,HOLDLOCK) WHERE IdPeriodoERP IS NULL AND Periodo=@am AND Dni=@dni;
            IF @id IS NOT NULL UPDATE gd.BoletaLocal SET IdPeriodoERP=@periodoERP WHERE IdBoleta=@id;
          END;
          IF @id IS NULL
          BEGIN
            SET @id=NEXT VALUE FOR gd.SeqBoleta;
            INSERT INTO gd.BoletaLocal(IdBoleta,Dni,ApellidoPaterno,ApellidoMaterno,Nombres,Area,Cargo,Periodo,Anio,Mes,EstadoOrigen,EnviadaPorCorreo,FechaEnvio,FechaCreacion,DetalleJson,IdPeriodoERP)
            VALUES(@id,@dni,@apellidos,'',@nombres,@area,@cargo,@am,CAST(LEFT(@am,4) AS int),CAST(RIGHT(@am,2) AS int),'PENDIENTE',@publicado,@publicacion,@carga,@detalle,@periodoERP);
          END
          ELSE IF NOT EXISTS(SELECT 1 FROM gd.BoletaLocal b LEFT JOIN gd.BoletaFirma f ON f.IdBoletaRRHH=b.IdBoleta WHERE b.IdBoleta=@id AND (b.EstadoOrigen='FIRMADA' OR f.IdBoletaRRHH IS NOT NULL))
            UPDATE gd.BoletaLocal SET DetalleJson=@detalle,Area=@area,Cargo=@cargo WHERE IdBoleta=@id;
          COMMIT;`);
    }
    const {recordset}=await (await this.bd.consulta()).query<{boletas:number;firmasConservadas:number}>(`SELECT COUNT(*) AS boletas,SUM(CASE WHEN EstadoOrigen='FIRMADA' THEN 1 ELSE 0 END) AS firmasConservadas FROM gd.BoletaLocal;`);
    return recordset[0];
  }

  async periodos(): Promise<{ Anio: number; Mes: number }[]> {
    const { recordset } = await (await this.bd.consulta()).query<{ Anio: number; Mes: number }>(`
      SELECT DISTINCT Anio, Mes FROM gd.vw_BoletasRRHH ORDER BY Anio DESC, Mes DESC;`);
    return recordset;
  }

  async listar({ dni, periodo }: FiltroBoletas): Promise<FilaBoleta[]> {
    // El detalle va en la lista: la pantalla muestra el neto y abre la boleta sin otra consulta.
    // Las firmas (imágenes) no: se piden al abrir cada boleta.
    const { recordset } = await (await this.bd.consulta())
      .input('dni', sql.VarChar(15), dni)
      .input('periodo', sql.VarChar(6), periodo)
      .query<FilaBoleta>(`
        SELECT b.IdBoleta, b.Dni, b.ApellidoPaterno, b.ApellidoMaterno, b.Nombres, b.Area, b.Cargo, b.Periodo, b.Anio, b.Mes,
               b.EstadoOrigen, b.FechaFirmaOrigen, b.EnviadaPorCorreo, b.FechaEnvio, b.FechaCreacion, b.FechaFirmaPlataforma,
               d.DetalleJson
        FROM gd.vw_BoletasRRHH b
        JOIN gd.vw_BoletaDetalleRRHH d ON d.IdBoleta = b.IdBoleta
        WHERE (@dni IS NULL OR (b.Dni = @dni AND (b.FechaEnvio IS NOT NULL OR b.EstadoOrigen='FIRMADA')))
          AND (@periodo IS NULL OR b.Periodo = @periodo)
        ORDER BY b.Anio DESC, b.Mes DESC, b.ApellidoPaterno, b.ApellidoMaterno, b.Nombres;`);
    await normalizarDetalles(this.bd, recordset);
    return recordset;
  }

  async anularFirma(id: number, motivo: string, usuario: string): Promise<{ Dni: string; Anio: number; Mes: number } | null> {
    const { recordset } = await (await this.bd.consulta())
      .input('id', sql.Int, id)
      .input('motivo', sql.NVarChar(500), motivo)
      .input('usuario', sql.VarChar(80), usuario)
      .query<{ Dni: string; Anio: number; Mes: number }>(`
        SET XACT_ABORT ON; BEGIN TRANSACTION;
        IF NOT EXISTS (SELECT 1 FROM gd.BoletaLocal b LEFT JOIN gd.BoletaFirma f ON f.IdBoletaRRHH = b.IdBoleta
                       WHERE b.IdBoleta = @id AND (b.EstadoOrigen = 'FIRMADA' OR f.IdBoletaRRHH IS NOT NULL))
        BEGIN COMMIT; RETURN; END;
        INSERT INTO gd.BoletaFirmaAnulada (IdBoleta, Dni, FirmaPlataforma, FirmaOrigen, FechaFirma, Motivo, AnuladaPor)
        SELECT b.IdBoleta, b.Dni, f.FirmaPng, b.FirmaOrigen, COALESCE(f.FechaFirma, b.FechaFirmaOrigen), @motivo, @usuario
        FROM gd.BoletaLocal b LEFT JOIN gd.BoletaFirma f ON f.IdBoletaRRHH = b.IdBoleta WHERE b.IdBoleta = @id;
        DELETE FROM gd.BoletaFirma WHERE IdBoletaRRHH = @id;
        UPDATE gd.BoletaLocal SET EstadoOrigen = 'PENDIENTE', FirmaOrigen = NULL, FechaFirmaOrigen = NULL, FechaEnvio = SYSDATETIME()
        OUTPUT inserted.Dni, inserted.Anio, inserted.Mes
        WHERE IdBoleta = @id;
        COMMIT;`);
    return recordset?.[0] ?? null;
  }

  async enviar(ids: number[]): Promise<{ Dni: string; Anio: number; Mes: number }[]> {
    const consulta = await this.bd.consulta();
    ids.forEach((id, i) => consulta.input(`i${i}`, sql.Int, id));
    // Reenviar actualiza la fecha; las ya firmadas no se tocan.
    const { recordset } = await consulta.query<{ Dni: string; Anio: number; Mes: number }>(`
      UPDATE gd.BoletaLocal SET FechaEnvio = SYSDATETIME()
      OUTPUT inserted.Dni, inserted.Anio, inserted.Mes
      WHERE IdBoleta IN (${ids.map((_, i) => `@i${i}`).join(',')})
        AND EstadoOrigen <> 'FIRMADA'
        AND NOT EXISTS (SELECT 1 FROM gd.BoletaFirma f WHERE f.IdBoletaRRHH = gd.BoletaLocal.IdBoleta);`);
    return recordset;
  }

  async firmas(idBoleta: number): Promise<FirmasBoleta | null> {
    const { recordset } = await (await this.bd.consulta())
      .input('id', sql.Int, idBoleta)
      .query<FirmasBoleta>(`SELECT Dni, FirmaOrigen, FirmaPlataforma FROM gd.vw_BoletaDetalleRRHH WHERE IdBoleta = @id;`);
    return recordset[0] ?? null;
  }

  async guardarFirma(idBoleta: number, dni: string, firmaPng: Buffer): Promise<void> {
    await (await this.bd.consulta())
      .input('id', sql.Int, idBoleta)
      .input('dni', sql.VarChar(15), dni)
      .input('firma', sql.VarBinary(sql.MAX), firmaPng)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM gd.BoletaFirma WHERE IdBoletaRRHH = @id)
          INSERT INTO gd.BoletaFirma (IdBoletaRRHH, Dni, FirmaPng) VALUES (@id, @dni, @firma);`);
  }
}
