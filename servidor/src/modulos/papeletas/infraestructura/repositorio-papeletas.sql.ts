import { Injectable } from '@nestjs/common';
import * as sql from 'mssql';
import { ServicioBaseDatos } from '../../base-datos/base-datos.service';
import type { DecisionPapeleta, NuevaPapeleta, FilaPapeleta, FiltroPapeletas, RepositorioPapeletas } from '../dominio/papeleta';

const COLUMNAS = `
  v.IdPP, (SELECT t.Sede FROM gd.Trabajador t WHERE t.Dni=v.Dni) AS Sede,
  (SELECT j.ApellidoPaterno + ISNULL(N' ' + j.ApellidoMaterno, N'') + N', ' + j.Nombres
     FROM gd.Trabajador t JOIN gd.Trabajador j ON j.Dni = t.JefeDni WHERE t.Dni = v.Dni) AS JefeAsignado, v.SoloConsulta, v.Numero, v.FechaEmision, v.FechaPermiso, v.Dni, v.Trabajador, v.Cargo, v.Area, v.Motivo, v.Considerar,
  v.TipoPermiso, v.HoraSalida, v.HoraRetorno, v.Tiempo, v.Observaciones, v.VacacionesDesde, v.VacacionesHasta,
  v.EstadoOrigen, v.ActivoOrigen, v.AprobadoPorJefe, v.FechaAprobacionJefe, v.AprobadoPorRRHH, v.FechaAprobacionRRHH,
  v.RazonRechazoOrigen, v.EstadoPlataforma, v.ResueltoPor, v.FechaResolucion, v.RazonRechazoPlataforma,
  g.FirmaColaboradorPng, v.FechaFirmaColaborador, v.SalidaHora, v.SalidaRegistradaPor, v.SalidaNota, v.SalidaFechaRegistro`;

/** Columnas que agrega el script 08 (nombres de quien registró y de quien aprobó). */
const COLUMNAS_FIRMANTES = `, v.CreadoPor, v.AprobadoPorRRHHNombre`;

const DESDE = `
  FROM gd.vw_PapeletasPermiso v
  LEFT JOIN gd.PapeletaGestion g ON g.IdPP = v.IdPP`;

/**
 * Papeletas en SQL Server. Lee la vista gd.vw_PapeletasPermiso (sistema actual, solo lectura)
 * y escribe únicamente en gd.PapeletaGestion (GesdocumentRRHH).
 */
@Injectable()
export class RepositorioPapeletasSql implements RepositorioPapeletas {
  /** ¿La vista ya tiene las columnas del script 08? Se consulta una vez; sin ellas se sigue funcionando. */
  private conFirmantes: Promise<boolean> | null = null;

  constructor(private readonly bd: ServicioBaseDatos) {}

  private async columnas(): Promise<string> {
    this.conFirmantes ??= (async () => {
      const { recordset } = await (await this.bd.consulta()).query<{ existe: number | null }>(
        `SELECT COL_LENGTH('gd.vw_PapeletasPermiso', 'CreadoPor') AS existe;`,
      );
      const existe = recordset[0]?.existe != null;
      // Si aún no existen (falta ejecutar el script 08) se vuelve a revisar en la siguiente consulta.
      if (!existe) this.conFirmantes = null;
      return existe;
    })().catch(() => {
      this.conFirmantes = null; // se vuelve a revisar en la siguiente consulta
      return false;
    });
    return COLUMNAS + ((await this.conFirmantes) ? COLUMNAS_FIRMANTES : '');
  }

  async crear(d: NuevaPapeleta): Promise<number> {
    const {recordset}=await (await this.bd.consulta())
      .input('dni',sql.VarChar(15),d.dni).input('fecha',sql.Date,d.fecha)
      .input('salida',sql.VarChar(5),d.salida).input('retorno',sql.VarChar(5),d.retorno)
      .input('motivo',sql.NVarChar(120),d.motivo).input('observaciones',sql.NVarChar(300),d.observaciones)
      .input('consideracion',sql.NVarChar(100),d.consideracion).input('usuario',sql.NVarChar(100),d.usuario)
      .query<{IdPP:number}>(`
        DECLARE @id int=NEXT VALUE FOR gd.SeqPapeleta;
        INSERT INTO gd.PapeletaLocal(IdPP,Numero,FechaEmision,FechaPermiso,Dni,Trabajador,Cargo,Area,Motivo,Considerar,TipoPermiso,
          HoraSalida,HoraRetorno,Tiempo,Observaciones,EstadoOrigen,ActivoOrigen,CreadoPor,CreadoPorOrigen,SoloConsulta)
        SELECT @id,NEXT VALUE FOR gd.SeqNumeroPapeleta,SYSDATETIME(),@fecha,Dni,NombreCompleto,Cargo,Area,@motivo,@consideracion,@consideracion,
          CAST(@salida AS time),CAST(@retorno AS time),
          CASE WHEN @retorno IS NULL THEN NULL ELSE CAST(DATEADD(minute,DATEDIFF(minute,CAST(@salida AS time),CAST(@retorno AS time)),0) AS time) END,
          @observaciones,'PENDIENTE','1',@usuario,'plataforma',0
        FROM gd.vw_TrabajadoresActivos WHERE Dni=@dni;
        IF @@ROWCOUNT=0 THROW 51002,'Trabajador activo no encontrado',1;
        SELECT @id AS IdPP;`);
    return recordset[0].IdPP;
  }

  async listar({ dni, desde, hasta }: FiltroPapeletas): Promise<FilaPapeleta[]> {
    const { recordset } = await (await this.bd.consulta())
      .input('dni', sql.VarChar(15), dni)
      .input('desde', sql.Date, desde)
      .input('hasta', sql.Date, hasta)
      .query<FilaPapeleta>(`
        SELECT ${await this.columnas()} ${DESDE}
        WHERE (@dni IS NULL OR v.Dni = @dni)
          AND (@desde IS NULL OR v.FechaPermiso >= @desde)
          AND (@hasta IS NULL OR v.FechaPermiso <= @hasta)
        ORDER BY v.FechaPermiso DESC, v.Numero DESC;`);
    return recordset;
  }

  async obtener(idPP: number): Promise<FilaPapeleta | null> {
    const { recordset } = await (await this.bd.consulta())
      .input('id', sql.Int, idPP)
      .query<FilaPapeleta>(`SELECT ${await this.columnas()} ${DESDE} WHERE v.IdPP = @id;`);
    return recordset[0] ?? null;
  }

  async guardarDecision(idPP: number, dni: string, decision: DecisionPapeleta, usuario: string, razon: string | null): Promise<void> {
    await (await this.bd.consulta())
      .input('id', sql.Int, idPP)
      .input('dni', sql.VarChar(15), dni)
      .input('estado', sql.VarChar(20), decision)
      .input('usuario', sql.NVarChar(100), usuario)
      .input('razon', sql.NVarChar(500), razon)
      .query(`
        IF EXISTS (SELECT 1 FROM gd.PapeletaGestion WHERE IdPP = @id)
          UPDATE gd.PapeletaGestion
          SET Estado = @estado, ResueltoPor = @usuario, FechaResolucion = SYSDATETIME(),
              RazonRechazo = @razon, FechaModificacion = SYSDATETIME()
          WHERE IdPP = @id;
        ELSE
          INSERT INTO gd.PapeletaGestion (IdPP, Dni, Estado, ResueltoPor, FechaResolucion, RazonRechazo)
          VALUES (@id, @dni, @estado, @usuario, SYSDATETIME(), @razon);`);
  }

  async guardarFirma(idPP: number, dni: string, firmaPng: Buffer): Promise<void> {
    await (await this.bd.consulta())
      .input('id', sql.Int, idPP)
      .input('dni', sql.VarChar(15), dni)
      .input('firma', sql.VarBinary(sql.MAX), firmaPng)
      .query(`
        IF EXISTS (SELECT 1 FROM gd.PapeletaGestion WHERE IdPP = @id)
          UPDATE gd.PapeletaGestion
          SET FirmaColaboradorPng = @firma, FechaFirmaColaborador = SYSDATETIME(), FechaModificacion = SYSDATETIME()
          WHERE IdPP = @id;
        ELSE
          INSERT INTO gd.PapeletaGestion (IdPP, Dni, FirmaColaboradorPng, FechaFirmaColaborador)
          VALUES (@id, @dni, @firma, SYSDATETIME());`);
  }

  async guardarSalida(idPP: number, dni: string, hora: string, usuario: string, nota: string | null): Promise<void> {
    await (await this.bd.consulta())
      .input('id', sql.Int, idPP)
      .input('dni', sql.VarChar(15), dni)
      .input('hora', sql.VarChar(5), hora)
      .input('usuario', sql.NVarChar(100), usuario)
      .input('nota', sql.NVarChar(200), nota)
      .query(`
        IF EXISTS (SELECT 1 FROM gd.PapeletaGestion WHERE IdPP = @id)
          UPDATE gd.PapeletaGestion
          SET SalidaHora = CAST(@hora AS time(0)), SalidaRegistradaPor = @usuario, SalidaNota = @nota,
              SalidaFechaRegistro = SYSDATETIME(), FechaModificacion = SYSDATETIME()
          WHERE IdPP = @id;
        ELSE
          INSERT INTO gd.PapeletaGestion (IdPP, Dni, SalidaHora, SalidaRegistradaPor, SalidaNota, SalidaFechaRegistro)
          VALUES (@id, @dni, CAST(@hora AS time(0)), @usuario, @nota, SYSDATETIME());`);
  }
}
