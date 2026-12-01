import * as sql from 'mssql';
import type { ServicioBaseDatos } from '../../base-datos/base-datos.service';

export function movimientoPlanilla(cantidad: unknown, unidad: unknown): string {
  const valor = Number(cantidad);
  const texto = String(unidad ?? '').trim();
  return Number.isFinite(valor) && valor > 0 && texto ? `${valor} ${texto}` : '';
}

export function normalizarDetalle(json: string | null, lineas: Record<string, any>[]): string | null {
  if (!json) return json;
  const d = JSON.parse(json);
  if (typeof d.fCese === 'string' && (/^2099-12-31(?:T|$)/.test(d.fCese) || d.fCese === '31/12/2099')) d.fCese = '';
  const grupos: Record<string, string> = { ingresos: '01', descuentos: '02', aportesTrabajador: '03', aportes: '04' };
  for (const [grupo, seccion] of Object.entries(grupos)) {
    for (const c of d[grupo] ?? []) {
      const candidatos = lineas.filter(l => String(l.Seccion).startsWith(seccion) &&
        String(l.Concepto).trim().toUpperCase() === String(c.concepto).trim().toUpperCase());
      if (candidatos.length === 1) c.movim = movimientoPlanilla(candidatos[0].Horas, candidatos[0].DetalleHoras);
      // Un codigo de concepto no es una cantidad. Conservar movimientos antiguos que ya tienen unidad.
      else if (/^\d+$/.test(String(c.movim ?? '').trim())) c.movim = '';
    }
  }
  return JSON.stringify(d);
}

/** Normaliza la presentacion sin modificar firmas, importes ni el JSON historico guardado. */
export async function normalizarDetalles(bd: ServicioBaseDatos, filas: { IdBoleta: number; DetalleJson: string | null }[]) {
  for (let inicio = 0; inicio < filas.length; inicio += 500) {
    const lote = filas.slice(inicio, inicio + 500);
    const request = await bd.consulta();
    lote.forEach((b, i) => request.input(`id${i}`, sql.Int, b.IdBoleta));
    const { recordset } = await request.query(`
      SELECT b.IdBoleta,d.Seccion,d.Concepto,d.Horas,d.DetalleHoras
      FROM gd.BoletaLocal b
      JOIN gd.PlanillaPeriodo p ON p.IdRemuneracion=1 AND
        (p.IdPeriodoERP=b.IdPeriodoERP OR (b.IdPeriodoERP IS NULL AND p.AnoMes=b.Periodo AND
          (SELECT COUNT(*) FROM gd.PlanillaPeriodo x WHERE x.AnoMes=b.Periodo AND x.IdRemuneracion=1)=1))
      JOIN gd.PlanillaDetalle d ON d.IdPeriodoERP=p.IdPeriodoERP AND d.Dni=b.Dni
      WHERE b.IdBoleta IN (${lote.map((_, i) => `@id${i}`).join(',')});`);
    for (const b of lote) b.DetalleJson = normalizarDetalle(b.DetalleJson, recordset.filter(d => d.IdBoleta === b.IdBoleta));
  }
}
