import { Module } from '@nestjs/common';
import { ControladorPapeletas } from './presentacion/papeletas.controller';
import { ServicioPapeletas } from './aplicacion/papeletas.service';
import { RepositorioPapeletasSql } from './infraestructura/repositorio-papeletas.sql';
import { REPOSITORIO_PAPELETAS } from './dominio/papeleta';

/** Papeletas de permiso reales (lectura del sistema actual + decisiones y firmas en GesdocumentRRHH). */
@Module({
  controllers: [ControladorPapeletas],
  providers: [ServicioPapeletas, { provide: REPOSITORIO_PAPELETAS, useClass: RepositorioPapeletasSql }],
})
export class ModuloPapeletas {}
