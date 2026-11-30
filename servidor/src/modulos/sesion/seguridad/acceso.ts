import { CanActivate, ExecutionContext, Injectable, SetMetadata, createParamDecorator, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ServicioSesion } from '../aplicacion/sesion.service';
import type { RolPlataforma, UsuarioSesionApi } from '../dominio/sesion';

export const Publico = () => SetMetadata('acceso.publico', true);
export const Roles = (...roles: RolPlataforma[]) => SetMetadata('acceso.roles', roles);
export const UsuarioActual = createParamDecorator((_dato: unknown, contexto: ExecutionContext): UsuarioSesionApi => contexto.switchToHttp().getRequest().usuario);
export const esGestor = (u: UsuarioSesionApi) => u.rol === 'administrador' || u.rol === 'rrhh';
export function dniPermitido(u: UsuarioSesionApi, solicitado?: string | null): string | null {
  if (esGestor(u)) return solicitado || null;
  if (!u.dni || (solicitado && solicitado !== u.dni)) throw new ForbiddenException('No tienes acceso a este expediente.');
  return u.dni;
}

@Injectable()
export class GuardiaSesion implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly sesiones: ServicioSesion) {}
  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>('acceso.publico', [contexto.getHandler(), contexto.getClass()])) return true;
    const req = contexto.switchToHttp().getRequest();
    const encabezado = req.headers.authorization;
    if (typeof encabezado !== 'string' || !/^Bearer\s+\S+$/i.test(encabezado)) throw new UnauthorizedException('Inicia sesión para continuar.');
    // Consulta el rol y estado actuales en la base; no confía en el rol guardado en el navegador ni en un token antiguo.
    req.usuario = await this.sesiones.actual(encabezado.replace(/^Bearer\s+/i, ''));
    const roles = this.reflector.getAllAndOverride<RolPlataforma[]>('acceso.roles', [contexto.getHandler(), contexto.getClass()]);
    if (roles && !roles.includes(req.usuario.rol)) throw new ForbiddenException('No tienes permiso para realizar esta acción.');
    return true;
  }
}
