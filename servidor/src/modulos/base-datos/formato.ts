import { BadRequestException } from '@nestjs/common';

/**
 * Conversión de valores de SQL Server para la API.
 * La base guarda hora de Perú; `mssql` la entrega como si fuera UTC, por eso se toma tal cual (sin zona).
 */
export const fecha = (valor: Date | null | undefined) => (valor ? valor.toISOString().slice(0, 10) : '');
export const fechaHora = (valor: Date | null | undefined) => (valor ? valor.toISOString().slice(0, 19) : '');
/** Columna TIME → "HH:mm". */
export const hora = (valor: Date | null | undefined) => (valor ? valor.toISOString().slice(11, 16) : '');

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DOCUMENTO = /^[0-9A-Za-z]{6,15}$/;

export function validarFecha(valor: unknown, campo: string): string | null {
  if (valor === undefined || valor === null || valor === '') return null;
  if (typeof valor !== 'string' || !FECHA.test(valor)) throw new BadRequestException(`${campo} no válida (AAAA-MM-DD).`);
  return valor;
}

export function validarHora(valor: unknown): string {
  if (typeof valor !== 'string' || !HORA.test(valor)) throw new BadRequestException('Hora no válida (HH:mm).');
  return valor;
}

export function validarDocumento(valor: unknown): string {
  if (typeof valor !== 'string' || !DOCUMENTO.test(valor)) throw new BadRequestException('Documento no válido.');
  return valor;
}

/** Texto libre opcional, recortado y con largo máximo. */
export function textoOpcional(valor: unknown, maximo: number): string | null {
  if (typeof valor !== 'string') return null;
  const limpio = valor.trim();
  return limpio ? limpio.slice(0, maximo) : null;
}

const PREFIJO_PNG = 'data:image/png;base64,';
const MAXIMO_FIRMA_BYTES = 400_000;

/** Firma dibujada que llega como data URL PNG → bytes para VARBINARY. */
export function firmaDesdeDataUrl(valor: unknown): Buffer {
  if (typeof valor !== 'string' || !valor.startsWith(PREFIJO_PNG)) throw new BadRequestException('La firma debe ser una imagen PNG.');
  const bytes = Buffer.from(valor.slice(PREFIJO_PNG.length), 'base64');
  if (bytes.length < 100) throw new BadRequestException('La firma está vacía.');
  if (bytes.length > MAXIMO_FIRMA_BYTES) throw new BadRequestException('La firma es demasiado grande.');
  return bytes;
}

/** Bytes de VARBINARY o texto base64 del sistema anterior → data URL PNG. */
export function firmaADataUrl(valor: Buffer | string | null | undefined): string {
  if (!valor) return '';
  if (Buffer.isBuffer(valor)) return PREFIJO_PNG + valor.toString('base64');
  const texto = valor.trim();
  if (!texto) return '';
  return texto.startsWith('data:') ? texto : PREFIJO_PNG + texto;
}
