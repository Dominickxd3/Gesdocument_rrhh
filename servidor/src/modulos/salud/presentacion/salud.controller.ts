import { Publico } from '../../sesion/seguridad/acceso';
import { Controller, Get } from '@nestjs/common';
import { EstadoSalud, ServicioSalud } from '../aplicacion/salud.service';

@Controller('salud')
export class ControladorSalud {
  constructor(private readonly servicioSalud: ServicioSalud) {}

  @Publico()
  @Get()
  obtenerEstado(): EstadoSalud {
    return this.servicioSalud.obtenerEstado();
  }
}
