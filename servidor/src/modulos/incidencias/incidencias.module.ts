import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { ServicioBaseDatos } from '../base-datos/base-datos.service';
import { UsuarioActual } from '../sesion/seguridad/acceso';
import type { UsuarioSesionApi } from '../sesion/dominio/sesion';
import { RepositorioRegistrosSql } from '../registros/registros';
import { REPOSITORIO_INCIDENCIAS, ServicioIncidencias } from './incidencias.service';

/** Incidencias y memorándums: RR. HH. ve todas; el trabajador, sus memorándums emitidos. */
@Controller('incidencias')
export class ControladorIncidencias {
  constructor(private readonly incidencias: ServicioIncidencias) {}

  @Get()
  listar(@UsuarioActual() u: UsuarioSesionApi) {
    return this.incidencias.listar(u);
  }

  @Post()
  crear(@Body() c: Record<string, unknown>, @UsuarioActual() u: UsuarioSesionApi) {
    return this.incidencias.crear(c, u);
  }

  /** { accion: actuacion | cerrar | emitir | firmar, revision, ... } */
  @Patch(':numero')
  @HttpCode(200)
  cambiar(@Param('numero', ParseIntPipe) numero: number, @Body() c: Record<string, unknown>, @UsuarioActual() u: UsuarioSesionApi) {
    return this.incidencias.cambiar(numero, c, u);
  }
}

@Module({
  controllers: [ControladorIncidencias],
  providers: [
    ServicioIncidencias,
    {
      provide: REPOSITORIO_INCIDENCIAS,
      inject: [ServicioBaseDatos],
      useFactory: (bd: ServicioBaseDatos) => new RepositorioRegistrosSql(bd, 'gd.IncidenciaPlataforma', '21_registros_plataforma.sql'),
    },
  ],
})
export class ModuloIncidencias {}
