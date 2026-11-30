import { crearAlmacen } from '@/compartido/almacen/crearAlmacen';
import type { Boleta, BoletaDePeriodo, ConfiguracionBoletas, Periodo, RepositorioBoletas } from '../dominio/boleta';

export type OrigenBoletas = 'prueba' | 'real';

/** De dónde vienen las boletas que se muestran y por qué (si son de prueba). */
export const origenBoletas = crearAlmacen<{ origen: OrigenBoletas; error: string | null }>(() => ({ origen: 'prueba', error: null }));

/**
 * Usa únicamente el repositorio real. Los errores de acceso no habilitan datos de prueba. Se decide al primer uso
 * y se puede volver a intentar con reintentar(). Las pantallas no saben cuál se está usando
 * (salvo por origenBoletas, que muestra el aviso de datos de prueba).
 */
export class RepositorioBoletasConRespaldo implements RepositorioBoletas {
  private eleccion: Promise<RepositorioBoletas> | null = null;
  private actual: RepositorioBoletas;

  constructor(
    private readonly real: RepositorioBoletas,
    _prueba: RepositorioBoletas,
  ) {
    this.actual = real;
  }

  get permiteGestionar(): boolean {
    return this.actual.permiteGestionar;
  }

  /** Vuelve a probar el servidor (botón "Reintentar"). */
  reintentar(): void {
    this.eleccion = null;
  }

  private elegir(): Promise<RepositorioBoletas> {
    this.eleccion ??= this.real
      .listarPeriodos()
      .then(() => {
        origenBoletas.escribir({ origen: 'real', error: null });
        return (this.actual = this.real);
      })
      .catch((error: Error) => {
        this.eleccion=null;
        origenBoletas.escribir({ origen: 'real', error: error.message });
        throw error;
      });
    return this.eleccion;
  }

  /** Sin firma subida en Configuración, se usa la del Gerente General (imagen local en public/privado/, fuera de git). */
  async obtenerConfiguracion(): Promise<ConfiguracionBoletas> {
    const c = await this.real.obtenerConfiguracion();
    return { ...c, firmaEmpleador: c.firmaEmpleador || import.meta.env.VITE_FIRMA_GERENTE_GENERAL || null };
  }
  async guardarConfiguracion(configuracion: ConfiguracionBoletas): Promise<void> {
    return this.real.guardarConfiguracion(configuracion);
  }
  async listarPeriodos(): Promise<Periodo[]> {
    return (await this.elegir()).listarPeriodos();
  }
  async listarBoletas(periodo: Periodo): Promise<Boleta[]> {
    return (await this.elegir()).listarBoletas(periodo);
  }
  async enviar(periodo: Periodo, ids: string[]): Promise<string> {
    return (await this.elegir()).enviar(periodo, ids);
  }
  async revertirFirma(periodo: Periodo, id: string, motivo: string): Promise<void> {
    return (await this.elegir()).revertirFirma(periodo, id, motivo);
  }
  async listarBoletasDe(dni: string): Promise<BoletaDePeriodo[]> {
    return (await this.elegir()).listarBoletasDe(dni);
  }
  async firmar(periodo: Periodo, id: string, firmaImagen: string, dni: string): Promise<string> {
    return (await this.elegir()).firmar(periodo, id, firmaImagen, dni);
  }
  async obtenerFirma(periodo: Periodo, id: string): Promise<string | null> {
    return (await this.elegir()).obtenerFirma(periodo, id);
  }
}
