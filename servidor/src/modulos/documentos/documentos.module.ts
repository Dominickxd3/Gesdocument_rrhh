import { Module } from '@nestjs/common';
import { ServicioDocumentos } from './documentos.service';
import { ControladorDocumentos } from './documentos.controller';
@Module({controllers:[ControladorDocumentos],providers:[ServicioDocumentos]})
export class ModuloDocumentos {}
