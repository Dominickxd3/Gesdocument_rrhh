import { pedir } from '@/compartido/api/pedir';
import { ErrorCredenciales, type Credenciales, type ServicioAutenticacion, type UsuarioSesion } from '@/compartido/sesion/tipos';

interface RespuestaInicioSesion { token: string; usuario: UsuarioSesion; }

/** El acceso real siempre valida con el ERP; un error nunca abre una cuenta de prueba. */
export class ServicioAutenticacionHttp implements ServicioAutenticacion {
  async iniciarSesion(credenciales: Credenciales): Promise<UsuarioSesion> {
    try {
      const { token, usuario } = await pedir<RespuestaInicioSesion>('/sesion/iniciar', {
        method: 'POST',
        body: JSON.stringify({ usuario: credenciales.usuario.trim(), clave: credenciales.clave }),
      });
      if (!token) throw new Error('El servidor no devolvió una sesión válida.');
      return { ...usuario, token };
    } catch (error) {
      if (/incorrectos/.test((error as Error).message ?? '')) throw new ErrorCredenciales();
      throw error;
    }
  }

  /** Google confirma la cuenta; el servidor la busca por correo en la ficha del colaborador. */
  async iniciarConGoogle(credencial: string): Promise<UsuarioSesion> {
    const { token, usuario } = await pedir<RespuestaInicioSesion>('/sesion/google', { method: 'POST', body: JSON.stringify({ credencial }) });
    if (!token) throw new Error('El servidor no devolvió una sesión válida.');
    return { ...usuario, token };
  }

  async refrescarSesion(usuario: UsuarioSesion): Promise<UsuarioSesion> {
    const actual = await pedir<UsuarioSesion>('/sesion/actual');
    return {...actual,token:usuario.token};
  }

  /** Descarta las sesiones de prueba guardadas antes de activar el acceso con el ERP. */
  actualizarSesion(usuario: UsuarioSesion): UsuarioSesion | null {
    return usuario.token ? usuario : null;
  }
}
