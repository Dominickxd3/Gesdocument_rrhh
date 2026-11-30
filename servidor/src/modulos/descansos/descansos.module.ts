import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { ServicioBaseDatos } from '../base-datos/base-datos.service';
import { UsuarioActual } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
import { RepositorioRegistrosSql } from '../registros/registros';
import { REPOSITORIO_DESCANSOS, ServicioDescansos } from './descansos.service';

/** Descansos médicos: RR. HH. ve todos; el trabajador, los suyos (sin diagnóstico). */
@Controller('descansos')
export class ControladorDescansos {
  constructor(private readonly descansos: ServicioDescansos) {}

  @Get()
  listar(@UsuarioActual() u: UsuarioSesionApi) {
    return this.descansos.listar(u);
  }

  /** Aviso de ausencia. */
  @Post()
  crear(@Body() c: Record<string, unknown>, @UsuarioActual() u: UsuarioSesionApi) {
    return this.descansos.crear(c, u);
  }

  /** { accion: sustentos | verificar | observar | aprobar | rechazar, revision, ... } */
  @Patch(':numero')
  @HttpCode(200)
  cambiar(@Param('numero', ParseIntPipe) numero: number, @Body() c: Record<string, unknown>, @UsuarioActual() u: UsuarioSesionApi) {
    return this.descansos.cambiar(numero, c, u);
  }
}

@Module({
  controllers: [ControladorDescansos],
  providers: [
    ServicioDescansos,
    {
      provide: REPOSITORIO_DESCANSOS,
      inject: [ServicioBaseDatos],
      useFactory: (bd: ServicioBaseDatos) => new RepositorioRegistrosSql(bd, 'gd.DescansoMedicoPlataforma', '21_registros_plataforma.sql'),
    },
  ],
})
export class ModuloDescansos {}
