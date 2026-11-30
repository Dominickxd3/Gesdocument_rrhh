import { ModuloArchivosRed } from './modulos/archivos-red/archivos-red.module';
import { ModuloTiempoReal } from './modulos/tiempo-real/tiempo-real.module';
import { ModuloPersonales } from './modulos/personales/personales.module';
import { ModuloDocumentos } from './modulos/documentos/documentos.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ModuloSalud } from './modulos/salud/salud.module';
import { ModuloBaseDatos } from './modulos/base-datos/base-datos.module';
import { ModuloTrabajadores } from './modulos/trabajadores/trabajadores.module';
import { ModuloPapeletas } from './modulos/papeletas/papeletas.module';
import { ModuloBoletas } from './modulos/boletas/boletas.module';
import { ModuloSesion } from './modulos/sesion/sesion.module';
import { ModuloDescansos } from './modulos/descansos/descansos.module';
import { ModuloIncidencias } from './modulos/incidencias/incidencias.module';

@Module({
  imports: [ModuloArchivosRed, ModuloTiempoReal, ModuloPersonales, ConfigModule.forRoot({ isGlobal: true }), ModuloBaseDatos, ModuloSalud, ModuloTrabajadores, ModuloPapeletas, ModuloBoletas, ModuloSesion, ModuloDocumentos, ModuloDescansos, ModuloIncidencias],
})
export class ModuloAplicacion {}
