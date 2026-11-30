import { crearAlmacen } from '@/compartido/almacen/crearAlmacen';
import { escucharActualizaciones } from '@/compartido/api/tiempoReal';
import { AVISO_SESION } from '@/compartido/sesion/eventosSesion';
import { RepositorioBoletasPrueba } from '../infraestructura/RepositorioBoletasPrueba';
import { RepositorioBoletasHttp } from '../infraestructura/RepositorioBoletasHttp';
import { RepositorioBoletasConRespaldo } from '../infraestructura/RepositorioBoletasConRespaldo';

/**
 * Punto de composición del módulo: aquí se elige la implementación del repositorio.
 * Boletas reales del servidor (sistema de boletas actual + firmas en GesdocumentRRHH) y,
 * si el servidor no responde, las de prueba en memoria. La configuración se guarda en este navegador.
 */
const prueba = new RepositorioBoletasPrueba();
export const repositorioBoletas = new RepositorioBoletasConRespaldo(new RepositorioBoletasHttp(prueba), prueba);

export { origenBoletas } from '../infraestructura/RepositorioBoletasConRespaldo';

if(typeof window!=='undefined')window.addEventListener(AVISO_SESION,()=>repositorioBoletas.reintentar());

export const cambiosBoletas=crearAlmacen(()=>0);
export const useVersionBoletas=()=>cambiosBoletas.usar();
escucharActualizaciones('boletas',()=>cambiosBoletas.escribir(n=>n+1));
