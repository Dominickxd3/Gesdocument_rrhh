import type { Rol } from '@/compartido/sesion/tipos';


/** Tipos heredados del prototipo. La aplicación real no incorpora cuentas ni contraseñas de prueba. */
export interface UsuarioPrueba {
  id: string;
  /** Nombre de usuario para iniciar sesión (también se acepta el correo). */
  usuario: string;
  nombre: string;
  correo: string;
  cargo: string;
  rol: Rol;
  /** Solo para trabajadores: vincula la cuenta con su ficha. */
  dni?: string;
  /** Solo para Seguridad: la sede donde controla las salidas. */
  sede?: string;
  clave: string;
}

/** El acceso real no admite credenciales de demostración incrustadas en el código. */
export const usuariosPrueba: UsuarioPrueba[] = [];
