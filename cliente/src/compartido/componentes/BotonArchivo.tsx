import { useRef } from 'react';
import { Button } from 'primereact/button';

/**
 * Archivos subidos durante la sesión del prototipo (nombre → URL local), para poder abrirlos.
 * En producción se suben al servidor.
 */
const archivos = new Map<string, { url: string; tipo: string; archivo: File }>();

export const archivoSubido = (nombre: string | undefined) => (nombre ? archivos.get(nombre) : undefined);

export function guardarArchivoParaServidor(archivo: File): string {
  archivos.set(archivo.name, { url: URL.createObjectURL(archivo), tipo: archivo.type, archivo });
  return archivo.name;
}

/** El contenido viaja autenticado al servidor; una URL blob no se comparte entre navegadores. */
export async function leerArchivoParaServidor(nombre:string):Promise<string> {
  const f=archivos.get(nombre)?.archivo;
  if(!f)throw new Error('Vuelve a seleccionar el archivo para cargarlo.');
  if(f.size>5*1024*1024)throw new Error('El archivo no debe superar 5 MB.');
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('No se pudo leer el archivo.'));reader.readAsDataURL(f);
  });
}

/** Botón que abre el selector de archivos y devuelve el nombre del archivo elegido. */
export function BotonArchivo({
  etiqueta = 'Adjuntar',
  icono = 'pi pi-upload',
  aceptar = '.pdf,.doc,.docx,.jpg,.jpeg,.png',
  clase,
  alElegir,
  disabled = false,
}: {
  etiqueta?: string;
  icono?: string;
  aceptar?: string;
  clase?: string;
  alElegir: (nombre: string) => void;
  disabled?: boolean;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={entrada}
        type="file"
        disabled={disabled}
        accept={aceptar}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            archivos.set(f.name, { url: URL.createObjectURL(f), tipo: f.type, archivo:f });
            alElegir(f.name);
          }
          e.target.value = '';
        }}
      />
      <Button disabled={disabled} label={etiqueta} icon={icono} text={!clase} size={clase ? undefined : 'small'} className={clase} onClick={() => entrada.current?.click()} />
    </>
  );
}
