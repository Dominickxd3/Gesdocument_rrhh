import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import './paginadorDocumento.css';

/**
 * Lectura del documento página por página: el contenido se reparte en páginas del tamaño de la pantalla
 * (con columnas CSS, así ninguna línea queda cortada) y se pasa con Anterior / Siguiente, las flechas del
 * teclado o deslizando en el celular. Cada página lleva una sola marca de agua, centrada.
 *
 * Todo el estilo depende de la clase `es-paginado` del visor: al descargar el PDF se quita esa clase
 * en la copia y el documento sale completo, como antes.
 */
const ALTO_MAXIMO = 962; // proporción A4 en pantalla
const SEPARACION = 140; // espacio entre columnas: mayor que los márgenes de la hoja, así la página siguiente nunca asoma

/** Escala mínima de la hoja A4 en escritorio: por debajo, la letra se hace muy chica y mejor se desplaza. */
const ESCALA_MINIMA = 0.6;
/** En pantallas grandes la hoja puede verse más grande que su tamaño base. */
const ESCALA_MAXIMA = 1.35;

function medidas(visor: HTMLElement) {
  const movil = window.innerWidth <= 640;
  const relleno = movil ? { x: 16, y: 20 } : { x: 52, y: 44 };
  // Espacio libre de la ventana: alto de pantalla menos título, pie, márgenes del visor y barra de páginas.
  const ventana = visor.closest('.p-dialog');
  const cabecera = ventana?.querySelector<HTMLElement>('.p-dialog-header')?.offsetHeight ?? 70;
  const pie = ventana?.querySelector<HTMLElement>('.p-dialog-footer')?.offsetHeight ?? 80;
  const estiloVisor = getComputedStyle(visor);
  const margenVisor = parseFloat(estiloVisor.paddingTop) + parseFloat(estiloVisor.paddingBottom);
  // Margen interno de la ventana (en el celular, el contenido tiene relleno arriba y abajo).
  const contenido = ventana?.querySelector<HTMLElement>('.p-dialog-content');
  const estiloContenido = contenido ? getComputedStyle(contenido) : null;
  const margenContenido = estiloContenido ? parseFloat(estiloContenido.paddingTop) + parseFloat(estiloContenido.paddingBottom) : 0;
  // La barra de páginas va en el pie de la ventana: ya está contada en "pie".
  const altoLibre = window.innerHeight * (movil ? 1 : 0.96) - cabecera - pie - margenVisor - margenContenido - 4;

  // Escritorio y tableta: hoja A4 fija (680 × 962, siempre las mismas páginas) que se escala para verse
  // completa en la pantalla, como un visor de PDF en "página completa".
  if (!movil) {
    const anchoHoja = 680;
    const altoHoja = ALTO_MAXIMO;
    // La ventana se ajusta al ancho de la hoja: el límite es el ancho de la pantalla, no el de la ventana.
    const anchoLibre = window.innerWidth * 0.96 - 32;
    const escala = Math.min(ESCALA_MAXIMA, anchoLibre / anchoHoja, Math.max(ESCALA_MINIMA, altoLibre / altoHoja));
    return { anchoHoja, altoHoja, escala, ancho: anchoHoja - relleno.x * 2, alto: altoHoja - relleno.y * 2, relleno };
  }
  // Celular: la página ocupa lo que deja libre la pantalla (una A4 a este ancho tendría letra ilegible).
  const anchoHoja = visor.clientWidth - 16;
  const altoHoja = Math.max(300, Math.min(ALTO_MAXIMO, Math.floor(altoLibre)));
  return { anchoHoja, altoHoja, escala: 1, ancho: anchoHoja - relleno.x * 2, alto: altoHoja - relleno.y * 2, relleno };
}

export function usePaginador(activo: boolean, visor: React.RefObject<HTMLDivElement>, clave: unknown) {
  const [pagina, setPagina] = useState(0);
  const [total, setTotal] = useState(1);
  const [m, setM] = useState<ReturnType<typeof medidas> | null>(null);

  // Nuevo documento: vuelve a la primera página.
  useEffect(() => setPagina(0), [clave]);

  // Al cambiar de página se vuelve al inicio de la hoja.
  useEffect(() => {
    visor.current?.closest('.p-dialog-content')?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pagina, visor]);

  const recalcular = useCallback(() => {
    const el = visor.current;
    if (!activo || !el) return;
    const nuevas = medidas(el);
    setM((a) => (a && a.ancho === nuevas.ancho && a.alto === nuevas.alto && a.escala === nuevas.escala ? a : nuevas));
    const flujo = el.querySelector<HTMLElement>('.paginador__flujo');
    if (flujo) {
      // Cada hoja empieza en página nueva, salvo que la anterior termine con muy poco texto en su
      // última página (menos de 30 %): entonces sigue en esa misma página y no queda una casi vacía.
      const inicio = flujo.getBoundingClientRect().top;
      const escala = nuevas.escala || 1;
      // Los párrafos se mantienen enteros, salvo los muy largos (más de 40 % de la página), que sí pueden
      // continuar en la página siguiente; si no, dejarían una página casi vacía.
      flujo.querySelectorAll<HTMLElement>('p, li').forEach((parrafo) => {
        const alto = Array.from(parrafo.getClientRects()).reduce((suma, r) => suma + r.height, 0) / escala;
        parrafo.classList.toggle('permite-corte', alto > nuevas.alto * 0.4);
      });
      // El pie con la dirección va con el final del texto; si no cabe en esa misma página (celulares bajos),
      // no se muestra en pantalla para que no quede solo ni partido (el PDF y la vista de escritorio sí lo llevan).
      const paso = nuevas.ancho + SEPARACION;
      const izquierda = flujo.getBoundingClientRect().left;
      const columna = (r: DOMRect) => Math.round((r.left - izquierda) / escala / paso);
      flujo.querySelectorAll<HTMLElement>('.ing-pie').forEach((pie) => pie.classList.remove('pie-oculto'));
      flujo.querySelectorAll<HTMLElement>('.ing-pie').forEach((pie) => {
        const previo = pie.previousElementSibling?.getClientRects();
        const finTexto = previo?.length ? columna(previo[previo.length - 1]) : null;
        const columnas = Array.from(pie.getClientRects()).map(columna);
        if (finTexto !== null && columnas.some((c) => c !== finTexto)) pie.classList.add('pie-oculto');
      });
      const hojas = Array.from(flujo.querySelectorAll<HTMLElement>('.doc-hoja')).filter((h) => !h.parentElement?.closest('.doc-hoja'));
      hojas.slice(1).forEach((hoja, i) => {
        const trozos = hojas[i].getClientRects();
        const ultimo = trozos[trozos.length - 1];
        const llenado = ultimo ? (ultimo.bottom - inicio) / escala / nuevas.alto : 1;
        // Si la hoja anterior termina con firmas, ahí acaba un documento: el siguiente empieza en página nueva.
        const terminaConFirmas = !!hojas[i].querySelector('.doc-firmas, .ing-firma, .ing-firma-huella, .ing-huella-firma, .ing-firma-derecha, .constancia__firma-unica, .doc-hoja__firmas');
        hoja.classList.toggle('es-continua', llenado < 0.3 && !terminaConFirmas);
      });
      const n = Math.max(1, Math.round((flujo.scrollWidth + SEPARACION) / (nuevas.ancho + SEPARACION)));
      setTotal(n);
      setPagina((p) => Math.min(p, n - 1));
    }
  }, [activo, visor]);

  useLayoutEffect(() => {
    if (!activo) return;
    let cancelado = false;
    let cuadro = 0;
    let intentos = 0;
    let limpiar = () => {};
    // La ventana del documento aparece con una animación: se espera a que el visor exista para medir.
    const montar = () => {
      if (cancelado) return;
      const el = visor.current;
      if (!el) {
        // Con temporizador (no requestAnimationFrame): el navegador pausa los cuadros si la pestaña no está visible.
        if (intentos++ < 100) cuadro = window.setTimeout(montar, 30);
        return;
      }
      recalcular();
      const ro = new ResizeObserver(() => recalcular());
      ro.observe(el);
      const flujo = el.querySelector('.paginador__flujo');
      if (flujo) {
        ro.observe(flujo);
        // También cuando el contenido termina de armarse (cambia de tamaño adentro de la hoja).
        Array.from(flujo.children).forEach((hijo) => ro.observe(hijo));
      }
      // Las imágenes (logo, firmas, croquis) cambian el alto del contenido al cargar.
      const alCargar = () => recalcular();
      const imagenes = Array.from(el.querySelectorAll('img'));
      imagenes.forEach((img) => img.addEventListener('load', alCargar));
      // Y unas veces más mientras la ventana termina de abrirse (fuentes, imágenes, animación).
      const tiempos = [150, 400, 900, 1800].map((ms) => window.setTimeout(recalcular, ms));
      window.addEventListener('resize', recalcular);
      limpiar = () => {
        ro.disconnect();
        imagenes.forEach((img) => img.removeEventListener('load', alCargar));
        tiempos.forEach((t) => window.clearTimeout(t));
        window.removeEventListener('resize', recalcular);
      };
    };
    montar();
    return () => {
      cancelado = true;
      window.clearTimeout(cuadro);
      limpiar();
    };
  }, [activo, recalcular, visor, clave, m?.ancho, m?.alto]);

  const ir = useCallback((p: number) => setPagina(Math.max(0, Math.min(total - 1, p))), [total]);

  // Flechas del teclado.
  useEffect(() => {
    if (!activo) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') ir(pagina + 1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') ir(pagina - 1);
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [activo, ir, pagina]);

  const estilo = m
    ? ({
        '--pag-ancho-hoja': `${m.anchoHoja}px`,
        '--pag-escala': String(m.escala),
        '--pag-alto-hoja': `${m.altoHoja}px`,
        '--pag-relleno': `${m.relleno.y}px ${m.relleno.x}px`,
        '--pag-ancho': `${m.ancho}px`,
        '--pag-alto': `${m.alto}px`,
        '--pag-separacion': `${SEPARACION}px`,
        '--pag-x': `${-pagina * (m.ancho + SEPARACION)}px`,
      } as React.CSSProperties)
    : undefined;

  return { pagina, total, ir, estilo };
}

/** Hoja con el contenido repartido en páginas y una marca de agua centrada. */
export function HojaPaginada({ activo, marca, alDeslizar, children }: { activo: boolean; marca: ReactNode; alDeslizar: (paso: 1 | -1) => void; children: ReactNode }) {
  const inicio = useRef<{ x: number; y: number } | null>(null);
  if (!activo) return <>{children}</>;
  return (
    <div className="paginador__marco">
    <div
      className="paginador__hoja"
      onPointerDown={(e) => {
        if (e.pointerType !== 'mouse') inicio.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        const a = inicio.current;
        inicio.current = null;
        if (!a) return;
        const dx = e.clientX - a.x;
        // Deslizar a la izquierda o derecha (no hacia arriba o abajo) cambia de página.
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - a.y) * 1.5) {
          alDeslizar(dx < 0 ? 1 : -1);
        }
      }}
    >
      <div className="paginador__marca">{marca}</div>
      <div className="paginador__flujo">{children}</div>
    </div>
    </div>
  );
}

/** Barra para pasar de página: Anterior · Página x de N · Siguiente. */
export function BarraPaginas({ pagina, total, ir }: { pagina: number; total: number; ir: (p: number) => void }) {
  return (
    <nav className="paginador__barra" aria-label="Páginas del documento">
      <button type="button" onClick={() => ir(pagina - 1)} disabled={pagina === 0} aria-label="Página anterior">
        <i className="pi pi-chevron-left" aria-hidden="true" />
        <span>Anterior</span>
      </button>
      <span className="paginador__contador" aria-live="polite">
        <span className="paginador__texto">
          Página <strong>{pagina + 1}</strong> de <strong>{total}</strong>
        </span>
        <span className="paginador__corto" aria-hidden="true">
          <strong>{pagina + 1}</strong> / {total}
        </span>
      </span>
      <button type="button" onClick={() => ir(pagina + 1)} disabled={pagina >= total - 1} aria-label="Página siguiente">
        <span>Siguiente</span>
        <i className="pi pi-chevron-right" aria-hidden="true" />
      </button>
    </nav>
  );
}
