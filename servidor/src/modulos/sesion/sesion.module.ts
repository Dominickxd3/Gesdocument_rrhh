import { APP_GUARD } from '@nestjs/core';
import { GuardiaSesion } from './seguridad/acceso';
import { Module } from '@nestjs/common';
import { ControladorSesion } from './presentacion/sesion.controller';
import { ServicioSesion } from './aplicacion/sesion.service';
import { ServicioTokenSesion } from './aplicacion/token-sesion';
import { RepositorioSesionSql } from './infraestructura/repositorio-sesion.sql';
import { REPOSITORIO_SESION } from './dominio/sesion';

/** Inicio de sesión con el usuario del ERP y rol de la plataforma (gd.Usuario). */
@Module({
  controllers: [ControladorSesion],
  providers: [{ provide: APP_GUARD, useClass: GuardiaSesion }, ServicioSesion, ServicioTokenSesion, { provide: REPOSITORIO_SESION, useClass: RepositorioSesionSql }],
  exports: [ServicioTokenSesion],
})
export class ModuloSesion {}
