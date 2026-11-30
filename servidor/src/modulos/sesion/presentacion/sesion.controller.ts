import { Publico } from '../seguridad/acceso';
import { Body, Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import { ServicioSesion } from '../aplicacion/sesion.service';
import type { RespuestaInicioSesion, UsuarioSesionApi } from '../dominio/sesion';

/** Inicio de sesión con el usuario del ERP. */
@Controller('sesion')
export class ControladorSesion {
  constructor(private readonly sesion: ServicioSesion) {}

  /** { usuario, clave } → { token, usuario }. La contraseña no se guarda ni se registra. */
  @Publico()
  @Post('iniciar')
  @HttpCode(200)
  iniciar(@Body() cuerpo: { usuario?: unknown; clave?: unknown }): Promise<RespuestaInicioSesion> {
    return this.sesion.iniciar(cuerpo?.usuario, cuerpo?.clave);
  }

  /** { credencial: token de identidad de Google } → { token, usuario }. */
  @Publico()
  @Post('google')
  @HttpCode(200)
  google(@Body() cuerpo: { credencial?: unknown }): Promise<RespuestaInicioSesion> {
    return this.sesion.iniciarConGoogle(cuerpo?.credencial);
  }

  /** Datos vigentes del usuario (cabecera Authorization: Bearer <token>). */
  @Get('actual')
  actual(@Headers('authorization') autorizacion?: string): Promise<UsuarioSesionApi> {
    return this.sesion.actual(autorizacion?.replace(/^Bearer\s+/i, ''));
  }
}
