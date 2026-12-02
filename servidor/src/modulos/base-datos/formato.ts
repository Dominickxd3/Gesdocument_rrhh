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

/**
 * Caracteres invisibles que llegan al copiar y pegar (de control, de ancho cero, marcas de dirección, BOM).
 * No se ven en pantalla, pero rompen búsquedas, comparaciones y nombres de archivo.
 */
const INVISIBLES = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

/** Quita invisibles, unifica tildes (NFC), cambia tabulaciones y espacios raros por espacios y recorta. */
export function limpiarTexto(valor: string, multilinea = true): string {
  let t = valor.normalize('NFC').replace(/\r\n?/g, '\n').replace(INVISIBLES, '').replace(/[\t  -   　]/g, ' ');
  t = multilinea ? t.replace(/ {2,}/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n') : t.replace(/\s+/g, ' ');
  return t.trim();
}

/** Texto libre limpio. Si pasa del máximo se avisa (antes se cortaba sin decir nada). Lo que no es texto vale ''. */
export function textoLimitado(valor: unknown, maximo: number, etiqueta = 'El texto', multilinea = true): string {
  if (typeof valor !== 'string') return '';
  const limpio = limpiarTexto(valor, multilinea);
  if (limpio.length > maximo) {
    throw new BadRequestException(`${etiqueta} admite hasta ${maximo} caracteres (tiene ${limpio.length}). Acórtalo e inténtalo de nuevo.`);
  }
  return limpio;
}

/** Texto libre opcional, limpio y con largo máximo. */
export function textoOpcional(valor: unknown, maximo: number, etiqueta?: string): string | null {
  return textoLimitado(valor, maximo, etiqueta) || null;
}

/** Nombres de personas y de lugares (provincia, distrito): letras, espacios, apóstrofo, punto y guion. */
export const SOLO_LETRAS = /^[\p{L}\p{M}][\p{L}\p{M} '’.-]*$/u;
/** Domicilio: letras, números y los signos de una dirección (N°, Mz., Lt., Dpto. 301-B, Av. «Los Pinos»…). Sin @, <, >, {, }, $, %… */
export const DOMICILIO = /^[\p{L}\p{M}0-9 .,;:#°º'’"()/&-]+$/u;
/** Sede o cargo: letras, números, espacios y . , ( ) / -. */
export const TEXTO_SIMPLE = /^[\p{L}\p{M}0-9 .,()/'’-]+$/u;

/** Comprueba un texto ya limpio contra una regla de caracteres. */
export function validarCaracteres(valor: string, regla: RegExp, mensaje: string): string {
  if (valor && !regla.test(valor)) throw new BadRequestException(mensaje);
  return valor;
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

/** Para datos que no escribe la persona (nombres de archivo, copias del ERP): se limpian y se cortan sin avisar. */
export const recortarTexto = (valor: unknown, maximo: number) => (typeof valor === 'string' ? limpiarTexto(valor, false).slice(0, maximo) : '');
