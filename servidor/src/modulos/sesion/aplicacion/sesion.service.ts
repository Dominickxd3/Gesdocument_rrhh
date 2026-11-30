import { BadRequestException, ForbiddenException, Inject, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import {
  REPOSITORIO_SESION,
  ROLES,
  type FilaUsuario,
  type RepositorioSesion,
  type RespuestaInicioSesion,
  type RolPlataforma,
  type UsuarioSesionApi,
  type VinculoGoogle,
} from '../dominio/sesion';
import { ConfigService } from '@nestjs/config';
import { ServicioTokenSesion } from './token-sesion';

/**
 * Mensaje único para cualquier fallo con usuario y contraseña (no existe, contraseña errada o cuenta del ERP):
 * no revela qué usuarios existen ni de dónde vienen.
 */
const MENSAJE_CREDENCIALES = 'Usuario o contraseña incorrectos.';

/** Por qué una cuenta de Google no pudo entrar (se le explica al colaborador). */
const MENSAJES_GOOGLE: Record<NonNullable<VinculoGoogle['motivo']>, (correo: string) => string> = {
  no_registrado: (c) => `Tu correo ${c} no está registrado en tu ficha. Pide a Gestión Humana que lo agregue.`,
  correo_repetido: (c) => `El correo ${c} figura en más de una ficha. Pide a Gestión Humana que lo corrija.`,
  dni_repetido: () => 'Tu DNI tiene más de un usuario en la plataforma. Pide a Gestión Humana que lo corrija.',
  otra_google: () => 'Tu usuario ya está vinculado a otra cuenta de Google. Entra con esa cuenta o pide a Gestión Humana que la desvincule.',
};

/**
 * Reglas del inicio de sesión:
 * - Usuario y contraseña se validan contra el ERP (la plataforma no guarda contraseñas).
 * - Solo entra quien está registrado y activo en gd.Usuario; de ahí sale su rol y su DNI.
 */
@Injectable()
export class ServicioSesion {
  constructor(
    @Inject(REPOSITORIO_SESION) private readonly repositorio: RepositorioSesion,
    private readonly tokens: ServicioTokenSesion,
    private readonly config: ConfigService,
  ) {}

  /**
   * Ingreso con Google: Google confirma la cuenta (token de identidad) y la plataforma la busca
   * por su correo en gd.Usuario o en la ficha de un trabajador activo. No se guarda ninguna contraseña.
   */
  async iniciarConGoogle(credencial: unknown): Promise<RespuestaInicioSesion> {
    const cliente = this.config.get<string>('GOOGLE_CLIENT_ID');
    if (!cliente) throw new ServiceUnavailableException('Falta configurar GOOGLE_CLIENT_ID en servidor/.env.');
    if (typeof credencial !== 'string' || credencial.length > 4096) throw new BadRequestException('Credencial de Google no válida.');
    // Google valida la firma y la vigencia del token; aquí se comprueba que sea para esta aplicación.
    const respuesta = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credencial)}`).catch(() => null);
    const datos = respuesta?.ok ? ((await respuesta.json()) as Record<string, string>) : null;
    const valido =
      !!datos &&
      datos.aud === cliente &&
      ['accounts.google.com', 'https://accounts.google.com'].includes(datos.iss) &&
      datos.email_verified === 'true' &&
      Number(datos.exp) * 1000 > Date.now();
    if (!valido || !datos?.email) throw new UnauthorizedException('No se pudo confirmar tu cuenta de Google. Inténtalo de nuevo.');
    const correo = datos.email.trim().toLowerCase();

    if (!datos.sub) throw new UnauthorizedException('No se pudo confirmar tu cuenta de Google. Inténtalo de nuevo.');
    const { fila, motivo } = await this.repositorio.usuarioPorGoogle(datos.sub, correo);
    if (!fila) throw new ForbiddenException(MENSAJES_GOOGLE[motivo ?? 'no_registrado'](correo));
    if (!fila.Activo) throw new ForbiddenException('Tu usuario no tiene acceso a esta plataforma. Consulta con Gestión Humana.');
    await this.repositorio.registrarAcceso(fila.UserLogon);
    const sesion = this.aSesion(fila, datos.name ?? null, correo);
    return { token: this.tokens.emitir({ usuario: fila.UserLogon, rol: sesion.rol, dni: sesion.dni }), usuario: sesion };
  }

  async iniciar(usuarioIngresado: unknown, clave: unknown): Promise<RespuestaInicioSesion> {
    if (typeof usuarioIngresado !== 'string' || typeof clave !== 'string' || !usuarioIngresado.trim() || !clave) {
      throw new BadRequestException('Ingresa tu usuario y tu contraseña.');
    }
    const usuario = usuarioIngresado.trim();
    if (usuario.length > 80 || clave.length > 50) throw new UnauthorizedException(MENSAJE_CREDENCIALES);

    const local = await this.repositorio.validarLocal(usuario, clave);
    // INGRESO_SOLO_GOOGLE=1: el ERP ya no valida contraseñas. Con usuario y contraseña solo entran las cuentas
    // propias de la plataforma (p. ej. «admin» y «rrhh», creadas con crear-cuenta.cjs); los demás, con Google.
    if (local === null && this.config.get<string>('INGRESO_SOLO_GOOGLE') === '1') {
      throw new UnauthorizedException(MENSAJE_CREDENCIALES);
    }
    const erp = local === null ? await this.repositorio.validarEnErp(usuario, clave) : { valido: local, nombre: null, correo: null };
    if (!erp.valido) throw new UnauthorizedException(MENSAJE_CREDENCIALES);

    const fila = await this.repositorio.buscarUsuario(usuario);
    if (!fila || !fila.Activo) {
      throw new ForbiddenException('Tu usuario del ERP todavía no tiene acceso a esta plataforma. Pide a Gestión Humana que te registre.');
    }
    await this.repositorio.registrarAcceso(fila.UserLogon);

    const sesion = this.aSesion(fila, erp.nombre, erp.correo);
    return { token: this.tokens.emitir({ usuario: fila.UserLogon, rol: sesion.rol, dni: sesion.dni }), usuario: sesion };
  }

  /** Datos vigentes del usuario del token (si lo desactivaron, ya no entra). */
  async actual(token: string | undefined): Promise<UsuarioSesionApi> {
    const datos = this.tokens.verificar(token);
    const fila = await this.repositorio.buscarUsuario(datos.usuario);
    if (!fila || !fila.Activo) throw new UnauthorizedException('Tu usuario ya no tiene acceso a esta plataforma.');
    return this.aSesion(fila, null, null);
  }

  private aSesion(f: FilaUsuario, nombreErp: string | null, correoErp: string | null): UsuarioSesionApi {
    const rol: RolPlataforma = ROLES.includes(f.CodigoRol as RolPlataforma) ? (f.CodigoRol as RolPlataforma) : 'trabajador';
    return {
      id: f.UserLogon,
      nombre: (f.NombreCompleto || f.NombresTrabajador || nombreErp || f.UserLogon).trim(),
      correo: (f.Correo || f.CorreoTrabajador || correoErp || '').trim(),
      cargo: (f.CargoTrabajador || '').trim(),
      rol,
      dni: f.Dni?.trim() || undefined,
      sede: f.SedeTrabajador?.trim() || undefined,
    };
  }
}
