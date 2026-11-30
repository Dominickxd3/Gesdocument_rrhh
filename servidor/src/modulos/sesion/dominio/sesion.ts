/**
 * Inicio de sesión con el usuario del ERP.
 * El ERP dice si el usuario y la contraseña son válidos; GesdocumentRRHH (gd.Usuario) dice qué rol tiene aquí.
 */

export type RolPlataforma = 'trabajador' | 'rrhh' | 'administrador' | 'seguridad';

/** Lo que el ERP responde al validar (nunca incluye la contraseña). */
export interface ResultadoErp {
  valido: boolean;
  nombre: string | null;
  correo: string | null;
}

/** Fila de gd.Usuario con los datos de su ficha (gd.Trabajador) si tiene DNI. */
export interface FilaUsuario {
  UserLogon: string;
  Dni: string | null;
  NombreCompleto: string | null;
  Correo: string | null;
  CodigoRol: string;
  Activo: boolean;
  NombresTrabajador: string | null;
  CargoTrabajador: string | null;
  CorreoTrabajador: string | null;
  SedeTrabajador: string | null;
}

/** Usuario en sesión, con la misma forma que usa la aplicación (UsuarioSesion). */
export interface UsuarioSesionApi {
  id: string;
  nombre: string;
  correo: string;
  cargo: string;
  rol: RolPlataforma;
  dni?: string;
  sede?: string;
}

export interface RespuestaInicioSesion {
  token: string;
  usuario: UsuarioSesionApi;
}

export interface RepositorioSesion {
  /** null: cuenta ERP; boolean: resultado local, sin recurrir al ERP si falla. */
  validarLocal(usuario: string, clave: string): Promise<boolean | null>;
  /** Valida usuario y contraseña contra el ERP (solo lectura). */
  validarEnErp(usuario: string, clave: string): Promise<ResultadoErp>;
  /** El usuario registrado en la plataforma, o null. */
  buscarUsuario(usuario: string): Promise<FilaUsuario | null>;
  /** Anota la fecha del último acceso. */
  registrarAcceso(usuario: string): Promise<void>;
  /**
   * Ingreso con Google: la cuenta de la plataforma vinculada a esa cuenta de Google (por su identificador),
   * o la de la persona con ese correo; por el DNI se une a su usuario del ERP. Ver script 19.
   */
  usuarioPorGoogle(sub: string, correo: string): Promise<VinculoGoogle>;
}

export const REPOSITORIO_SESION = Symbol('RepositorioSesion');

export const ROLES: RolPlataforma[] = ['trabajador', 'rrhh', 'administrador', 'seguridad'];

/** Resultado de vincular una cuenta de Google: el usuario, o por qué no se pudo. */
export interface VinculoGoogle {
  fila: FilaUsuario | null;
  motivo: 'no_registrado' | 'correo_repetido' | 'dni_repetido' | 'otra_google' | null;
}
