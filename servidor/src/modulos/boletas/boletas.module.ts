import { Module } from '@nestjs/common';
import { ControladorBoletas } from './presentacion/boletas.controller';
import { ServicioBoletas } from './aplicacion/boletas.service';
import { RepositorioBoletasSql } from './infraestructura/repositorio-boletas.sql';
import { REPOSITORIO_BOLETAS } from './dominio/boleta';

/** Boletas de pago reales (lectura del sistema actual + firma en GesdocumentRRHH). */
@Module({
  controllers: [ControladorBoletas],
  providers: [ServicioBoletas, { provide: REPOSITORIO_BOLETAS, useClass: RepositorioBoletasSql }],
})
export class ModuloBoletas {}
