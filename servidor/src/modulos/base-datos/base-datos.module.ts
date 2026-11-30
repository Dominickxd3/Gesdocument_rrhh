import { Global, Module } from '@nestjs/common';
import { ServicioBaseDatos } from './base-datos.service';

/** Conexión compartida a GesdocumentRRHH para todos los módulos. */
@Global()
@Module({
  providers: [ServicioBaseDatos],
  exports: [ServicioBaseDatos],
})
export class ModuloBaseDatos {}
