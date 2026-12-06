/**
 * Utilidades puras de sanitización y serialización DOM.
 *
 * Trabaja siempre sobre nodos o fragmentos ya clonados para garantizar que
 * el `document` original de la pestaña nunca sea mutado.
 */

/** Elementos de ruido estructural que se descartan en modo `full` y selección. */
const NOISE_SELECTORS: readonly string[] = ['script', 'style', 'nav', 'footer', 'svg'];

/** Prefijo de imágenes embebidas en base64/data URI que siempre se eliminan. */
export const DATA_IMAGE_PREFIX = 'data:image';

/** Comprueba si un atributo `src` corresponde a una imagen `data:image/...`. */
export function isDataImage(value: string | null): boolean {
  return (value ?? '').trim().toLowerCase().startsWith(DATA_IMAGE_PREFIX);
}

/** Comprueba si un atributo `srcset` contiene alguna URL `data:image/...`. */
function srcsetHasDataImage(srcset: string | null): boolean {
  return (srcset ?? '').toLowerCase().includes(DATA_IMAGE_PREFIX);
}

/** Elimina nodos de ruido (`script`, `style`, `nav`, `footer`, `svg`) de un clon. */
function removeNoiseElements(root: ParentNode): void {
  for (const selector of NOISE_SELECTORS) {
    root.querySelectorAll(selector).forEach((node) => {
      node.parentNode?.removeChild(node);
    });
  }
}

/**
 * Elimina imágenes embebidas `data:image/...` del subárbol clonado.
 * Se aplica siempre, incluso cuando `includeImages` está activo, para evitar
 * inflar el Markdown con megabytes de base64 ilegible para un LLM.
 */
function removeBase64Images(root: ParentNode): void {
  root.querySelectorAll('img').forEach((img) => {
    if (isDataImage(img.getAttribute('src')) || srcsetHasDataImage(img.getAttribute('srcset'))) {
      img.parentNode?.removeChild(img);
    }
  });

  root.querySelectorAll('source').forEach((source) => {
    if (
      isDataImage(source.getAttribute('src')) ||
      srcsetHasDataImage(source.getAttribute('srcset'))
    ) {
      source.parentNode?.removeChild(source);
    }
  });

  // `<image>` suele pertenecer a SVG rasterizado embebido.
  root.querySelectorAll('image').forEach((node) => {
    node.parentNode?.removeChild(node);
  });
}

/** Sanitiza in place una raíz DOM previamente clonada (ruido + `data:image`). */
export function sanitizeClonedRoot(root: ParentNode): void {
  removeNoiseElements(root);
  removeBase64Images(root);
}

/**
 * Serializa los hijos de un nodo con `XMLSerializer` para evitar leer o
 * asignar `innerHTML` (requisito de auditoría AMO).
 */
export function serializeInnerHTML(node: Node): string {
  const serializer = new XMLSerializer();
  let out = '';
  for (const child of Array.from(node.childNodes)) {
    out += serializer.serializeToString(child);
  }
  return out;
}

/**
 * Limpia restos de imágenes `data:image` en una cadena HTML ya serializada
 * (por ejemplo, la salida de `@mozilla/readability`) sin reparsear con `innerHTML`.
 */
export function stripDataImagesFromHtmlString(html: string): string {
  return html
    .replace(
      /<img\b[^>]*\bsrc\s*=\s*("[^"]*data:image[^"]*"|'[^']*data:image[^']*'|[^\s>]*data:image[^\s>]*)[^>]*>/gi,
      '',
    )
    .replace(/<source\b[^>]*data:image[^>]*>/gi, '')
    .replace(/<image\b[^>]*>/gi, '')
    .replace(/\s(?:srcset)\s*=\s*("[^"]*data:image[^"]*"|'[^']*data:image[^']*')/gi, '');
}
