import { archivarPdfVisible, avisarCopiaFallida } from './archivosRed';
import { notificar } from '@/compartido/notificaciones/notificaciones';
/**
 * Descarga un documento en pantalla (boleta, contrato, papeleta, memorándum) como archivo PDF,
 * sin pasar por el diálogo de impresión y sin librerías:
 * 1. copia la hoja con los mismos estilos y la dibuja como imagen (SVG → lienzo);
 * 2. arma un PDF A4 con esa imagen (una o varias páginas) y lo descarga.
 * En producción el servidor podrá entregar el PDF ya generado.
 */

/** Ancho de una hoja A4 a 96 ppp y escala de la imagen (2 = nítida al hacer zoom). */
const ANCHO_PX = 794;
const ALTO_PAGINA_PX = 1123;
const ESCALA = 2;
/** Márgenes de cada página del PDF (arriba y abajo), en px a 96 ppp (~15 mm). */
const MARGEN_PX = 56;
const A4_PT = { ancho: 595.28, alto: 841.89 };

/** Ajustes solo para la copia: hoja a tamaño real, sin zoom, sin herramientas de firma. */
const AJUSTES = `
  .pdf-copia { background: #ffffff; }
  .pdf-copia .lienzo-firma, .pdf-copia .barra-firma { display: none !important; }
  .pdf-copia .dm-visor { zoom: 1 !important; max-height: none !important; overflow: visible !important; padding: 0 !important; background: none !important; }
  .pdf-copia .hoja-escalable-marco { overflow: visible !important; }
  .pdf-copia .hoja-escalable { width: auto !important; height: auto !important; }
  .pdf-copia .hoja-escalable__hoja { position: static !important; transform: none !important; }
  .pdf-copia .doc-hoja { box-shadow: none !important; }
  /* La marca de agua y el número de página se dibujan en cada página del PDF (ver paginar). */
  .pdf-copia .doc-marca-agua, .pdf-copia .paginador__marca { display: none !important; }
  .pdf-copia .ing-numero, .pdf-copia .doc-pagina { display: none !important; }
  /* Los márgenes de arriba y abajo los pone cada página del PDF. */
  .pdf-copia .doc-hoja.doc-legal { padding-top: 0 !important; padding-bottom: 0 !important; min-height: 0 !important; }
  .pdf-copia .doc-paginas { gap: 0 !important; }
  /* El logo tiene margen negativo en pantalla: en el PDF quedaría cortado por arriba. */
  .pdf-copia .ing-logo { margin-top: 0 !important; }
  .pdf-copia .doc-hoja.doc-legal { padding-top: 4px !important; }
  /* Avisos de pantalla que no van en el documento. */
  .pdf-copia .ing-firma__pendiente, .pdf-copia .ing-firma__pendiente-croquis { visibility: hidden !important; }
`;

/** Nombre de archivo legible: sin caracteres que el sistema no acepta. */
export const nombreArchivo = (...partes: string[]) =>
  partes
    .join(' - ')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Reglas CSS de la página (las hojas de otro dominio, como las fuentes, no se pueden leer). */
function reglasCss(): string {
  let texto = '';
  for (const hoja of Array.from(document.styleSheets)) {
    try {
      for (const regla of Array.from(hoja.cssRules)) texto += `${regla.cssText}\n`;
    } catch {
      // Hoja de otro dominio: se omite y se usa la fuente de respaldo.
    }
  }
  return texto;
}

const aDataUrl = async (url: string) => {
  const archivo = await (await fetch(url)).blob();
  return new Promise<string>((listo) => {
    const lector = new FileReader();
    lector.onload = () => listo(String(lector.result));
    lector.readAsDataURL(archivo);
  });
};

/** Estilos de la página que se pueden copiar (los de otro dominio, como fuentes web, se omiten). */
function estilosPropios(): string {
  return Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .filter((n) => n.tagName === 'STYLE' || (n as HTMLLinkElement).href.startsWith(location.origin))
    .map((n) => n.outerHTML)
    .join('');
}

const esperarCarga = (elementos: (HTMLImageElement | HTMLLinkElement)[]) =>
  Promise.all(
    elementos.map((e) =>
      (e instanceof HTMLImageElement ? e.complete : !!e.sheet)
        ? Promise.resolve()
        : new Promise<void>((listo) => {
            e.addEventListener('load', () => listo(), { once: true });
            e.addEventListener('error', () => listo(), { once: true });
          }),
    ),
  );

/**
 * Dibuja el elemento en un lienzo, a ancho A4. La copia se arma en un marco de 794 px de ancho,
 * así se mide y se dibuja con el diseño de escritorio aunque se descargue desde un celular.
 */
interface Dibujo {
  lienzo: HTMLCanvasElement;
  /** Dónde empieza cada hoja del documento (después de la primera): ahí se fuerza un salto de página. */
  saltos: number[];
  /** Dónde hay firmas: un documento que termina con firmas no comparte página con el siguiente. */
  firmas: number[];
  /** Inicio de cada párrafo, título o elemento de lista: lugares preferidos para cortar la página. */
  cortes: number[];
  /** Bloques que no se deben partir entre dos páginas (firmas, tablas, croquis): [arriba, abajo]. */
  bloques: [number, number][];
  /** Marca de agua para repetir en cada página (si el documento tiene). */
  marca: { imagen: HTMLImageElement; ancho: number; opacidad: number } | null;
}

async function marcaDeAgua(elemento: HTMLElement): Promise<Dibujo['marca']> {
  const capa = elemento.querySelector<HTMLElement>('.doc-marca-agua');
  const src = capa?.querySelector('img')?.getAttribute('src');
  if (!capa || !src) return null;
  const imagen = new Image();
  imagen.src = await aDataUrl(src).catch(() => src);
  await imagen.decode().catch(() => undefined);
  const propia = capa.classList.contains('es-propia');
  return { imagen, ancho: propia ? 600 : 420, opacidad: propia ? 0.45 : 0.12 };
}

async function dibujar(elemento: HTMLElement): Promise<Dibujo> {
  const marca = await marcaDeAgua(elemento);
  const clon = elemento.cloneNode(true) as HTMLElement;
  // Vista página por página: la copia sale como documento completo.
  clon.classList.remove('es-paginado');
  clon.querySelectorAll('canvas').forEach((c) => c.remove());
  // Las imágenes (logo, firmas) se incrustan para que salgan dentro de la imagen.
  await Promise.all(
    Array.from(clon.querySelectorAll('img')).map(async (img) => {
      if (img.src && !img.src.startsWith('data:')) img.src = await aDataUrl(img.src).catch(() => img.src);
    }),
  );

  const marco = document.createElement('iframe');
  marco.setAttribute('aria-hidden', 'true');
  marco.style.cssText = `position:fixed;left:-30000px;top:0;width:${ANCHO_PX}px;height:200px;border:0;`;
  document.body.appendChild(marco);

  try {
    const doc = marco.contentDocument!;
    doc.open();
    doc.write(
      `<!doctype html><html lang="es"><head><meta charset="utf-8"><base href="${location.origin}/">${estilosPropios()}` +
        `<style>${AJUSTES}</style></head><body style="margin:0"><div class="pdf-copia" style="width:${ANCHO_PX}px"></div></body></html>`,
    );
    doc.close();
    const copia = doc.querySelector<HTMLElement>('.pdf-copia')!;
    copia.appendChild(doc.importNode(clon, true));
    await esperarCarga([...Array.from(doc.images), ...Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))]);
    await new Promise((listo) => requestAnimationFrame(() => listo(null)));

    const alto = Math.ceil(copia.scrollHeight);
    // Cada hoja del documento (Ética, Vestimenta, Reglamento…) empieza en una página nueva.
    const origen = copia.getBoundingClientRect().top;
    const saltos = Array.from(copia.querySelectorAll<HTMLElement>('.doc-paginas > .doc-hoja'))
      .map((h) => Math.round(h.getBoundingClientRect().top - origen))
      .filter((y) => y > 4);
    const firmas = Array.from(
      copia.querySelectorAll<HTMLElement>('.doc-firmas, .ing-firma, .ing-firma-huella, .ing-huella-firma, .ing-firma-derecha, .constancia__firma-unica, .doc-hoja__firmas'),
    ).map((e) => Math.floor(e.getBoundingClientRect().top - origen));
    const cortes = Array.from(copia.querySelectorAll<HTMLElement>('p, li, h3, h4, table, .doc-firmas, .ing-firma, .ing-croquis-zona'))
      .map((e) => Math.floor(e.getBoundingClientRect().top - origen))
      .filter((v) => v > 0);
    const bloques = Array.from(
      copia.querySelectorAll<HTMLElement>(
        '.doc-firmas, .ing-firma, .ing-firma-huella, .ing-huella-firma, .ing-firma-derecha, .constancia__firma-unica, .ing-formato, .ing-croquis-zona, .doc-hoja__firmas, tr, img',
      ),
    ).map((b) => {
      const r = b.getBoundingClientRect();
      // Las firmas van siempre con el párrafo anterior ("Estando conformes…"): nunca quedan solas en una página.
      const esFirma = b.matches('.doc-firmas, .ing-firma, .ing-firma-huella, .ing-huella-firma, .ing-firma-derecha, .constancia__firma-unica, .doc-hoja__firmas');
      const anterior = esFirma ? b.previousElementSibling?.getBoundingClientRect() : undefined;
      const arriba = Math.min(r.top, anterior?.top ?? r.top);
      return [Math.floor(arriba - origen), Math.ceil(r.bottom - origen)] as [number, number];
    });
    const html = new XMLSerializer().serializeToString(copia);
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO_PX}" height="${alto}">` +
      `<foreignObject x="0" y="0" width="100%" height="100%">` +
      `<div xmlns="http://www.w3.org/1999/xhtml"><style><![CDATA[${reglasCss()}\n${AJUSTES}]]></style>${html}</div>` +
      `</foreignObject></svg>`;

    const imagen = new Image();
    imagen.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await imagen.decode();

    const lienzo = document.createElement('canvas');
    lienzo.width = ANCHO_PX * ESCALA;
    lienzo.height = alto * ESCALA;
    const ctx = lienzo.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.scale(ESCALA, ESCALA);
    ctx.drawImage(imagen, 0, 0);
    return { lienzo, saltos, firmas, cortes, bloques, marca };
  } finally {
    marco.remove();
  }
}

interface PaginaPdf {
  jpeg: Uint8Array;
  ancho: number;
  alto: number;
  /** Página del tamaño exacto de la imagen (papeletas); sin esto, A4 vertical con la imagen arriba. */
  ajustada?: boolean;
}

/** Todo el documento en una sola página de su mismo tamaño (ancho A4 vertical = ancho A5 horizontal). */
async function paginaAjustada({ lienzo }: Dibujo): Promise<PaginaPdf[]> {
  const blob = await new Promise<Blob>((listo) => lienzo.toBlob((b) => listo(b!), 'image/jpeg', 0.92));
  return [{ jpeg: new Uint8Array(await blob.arrayBuffer()), ancho: lienzo.width, alto: lienzo.height, ajustada: true }];
}

/** ¿La fila está en blanco (sin texto ni líneas)? Se mira en el lienzo completo, sin la marca de agua. */
function filaEnBlanco(datos: Uint8ClampedArray, ancho: number, fila: number): boolean {
  const inicio = fila * ancho * 4;
  for (let i = inicio; i < inicio + ancho * 4; i += 8) {
    if (datos[i] < 238 || datos[i + 1] < 238 || datos[i + 2] < 238) return false;
  }
  return true;
}

/**
 * Corta el documento en páginas A4 sin partir líneas: cada corte se hace en una franja en blanco
 * cerca del final de la página. Cada hoja del documento empieza en página nueva, se omiten las páginas
 * vacías y cada página lleva márgenes y la marca de agua centrada.
 */
async function paginar({ lienzo, saltos, firmas, cortes, bloques, marca }: Dibujo): Promise<PaginaPdf[]> {
  const ancho = lienzo.width;
  const altoPagina = ALTO_PAGINA_PX * ESCALA;
  // Documentos (contratos, ingreso, memorándums): márgenes propios por página. Boletas y papeletas: como antes.
  const esDocumento = !!marca;
  const margen = esDocumento ? MARGEN_PX * ESCALA : 0;
  const util = altoPagina - margen * 2;
  const ctxLienzo = lienzo.getContext('2d')!;
  const forzados = saltos.map((y) => y * ESCALA);

  // 1. Dónde cortar.
  const tramos: [number, number][] = [];
  let y = 0;
  while (y < lienzo.height) {
    const limite = y + util;
    // Salto a hoja nueva, salvo que la página quedaría casi vacía (menos de 30 %) con el final de la hoja anterior.
    // (si ese final tiene firmas, el documento terminó ahí y el siguiente sí empieza en página nueva).
    const conFirmas = (desde: number, hasta: number) => firmas.some((f) => f * ESCALA >= desde && f * ESCALA < hasta);
    const salto = forzados.find(
      (f) => f > y + 8 && f <= limite && !(f - y < util * 0.3 && y > 0 && !forzados.includes(y) && !conFirmas(y, f)),
    );
    let corte: number;
    if (salto) corte = salto;
    else if (limite >= lienzo.height) corte = lienzo.height;
    else if (
      // Primero, cortar justo antes de un párrafo (así ningún párrafo queda partido entre dos hojas)…
      cortes.some((c) => c * ESCALA > y + util * 0.55 && c * ESCALA <= limite)
    ) {
      corte = Math.max(...cortes.map((c) => c * ESCALA).filter((c) => c > y + util * 0.55 && c <= limite)) - 2 * ESCALA;
    } else {
      // …si un párrafo es más largo que media página, se corta entre dos líneas.
      // Busca hacia arriba una franja en blanco (entre dos líneas), sin bajar de 60 % de la página.
      const desde = Math.floor(y + util * 0.6);
      const datos = ctxLienzo.getImageData(0, desde, ancho, limite - desde).data;
      corte = limite;
      for (let f = limite - desde - 1; f >= 0; f--) {
        if (filaEnBlanco(datos, ancho, f)) {
          corte = desde + f;
          break;
        }
      }
    }
    // Si el corte cae dentro de un bloque (firmas, tabla, croquis), el bloque entero pasa a la página siguiente.
    if (!salto && corte < lienzo.height) {
      const dentro = bloques
        .map(([a, b]) => [a * ESCALA, b * ESCALA])
        .filter(([a, b]) => a < corte && b > corte && a > y + util * 0.25)
        .sort((p, q) => p[0] - q[0])[0];
      if (dentro) corte = dentro[0] - 4 * ESCALA;
    }
    // Se omiten tramos vacíos (por ejemplo, el espacio sobrante al final).
    const alto = corte - y;
    const muestra = ctxLienzo.getImageData(0, y, ancho, Math.max(1, alto)).data;
    let vacio = true;
    for (let f = 0; f < alto && vacio; f += 3) if (!filaEnBlanco(muestra, ancho, f)) vacio = false;
    if (!vacio) tramos.push([y, corte]);
    y = corte;
  }

  // 2. Armar cada página: marca de agua y contenido (multiplicado para que la marca se vea detrás).
  const paginas: PaginaPdf[] = [];
  for (const [desde, hasta] of tramos) {
    const pagina = document.createElement('canvas');
    pagina.width = ancho;
    pagina.height = altoPagina;
    const ctx = pagina.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ancho, altoPagina);
    if (marca && marca.imagen.naturalWidth) {
      const w = marca.ancho * ESCALA;
      const h = (marca.imagen.naturalHeight / marca.imagen.naturalWidth) * w;
      ctx.globalAlpha = marca.opacidad;
      ctx.drawImage(marca.imagen, (ancho - w) / 2, (altoPagina - h) / 2, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(lienzo, 0, desde, ancho, hasta - desde, 0, margen, ancho, hasta - desde);
    ctx.globalCompositeOperation = 'source-over';
    const blob = await new Promise<Blob>((listo) => pagina.toBlob((b) => listo(b!), 'image/jpeg', 0.92));
    paginas.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), ancho, alto: altoPagina });
  }
  return paginas;
}

/** PDF mínimo: cada página A4 lleva su imagen JPEG arriba, a todo el ancho. */
function armarPdf(paginas: PaginaPdf[]): Blob {
  const codificar = (texto: string) => new TextEncoder().encode(texto);
  const partes: Uint8Array[] = [];
  const posiciones: number[] = [];
  let largo = 0;
  const agregar = (parte: Uint8Array | string) => {
    const bytes = typeof parte === 'string' ? codificar(parte) : parte;
    partes.push(bytes);
    largo += bytes.length;
  };
  const objeto = (numero: number, contenido: () => void) => {
    posiciones[numero] = largo;
    agregar(`${numero} 0 obj\n`);
    contenido();
    agregar('\nendobj\n');
  };

  agregar('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const numeroPagina = (i: number) => 3 + i * 3;
  objeto(1, () => agregar('<< /Type /Catalog /Pages 2 0 R >>'));
  objeto(2, () =>
    agregar(`<< /Type /Pages /Kids [${paginas.map((_, i) => `${numeroPagina(i)} 0 R`).join(' ')}] /Count ${paginas.length} >>`),
  );
  paginas.forEach((p, i) => {
    const n = numeroPagina(i);
    const altoPt = (p.alto / p.ancho) * A4_PT.ancho;
    const altoHoja = p.ajustada ? Number(altoPt.toFixed(2)) : A4_PT.alto;
    const dibujo = `q ${A4_PT.ancho} 0 0 ${altoPt.toFixed(2)} 0 ${(altoHoja - altoPt).toFixed(2)} cm /Im0 Do Q`;
    objeto(n, () =>
      agregar(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_PT.ancho} ${altoHoja}] ` +
          `/Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`,
      ),
    );
    objeto(n + 1, () => agregar(`<< /Length ${dibujo.length} >>\nstream\n${dibujo}\nendstream`));
    objeto(n + 2, () => {
      agregar(
        `<< /Type /XObject /Subtype /Image /Width ${p.ancho} /Height ${p.alto} /ColorSpace /DeviceRGB ` +
          `/BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      );
      agregar(p.jpeg);
      agregar('\nendstream');
    });
  });

  const total = numeroPagina(paginas.length);
  const inicioXref = largo;
  let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) xref += `${String(posiciones[i]).padStart(10, '0')} 00000 n \n`;
  agregar(`${xref}trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF`);
  return new Blob(partes, { type: 'application/pdf' });
}

/**
 * Genera el PDF del elemento y lo descarga con el nombre indicado (sin extensión).
 * `ajustarAlTamano`: una sola página del tamaño del elemento (p. ej. la papeleta en A5 horizontal).
 */
export async function guardarComoPdf(
  elemento: HTMLElement | null,
  nombre: string,
  { ajustarAlTamano = false }: { ajustarAlTamano?: boolean } = {},
): Promise<void> {
  if (!elemento) return;
  let pdf: Blob;
  try {
    const dibujo = await dibujar(elemento);
    pdf = armarPdf(await (ajustarAlTamano ? paginaAjustada(dibujo) : paginar(dibujo)));
  } catch {
    notificar.error('No se pudo generar el PDF', 'Vuelve a intentarlo en unos segundos.');
    return;
  }
  // La copia en la red no retrasa la descarga: si el servidor no responde, se reintenta sola.
  const archivo = archivarPdfVisible(elemento, pdf, nombre);
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(pdf);
  enlace.download = `${nombre}.pdf`;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 2000);
  const primero = await Promise.race([
    archivo.then((ok) => (ok ? 'archivado' : 'descargado')).catch(() => 'reintentando'),
    new Promise<'reintentando'>((r) => setTimeout(() => r('reintentando'), 4000)),
  ]);
  notificar.exito(primero === 'archivado' ? 'PDF archivado y descargado' : 'PDF descargado', `${nombre}.pdf`);
  if (primero === 'reintentando') {
    archivo.then((ok) => ok && notificar.exito('Copia guardada en la red', `${nombre}.pdf`)).catch(avisarCopiaFallida);
  }
}

/**
 * Arma el PDF del elemento (tal como se ve) y lo guarda en la carpeta de red, sin descargarlo.
 * Se usa al firmar: la copia archivada es igual al documento firmado. Devuelve si se archivó.
 */
export async function archivarComoPdf(elemento: HTMLElement | null, nombre: string): Promise<boolean> {
  if (!elemento) return false;
  try {
    return await archivarPdfVisible(elemento, armarPdf(await paginar(await dibujar(elemento))), nombre);
  } catch (e) {
    avisarCopiaFallida(e);
    return false;
  }
}
