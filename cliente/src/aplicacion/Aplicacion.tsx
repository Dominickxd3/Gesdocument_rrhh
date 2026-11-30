import { RouterProvider } from 'react-router-dom';
import { ProveedorSesion } from '@/compartido/sesion/ContextoSesion';
import { ServicioAutenticacionHttp } from '@/modulos/autenticacion/infraestructura/ServicioAutenticacionHttp';
import { ContenedorAvisos } from '@/compartido/notificaciones/notificaciones';
import { VigilanteInactividad } from '@/compartido/sesion/VigilanteInactividad';
import { enrutador } from './enrutador';
// Registra los contadores de pendientes del menú.
import './pendientes';

/** Punto de composición: aquí se elige qué implementación de autenticación se usa. */
// Usuario real del ERP a través del servidor, sin cuentas de prueba como respaldo.
const servicioAutenticacion = new ServicioAutenticacionHttp();

export function Aplicacion() {
  return (
    <ProveedorSesion servicio={servicioAutenticacion}>
      <RouterProvider router={enrutador} />
      {/* Aviso único de la aplicación: confirma cada acción sin bloquear la pantalla. */}
      <ContenedorAvisos />
      {/* Cierra la sesión tras un tiempo sin usar la plataforma (avisa un minuto antes). */}
      <VigilanteInactividad />
    </ProveedorSesion>
  );
}
