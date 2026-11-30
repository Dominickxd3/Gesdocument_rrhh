import { json } from 'express';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { ModuloAplicacion } from './aplicacion.module';

/**
 * Arranque del servidor. La conexión a la base se toma de servidor/.env (se lee solo al iniciar):
 * si se cambia el .env, hay que reiniciar el backend (por ejemplo, al configurar GOOGLE_CLIENT_ID o INGRESO_SOLO_GOOGLE).
 */
async function iniciar() {
  const aplicacion = await NestFactory.create(ModuloAplicacion,{bodyParser:false});
  aplicacion.use(json({limit:'22mb'}));
  aplicacion.setGlobalPrefix('api');
  aplicacion.use((_req: unknown,res: {setHeader:(nombre:string,valor:string)=>void},next:()=>void)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');next();
  });
  aplicacion.enableCors({ origin: ['http://localhost:5173', 'http://localhost:5174'] });

  const puerto = aplicacion.get(ConfigService).get<number>('PUERTO', 3000);
  // La API usa autenticación y permisos en el servidor; sigue escuchando únicamente en este equipo.
  // La aplicación accede mediante el proxy de Vite (/api).
  await aplicacion.listen(puerto, '127.0.0.1');
}

void iniciar();
