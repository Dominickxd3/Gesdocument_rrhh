import { Module } from '@nestjs/common';
import { ControladorTrabajadores } from './presentacion/trabajadores.controller';
import { ServicioTrabajadores } from './aplicacion/trabajadores.service';

/** Trabajadores activos del ERP (vía GesdocumentRRHH) y su sincronización. */
@Module({
  controllers: [ControladorTrabajadores],
  providers: [ServicioTrabajadores],
})
export class ModuloTrabajadores {}
