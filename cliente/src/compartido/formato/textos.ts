/**
 * Reglas de caracteres de los campos con formato (las mismas que aplica el servidor en base-datos/formato.ts).
 * Los textos libres (motivos, observaciones) aceptan cualquier carácter: el servidor solo quita invisibles.
 */

/** Nombres de lugares (provincia, distrito): letras, espacios, apóstrofo, punto y guion. */
export const SOLO_LETRAS = /^[\p{L}\p{M}][\p{L}\p{M} '’.-]*$/u;
/** Domicilio: letras, números y los signos de una dirección (N°, Mz., Lt., Dpto. 301-B…). Sin @, <, >, $, %… */
export const DOMICILIO = /^[\p{L}\p{M}0-9 .,;:#°º'’"()/&-]+$/u;

/** Teclas permitidas al escribir (keyfilter de PrimeReact): se prueba carácter por carácter. */
export const TECLAS_LETRAS = /[\p{L}\p{M} '’.-]/u;
export const TECLAS_DOMICILIO = /[\p{L}\p{M}0-9 .,;:#°º'’"()/&-]/u;
export const TECLAS_TELEFONO = /[0-9+\s-]/;

/** Buscadores (nombre o DNI, y el N° donde lo hay): letras, números, espacios y , . ' -. Sin @, <, >, %, etc. */
export const TECLAS_BUSQUEDA = /[\p{L}\p{M}0-9 ,.'’-]/u;
export const MAXIMO_BUSQUEDA = 60;

/**
 * Deja solo los caracteres permitidos. Se aplica en cada cambio del campo: el filtro de teclas (keyfilter)
 * deja pasar lo escrito con AltGr (el @ del teclado en español es AltGr + Q), el autocompletado y el arrastre.
 */
export const filtrarCaracteres = (valor: string, permitidos: RegExp, maximo?: number) => {
  const limpio = [...valor].filter((c) => permitidos.test(c)).join('');
  return maximo ? limpio.slice(0, maximo) : limpio;
};
export const limpiarBusqueda = (valor: string) => filtrarCaracteres(valor, TECLAS_BUSQUEDA, MAXIMO_BUSQUEDA);
