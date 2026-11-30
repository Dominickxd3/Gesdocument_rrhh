import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { actualizarDatosSesion, borrarSesion, guardarSesion, leerSesion } from './almacenSesion';
import { avisarSesion } from './eventosSesion';
import type { Credenciales, ServicioAutenticacion, UsuarioSesion } from './tipos';

interface ValorContextoSesion {
  usuario: UsuarioSesion | null;
  validandoSesion: boolean;
  iniciarSesion: (credenciales: Credenciales, recordar: boolean) => Promise<void>;
  /** Ingreso con Google (credencial = token de identidad de Google). */
  iniciarSesionGoogle: (credencial: string, recordar?: boolean) => Promise<void>;
  cerrarSesion: () => void;
  /** Recién inició sesión: se muestra una pantalla breve de carga mientras se arma su espacio. */
  recienIngresado: boolean;
  terminarIngreso: () => void;
}

const ContextoSesion = createContext<ValorContextoSesion | null>(null);

interface PropiedadesProveedorSesion {
  /** Implementación inyectada: local para el mockup, HTTP cuando exista el servidor. */
  servicio: ServicioAutenticacion;
  children: ReactNode;
}

export function ProveedorSesion({ servicio, children }: PropiedadesProveedorSesion) {
  // Al recargar se toman los datos vigentes del usuario (la sesión guardada puede estar desactualizada).
  const [usuario, setUsuario] = useState<UsuarioSesion | null>(() => {
    const guardado = leerSesion();
    if (!guardado || !servicio.actualizarSesion) return guardado;
    const vigente = servicio.actualizarSesion(guardado);
    if (!vigente) borrarSesion();
    return vigente;
  });

  const [validandoSesion,setValidandoSesion]=useState(!!leerSesion()?.token && !!servicio.refrescarSesion);
  useEffect(()=>{
    let vigente=true;const guardado=leerSesion();
    if(guardado?.token && servicio.refrescarSesion) {
      void servicio.refrescarSesion(guardado).then(actual=>{if(vigente){actualizarDatosSesion(actual);setUsuario(actual);}})
        .catch(()=>{if(vigente){borrarSesion();setUsuario(null);}})
        .finally(()=>{if(vigente)setValidandoSesion(false);});
    }else setValidandoSesion(false);
    return ()=>{vigente=false;};
  },[servicio]);
  useEffect(()=>{if(!validandoSesion)avisarSesion();},[usuario?.token,validandoSesion]);

  const [recienIngresado, setRecienIngresado] = useState(false);
  const terminarIngreso = useCallback(() => setRecienIngresado(false), []);

  const iniciarSesion = useCallback(
    async (credenciales: Credenciales, recordar: boolean) => {
      const usuarioValidado = await servicio.iniciarSesion(credenciales);
      guardarSesion(usuarioValidado, recordar);
      setRecienIngresado(true);
      setUsuario(usuarioValidado);
    },
    [servicio],
  );

  const iniciarSesionGoogle = useCallback(
    async (credencial: string, recordar = false) => {
      if (!servicio.iniciarConGoogle) throw new Error('El ingreso con Google no está disponible.');
      const usuarioValidado = await servicio.iniciarConGoogle(credencial);
      guardarSesion(usuarioValidado, recordar);
      setRecienIngresado(true);
      setUsuario(usuarioValidado);
    },
    [servicio],
  );

  const cerrarSesion = useCallback(() => {
    borrarSesion();
    setUsuario(null);
  }, []);

  const valor = useMemo(
    () => ({ usuario, validandoSesion, iniciarSesion, iniciarSesionGoogle, cerrarSesion, recienIngresado, terminarIngreso }),
    [usuario, validandoSesion, iniciarSesion, iniciarSesionGoogle, cerrarSesion, recienIngresado, terminarIngreso],
  );

  return <ContextoSesion.Provider value={valor}>{children}</ContextoSesion.Provider>;
}

export function useSesion(): ValorContextoSesion {
  const contexto = useContext(ContextoSesion);
  if (!contexto) throw new Error('useSesion debe usarse dentro de ProveedorSesion.');
  return contexto;
}

/** Usuario en sesión; solo para pantallas protegidas, donde siempre existe. */
export function useUsuarioActual(): UsuarioSesion {
  const { usuario } = useSesion();
  if (!usuario) throw new Error('No hay un usuario en sesión.');
  return usuario;
}
