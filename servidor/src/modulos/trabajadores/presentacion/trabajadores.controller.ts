import { BadRequestException, Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { CambiosContacto, ServicioTrabajadores, Sincronizacion, TrabajadorApi } from '../aplicacion/trabajadores.service';

const DNI_VALIDO = /^[0-9A-Za-z]{6,15}$/;

/**
 * Trabajadores reales (copia del ERP en GesdocumentRRHH).
 * Pendiente: cuando exista el inicio de sesión real, limitar por rol (RR. HH. ve todos; el trabajador solo su ficha)
 * y registrar el usuario autenticado en lugar de "plataforma".
 */
@Controller('trabajadores')
export class ControladorTrabajadores {
  constructor(private readonly trabajadores: ServicioTrabajadores) {}

  @Get()
  listar(): Promise<TrabajadorApi[]> {
    return this.trabajadores.listarActivos();
  }

  @Get('sincronizacion')
  ultimaSincronizacion(): Promise<Sincronizacion | null> {
    return this.trabajadores.ultimaSincronizacion();
  }

  @Post('sincronizar')
  @HttpCode(200)
  sincronizar(): Promise<Sincronizacion> {
    return this.trabajadores.sincronizar();
  }

  @Patch(':dni/contacto')
  @HttpCode(204)
  async actualizarContacto(@Param('dni') dni: string, @Body() cuerpo: CambiosContacto): Promise<void> {
    if (!DNI_VALIDO.test(dni)) throw new BadRequestException('Documento no válido.');
    await this.trabajadores.actualizarContacto(dni, { correo: cuerpo?.correo, telefono: cuerpo?.telefono, jefeDni: cuerpo?.jefeDni }, 'plataforma');
  }
}
