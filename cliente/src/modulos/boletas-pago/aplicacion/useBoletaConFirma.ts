import { useEffect, useState } from 'react';
import type { Boleta, Periodo } from '../dominio/boleta';
import { repositorioBoletas } from './repositorioBoletas';

/**
 * Al abrir una boleta firmada, trae la imagen de la firma del colaborador
 * (la lista no la incluye para no cargar cientos de imágenes).
 */
export function useBoletaConFirma(periodo: Periodo | null, boleta: Boleta | null): Boleta | null {
  const [firma, setFirma] = useState<{ id: string; imagen: string | null } | null>(null);
  const id = boleta?.id;
  const firmada = boleta?.firma === 'firmada';
  const tieneImagen = !!boleta?.firmaColaborador;

  useEffect(() => {
    if (!periodo || !id || !firmada || tieneImagen) return;
    let vigente = true;
    repositorioBoletas
      .obtenerFirma(periodo, id)
      .then((imagen) => vigente && setFirma({ id, imagen }))
      .catch(() => undefined); // sin imagen se muestra igual la boleta firmada
    return () => {
      vigente = false;
    };
  }, [periodo, id, firmada, tieneImagen]);

  if (!boleta) return null;
  // Firma anulada: la boleta vuelve a «Por firmar» y no debe mostrar la firma anterior (aunque se haya traído antes).
  if (!firmada) return boleta.firmaColaborador ? { ...boleta, firmaColaborador: null } : boleta;
  return firma?.id === boleta.id && firma.imagen ? { ...boleta, firmaColaborador: firma.imagen } : boleta;
}
