import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { ModuloAplicacion } from './aplicacion.module';

/** Arranque del servidor. La conexión a la base se toma de servidor/.env (se lee solo al iniciar). */
async function iniciar() {
  const aplicacion = await NestFactory.create(ModuloAplicacion);
  aplicacion.setGlobalPrefix('api');
  aplicacion.enableCors({ origin: ['http://localhost:5173', 'http://localhost:5174'] });

  const puerto = aplicacion.get(ConfigService).get<number>('PUERTO', 3000);
  // Solo en este equipo: la API todavía no tiene inicio de sesión real y entrega datos de los trabajadores.
  // La aplicación la usa a través del proxy de Vite (/api). Para publicarla en la red primero hay que proteger las rutas.
  await aplicacion.listen(puerto, '127.0.0.1');
}

void iniciar();
