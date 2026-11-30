import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ModuloSalud } from './modulos/salud/salud.module';
import { ModuloBaseDatos } from './modulos/base-datos/base-datos.module';
import { ModuloTrabajadores } from './modulos/trabajadores/trabajadores.module';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), ModuloBaseDatos, ModuloSalud, ModuloTrabajadores],
})
export class ModuloAplicacion {}
