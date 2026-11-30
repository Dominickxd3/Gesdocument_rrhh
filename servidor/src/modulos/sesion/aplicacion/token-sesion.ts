import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { RolPlataforma } from '../dominio/sesion';

/** Lo que va firmado dentro del token. */
export interface DatosToken {
  usuario: string;
  rol: RolPlataforma;
  dni?: string;
  /** Vence (milisegundos desde 1970). */
  vence: number;
}

const DURACION_MS = 12 * 60 * 60 * 1000; // una jornada

const base64url = (texto: Buffer | string) => Buffer.from(texto).toString('base64url');

/**
 * Token de sesión firmado (HMAC-SHA256) con SESION_SECRETO de servidor/.env.
 * SESION_SECRETO debe ser persistente en servidor/.env para conservar las sesiones al reiniciar.
 * Sin configuración, el respaldo aleatorio sirve solo durante ese proceso.
 */
@Injectable()
export class ServicioTokenSesion {
  private readonly secreto: Buffer;

  constructor(config: ConfigService) {
    const configurado = config.get<string>('SESION_SECRETO');
    if (!configurado) new Logger('Sesion').warn('Falta SESION_SECRETO en servidor/.env: las sesiones se pierden al reiniciar.');
    this.secreto = configurado ? Buffer.from(configurado) : randomBytes(32);
  }

  emitir(datos: Omit<DatosToken, 'vence'>): string {
    const cuerpo = base64url(JSON.stringify({ ...datos, vence: Date.now() + DURACION_MS }));
    return `${cuerpo}.${this.firmar(cuerpo)}`;
  }

  /** Datos del token si es válido y no venció; si no, error 401. */
  verificar(token: string | undefined): DatosToken {
    const [cuerpo, firma] = (token ?? '').split('.');
    const esperada = cuerpo ? this.firmar(cuerpo) : '';
    if (!cuerpo || !firma || firma.length !== esperada.length || !timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) {
      throw new UnauthorizedException('Tu sesión no es válida. Vuelve a iniciar sesión.');
    }
    const datos = JSON.parse(Buffer.from(cuerpo, 'base64url').toString()) as DatosToken;
    if (datos.vence < Date.now()) throw new UnauthorizedException('Tu sesión venció. Vuelve a iniciar sesión.');
    return datos;
  }

  private firmar(cuerpo: string): string {
    return createHmac('sha256', this.secreto).update(cuerpo).digest('base64url');
  }
}
